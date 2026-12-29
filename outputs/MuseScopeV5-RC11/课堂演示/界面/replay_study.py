"""Replay existing product benchmark, no calibration or tuning."""
import csv,io,json,hashlib,subprocess
import baseline_study as b
from pathlib import Path
U=b.U
H=b.H
dest=H/'收尾核验'
def run():
 dest.mkdir(exist_ok=True)
 for f,h in b.d.read('receipt11.json').items():assert b.d.sha(H/f)==h,f
 study=json.loads((U/'study.json').read_text('utf8'))
 bundle=dict(models=b.encode_parameters(),policy=b.d.read('policy11.json')['policy'])
 net=b.d.C.backbone()
 allrows=[]
 for k in range(24,84):
  allrows.append(b.rows(k,net))
  if k%5==3:print(k+1,flush=True)
 code=(H/'browser11.js').read_text(encoding='utf8')+"""
 const [bundle,inputs]=JSON.parse(require('fs').readFileSync(0,'utf8'))
 console.log(JSON.stringify(inputs.map(s=>infer11(bundle,s).result.filter((_,i)=>i%4===0).map(r=>r.map(t=>t/4)))))"""
 preds=json.loads(subprocess.check_output(['node','-e',code],input=json.dumps([bundle,[x[0] for x in allrows]]).encode()))
 streams=[io.StringIO(),io.StringIO()]
 w,g=[csv.writer(x) for x in streams]
 w.writerow(['编号','合成参数','打乱种子','条件','查询槽','真值槽','传统融合前三','RC11前三','传统首位判定','RC11首位判定','RC11前三判定','MFCC前三','ChromaDTW前三','组特征SHA256'])
 g.writerow(['组号','条件','真值序列','传统首位命中/4','模型首位命中/4','传统误报/2','模型误报/2'])
 counts={label:[[],[],[]] for label in study}
 def fmt(r):return ' / '.join(str(x+1) for x in r) or '拒识'
 def verdict(t,r):return ('误报' if r else '正确拒识') if t<0 else '命中' if t in r else '漏报' if not r else '错配'
 for k,(s,targets,m) in enumerate(allrows,24):
  kind=['基础合成','加入伴奏','伴奏与时移'][k%3]
  sha=hashlib.sha256(json.dumps(s,sort_keys=True).encode()).hexdigest()
  assert targets.count(-1)==2 and all(t<0 or targets[t]==i for i,t in enumerate(targets))
  for i,t in enumerate(targets):
   results={}
   for j,label in enumerate(['MFCC','Chroma + DTW','传统融合','RC11']):
    if j==3:r=preds[k-24][i]
    else:
     v=m[j][i];r=sorted([z for z in range(6) if z!=i and v[z]>=study[label]['cut']],key=lambda z:-v[z])[:3]
    counts[label][k%3].append((t,r));results[label]=r
   a,z=results['传统融合'],results['RC11']
   w.writerow([f'G{k:02d}-Q{i+1}',810000+k,35791+k,kind,i+1,t+1 if t>=0 else '无目标',fmt(a),fmt(z),verdict(t,a[:1]),verdict(t,z[:1]),verdict(t,z),fmt(results['MFCC']),fmt(results['Chroma + DTW']),sha])
  a,z=[b.measure(counts[label][k%3][-6:]) for label in ['传统融合','RC11']]
  g.writerow([f'G{k:02d}',kind,' / '.join(str(t+1) if t>=0 else '无' for t in targets),a[0],z[0],a[2],z[2]])
 for label,parts in counts.items():
  metrics=b.measure(sum(parts,[]))
  print(label,metrics)
  assert metrics==study[label]['all'] and [b.measure(x) for x in parts]==study[label]['conditions'],label
 for f,buf in zip(['360条逐项测试.csv','60组汇总.csv'],streams):
  (dest/f).write_bytes(buf.getvalue().encode('utf-8-sig'))
 print('PASS all and conditions')
if __name__=='__main__':run()
