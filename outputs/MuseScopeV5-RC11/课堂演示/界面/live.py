"""Local MuseScope entry. Serve only the UI and same-origin, single-song inference."""
import os,sys,time,threading,queue,json,subprocess,tempfile,webbrowser,urllib.request
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
ROOT=Path(__file__).resolve().parent
D=ROOT.parent
BASE=D.parent
PY=Path('runtime/run01/env/Scripts/python.exe')
TMP=Path('runtime/run5beta2/rc11/live')
PORT=8792 if '--test' in sys.argv else 8791
HOST='127.0.0.1:'+str(PORT)
URL='http://'+HOST
MAX=192*1024**2
last=time.monotonic()
busy=threading.Lock()

def worker(path,starts):
 def emit(**v):print('MS '+json.dumps(v,ensure_ascii=False,allow_nan=False,separators=(',',':')),flush=True)
 sys.path.insert(0,str(D))
 import local_song as ls
 try:
  ls.path_check(path)
  import soundfile as sf
  try:
   with sf.SoundFile(path) as f:
    if f.format not in ('WAV','WAVEX','FLAC','MP3','RF64') or not 8000<=f.samplerate<=192000 or f.channels>2:
     return emit(error='请选择单声道或立体声的 MP3、FLAC 或 WAV 文件。')
    if not 35<=len(f)/f.samplerate<=900:return emit(error='请选择时长 35 秒至 15 分钟的歌曲。')
  except (RuntimeError,OSError):
   return emit(error='音频无法解码，请检查文件是否完整，或改用 FLAC、MP3、WAV。')
  if starts:
   from listen_features import layers,digest,whole
   from lab.local_manifest import manifest,read
   if digest(path) in {x['id'] for x in read(manifest.with_name('主标注与筛选记录.jsonl')) if not x['train']}:
    return emit(error='项目保留曲目不参与分轨。')
   try:
    if starts==[-1]:return emit(whole=whole(path,emit))
    return emit(layers=layers(path,starts,emit))
   except Exception:return emit(error='声部分离未完成，原曲仍可回听。请检查本机分轨模型或显存。')
  ls.step=lambda n,s:emit(step=n,text=s)
  emit(step=1,text='载入本机模型，核对音频…')
  pack,_=ls.material(path)
  emit(step=4,text='整理候选片段…')
  emit(song=pack['songs'][0])
 except Exception as exc:
  safe=str(exc)
  if not safe.startswith(('这是项目保留','没有可比较','没有找到合适','音频时长','请使用单声道')):
   safe='本机模型未能完成分析，请确认显存可用后重试。'
  emit(error=safe)
  raise

def setup():
 extra=[Path('runtime/run5beta2/appreciation/vendor')]+[BASE.parent/('MuseScopeV5-RC'+n) for n in ('10','9','7','3')]
 extra+=[Path('runtime')/r/'vendor' for r in ('run0411','run04','run02')]
 extra+=[Path.home()/'Documents/Codex/2026-12-25/new-chat-2/work/venv/Lib/site-packages']
 return dict(os.environ,PYTHONPATH=os.pathsep.join(map(str,extra)),CUBLAS_WORKSPACE_CONFIG=':4096:8',PYTHONUTF8='1',HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1')

def frames(path,starts):
 proc=subprocess.Popen([str(PY),'-B','-u',str(Path(__file__).resolve()),'--worker',str(path),*map(str,starts)],
  cwd=BASE,env=setup(),stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
 q=queue.Queue()
 def collect():
  try:
   for line in proc.stdout:
    if line.startswith(b'MS '):q.put(line[3:])
  finally:q.put(None)
 reader=threading.Thread(target=collect,daemon=True);reader.start()
 try:
  deadline=time.monotonic()+900
  while time.monotonic()<deadline:
   try:line=q.get(timeout=1.2)
   except queue.Empty:yield b'{}\n';continue
   if line is None:break
   yield line
   if line.startswith((b'{"song":',b'{"layers":',b'{"whole":',b'{"error":')):return
  yield b'{"error":"Analysis interrupted"}\n'
 finally:
  if proc.poll() is None:
   proc.terminate()
  proc.wait(timeout=10);reader.join(timeout=3);proc.stdout.close()

def app():
 raw=(D/'MuseScope-回响.html').read_text(encoding='utf-8-sig')
 assert "connect-src 'none'" in raw and 'const live=false' in raw
 return raw.replace("connect-src 'none'","connect-src 'self'").replace('const live=false','const live=true').encode()

class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def setup(self):
  super().setup();self.connection.settimeout(60)
 def allowed(self):
  return self.headers.get('Host')==HOST and self.headers.get('Sec-Fetch-Site','none') in ('same-origin','none')
 def header(self,status,kind,n=None):
  self.send_response(status)
  self.send_header('Content-Type',kind)
  self.send_header('Cache-Control','no-store')
  self.send_header('X-Frame-Options','DENY')
  self.send_header('Cross-Origin-Resource-Policy','same-origin')
  self.send_header('X-Content-Type-Options','nosniff')
  self.send_header('Referrer-Policy','no-referrer')
  if n is not None:self.send_header('Content-Length',str(n))
  self.end_headers()
 def send(self,status,buf=b'',kind='text/plain; charset=utf-8'):
  self.header(status,kind,len(buf));self.wfile.write(buf)
 def do_GET(self):
  global last
  if self.headers.get('Host')!=HOST:return self.send(403)
  if self.path=='/':
   last=time.monotonic();return self.send(200,app(),'text/html; charset=utf-8')
  if self.path=='/ready' and self.allowed():
   last=time.monotonic();return self.send(200,b'MuseScope RC11 live')
  return self.send(404)
 def do_POST(self):
  global last
  if not self.allowed() or self.headers.get('Origin')!=URL or self.headers.get('X-MuseScope')!='local':
   return self.send(403)
  import re
  m=re.fullmatch(r'/(analyze|layers|whole)/(flac|wav|mp3)(?:/(\d{1,3})(?:/(\d{1,3}))?)?',self.path)
  if not m:return self.send(404)
  action,fmt,a,b=m.groups()
  starts=[int(t) for t in (a,b) if t is not None]
  if bool(starts)!=(action=='layers'):return self.send(400)
  try:n=int(self.headers.get('Content-Length','0'))
  except ValueError:return self.send(400)
  if action=='whole':starts=[-1]
  if not 0<n<=MAX or self.headers.get('Content-Type')!='application/octet-stream':return self.send(400)
  if not busy.acquire(timeout=5):
   # A pending POST can still be transmitting after cancelling a background request.
   while n:
    block=self.rfile.read(min(n,512*1024))
    if not block:return
    n-=len(block)
   return self.send(409)
  try:
   with tempfile.TemporaryDirectory(dir=TMP,prefix='song-') as td:
    path=Path(td)/('audio.'+fmt)
    with path.open('xb') as f:
     while n:
      block=self.rfile.read(min(n,1024*512))
      if not block:return
      f.write(block);n-=len(block)
    self.header(200,'application/x-ndjson; charset=utf-8')
    stream=frames(path,starts)
    try:
     for line in stream:
      self.wfile.write(line);self.wfile.flush()
    finally:stream.close()
  except (ConnectionError,TimeoutError):pass
  finally:
   last=time.monotonic();busy.release()

class LocalServer(ThreadingHTTPServer):
 allow_reuse_address=False
 def server_bind(self):
  import socket
  if hasattr(socket,'SO_EXCLUSIVEADDRUSE'):
   self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
  super().server_bind()

def main():
 TMP.mkdir(parents=True,exist_ok=True)
 try:server=LocalServer(('127.0.0.1',PORT),Handler)
 except OSError:
  with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(URL+'/ready',timeout=3) as res:
   if res.read(64)!=b'MuseScope RC11 live':raise RuntimeError('port conflict')
  if '--quiet' not in sys.argv:webbrowser.open(URL+'/')
  return
 with server:
  app()
  server.timeout=3
  if '--quiet' not in sys.argv:webbrowser.open(URL+'/')
  while busy.locked() or time.monotonic()-last<1800:server.handle_request()
if __name__=='__main__':
 if '--worker' in sys.argv:worker(Path(sys.argv[2]),[int(t) for t in sys.argv[3:]])
 else:
  try:main()
  except Exception:
   if '--quiet' not in sys.argv:
    import ctypes
    ctypes.windll.user32.MessageBoxW(0,'无法启动，请确认 8791 端口可用且项目文件完整。','MuseScope',16)
   raise
