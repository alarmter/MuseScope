"""Traditional fusion on the exact song windows compared by RC11. No song data stored."""
import json,csv
from pathlib import Path
import numpy as np
U=Path(__file__).resolve().parent
H=U.parents[1]
def rank(song,frames):
 if __package__:from .baseline_study import baseline
 else:from baseline_study import baseline
 cut=json.loads((U/'study.json').read_text('utf8'))['传统融合']['cut']
 pairs=[(max(q,t),min(q,t)) for q,t,*_ in song['feat']]
 mat=baseline(frames,pairs)[2]
 choices=[[] for _ in song['prior']]
 for i,j in pairs:
  if not np.isfinite(mat[i,j]):continue
  for q,t in ((i,j),(j,i)):choices[q].append(t)
 result=[]
 for i,options in enumerate(choices):
  if not options:result.append(None);continue
  t=min(options,key=lambda j:(-mat[i,j],j))
  result.append([t,float(mat[i,t]),bool(mat[i,t]>=cut)])
 return result
def main():
 import baseline_study as b
 import soundfile as sf,soxr
 d=b.d
 demo=d.CACHE/'demo11.json'
 data=json.loads(demo.read_text('utf8'))
 labels=json.loads((d.CACHE/'demo_expected.json').read_text('utf8'))
 folder=H/'收尾核验';folder.mkdir(exist_ok=True)
 with (folder/'原曲逐窗对照.csv').open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.writer(f)
  w.writerow(['曲目','原段秒','传统最高秒','传统分数','传统过阈值','RC11首位秒','RC11前三秒','首位连续两行线索','对照','文件SHA256'])
  for k,s in enumerate(data['songs']):
   path=next(p for p in [Path('local_audio/夏日入侵企画 - 人间萤火.flac'),Path('local_audio/りりあ。 - 失恋ソング沢山聴いて 泣いてばかりの私はもう。.flac')] if d.sha(p)==s['key'])
   _,frames=d.natural_audio(path,data=dict(v=[0]*(len(s['prior'])+2),ok=None,c=None))
   out=rank(s,frames)
   (U/(s['key']+'.classic.json')).write_text(json.dumps(out),encoding='utf8')
   with (U.parent/f'线索核对{k}.csv').open(encoding='utf-8-sig') as r:
    pos={(int(a['原段秒']),int(a['首位秒'])):a['连续两行时间匹配'] for a in csv.DictReader(r)}
   for row in labels[k]:
    q=row['q'];rc=row['rc11'];head=rc[0]*5 if rc else ''
    x=out[q]
    if x:t,v,ok=x
    else:t,v,ok=-1,'',False
    diff='均拒识' if not ok and not rc else '仅模型推荐' if not ok else '仅传统推荐' if not rc else '首位相同' if t==rc[0] else '首位不同'
    w.writerow([s['name'],q*5,t*5 if x else '',v,'是' if ok else '否',head,' / '.join(str(a*5) for a in rc),pos.get((q*5,head),''),diff,s['key']])
   print(s['name'],len(out),flush=True)
if __name__=='__main__':main()
