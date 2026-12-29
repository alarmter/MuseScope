from pathlib import Path
import csv,hashlib
root=Path(__file__).resolve().parent
src=root/'outputs/MuseScopeV5-RC11/收尾核验/360条逐项测试.csv'
def read(f):
 with f.open(encoding='utf-8-sig') as stream:return list(csv.DictReader(stream))
rows=read(src)
index={r['编号']:r for r in rows}
sample=read(root/'MuseScope-RC11答辩测试记录.csv')
assert len(index)==len(rows)==360 and len({r['编号'].split('-')[0] for r in sample})==len(sample)==36
for r in sample:
 assert r['原表SHA256']==hashlib.sha256(src.read_bytes()).hexdigest()
 assert index[r['编号']].items()<=r.items()
for key,expected in [('传统融合前三',(154,160,27)),('RC11前三',(214,218,35))]:
 first=top=fp=0
 for r in rows:
  ids=r[key].split(' / ') if r[key]!='拒识' else []
  t=r['真值槽']
  if t=='无目标':fp+=bool(ids)
  else:first+=t in ids[:1];top+=t in ids
 print(key,first,top,fp)
 assert (first,top,fp)==expected
print('PASS 360 + 36')
