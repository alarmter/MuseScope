"""Local evidence for listening. Outputs are measurements, never training targets."""
from pathlib import Path
from functools import lru_cache
import sys,hashlib
import numpy as np
from scipy.signal import find_peaks
from scipy.ndimage import median_filter
ROOT=Path('runtime/run5beta2/appreciation')
SR=16000
@lru_cache(maxsize=1)
def pitch_net():
 import torch
 folder=ROOT/'pitchvendor'
 sys.path.insert(0,str(folder))
 import torchcrepe
 path=folder/'torchcrepe/assets/full.pth'
 with path.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()=='133225604dedd2e4005f8bbd1bd0a2ec073ba8b7a6cd31ff6d5edbbfa3539986'
 net=torchcrepe.Crepe('full')
 net.load_state_dict(torch.load(path,map_location='cpu',weights_only=True))
 return net.requires_grad_(False).eval().to('cuda' if torch.cuda.is_available() else 'cpu')
def vocal(y):
 import torch
 net=pitch_net()
 frames=np.lib.stride_tricks.sliding_window_view(np.pad(y,(512,512)),1024)[400:len(y):800].copy()
 with torch.inference_mode():
  x=torch.from_numpy(frames).float().to(next(net.parameters()).device)
  x=(x-x.mean(1,keepdim=True))/x.std(1,keepdim=True).clamp(min=1e-6)
  out=torch.cat([net(v) for v in x.split(96)]).cpu().numpy()
 peak=out.argmax(1)
 # Peak neighbourhood only, without random bin dithering.
 grid=np.arange(out.shape[1]);weights=out*(abs(grid[None,:]-peak[:,None])<=4)
 note=(weights@grid/weights.sum(1).clip(1e-6)*20+1997.3794084376191)/100+69-12*np.log2(44)
 level=np.sqrt(np.mean(frames**2,axis=1))
 ok=(out.max(1)>.55)&(level>max(.002,np.percentile(level,90)*.065))&(note>38)&(note<85)
 ok&=abs(note-median_filter(note,3))<2.5
 # Two 50 ms estimates per bin. Suppress conflicting frames.
 contour=[]
 for i in range(0,len(note),2):
  a=note[i:i+2][ok[i:i+2]]
  contour.append(round(float(a.mean()),2) if len(a) and np.ptp(a)<1.5 else None)
 return contour
def overlap(v,m):
 # Correlated residual is a warning, never a proof of vocal leakage.
 x=v.reshape(-1,1600);y=m.reshape(-1,1600)
 a=np.linalg.norm(x,axis=1);b=np.linalg.norm(y,axis=1)
 sel=(a>.3)&(b>.3)
 return bool(np.sum(sel&(abs((x*y).sum(1))/(a*b+1e-8)>.30))>=12)
def pulse(flux):
 f=np.maximum(flux-np.median(flux),0)
 if f.max()<.01:return []
 peaks=find_peaks(f,prominence=f.max()*.15,distance=6)[0]
 if len(peaks)<8:return []
 # Quantized onset times smeared across adjacent 10 ms bins.
 v=np.zeros(len(f));v[peaks]=np.sqrt(f[peaks])
 v=np.convolve(v,[.25,.5,1,.5,.25],mode='same')
 from scipy.signal import correlate
 c=correlate(v,v,mode='full',method='fft')[len(v)-1:]
 c=c[:125]/max(1e-8,c[0])
 lags=[i for i in find_peaks(c)[0] if 30<=i<=118 and c[i]>.24]
 lags.sort(key=lambda i:-c[i])
 if not lags:return []
 best=lags[0];out=[round(6000/best,1)]
 for i in lags[1:]:
  if min(abs(i/best-2),abs(i/best-.5))<.045 and c[i]>=.58*c[best]:
   out.append(round(6000/i,1));break
 return out
def theory(y):
 # One-second pitch-class aggregates, no timed score or melody export.
 n=len(y)//SR
 if n<12 or np.std(y)<1e-4:return {}
 freq=np.fft.rfftfreq(4096,1/SR)
 mask=(freq>=65)&(freq<=1450)
 midi=69+12*np.log2(freq[mask]/440)
 pc=np.eye(12)[np.rint(midi).astype(int)%12]*(np.maximum(0,1-abs(midi-np.rint(midi)))**2)[:,None]
 chrom=[];flux=[];prev=np.zeros(513)
 for a in range(0,n,10):
  block=y[a*SR:min(n,a+10)*SR];sec=len(block)//SR
  z=np.lib.stride_tricks.sliding_window_view(np.pad(block,(2048,2048)),4096)[::1600][:10*sec]
  p=abs(np.fft.rfft(z*np.hanning(4096)))[:,mask]**1.6
  chrom.extend((p@pc).reshape(sec,10,12).mean(1))
  w=np.lib.stride_tricks.sliding_window_view(np.pad(block,(512,512)),1024)[::160][:100*sec]
  spec=np.log1p(abs(np.fft.rfft(w*np.hanning(1024))))
  flux.extend(np.maximum(0,np.diff(spec,axis=0,prepend=prev[None])).mean(1));prev=spec[-1]
 c=np.array(chrom);l=c.sum(1);c/=l[:,None].clip(1e-9)
 usable=(l>np.percentile(l,90)*.02)&(c.max(1)>.16)
 res=dict(tempo=pulse(np.array(flux)),key=None,chords=[])
 if usable.sum()<10:return res
 names='C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split()
 def unit(v):return v/np.maximum(1e-8,np.linalg.norm(v,axis=-1,keepdims=True))
 def center(v):return unit(v-np.mean(v,axis=-1,keepdims=True))
 key=np.array([[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17]])
 templates=np.array([np.roll(k,i) for k in key for i in range(12)])
 mean=c[usable].mean(0)
 scores=center(templates)@center(mean)
 a,b=scores.argsort()[-2:]
 if scores[b]>.65 and scores[b]-scores[a]>.08 and (mean>.055).sum()>=5:
  res['key']=names[b%12]+(' 大调' if b<12 else ' 小调')
 tri=np.array([np.roll(np.isin(np.arange(12),[0,j,7]),i) for j in (4,3) for i in range(12)])
 s=unit(c[usable])@unit(tri).T;best=s.argmax(1)
 ids=np.argsort(s,axis=1)[:,-2]
 valid=(s.max(1)>.78)&((s.max(1)-s[np.arange(len(ids)),ids])>.07)
 hist=np.bincount(best[valid],minlength=24)
 res['chords']=[names[k%12]+('m' if k>=12 else '') for k in hist.argsort()[::-1][:3] if hist[k]>=max(3,n*.04)]
 return res
def scan(path):
 import soxr,soundfile as sf
 with sf.SoundFile(path) as f:
  stream=soxr.ResampleStream(f.samplerate,SR,1,dtype='float32')
  data=[]
  while f.tell()<len(f):
   y=f.read(10*f.samplerate,dtype='float32',always_2d=True).mean(1)
   data.append(stream.resample_chunk(y,last=f.tell()==len(f)))
 return theory(np.concatenate(data))

