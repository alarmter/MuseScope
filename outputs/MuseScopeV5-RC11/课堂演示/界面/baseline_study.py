"""Independent groups for product evaluation only. Do not fit RC11."""
from pathlib import Path
import sys,json,subprocess,hashlib
U=Path(__file__).resolve().parent
H=U.parents[1]
sys.path.insert(0,str(H))
import numpy as np
import librosa
from numba import njit
import data11 as d
from classroom_data import encode_parameters,values
@njit
def dtw(x,y):
 n=len(x)
 best=1e10
 for shift in range(12):
  dist=np.full((n+1,n+1),1e10)
  dist[0,0]=0
  for i in range(1,n+1):
   for j in range(max(1,i-10),min(n,i+10)+1):
    s=0.
    for k in range(12):s+=x[i-1,k]*y[j-1,(k+shift)%12]
    dist[i,j]=1-s+min(dist[i-1,j-1],dist[i-1,j],dist[i,j-1])
  best=min(best,dist[n,n])
 return 1-best/n
def norm(x):return x/np.maximum(1e-8,np.linalg.norm(x,axis=-1,keepdims=True))
def baseline(x,pairs=None):
 spec=np.abs(librosa.stft(x,n_fft=2048,hop_length=800))**2
 mel=librosa.feature.melspectrogram(S=spec,sr=8000,n_fft=2048,n_mels=64)
 m=librosa.feature.mfcc(S=librosa.power_to_db(mel),n_mfcc=21)[:,1:]
 m=norm(np.concatenate([m.mean(-1),m.std(-1)],1))
 c=norm(librosa.feature.chroma_stft(S=spec,sr=8000,n_fft=2048,tuning=0,norm=None).transpose(0,2,1).copy())
 ss=c@c.transpose(0,2,1)
 mat=norm((ss-ss.mean((1,2),keepdims=True)).reshape(len(x),-1))
 a=m@m.T;b=np.zeros_like(a)
 if pairs is None:pairs=((i,j) for i in range(len(x)) for j in range(i))
 for i,j in pairs:b[i,j]=b[j,i]=dtw(c[i],c[j])
 return [a,b,.65*b+.20*(mat@mat.T)+.15*a]
def rows(k,net):
 spec=d.T.make('train',810000+k)
 x=[]
 for j,s in enumerate(spec):
  a=d.T.render(s)
  if k%3==2:
   delay=int(np.random.default_rng(s[2]).integers(0,4200))
   a=np.pad(a[:len(a)-delay],(delay,0))
  if k%3:a=d.C.poly(a,spec[j%2][2],.66+(k%5)*.11)
  x.append(a)
 idx=np.random.default_rng(35791+k).permutation(6)
 x=np.stack(x)[idx]
 target=[int(np.where(idx==((i+2)%4))[0][0]) if i<4 else -1 for i in idx]
 packet=d.fromaudio('eval','fresh','fresh','poly',x,net)
 prior=[[] for _ in range(24)]
 for i,t in enumerate(packet['prior']):prior[4*i]=[4*a for a in t]
 feat=[[int(i)*4,int(j)*4,int(z[-2]),int(z[-1]),*v.tolist()] for i,j,z,v in zip(packet['i'],packet['j'],packet['map'],values(packet))]
 mats=baseline(x)
 return dict(prior=prior,feat=feat),target,[m.tolist() for m in mats]
def measure(rr):
 p=sum(t>=0 for t,r in rr)
 return [sum(t>=0 and r[:1]==[t] for t,r in rr),sum(t>=0 and t in r[:3] for t,r in rr),sum(t<0 and bool(r) for t,r in rr),p,len(rr)-p]
def run():
 result=U/'study.json'
 if result.exists():return print('Frozen output exists')
 known=set(a for f in (d.C.read(d.C.V9/'families.json'),d.C.read('fingerprints.json'),d.read('families11.json')) for groups in f.values() for g in groups for a in g)
 for k in range(84):
  ids=[hashlib.sha256(np.diff(a).astype('i1').tobytes()).hexdigest() for a,_,_ in d.T.make('train',810000+k)]
  assert ids[:2]==ids[2:4] and len(set(ids))==4 and not known.intersection(ids)
  known.update(ids)
 for f,h in d.read('receipt11.json').items():assert d.sha(H/f)==h
 bundle=dict(models=encode_parameters(),policy=d.read('policy11.json')['policy'])
 net=d.C.backbone()
 groups=[]
 for k in range(84):
  groups.append(rows(k,net))
  if k%6==5:print('computed',k+1,flush=True)
 code=(H/'browser11.js').read_text(encoding='utf8')+"""
 const [testBundle,inputs]=JSON.parse(require('fs').readFileSync(0,'utf8'))
 console.log(JSON.stringify(inputs.map(s=>infer11(testBundle,s).result.filter((_,i)=>i%4===0).map(r=>r.map(t=>t/4)))))"""
 preds=json.loads(subprocess.check_output(['node','-e',code],input=json.dumps([bundle,[s for s,t,m in groups]]).encode()))
 out={}
 for arm,label in enumerate(['MFCC','Chroma + DTW','传统融合','RC11']):
  def scored(idx,threshold):
   a=[]
   for k in idx:
    _,targets,m=groups[k]
    for i,t in enumerate(targets):
     if arm==3:r=preds[k][i]
     else:
      v=m[arm][i]
      r=sorted([j for j in range(6) if i!=j and v[j]>=threshold],key=lambda j:-v[j])[:3]
     a.append((t,r))
   return measure(a)
  cut=None
  if arm<3:
   def objective(th):
    top,_,fp,p,n=scored(range(24),th)
    return top/p-fp/n,-fp
   cut=max(sorted({-2.,2.}|{max(v for j,v in enumerate(row) if i!=j) for _,_,m in groups[:24] for i,row in enumerate(m[arm])}),key=objective)
  out[label]=dict(cut=cut,all=scored(range(24,84),cut),conditions=[scored(range(24+j,84,3),cut) for j in range(3)])
 result.write_text(json.dumps(out,ensure_ascii=False,indent=1),encoding='utf8')
 print(out)
if __name__=='__main__':run()
