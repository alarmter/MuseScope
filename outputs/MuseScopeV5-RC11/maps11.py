"""Frame salience, circular pitch matching, linear time shifts. Input is mono at 8 kHz."""
from pathlib import Path
import numpy as np
import torch
from torch.nn import functional as F
from functools import lru_cache
import tones
device=tones.device
@lru_cache(None)
def grid():
 # Fundamental bins A2-G#5 with first four harmonics kept below Nyquist, no octave wrap.
 hz=440*torch.exp2((torch.arange(45,81,device=device)-69.)/12)
 freqs=hz[:,None]*torch.arange(1,5,device=device)
 return (freqs*2048/8000).round().long()
def unit(x):return F.normalize(x,dim=-1,eps=1.e-6)
@torch.inference_mode()
def maps(x):
 x=torch.as_tensor(np.ascontiguousarray(x),device=device,dtype=torch.float32)
 x=x.reshape(-1,150,800)
 spec=torch.fft.rfft(x*tones.hann,n=2048).abs()
 h=spec[...,grid()]
 # Salience that prefers peaks with harmonic support. Also keep upper partials for articulation.
 sal=(h*torch.tensor([1.,.53,.27,.15],device=device)).sum(-1)*h[...,0].clamp_min(1e-7).pow(.45)
 sal=sal/(sal.amax(-1,keepdim=True)+1e-6)
 chroma=sal.reshape(len(x),150,3,12).sum(-2)
 # Remove near-constant backing and neutral spectral brightness.
 def diff(v):
  u=v-.76*v.mean(1,keepdim=True)
  return unit(u-u.mean(-1,keepdim=True))
 chord=diff(chroma)
 detail=diff(sal)
 high=diff(h[...,1:].mean(-1).sqrt().reshape(len(x),150,3,12).sum(-2))
 return torch.cat([chord,detail,high],-1).contiguous()
def stats(v,mask):
 n=mask.sum(1).clamp_min(1)
 mean=(v*mask).sum(1)/n
 sd=(((v-mean[:,None])**2*mask).sum(1)/n).sqrt()
 # Average over 500 ms to avoid treating one spectral bin as a whole note.
 block=(v*mask).reshape(-1,30,5).sum(-1)
 count=mask.reshape(-1,30,5).sum(-1)
 valid=count>=3
 block/=count.clamp_min(1)
 lo=torch.where(valid,block,torch.ones_like(block)*2).sort(1).values
 hi=torch.where(valid,block,-torch.ones_like(block)*2).sort(1,descending=True).values
 return [mean,sd,lo[:,2],lo[:,6],hi[:,3],((block>.55)&valid).sum(1)/valid.sum(1).clamp_min(1),
         ((block<.1)&valid).sum(1)/valid.sum(1).clamp_min(1)]
def corr(a,b):
 # Zero-pad time to avoid cyclic wrap. Octave-folded pitch may wrap by design.
 return torch.fft.irfft2(a*b.conj(),s=(320,12))
def shifted(b,lag,key,wrap=True):
 t=torch.arange(150,device=device)[None,:]-lag[:,None]
 p=torch.arange(b.shape[2],device=device)[None,:]-key[:,None]
 if wrap:p=p%b.shape[2]
 mask=(t>=0)&(t<150)
 active=(p>=0)&(p<b.shape[2])
 moved=b[torch.arange(len(b),device=device)[:,None,None],t.clamp(0,149)[:,:,None],p.clamp(0,b.shape[2]-1)[:,None,:]]
 return moved*active[:,None,:],mask
def parts(a,b,fa,fb):
 offsets=torch.arange(-25,26,device=device)
 r=corr(fa,fb)[:,offsets,:]/(150-offsets.abs())[None,:,None]
 peak=r.flatten(1).argmax(-1)
 lag=offsets[peak//12];key=(peak%12+6)%12-6
 best=r.flatten(1).max(1).values
 pitch_r=r.amax(1)
 second=pitch_r.topk(2).values[:,1]
 short=r[:,22:29].flatten(1).amax(1)
 zero=r[:,:,0].amax(1)
 narrow=r[:,25,:].amax(1)
 a1,a2,a3=torch.split(a,[12,36,12],dim=-1)
 b1,b2,b3=torch.split(b,[12,36,12],dim=-1)
 c,mask=shifted(b1,lag,key)
 d,_=shifted(b2,lag,key,False)
 g,_=shifted(b3,lag,key)
 diff=(unit(a1[:,1:]-a1[:,:-1])*unit(c[:,1:]-c[:,:-1])).sum(-1)
 m=mask[:,1:]&mask[:,:-1]
 speed=(diff*m).sum(1)/m.sum(1)
 center=(r[:,25,0])
 z=[best,best-second,best-short,best-zero,best-narrow,short,zero,narrow,center,speed]
 for left,right in ((a1,c),(a2,d),(a3,g)):z.extend(stats((left*right).sum(-1),mask))
 return torch.stack(z,1),lag,key
@torch.inference_mode()
def compare(x,i,j):
 if len(i)==0:return np.empty((0,33),'f')
 frames=maps(x)
 f=torch.fft.rfft2(frames[:,:,:12].contiguous(),s=(320,12))
 u=torch.as_tensor(i,device=device);v=torch.as_tensor(j,device=device)
 out=[]
 for a,b in zip(u.split(256),v.split(256)):
  z,t,k=parts(frames[a],frames[b],f[a],f[b])
  out.append(torch.cat([z,t[:,None],k[:,None]],1))
 result=torch.cat(out).cpu().numpy()
 if not np.isfinite(result).all() or result.shape!=(len(i),33):raise ValueError('alignment')
 return result
if __name__=='__main__':
 x=tones.render(tones.make('train',77777)[0])
 data=compare(np.stack([x,np.pad(x[:-4000],(4000,0)),x]),[0,0],[1,2])
 print(data[:,[0,1,-2,-1]])
 assert data[0,0]>.995 and abs(data[1,0]-1)<1.e-5 and data[0,-2]==-5 and data[1,-2]==0 and data[0,-1]==0
 # Explicit independent lag/translation convention check on salience tensors.
 u=maps(x[None]);v=u.clone();v[:,:,:12]=torch.roll(u[:,:,:12],3,-1)
 f=lambda y:torch.fft.rfft2(y[:,:,:12].contiguous(),s=(320,12))
 with torch.no_grad():_,lag,pitch=parts(u,v,f(u),f(v))
 assert lag.item()==0 and pitch.item()==-3
 print('PASS')
