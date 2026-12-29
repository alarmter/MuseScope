"""Build one local HTML for a manually chosen track. No server, training or library scanning."""
from pathlib import Path
import sys,os,json,hashlib,time,argparse,webbrowser
BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE))

def ui_pick():
 from tkinter import Tk,filedialog
 root=Tk();root.withdraw()
 try:
  return filedialog.askopenfilename(parent=root,title='选择一首获准使用的音频 · 本机提取，不上传',filetypes=(('音频文件','*.flac *.mp3 *.wav'),))
 finally:root.destroy()
def step(n,s):
 print('['+str(n)+'/4] '+s,flush=True)
def single_page(payload):
 from 界面.studio import page
 return page(payload)
def path_check(path):
 if not path.is_file():raise ValueError('没有找到这份文件。请重新选择。')
 if path.suffix.lower() not in ('.flac','.wav','.mp3'):raise ValueError('请选择 FLAC、WAV 或 MP3。')
 if not 0<path.stat().st_size<=192*1024*1024:raise ValueError('请使用不超过 192 MiB 的完整音频文件。')
def material(path):
 from classroom_data import (verify,sha,manifest_rows,manifest,sf,C,natural_audio,E,enrich,
                             strength,values,read,encode_parameters,CACHE)
 verify()
 key=sha(path)
 blocked={row['id'] for row in manifest_rows(manifest.with_name('主标注与筛选记录.jsonl')) if not row['train']}
 if key in blocked:raise ValueError('这是项目保留或排除的曲目，已跳过。请选择另一份获准使用的文件。')
 with sf.SoundFile(path) as f:
  if not 35<=len(f)/f.samplerate<=900:raise ValueError('音频时长需在 35 秒至 15 分钟之间。')
  if f.channels>2:raise ValueError('请使用单声道或立体声文件。')
 step(2,'读取原曲，在本机提取每 5 秒的表示和音高特征…')
 # Deliberately use the uncached backbone, even for the known regression files.
 data,frames=natural_audio(path,C.backbone(),cache=None)
 if not data['ok'].any():raise ValueError('没有可比较的有效声音。')
 step(3,'比较段落，计算时间对齐，准备旧版候选…')
 prior,i,j,x=E.evidence(**data,verify=True)
 if not prior:raise ValueError('没有找到合适的完整 15 秒片段。')
 count=len(data['v'])-2
 d=E.pack([prior.get(q,[]) for q in range(count)],i,j,x,'local','chosen','chosen','local',[[] for _ in range(count)],valid=sorted(prior))
 enrich(d,frames)
 duration,bars,_=strength(path)
 if key!=sha(path):raise ValueError('原始文件在分析中变动。请重新选择。')
 feat=[[int(u),int(v),int(z[-2]),int(z[-1]),*[float(t) for t in row]] for u,v,z,row in zip(i,j,d['map'],values(d))]
 song=dict(key=key,name='本机原曲',artist='自选试听',duration=duration,bars=bars,valid=d['valid'],prior=d['prior'],feat=feat)
 from 界面.listen_features import profile
 song['profile']=profile(path)
 step(3,'在相同片段上计算传统融合对照…')
 try:
  from 界面.classic import rank
  song['classic']=rank(song,frames)
 except Exception as exc:
  print('Traditional comparison unavailable:',type(exc).__name__,file=sys.stderr)
  song['classic']=None
 from 界面.ear import scan
 try:song['theory']=scan(path)
 except Exception:song['theory']={}
 pack=dict(songs=[song],models=encode_parameters(),policy=read('policy11.json')['policy'])
 return pack,CACHE/'private_preview'
def build(path):
 start=time.monotonic()
 path=Path(path).resolve()
 step(1,'核对本机文件、保留曲目清单与模型版本…')
 path_check(path)
 payload,folder=material(path)
 step(4,'正在准备本地页面，页面不含歌曲音频或歌词…')
 page=single_page(payload).encode('utf-8')
 folder.mkdir(parents=True,exist_ok=True)
 dest=folder/('MuseScope-'+hashlib.sha256(page).hexdigest()[:18]+'.html')
 if dest.exists():
  if dest.read_bytes()!=page:raise ValueError('同名文件内容有变化，已保留原件。')
 else:
  with dest.open('xb') as f:f.write(page)
 print('完成，用时 %.1f 秒。打开页面后再次选择同一文件即可试听。'%(time.monotonic()-start))
 print('仅供本机使用，含派生特征。如需清理可删除下面的单个 HTML 文件。')
 print(dest)
 return dest
def main():
 ap=argparse.ArgumentParser()
 ap.add_argument('file',nargs='?',default='')
 ap.add_argument('--open',action='store_true')
 a=ap.parse_args()
 name=a.file or ui_pick()
 if not name:return 0
 try:
  page=build(name)
  if a.open and os.environ.get('MUSE_TEST_NO_OPEN')!='1':
   if hasattr(os,'startfile'):os.startfile(str(page))
   else:webbrowser.open(page.as_uri())
 except Exception as ex:
  print('本次未完成。',str(ex),file=sys.stderr)
  return 1
 return 0
if __name__=='__main__':sys.exit(main())
