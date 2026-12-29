"""Inference must not branch on dataset, condition, role, or label."""
from fit11 import *
from judge10 import hit,top
def hop(d):
 # RC10 sparse() divides start indices by four: each 15 s clip + 5 s invalid gap spans 4 hops.
 # Full-track packets explicitly carry a valid 5 s start list. Work in physical time for both.
 return d.get('hop_blocks',1 if 'valid' in d else 4)
def evidence(d):
 z,sd=predict(d)
 x=d['x'];a=d['map']
 tables=defaultdict(dict)
 for k,(u,v) in enumerate(zip(d['i'],d['j'])):
  ang,pool=float(x[k,1]),float(x[k,3])
  raw,fused=map(float,z[k]);noise=float(sd[k].max())
  quality=float(x[k,15]);align=float(a[k,0]);gap=float(a[k,1]);shift=int(a[k,-1]);lag=int(a[k,-2])
  val=dict(v=v,raw=raw,fused=fused,uncertainty=noise,quality=quality,structure=ang,level=pool,
           align=align,margin=gap,shift=shift,lag=lag,score=.25*raw+.75*fused)
  tables[u][v]=val
  tables[v][u]=dict(val,v=u,shift=-shift,lag=-lag)
 for q,table in tables.items():
  for t,r in table.items():
   # Check continuity independently of whether adjacent windows were previously recommended.
   near=[tables[q+h][t+h] for h in (-2,-1,1,2) if abs(h)*hop(d)<=2 and q+h in tables and t+h in tables[q+h]]
   coherent=[v for v in near if abs(v['lag']-r['lag'])<=3 and v['shift']==r['shift']]
   r['neighbours']=len(near)
   r['context']=max((v['align'] for v in coherent),default=0.)
   r['recurrence']=max((v['structure'] for v in near),default=-1.)
   r['trust']=r['score']-.65*r['uncertainty']
   r['support']=max(r['fused'],r['raw'])+.5*r['uncertainty']
   # Strong neighboring support or uncertain pitch prohibits hard filtering.
   if r['quality']<.45 or r['context']>=.37 or r['recurrence']>=.32:r['support']=100.
 order={q:sorted(tab,key=lambda t:-tab[t]['trust']) for q,tab in tables.items()}
 for q,tab in tables.items():
  for t,r in tab.items():
   r['mutual']=order[q][0]==t and order[t][0]==q
   r['lead']=min(r['trust']-max((tables[u][j]['trust'] for j in order[u][:2] if j!=v),default=-50.) for u,v in [(q,t),(t,q)])
 return tables
def unpack(d):
 table=evidence(d)
 ten=list(J.proxy(d,C.read('rules.json')));J.finish(ten,C.read('cal.json')['cut'])
 for row in ten:
  q=row['q'];a=table[q]
  shortlist=[a[t] for t in row['rc7']]
  possible=[s for s in a.values() if s['v'] not in row['rc7'] and s['mutual'] and s['lead']>=.5 and s['quality']>=.45
            and s['align']>=.32 and s['margin']>=.06 and all(abs(s['v']-j)*hop(d)>=3 for j in row['rc7'])]
  guard(len(possible)<=1,'mutual best')
  row['e11']=shortlist;row['offer']=possible[0] if possible else None
  yield row
def rows_for(split):
 return [r for d in packets(split) for r in unpack(d)]
def decisions(rows,config):
 threshold=config['cut'];add=config['add'];adv=config['adv']
 def cut(a):return config.get('contextCut',threshold) if a['neighbours'] else threshold
 for row in rows:
  prior=row['e11']
  keep=[a for a in prior if a['support']>=cut(a)]
  def ranked(pool):
   if len(pool)<2:return [a['v'] for a in pool]
   # Soft tie-break in favor of the original first item. Protect coherent timing in continuous songs.
   def key(a):
    boost=adv if a is pool[0] else 0
    if a['neighbours']:boost+=2.5*a['context']+max(0,a['recurrence'])+(2*adv if a is pool[0] else 0)
    return -(a['score']+boost)
   if min(a['quality'] for a in pool)<.45:return [a['v'] for a in pool]
   return [a['v'] for a in sorted(pool,key=key)]
  row['aligned']=ranked(prior)
  row['reject']=ranked(keep)
  new=row['offer']
  if len(keep)<3 and new is not None and new['trust']>=add and new['support']>=cut(new):
   keep=keep+[new]
  row['rc11']=ranked(keep)
  guard(len(row['rc11'])<=3 and set(row['reject'])<=set(row['rc11']),'candidate safety')
def grouped(rows):
 p=J.metrics.panels(rows)
 p['stress']=[r for r in rows if r['condition']=='stress']
 return {k:v for k,v in p.items() if v}
def quick(rows,arm):
 pos=[r for r in rows if r['target']]
 neg=[r for r in rows if not r['target'] and r['condition']!='natural']
 before=[r for r in pos if hit(r['rc7'],r['target'])]
 return dict(top=sum(top(r[arm],r['target']) for r in pos),pos=len(pos),hit=sum(hit(r[arm],r['target']) for r in pos),
             retained=sum(hit(r[arm],r['target']) for r in before),prior=len(before),
             alarm=sum(bool(r[arm]) for r in neg),neg=len(neg),show=sum(bool(r[arm]) for r in rows))
if __name__=='__main__':
 rows=rows_for('train')
 for k,subset in grouped(rows).items():
  if k in ('same','changed','synthetic','real'):continue
  for config in [dict(cut=-1.,adv=.5,add=2.)]:
   decisions(subset,config)
   print(k,[quick(subset,a) for a in ['rc7','rc11']])
  for truth in [0,1]:
   v=[a['support'] for r in subset if r['target'] or k!='natural' for a in r['e11'] if (a['v'] in r['target'])==truth]
   if v:print('support',truth,np.round(np.quantile(v,[0,.01,.1,.5,.9,.95,1]),2))
