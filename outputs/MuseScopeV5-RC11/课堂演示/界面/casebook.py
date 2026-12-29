"""Recount predictions, verify the freeze and emit a self-contained local casebook."""
from pathlib import Path
import csv,hashlib,json,collections
U=Path(__file__).resolve().parent
H=U.parents[1];folder=H/'收尾核验'
def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()
def read(f):return json.loads(f.read_text('utf-8-sig'))
def rows(name):
 with (folder/name).open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
def run():
 for index in ['receipt11.json','trained11.json']:
  for name,h in read(H/index).items():assert sha(H/name)==h,name
 hist=read(H/'training11.json')
 for name,key in [('fit11.py','code'),('source11.json','sources'),('train_data.json','data')]:
  assert sha(H/name)==hist[key]
 a=rows('360条逐项测试.csv')
 groups=rows('60组汇总.csv')
 assert len(groups)==60 and len(a)==360 and len(set(r['组特征SHA256'] for r in a))==60
 study=read(U/'study.json')
 def parse(s):return [] if s=='拒识' else list(map(int,s.split(' / ')))
 def verdict(t,r):return ('误报' if r else '正确拒识') if not t else '命中' if t in r else '错配' if r else '漏报'
 def measure(records,key):
  total=[0]*5
  for row in records:
   t=0 if row['真值槽']=='无目标' else int(row['真值槽'])
   p=parse(row[key])
   assert len(p)<=3 and len(set(p))==len(p) and all(1<=x<=6 and x!=int(row['查询槽']) for x in p)
   if key in ('传统融合前三','RC11前三'):
    label='传统' if key.startswith('传统') else 'RC11'
    assert row[label+'首位判定']==verdict(t,p[:1])
    if label=='RC11':assert row['RC11前三判定']==verdict(t,p)
   for j,v in enumerate([p[:1]==[t],t in p,not t and bool(p),bool(t),not t]):total[j]+=int(v)
  return total
 for i,g in enumerate(groups,24):
  block=a[(i-24)*6:(i-23)*6]
  assert g['组号']==f'G{i}' and len({r['组特征SHA256'] for r in block})==1
  for j,r in enumerate(block,1):
   assert r['编号']==f'G{i}-Q{j}' and int(r['合成参数'])==810000+i and int(r['打乱种子'])==35791+i
   assert int(r['查询槽'])==j and g['条件']==r['条件']
   if r['真值槽']!='无目标':assert block[int(r['真值槽'])-1]['真值槽']==str(j)
  for label,k in [('传统','传统融合前三'),('模型','RC11前三')]:
   t,_,f,p,n=measure(block,k)
   assert (p,n)==(4,2) and t==int(g[label+'首位命中/4']) and f==int(g[label+'误报/2'])
 for label,key in [('MFCC','MFCC前三'),('Chroma + DTW','ChromaDTW前三'),('传统融合','传统融合前三'),('RC11','RC11前三')]:
  assert measure(a,key)==study[label]['all']
  for j in range(3):assert measure([r for r in a if int(r['合成参数'])%3==j],key)==study[label]['conditions'][j]
 real=rows('原曲逐窗对照.csv')
 assert len(real)==109
 for r in real:
  data=read(U/(r['文件SHA256']+'.classic.json'))[int(r['原段秒'])//5]
  assert int(r['传统最高秒'])==5*data[0] and float(r['传统分数'])==data[1] and data[2]==(r['传统过阈值']=='是')
 print('paired top1',collections.Counter((r['传统首位判定']=='命中',r['RC11首位判定']=='命中') for r in a if r['真值槽']!='无目标'))
 print('PASS freeze, training, 60 groups, 360 queries and 109 windows')
 html="""<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>回响 · 逐项核验</title><style>
*{box-sizing:border-box}body{background:#f7f5ef;color:#191d2d;font:16px/1.6 system-ui;margin:4vw auto;padding:0 4vw;max-width:1330px}header,b{color:#364bb8}h1{margin:10px 0}p{color:#505563}#stats{display:flex;gap:14px;flex-wrap:wrap}article{border:1px solid #dcdad3;flex:1;min-width:215px;padding:16px;background:#fffefa;border-radius:16px}strong{display:block;font-size:24px}input,select{padding:9px;border-radius:10px;background:white;border:1px solid #bbb;font:inherit;max-width:100%}section{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:20px 0}div.scroll{overflow:auto;max-height:56vh;border-radius:12px;background:white}table{border-collapse:collapse;width:100%;white-space:nowrap;text-align:left}td,th{padding:9px 14px;border-bottom:1px solid #eee}thead{position:sticky;top:0;background:#e8ebfd}tr:hover{background:#f4f5ff}.err{color:#ae421b;font-weight:bold}small{display:block}
</style><header>M U S E S C O P E　 /　 RC11</header><h1>段落检索 · 逐项核验</h1>
<p>60 组合成片段，每组 6 个查询。槽号从 1 开始，每组独立编号。每条有目标查询只有一个指定对应槽。无目标时，展示任意候选都记为误报。结果仅限受控实验。</p>
<section><input aria-label="按编号搜索" placeholder="输入组号或编号" id="search"><select id="kind" aria-label="测试条件"><option value="">全部条件</option><option>基础合成</option><option>加入伴奏</option><option>伴奏与时移</option></select><select id="type" aria-label="测试结果"><option value="">所有首位结果</option><option>命中</option><option>错配</option><option>漏报</option><option>误报</option><option>正确拒识</option><option>仅传统首位命中</option><option>仅模型首位命中</option></select><b id="count"></b></section>
<div id="stats"></div><p>下列计数随筛选改变。首位和前三以有目标数为分母，误报以无目标数为分母。只看错例时不能估计总体性能。</p>
<div class="scroll"><table><thead id="head"></thead><tbody id="data"></tbody></table></div>
<p>横向滚动可查看各方法的排序、合成参数、打乱种子和特征摘要。前三按推荐顺序排列，漏报代表无推荐，错配代表有推荐但未对上目标。切勿将 360 条查询当作 360 首独立歌曲。</p>
<script>const raw=DATASET
const el=id=>document.getElementById(id)
const fields='编号 条件 查询槽 真值槽 传统融合前三 RC11前三 传统首位判定 RC11首位判定 RC11前三判定 MFCC前三 ChromaDTW前三 合成参数 打乱种子 组特征SHA256'.split(' ')
el('head').innerHTML='<tr>'+fields.map(k=>'<th>'+k+'</th>').join('')+'</tr>'
function render(){
 const choice=el('type').value
 const rows=raw.filter(r=>r.编号.includes(el('search').value.trim().toUpperCase())&&(!el('kind').value||el('kind').value===r.条件)&&(!choice||(choice.startsWith('仅')?(choice.includes('模型')?r.RC11首位判定==='命中'&&r.传统首位判定!=='命中':r.RC11首位判定!=='命中'&&r.传统首位判定==='命中'):r.RC11首位判定===choice)))
 el('count').textContent=rows.length+' 条查询'
 el('stats').replaceChildren()
 for(const key of ['传统融合','RC11']){
 const div=document.createElement('article'),pp=rows.filter(r=>r.真值槽!=='无目标'),nn=rows.length-pp.length
 const a=pp.filter(r=>r[key+'前三'].split(' / ')[0]===r.真值槽).length,b=pp.filter(r=>r[key+'前三'].split(' / ').includes(r.真值槽)).length,f=rows.filter(r=>r.真值槽==='无目标'&&r[key+'前三']!=='拒识').length
 const ratio=(x,y)=>y?x+'/'+y:'—'
 div.innerHTML='<b>'+key+'</b><strong>首位 '+ratio(a,pp.length)+'</strong>前三 '+ratio(b,pp.length)+'　误报 '+ratio(f,nn)
 el('stats').append(div)}
 el('data').replaceChildren()
 for(const r of rows){const tr=document.createElement('tr');for(const k of fields){const cell=document.createElement('td');cell.textContent=r[k];if(['误报','错配','漏报'].includes(r[k]))cell.className='err';tr.append(cell)}el('data').append(tr)}
}
for(const k of ['kind','type','search'])el(k).oninput=render
render()</script></html>"""
 (folder/'逐项核验.html').write_text(html.replace('DATASET',json.dumps(a,ensure_ascii=False).replace('<',r'\u003c')),encoding='utf8')
 paths=[*folder.glob('*.csv'),folder/'逐项核验.html',H/'receipt11.json',U/'study.json',U/'baseline_study.py',U/'classic.py',U/'replay_study.py',U/'casebook.py',*U.glob('*.classic.json')]
 (folder/'清单.json').write_text(json.dumps({p.relative_to(H).as_posix():sha(p) for p in paths},ensure_ascii=False,indent=2),encoding='utf8')
if __name__=='__main__':run()
