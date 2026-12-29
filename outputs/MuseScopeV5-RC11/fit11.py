"""Supervision only on known generated or source-remix examples. No lyric or song IDs."""
from data11 import *
from torch import nn
from torch.nn import functional as F
from collections import defaultdict
from functools import lru_cache
SEEDS=[11,23,47]
STEPS=180
def values(d):
 # Last two entries are shift coordinates for diagnostics only.
 return np.concatenate([d['x'],d['map'][:,:31]],axis=1).astype('f')
class Align(nn.Module):
 def __init__(self):
  super().__init__()
  def proj(size):
   return nn.Sequential(nn.Linear(size,40),nn.LayerNorm(40),nn.SiLU(),nn.Linear(40,16),nn.Tanh())
  self.local=proj(31);self.context=proj(33)
  self.confirm=nn.Linear(16,1)
  self.match=nn.Sequential(nn.Linear(48,24),nn.SiLU(),nn.Linear(24,1))
 def forward(self,x):
  a=self.local(x[...,33:]);b=self.context(x[...,:33])
  direct=self.confirm(a)
  fused=self.match(torch.cat([a,b,a*b],-1))+.5*direct
  return torch.cat([direct,fused],-1)
def prepare():
 r=[d for d in packets('train') if d['condition']!='natural']
 x=np.stack([values(d) for d in r]);n=len(x)
 # Equal mass per source group within each family.
 def cls(d):
  return d['condition'] if d['condition'] in ['simple','poly','stress'] else 'recording'
 mass=dict(simple=.24,poly=.26,stress=.25,recording=.25)
 groups=defaultdict(lambda:defaultdict(lambda:defaultdict(int)))
 for d in r:groups[cls(d)][d['group']][d['key']]+=1
 w=[]
 for d in r:
  g=groups[cls(d)];q=g[d['group']]
  w.append(mass[cls(d)]/len(g)/len(q)/q[d['key']])
 w=np.array(w,dtype='f');guard(abs(sum(w)-1)<1e-4,'weights')
 mu=np.average(x.mean(1),0,weights=w)
 sd=np.sqrt(np.average(((x-mu)**2).mean(1),0,weights=w)).clip(.025)
 a=np.full((6,6),-1);i,j=np.triu_indices(6,1)
 a[i,j]=a[j,i]=np.arange(15)
 guard(all(np.array_equal(d['i'],i) and np.array_equal(d['j'],j) and d['targets']==E.controls_targets() for d in r),'pair ordering')
 # Query-order invariant all-pairs targets. A separate null hinge covers nodes 4,5.
 pos=[];neg=[];null=[]
 for q,t in enumerate([2,3,0,1,-1,-1]):
  wrong=[a[q,k] for k in range(6) if k not in (q,t)]
  if t>=0:pos.append(a[q,t]);neg.append(wrong)
  else:null.append(wrong)
 y=np.zeros(15,'f');y[pos]=1
 def ten(v):return torch.as_tensor(np.array(v),device=T.device)
 return mu,sd,*map(ten,[((x-mu)/sd).clip(-5,5),w,y,pos,neg,null])
def train():
 dump('training11.json',dict(code=sha(H/'fit11.py'),sources=sha(H/'source11.json'),data=sha(H/'train_data.json'),steps=STEPS,seeds=SEEDS))
 mu,sd,x,w,y,pos,neg,null=prepare()
 stamp=sha(H/'training11.json')
 for seed in SEEDS:
  torch.manual_seed(seed)
  net=Align().to(T.device)
  opt=torch.optim.AdamW(net.parameters(),lr=.003,weight_decay=.025)
  f=H/f'align{seed}.pt';start=0
  if f.exists():
   state=torch.load(f,map_location=T.device,weights_only=True)
   guard(state['lock']==stamp,'resume')
   net.load_state_dict(state['model']);opt.load_state_dict(state['optimizer']);start=state['step']
  for step in range(start+1,STEPS+1):
   # Random evidence dropout on individual dimensions, shared within a track.
   torch.manual_seed(seed*1000+step)
   noisy=x*(torch.rand(len(x),1,x.shape[-1],device=T.device)>.055)
   z=net(noisy)
   cls=(F.softplus(-z)*y[None,:,None]/2+F.softplus(z)*(1-y[None,:,None])/13).sum(1)/2
   margin=F.softplus(1+z[:,neg].amax(2)-z[:,pos]).mean(1)
   reject=F.softplus(z[:,null].amax(2)+.5).mean(1)
   losses=((cls+.35*margin+.18*reject)*w[:,None]).sum(0)
   objective=.45*losses[0]+losses[1]
   opt.zero_grad(set_to_none=True);objective.backward();opt.step()
   if step==1 or step%20==0:
    guard(bool(torch.isfinite(objective)),'loss')
    st=dict(step=step,lock=stamp,model=net.state_dict(),optimizer=opt.state_dict(),mean=torch.tensor(mu),sd=torch.tensor(sd))
    buf=io.BytesIO();torch.save(st,buf);T.save(f,buf.getvalue())
    log(f'{seed} {step} direct,combined={losses.detach().cpu().tolist()}')
 dump('trained11.json',{f:sha(H/f) for f in ['training11.json']+[f'align{k}.pt' for k in SEEDS]})
@lru_cache(None)
def ensemble():
 out=[]
 for f,h in read('trained11.json').items():guard(sha(H/f)==h,'weights')
 for seed in SEEDS:
  ck=torch.load(H/f'align{seed}.pt',map_location='cpu',weights_only=True)
  guard(ck['step']==STEPS and ck['lock']==sha(H/'training11.json'),'state')
  net=Align();net.load_state_dict(ck['model']);out.append((net.eval(),ck['mean'],ck['sd']))
 return out
@torch.inference_mode()
def predict(d):
 t=torch.from_numpy(values(d))
 y=torch.stack([m(((t-u)/v).clamp(-5,5)) for m,u,v in ensemble()])
 return y.mean(0).numpy(),y.std(0).numpy()
if __name__=='__main__':train()
