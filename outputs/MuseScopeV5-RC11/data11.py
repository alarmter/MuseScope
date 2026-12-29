import os,sys,io,json,hashlib,time
from pathlib import Path
import numpy as np,torch
import soundfile as sf,soxr
import corpus as C
import tones as T
import recording as R
import evidence as E
import judge10 as J
import maps11
H=Path(__file__).resolve().parent
CACHE=C.CACHE.parent/'rc11';CACHE.mkdir(exist_ok=True)
sha=C.sha;guard=C.guard
def read(k):return json.loads((H/k).read_text(encoding='utf-8-sig'))
def dump(k,x):C.dump(H/k,x)
def log(msg):
 s=time.strftime('%F %T')+' '+str(msg)
 print(s,flush=True)
 with (H/'progress.log').open('a',encoding='utf-8') as f:f.write(s+'\n')
# New seeds are entirely outside RC9 and RC10 ranges.
extra={'train':160,'cal':80,'eval':128}
def spec(s,k):
 base=400000+['train','cal','eval'].index(s)*10000
 return T.make('train',base+k)
def waveform(s,k):
 group=spec(s,k)
 x=np.stack([T.render(a) for a in group])
 if s=='eval' and k<320:
  if k%2:x=np.stack([C.poly(a,group[0][2]+j%2,.66+(k%5)*.11) for j,a in enumerate(x)])
  return 'poly' if k%2 else 'simple',x
 # Stress: different timbre spectrum, temporal offsets, unrelated as well as matched accompaniment.
 vals=[]
 for j,a in enumerate(x):
  seed=group[j][2];r=np.random.default_rng(seed+161)
  delta=float(r.uniform(-.38,.38))
  a=a+delta*np.pad(a[:-1],(1,0))
  delay=int(r.integers(0,4200))
  a=np.pad(a[:len(a)-delay],(delay,0))
  bg=group[j%2][2] if (k+j)%3 else seed
  a=C.poly(a,bg,float(r.uniform(.48,1.22)))
  vals.append(a)
 return 'stress',np.stack(vals)
def plan():
 J.verify_freeze()
 old=set(a for d in (C.read(C.V9/'families.json'),C.read('fingerprints.json')) for groups in d.values() for g in groups for a in g)
 out={}
 for s,n in extra.items():
  out[s]=[]
  for k in range(n+320*(s=='eval')):
   ids=[hashlib.sha256(np.diff(a).astype('i1').tobytes()).hexdigest() for a,_,_ in spec(s,k)]
   guard(ids[:2]==ids[2:4] and len(set(ids))==4 and not old.intersection(ids),'leak')
   old.update(ids);out[s].append(ids)
 dump('families11.json',out)
 dump('source11.json',dict(previous=sha(C.H/'receipt.json'),plan=sha(H/'预注册.md'),program=sha(H/'data11.py'),map=sha(H/'maps11.py'),families=sha(H/'families11.json')))
def natural_audio(path,net=None,data=None,cache=None):
 if data is None:data=R.natural(path,net,cache)
 else:data={k:data[k] for k in ('v','ok','c')}
 with sf.SoundFile(path) as f:
  samples=np.concatenate([soxr.resample(f.read(f.samplerate*5,dtype='float32',always_2d=True).mean(1),f.samplerate,8000)[:40000] for _ in range(len(data['v']))])
 return data,np.lib.stride_tricks.sliding_window_view(samples,120000)[::40000].copy()
def enrich(d,x):
 d['map']=maps11.compare(x,d['i'],d['j'])
 return d
def fromaudio(part,group,key,typ,x,net):
 v=C.mert(net,x);c=T.pitch(x)
 return enrich(E.pack(*E.sparse(v,c,True),part,key,group,typ,E.controls_targets()),x)
def build_real(part,net):
 prior=C.read('recordings.json')['records']
 guard(C.roster()==prior,'recordings')
 selector='future' if part=='eval' else part
 model=R.stems.load()
 for rec,row in zip(prior,C.selected()):
  if rec['part']!=selector:continue
  key,group=rec['key'],rec['group']
  path=C.check(row)
  if part!='eval':
   with np.load(C.CACHE/part/('real_'+key+'.npz')) as z:
    data,audio=natural_audio(path,data=z)
    matched=z['repeat']
  else:
   data,audio=natural_audio(path,net);matched=R.repeat_pairs(path,len(data['ok']))
  prior0,i,j,x=E.evidence(**data,verify=True);valid=set(prior0)
  labels=[[] for _ in range(len(data['ok'])-2)]
  for a,b in matched:
   if a in valid and b in valid:labels[a].append(int(b));labels[b].append(int(a))
  d=E.pack([prior0.get(n,[]) for n in range(len(labels))],i,j,x,part,key,group,'natural',labels,valid=sorted(valid))
  yield enrich(d,audio)
  done=[]
  for name,audio,share,indices in R.controls(path,model):
   d=fromaudio(part,group,key,name,audio,net)
   d.update(energy=share.tolist(),offset=indices.tolist());done.append(name)
   yield d
  log(f'{part} {key[:7]} {done}')
def store(f,data,stamp):
 meta=[];x=[];maps=[]
 for d in data:
  x.append(d['x']);maps.append(d['map']);meta.append({k:v for k,v in d.items() if k not in ('x','map')})
 C.npwrite(f,x=np.vstack(x),maps=np.vstack(maps),meta=json.dumps(meta),rev=stamp)
def load(f):
 with np.load(f) as z:
  guard(str(z['rev'])==sha(H/'source11.json'),'revision')
  info=json.loads(str(z['meta']));x=z['x'];maps=z['maps']
 offset=0
 for d in info:
  n=len(d['i']);d['x']=x[offset:offset+n];d['map']=maps[offset:offset+n];offset+=n
 guard(offset==len(x)==len(maps),'size')
 return info
def assemble(part):
 plan()
 guard(part in extra,'part')
 if part=='eval':
  from score11 import verify
  verify()
 path=CACHE/part;path.mkdir(exist_ok=True)
 rev=sha(H/'source11.json')
 dest=CACHE/(part+'.npz')
 if dest.exists() and (H/(part+'_data.json')).exists():
  guard(sha(dest)==read(part+'_data.json')['data'],'data');return
 net=C.backbone()
 data=[]
 if part!='eval':
  for d in E.packets(part):
   if d['condition'] not in ('simple','poly'):continue
   k=int(d['key'].split('_')[-1]);file=path/f'reuse{k}.npz'
   if not file.exists():store(file,[enrich(d,C.stim(part,k))],rev)
   data.extend(load(file))
   if k%120==0:log(f'{part} inherited {k}')
 for k in range(extra[part]+320*(part=='eval')):
  f=path/f'new{k}.npz'
  if not f.exists():
   name,x=waveform(part,k);key=f'new_{part}_{k}'
   store(f,[fromaudio(part,key,key,name,x,net)],rev)
  data.extend(load(f))
  if k%40==0:log(f'{part} added {k}')
 real=path/'real.npz'
 if not real.exists():store(real,list(build_real(part,net)),rev)
 data.extend(load(real))
 store(dest,data,rev)
 from collections import Counter
 counts=Counter(r['condition'] for r in data)
 dump(part+'_data.json',dict(counts=dict(counts),data=sha(dest)))
 log(f'{part} complete {dict(counts)}')
def packets(part):
 f=CACHE/(part+'.npz');guard(sha(f)==read(part+'_data.json')['data'],'cache')
 return load(f)
if __name__=='__main__':
 for p in sys.argv[1:]:assemble(p)
