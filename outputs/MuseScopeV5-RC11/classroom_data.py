"""Private, local demonstration build. No music, lyrics or decoded waveforms in the HTML."""
from preview11 import *
from pathlib import Path
DST=H/'课堂演示'
DST.mkdir(exist_ok=True)
def encode_parameters():
 result=[]
 for net,mu,std in ensemble():
  weights={k:t.detach().cpu().tolist() for k,t in net.state_dict().items()}
  result.append(dict(weights=weights,mu=mu.tolist(),sd=std.tolist()))
 return result
def strength(file):
 with sf.SoundFile(file) as f:
  rate=f.samplerate; duration=f.frames/rate
  a=np.array([np.sqrt(np.mean(np.square(block))) for block in f.blocks(blocksize=rate//4,dtype='float32',always_2d=True) if len(block)>.2*rate])
 # Quarter-second RMS, relative to this recording for display. No pitch or note list.
 db=20*np.log10(np.maximum(a,.00001))
 lo=max(-60,float(np.quantile(db,.06))-2);hi=max(lo+1,float(np.quantile(db,.995)))
 bars=np.rint(100*np.clip((db-lo)/(hi-lo),.01,1.)).astype(int)
 return duration,bars.tolist(),db
def export_one(k,name):
 path=Path('local_audio')/name;key=sha(path)
 cache=C.V3/'local'/'windows'/(key+'-echo2-5s-v1.npz')
 data,frames=natural_audio(path,None,cache=cache)
 p,i,j,x=E.evidence(**data,verify=True)
 n=len(data['v'])-2
 d=E.pack([p.get(q,[]) for q in range(n)],i,j,x,'local','file','file','local',[[] for _ in range(n)],valid=sorted(p))
 enrich(d,frames)
 rows=list(unpack(d));decisions(rows,read('policy11.json')['policy'])
 t=evidence(d);duration,bars,db=strength(path)
 lines=R.repeat_pairs(path,len(data['v']))
 evidence_pairs={tuple(sorted(map(int,l))) for l in lines}
 report=[]
 for r in rows:
  q=r['q'];targets=r['rc11']
  if not targets:continue
  u=targets[0];a=t[q][u]
  shift=float(a['lag'])/10
  diff=round(float(db[u*20:u*20+60].mean()-db[q*20:q*20+60].mean()),1)
  report.append([q*5,u*5,int(tuple(sorted([u,q])) in evidence_pairs),round(a['align'],2),shift,round(a['context'],2),diff,int(r['rc7'][:1]!=targets[:1])])
 print(k,'time pairs',len(lines),'matching',sum(r[2] for r in report))
 print('source,target,same,align,lag,context,dB,changed',sorted([r for r in report if r[0]<r[1]],key=lambda r:(-r[2],-r[3]))[:12])
 buf=io.StringIO();w=csv.writer(buf);w.writerow(['原段秒','首位秒','连续两行时间匹配','音级对齐','时移秒','相邻支持','平均帧电平差dB','首位变化']);w.writerows(report)
 T.save(DST/f'线索核对{k}.csv',buf.getvalue().encode('utf-8-sig'))
 # Per-pair descriptors are computed offline. Browser runs the trained networks and candidate decisions.
 values0=values(d)
 feat=[[int(a),int(b),int(s[-2]),int(s[-1]),*[float(j) for j in row]] for a,b,s,row in zip(i,j,d['map'],values0)]
 obj=dict(key=key,name=['失恋ソング…','人间萤火'][k],artist=['りりあ。','夏日入侵企画'][k],duration=duration,bars=bars,
          valid=d['valid'],prior=d['prior'],feat=feat)
 check_rows=[dict(q=r['q'],rc7=r['rc7'],rc11=r['rc11']) for r in rows]
 return obj,check_rows
def package():
 verify()
 records=[];refs=[]
 for k,name in enumerate(SAMPLES):
  info,ref=export_one(k,name);records.append(info);refs.append(ref)
 bundle=dict(songs=records,models=encode_parameters(),policy=read('policy11.json')['policy'])
 C.dump(CACHE/'demo11.json',bundle,locked=False)
 C.dump(CACHE/'demo_expected.json',refs,locked=False)
if __name__=='__main__':package()
