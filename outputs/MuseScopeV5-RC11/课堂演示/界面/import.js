const live=false
let task=null
if(!live&&!personal)$('demoOnly').hidden=false
if(live){
 $('file').accept='.flac,.mp3,.wav,audio/flac,audio/mpeg,audio/wav'
 $('dropHint').textContent='或拖入 MP3、FLAC、WAV'
 $('pick').lastChild.textContent='导入歌曲'
 $('libTitle').textContent='本地曲目 · 需选择原文件'
 $('localNote').lastChild.textContent='仅在本机分析，音频不会传到外网'
 setInterval(()=>fetch('/ready').catch(()=>{}),90000)
}
function makePairs(s){
 const results=infer11(bundle,s).result,pairs=[]
 for(const gap of [3,2])for(const q of s.valid){
  const a=s.prior[q]?.[0],b=results[q]?.[0]
  if(a==null||b==null||Math.abs(a-b)<gap||pairs.some(t=>Math.abs(t[0]-q*5)<15))continue
  pairs.push([q*5,a*5,b*5])
 }
 return {key:s.key,short:s.name,pairs}
}
function cancelImport(){
 if(!task)return
 task.abort();loadId++;$('pending').close();task=null;msg('已取消，原有试听记录已保留。')
}
$('cancel').onclick=cancelImport
$('pending').oncancel=e=>{e.preventDefault();cancelImport()}
async function analyze(f,key,starts=null,background=null){
 if(!background)cancelProbe()
 const full=starts==='whole',state={received:0}
 const suffix=f.name.split('.').pop().toLowerCase()
 if(!['flac','wav','mp3'].includes(suffix))throw Error('请使用 MP3、FLAC 或 WAV。')
 const token=background||new AbortController()
 if(!background){
 task=token
 $('processing').textContent=full?'正在拆听全曲':starts?'正在分离声部':'正在分析这首歌'
 $('filename').textContent=f.name
 $('phase').textContent='正在读取文件…'
 $('phaseBar').value=0
 $('pending').showModal()
 msg('')
 }
 try{
  let res
  for(let attempt=0;attempt<8;attempt++){
   res=await fetch(full?'/whole/'+suffix:starts?'/layers/'+suffix+'/'+starts.join('/'):'/analyze/'+suffix,{method:'POST',body:f,signal:token.signal,headers:{'Content-Type':'application/octet-stream','X-MuseScope':'local'}})
   if(res.status!==409)break
   if(full)workUpdate(token,'等待本机空闲…');else if(!background)$('phase').textContent='等待上一首结束…'
   await new Promise(resolve=>setTimeout(resolve,800))
  }
  if(res.status===409)throw Error('另一个页面正在分析歌曲，请等它完成后再试。')
  if(!res.ok)throw Error('无法读取音频，请检查文件或重新打开 MuseScope。')
  const reader=res.body.getReader(),decoder=new TextDecoder()
  let buf='',item
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   buf+=decoder.decode(value,{stream:true})
   const lines=buf.split('\n');buf=lines.pop()
   for(const line of lines){
    if(!line.trim())continue
    const evt=JSON.parse(line)
    if(evt.error)throw Error(evt.error==='Analysis interrupted'?'本机分析中断，请检查可用内存和模型环境。':evt.error)
    if(evt.step&&full)workUpdate(token,evt.text,evt.step);else if(evt.step&&!background){$('phase').textContent=evt.text;$('phaseBar').value=evt.step}
    if(token.signal.aborted)throw new DOMException('Cancelled','AbortError')
    if(evt.chunk&&full)acceptPCM(state,evt.chunk)
    if(evt.whole&&full)item=evt.whole
    if(evt.song)item=evt.song
    if(evt.layers)item=evt.layers
   }
  }
  if(full){if(!item||item.size!==state.received||item.rate!==16000||Math.abs(item.size/16000-song.duration)>.15)throw Error('全曲分轨不完整。');return state}
  if(starts){if(!item||item.length!==starts.length)throw Error('声部结果不完整。');return item}
  if(!item||item.key!==key)throw Error('未取得完整结果，请重新选择这首歌。')
  item.name=f.name.replace(/\.[^.]+$/,'').slice(0,90)
  item.custom=true;item.artist='本机分析 · '+suffix.toUpperCase()
  return item
 }catch(e){
  if(e.name==='AbortError')throw e
  if(e instanceof TypeError)throw Error('本机服务已断开，请从项目目录双击「打开 MuseScope」重新进入。')
  throw e
 }finally{
  if(task===token){task=null;$('pending').close()}
 }
}
function csvField(v){
 let s=String(v)
 if(/^\s*[=+@-]/.test(s))s="'"+s
 return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}
