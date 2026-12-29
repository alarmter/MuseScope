"""Descriptive listening evidence. No training, no lyrics, no song-specific rules."""
from pathlib import Path
import hashlib,io,json,wave,base64,math
import numpy as np,soxr,soundfile as sf
from scipy.signal import find_peaks,stft,istft
from scipy.ndimage import median_filter
HOME=Path('runtime/run5beta2/appreciation')
SR=16000
def digest(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def db(x):return 10*np.log10(np.maximum(1e-10,x))
def describe(y):
 # 40-ms frames, 20-ms hops. Count prominent spectral changes, not estimated beats.
 size=int(math.ceil(len(y)/SR))
 pad=np.pad(y,(0,SR*size+320-len(y)))
 xx=np.lib.stride_tricks.sliding_window_view(pad,640)[::320]
 power=np.square(pad[:SR*size]).reshape(size,SR).mean(1)
 bands=np.fft.rfftfreq(640,1/SR)
 prev=np.zeros((1,321));flux=[];colour=[];low=[]
 for j in range(0,len(xx),1000):
  mag=np.abs(np.fft.rfft(xx[j:j+1000]*np.hanning(640),axis=1))
  weight=np.log1p(10*mag)
  flux.extend(np.maximum(0,np.diff(weight,axis=0,prepend=prev)).mean(1));prev=weight[-1:]
  p=mag**2
  colour.extend(p[:,bands>=2500].sum(1));low.extend(p[:,(bands<=160)&(bands>=40)].sum(1))
  if j==0:total=[]
  total.extend(p.sum(1))
 a=np.array(flux)
 peaks=find_peaks(a,distance=5,prominence=max(.02,np.percentile(a,80)*.55),height=max(.025,np.median(a)*1.25))[0]
 hits=np.bincount(peaks//50,minlength=size)
 def fraction(v):
  pool=lambda t:np.array(t).reshape(size,50).sum(1)
  return pool(v)/pool(total).clip(1e-8)
 return np.column_stack([db(power),hits,100*fraction(colour),100*fraction(low)]).round(3).tolist()
def profile(path):
 with sf.SoundFile(path) as f:
  stream=soxr.ResampleStream(f.samplerate,SR,1,dtype='float32')
  blocks=[]
  while f.tell()<len(f):
   x=f.read(10*f.samplerate,dtype='float32',always_2d=True).mean(1)
   blocks.append(stream.resample_chunk(x,last=f.tell()==len(f)))
 return describe(np.concatenate(blocks))
def load_sep():
 import torch,fractions
 from demucs.htdemucs import HTDemucs
 path=HOME/'model.th'
 if digest(path)!='34c22ccb381c6f9fdbf324f04e1e2fe21aaaf293f5ded163a162697ff9a02ddd':raise ValueError('weight mismatch')
 with torch.serialization.safe_globals([HTDemucs,fractions.Fraction]):
  pack=torch.load(path,map_location='cpu',weights_only=True)
 net=HTDemucs(*pack['args'],**pack['kwargs']);net.load_state_dict(pack['state'],strict=True)
 return net.eval().requires_grad_(False).to('cuda' if torch.cuda.is_available() else 'cpu')
def split(net,y):
 import torch
 from demucs.apply import apply_model
 with torch.inference_mode():
  x=torch.from_numpy(y.copy().T)
  mono=x.mean(0);scale=mono.std().clamp(min=1e-5)
  z=apply_model(net,((x-mono.mean())/scale)[None],shifts=0,overlap=.25,progress=False,device=next(net.parameters()).device)[0]*scale
  return dict(zip(net.sources,z.mean(1).cpu().numpy()))
def bed(y):
 # Isolate stable harmonics in the residual. Also retains strings and keys.
 f,t,z=stft(y,SR,nperseg=1024,noverlap=768)
 mag=np.abs(z)
 h=median_filter(mag,(1,25));p=median_filter(mag,(15,1))
 mask=h**2/(h**2+p**2+1e-10)
 mask[(f<110)|(f>6800)]=0
 return istft(z*mask,SR,nperseg=1024,noverlap=768)[1][:len(y)]
def tagger():
 import onnxruntime as rt
 path=HOME/'yamnet.onnx'
 if digest(path)!='0a1f3b050ebfdfa651e78fb12714c3c1fe750ceebd58529818a1ddddec515688':raise ValueError('tagger mismatch')
 opt=rt.SessionOptions();opt.intra_op_num_threads=2
 sess=rt.InferenceSession(str(path),sess_options=opt,providers=['CPUExecutionProvider'])
 mel=lambda v:1127*np.log1p(np.array(v)/700)
 scale=np.linspace(mel(125),mel(7500),66)
 weights=np.clip(1-np.abs(mel(np.fft.rfftfreq(512,1/SR))[:,None]-scale[None,1:-1])/(scale[1]-scale[0]),0,1)
 def tags(y):
  if np.std(y)<.0005:return 0.
  samples=y/max(1,float(np.max(np.abs(y))))
  m=15600+max(0,math.ceil((len(y)-15600)/7680))*7680
  windows=np.lib.stride_tricks.sliding_window_view(np.pad(samples,(0,m-len(y))),400)[::160]
  melgram=np.log(np.abs(np.fft.rfft(windows*np.hanning(401)[:-1],512))@weights+.001)
  x=np.stack([melgram[i:i+96] for i in range(0,len(melgram)-95,48)]).astype('float32')
  vals=sess.run(None,{sess.get_inputs()[0].name:x})[0][:,153]
  return round(float(np.median(np.sort(vals)[-5:])),5)
 return tags
def encode(y,gain):
 buf=io.BytesIO()
 with wave.open(buf,'wb') as w:
  w.setnchannels(1);w.setframerate(SR);w.setsampwidth(2)
  w.writeframes((np.clip(y*gain,-1,1)*32767).astype('<i2').tobytes())
 return base64.b64encode(buf.getvalue()).decode('ascii')
def stats(y,original):
 values=np.array(describe(y))
 # Robust pooled power and spectral energy. Uniform gain is applied only to the audition copies.
 f,t,z=stft(y,SR,nperseg=640,noverlap=320)
 p=(abs(z)**2).sum(1)
 level=float(db(np.mean(y**2))-db(np.mean(original**2)))
 return dict(level=round(level,1),envelope=values[:,0].round(1).tolist(),hits=int(values[:,1].sum()),early=int(values[:5,1].sum()),late=int(values[-5:,1].sum()),bright=round(float(100*p[f>=2500].sum()/max(1.e-10,p.sum())),1),body=round(float(np.median(values[:,0])-np.percentile(values[:,0],90)),1))
def layers(path,starts,emit):
 import torch
 torch.set_num_threads(3)
 emit(step=1,text='载入六声部模型…')
 net=load_sep()
 try:tags=tagger()
 except Exception:tags=None
 sides=[]
 with sf.SoundFile(path) as f:
  for k,t in enumerate(starts):
   if not (0<=t and t+15<=len(f)/f.samplerate+.001):raise ValueError('clip')
   emit(step=k+2,text='分离'+('原段' if k==0 else '对照段')+'的人声与乐器…')
   sr=f.samplerate;start=max(0,t-1)
   f.seek(start*sr)
   audio=f.read((t+16-start)*sr,dtype='float32',always_2d=True)
   if audio.shape[1]==1:audio=np.repeat(audio,2,axis=1)
   x=soxr.resample(audio,sr,44100)
   z=split(net,x)
   def part(v):
    y=soxr.resample(v,44100,SR)[(t-start)*SR:(t-start+15)*SR]
    return np.pad(y,(0,max(0,SR*15-len(y))))
   orig=part(x.mean(1))
   clips={key:part(z[key]) for key in ('drums','vocals','bass','guitar','other')}
   clips['other']=part(z['other']+z['piano'])
   clips['bed']=bed(clips['other'])
   clips['music']=part(z['drums']+z['bass']+z['guitar']+z['other']+z['piano'])
   side={key:dict(stats(v,orig),raw=v) for key,v in clips.items()}
   side['bed']['synth']=tags(clips['other']) if tags else None
   from ear import vocal,overlap
   side['vocals']['bleed']=overlap(clips['vocals'],clips['music'])
   try:
    side['vocals']['trace']=vocal(clips['vocals']) if side['vocals']['level']>=-22 else []
   except Exception:side['vocals']['trace']=None
   sides.append(side)
 emit(step=4,text='比较鼓点、声部层次与音色…')
 for name in sides[0]:
  peak=max(float(np.max(np.abs(s[name]['raw']))) for s in sides)
  gain=min(4,.93/max(.001,peak))
  for s in sides:s[name]['audio']=encode(s[name].pop('raw'),gain)
 return sides
if __name__=='__main__':
 import sys
 path=Path(sys.argv[1])
 if sys.argv[2]=='profile':
  dest=HOME/(digest(path)+'.json')
  dest.write_text(json.dumps(profile(path)));print('profile',len(json.loads(dest.read_text())))
 else:
  result=layers(path,list(map(int,sys.argv[2:])),lambda **d:print(d,flush=True))
  for s in result:
   for k,v in s.items():v.pop('audio')
  print(result)

def whole(path,emit):
 # Bounded overlapping reads, 100 ms linear cross-fade. Only PCM chunks leave this worker.
 import torch
 torch.set_num_threads(3)
 emit(step=1,text='正在载入分轨模型…')
 net=load_sep()
 names=['vocals','drums','bass','guitar','other']
 with sf.SoundFile(path) as f:
  rate=f.samplerate
  size=round(len(f)*SR/rate)
  tail=None
  for sec in range(0,math.ceil(size/SR),20):
   start=max(0,sec-2)
   f.seek(start*rate)
   x=f.read((sec+22-start)*rate,dtype='float32',always_2d=True)
   if f.channels==1:x=np.repeat(x,2,axis=1)
   a=sec*SR;b=min(a+20*SR,size)
   emit(step=1+int(3*a/size),text=f'分离全曲声部 · {sec//20+1} / {math.ceil(size/SR/20)}')
   z=split(net,soxr.resample(x,rate,44100))
   z['other']=z['other']+z['piano']
   offset=(sec-start)*SR
   n=min(size-b,SR//10)
   y=np.stack([soxr.resample(z[key],44100,SR)[offset:offset+b-a+n] for key in names])
   y=np.pad(y,((0,0),(0,b-a+n-y.shape[1])))
   if tail is not None:
    t=np.linspace(0,1,tail.shape[1])
    y[:,:len(t)]=tail*(1-t)+y[:,:len(t)]*t
   tail=y[:,b-a:].copy()
   y=y[:,:b-a]
   if not np.isfinite(y).all():raise ValueError('invalid stem')
   pcm=np.clip(y*16384,-32768,32767).round().astype('<i2')
   levels=[db(np.pad(v,(0,(-len(v))%SR)).reshape(-1,SR).__pow__(2).mean(1)).round(2).tolist() for v in y]
   emit(chunk=dict(offset=a,n=b-a,size=size,levels=levels,pcm=base64.b64encode(pcm).decode('ascii')))
  emit(step=4,text='正在整理声部变化…')
  return dict(size=size,rate=SR)
