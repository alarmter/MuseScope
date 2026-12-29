"""Build a single offline player from the immutable RC11 assets."""
from pathlib import Path
import hashlib,json
HERE=Path(__file__).resolve().parent
D=HERE.parent
BASE=D.parent
def read(f):return f.read_text(encoding='utf-8-sig')
def checked(name):
 p=BASE/name
 if hashlib.sha256(p.read_bytes()).hexdigest()!=json.loads(read(BASE/'receipt11.json'))[name]:
  raise ValueError('RC11 asset mismatch: '+name)
 return read(p)
def page(payload,blind=None):
 def js(d):
  return json.dumps(d,ensure_ascii=True,allow_nan=False,separators=(',',':')).replace('<',r'\u003c')
 parts={'NOTICE':read(HERE/'LICENSE-Lucian.txt'),'CSS':read(HERE/'style.css')+read(HERE/'listening.css')+read(HERE/'explore.css')+read(HERE/'focus.css')+read(HERE/'showcase.css'),'COVER':read(HERE/'cover.svg'),
 'ENGINE':checked('browser11.js'),'INPUT':js(payload),'PAIRS':js(blind or []),'APP':read(HERE/'app.js').replace('/* IMPORT */',read(HERE/'import.js')).replace('/* LISTEN */',read(HERE/'listening.js')+'\n'+read(HERE/'card.js')+'\n'+(read(HERE/'explore.js')+'\n'+read(HERE/'phrasing.js')+'\n'+read(HERE/'focus.js')+'\n'+read(HERE/'showcase.js')).replace('/* STUDY */',read(HERE/'study.json')))}
 text=read(HERE/'layout.html').replace('<!-- DEEP -->',read(HERE/'explore.html'))
 for key,v in parts.items():
  tag='@@'+key+'@@'
  if text.count(tag)!=1:raise ValueError(tag)
  text=text.replace(tag,v)
 assert '@@' not in text
 return text
def build():
 payload=json.JSONDecoder().raw_decode(checked('课堂演示/MuseScope-课堂版.html').split('const bundle=',1)[1])[0]
 blind=json.JSONDecoder().raw_decode(checked('匿名对照试听.html').split('const data=',1)[1])[0]
 assert {s['key'] for s in payload['songs']}=={s['key'] for s in blind}
 assert len(payload['models'])==3 and sum(len(t['pairs']) for t in blind)==20
 for song in payload['songs']:
  data=Path('runtime/run5beta2/appreciation')/(song['key']+'.json')
  classic=HERE/(song['key']+'.classic.json')
  if classic.exists():song['classic']=json.loads(read(classic))
  if data.exists():song['profile']=json.loads(read(data))
  music=data.with_suffix('.harmony.json')
  if music.exists():song['theory']=json.loads(read(music))
 out=D/'MuseScope-回响.html'
 buf=page(payload,blind).encode()
 tmp=out.with_suffix('.building')
 tmp.write_bytes(buf);tmp.replace(out)
 print(out.name,len(buf),hashlib.sha256(buf).hexdigest())
if __name__=='__main__':build()
