const $=k=>document.getElementById(k),audio=$('sound'),sessions=new Map(),personal=!samples.length
const titles=['原段','推荐甲','推荐乙'],labels=['更像甲','更像乙','两段都像','都不像','暂时听不清']
const time=t=>[Math.floor(t/60),Math.floor(t%60)].map(v=>String(v).padStart(2,'0')).join(':')
let clearMessage
function msg(t){
 clearTimeout(clearMessage);$('message').textContent=t
 if(t)clearMessage=setTimeout(()=>$('message').textContent='',6500)
}
const show=(k,yes)=>$(k).hidden=!yes
let isBlind=!personal&&location.hash==='#blind', song=null, index=-1,home=true,fileUrl='',loadId=0,choice=null
let model=null,anchor=-1,target=-1,current=0,markTime=-1,which=0,old=false,serial=0,frame=0,playing=null,session=null
/* IMPORT */
const total=()=>[...sessions.values()].reduce((n,s)=>n+s.items.filter(a=>a.answer>=0).length,0)
function footer(){
 $('memo').textContent=total()?'已答 '+total()+' 组盲听，关闭页面前请导出':isBlind?'推荐顺序随机，关闭前请导出答案':'模型寻找呼应，听感由你判断'
}
function setTheme(dark){
 document.documentElement.classList.toggle('night',dark)
 $('theme').querySelector('use').setAttribute('href',dark?'#sun':'#moon')
 $('theme').setAttribute('aria-label',dark?'切换浅色':'切换深色')
 try{localStorage.setItem('musescope.rc11.theme',dark?'night':'day')}catch{}
 wave()
}
$('theme').onclick=()=>setTheme(!document.documentElement.classList.contains('night'))
try{if(localStorage.getItem('musescope.rc11.theme')==='night')setTheme(true)}catch{}
function mode(blind){
 if(presenting)exitShow()
 stop();msg('')
 if(blind&&!home&&!personal&&!samples.find(t=>t.key===song.key)?.pairs.length){
  blind=false;msg('这首歌没有足够不同的两组推荐，已保留段落回听。')
 }
 isBlind=!!blind&&!personal
 $('modes').classList.toggle('alt',isBlind);document.body.classList.toggle('blindMode',isBlind)
 $('blind').setAttribute('aria-pressed',String(isBlind));$('explore').setAttribute('aria-pressed',String(!isBlind))
 $('eyebrow').textContent=isBlind?'BLIND LISTENING':'LISTEN FOR THE ECHO'
 $('question').innerHTML=isBlind?'匿名对照，<br>专注<span>旋律。</span>':'听见旋律，<br>读懂<span>编排。</span>'
 $('lead').textContent=isBlind?'先听原段，再比较随机排列的两段推荐。听不出区别也可以，按你的感受选择。':'看见整首歌的起伏，找到旋律的重现。分开听鼓点、人声和吉他，听清熟悉旋律背后的编排。'
 $('libHint').textContent=personal?'已在本机提取特征':isBlind?'共 20 组 · 每段 15 秒':'请选择下方曲目对应的原始 FLAC'
 if(live)$('libHint').textContent='支持新歌 · 35 秒至 15 分钟 · 最大 192 MiB'
 if(personal){$('file').accept='.flac,.mp3,.wav';$('dropHint').textContent='或拖入刚才分析的原文件';$('libTitle').textContent='自选曲试听'}
 $('tracks').replaceChildren()
 for(const [i,s] of [...bundle.songs.entries()].reverse()){
  const b=document.createElement('button'),item=samples.find(t=>t.key===s.key)
  b.className='track'
  b.innerHTML='<svg class="thumb'+(i===0?' cool':'')+'" viewBox="0 0 400 400"><use href="#cover"/></svg><span><b></b><small></small></span><em></em><svg><use href="#arrow"/></svg>'
  b.querySelector('b').textContent=s.name;b.querySelector('small').textContent=personal?'重新选择同一文件即可播放':s.artist
  b.querySelector('em').textContent=isBlind?item.pairs.length+' 组':time(s.duration)
  b.onclick=()=>{if(index===i){home=false;mode(isBlind)}else pick(i)}
  $('tracks').append(b)
 }
 show('modes',!personal);show('home',home);show('workspace',!home);show('desk',isBlind);show('stage',!isBlind)
 show('stageMode',!isBlind);show('example',!isBlind);show('counter',!isBlind)
 footer()
 if(home||isBlind){cancelProbe();cancelWhole()}
 if(home)return
 if(isBlind){startBlind();return}
 if(!atlas){discover();initStudio()}else fitMap();navState()
 position(current);wave();restoreNotes();scheduleProbe()
}
$('explore').onclick=()=>mode(false);$('blind').onclick=()=>mode(true)
$('modes').onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();mode(!isBlind);$(isBlind?'blind':'explore').focus()}}
$('brand').onclick=()=>{loadId++;home=true;mode(isBlind)}
function pick(i){choice=i;stop();$('file').click()}
$('pick').onclick=$('change').onclick=()=>pick(null)
$('file').onchange=e=>{openFile(e.target.files[0],choice);e.target.value=''}
async function openFile(f,expected=null){
 if(!f||task)return
 cancelProbe()
 cancelWhole();const id=++loadId;stop();msg('正在本机核对原文件…')
 try{
  if(f.size>192*1024*1024){msg('请选择不超过 192 MiB 的文件。');return}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('')
  if(id!==loadId)return
  let i=bundle.songs.findIndex(s=>s.key===hash)
  cacheHint=i<0?'':'已使用本页特征'
  if(i<0&&live){
   let added
   try{added=await readSong(hash,f)}catch(e){if(id===loadId)msg(e.message);return}
   if(id!==loadId)return
   const paired=makePairs(added)
   i=bundle.songs.push(added)-1;samples.push(paired)
  }
  if(live)expected=null
  if(i<0||expected!==null&&i!==expected){msg(personal?'文件不一致，请选择刚刚分析的同一份原文件。':'文件不匹配。这是离线演示页。导入新歌请双击项目目录的「打开 MuseScope」。');return}
  if(fileUrl)URL.revokeObjectURL(fileUrl)
  fileUrl=URL.createObjectURL(f);audio.src=fileUrl;audio.load()
  resetListening();sourceFile=f;index=i;song=bundle.songs[i];home=false;model=null;current=0;markTime=anchor=target=-1;old=false;which=0
  $('title').textContent=personal?f.name.replace(/\.[^.]*$/,'').slice(0,55):song.name
  $('artist').textContent=song.artist
  document.querySelector('.identity .thumb').classList.toggle('cool',!i)
  $('seek').max=song.duration;$('endtime').textContent='波形高度表示声音强弱'
  $('position').textContent='点击波形定位，再标记喜欢的一刻'
  const custom=personal||!!song.custom,m=i?77:92,c=i?7:27
  $('example').textContent=custom?'下一处有推荐的片段':'示范对照'
  $('example').onclick=()=>{if(!custom)return mark(m,-1,'示范选段')
   if(atlas.stationary)return msg('声音持续且均匀，未提取出可信的主题变化。')
   model??=infer11(bundle,song)
   const list=song.valid.filter(n=>model.result[n]?.length)
   if(!list.length){stop();msg('暂时没有足够相似的段落，仍可自由播放。');return}
   mark((list.find(n=>n*5>current+9)??list.find(n=>n*5>current)??list[0])*5+7)
  }
  $('counter').textContent=custom?'回到开头':'试听另一处'
  $('counter').onclick=()=>{if(!custom)return mark(c,-1,'示范选段');stop();manual=false;model=null;anchor=target=markTime=-1;position(0);wave();show("result",false);show("empty",false);show("opening",true);$("position").textContent="点击波形定位，再标记喜欢的一刻";describeSelection()}
  $('tip').textContent=custom?'点击波形，选中喜欢的瞬间。也可以试试「下一处有推荐的片段」。':'可以在播放时标记，也可以点「示范对照」直接听两段。'
  show('opening',true);show('empty',false);show('result',false)
  mode(isBlind)
 }catch{if(id===loadId)msg('无法核对文件。请使用新版 Edge 或 Chrome 打开本机页面。')}
}
for(const event of ['dragenter','dragover'])window.addEventListener(event,e=>{e.preventDefault();show('drop',true)})
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)show('drop',false)})
window.addEventListener('drop',e=>{e.preventDefault();show('drop',false);openFile(e.dataTransfer.files[0])})
function position(t){
 current=Math.min(song.duration,Math.max(0,t));transport();trackTime(current);$('time').textContent=time(current)+' / '+time(song.duration)
 $('seek').value=current;$('seek').setAttribute('aria-valuetext',time(current));$('pointer').style.left=100*current/song.duration+'%'
}
function wave(){
 if(!song||home||isBlind)return
 const c=$('wave'),d=window.devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight
 c.width=w*d;c.height=h*d
 const g=c.getContext('2d'),styles=getComputedStyle(document.documentElement),color=key=>styles.getPropertyValue('--'+key).trim()
 g.scale(d,d)
 for(const [t,k] of [[anchor,'tint'],[target,'warm']])if(t>=0){g.fillStyle=color(k);g.fillRect(t/song.duration*w,0,15/song.duration*w,h)}
 const n=Math.floor(w/3.6),bars=song.bars,a=color('blue'),b=color('rust'),base=color('bars')
 for(let i=0;i<n;i++){
  const t=i/n*song.duration,height=Math.max(3,Math.max(...bars.slice(Math.floor(i/n*bars.length),Math.ceil((i+1)/n*bars.length)))*(h-8)/100)
  g.fillStyle=anchor>=0&&t>=anchor&&t<anchor+15?a:target>=0&&t>=target&&t<target+15?b:base
  g.fillRect(i/n*w,(h-height)/2,2.25,height)
 }
}
let release
function stop(){
 haltPractice()
 stopParts();serial++;cancelAnimationFrame(frame);if(release){release();release=null}audio.pause();playing=null
 document.querySelectorAll('.playing').forEach(n=>n.classList.remove('playing'))
 $('play').setAttribute('aria-label','播放原曲');$('now').textContent='';transport()
}
async function play(list,source){
 const first=list[0],toggle=playing&&(playing.source===source||playing.id===first.id&&list.length===1)
 stop();if(toggle)return
 const ticket=serial;msg('')
 if(!isBlind){$('am').style.width=$('bm').style.width='0%'}
 for(const item of list){
  if(ticket!==serial)return
  const {start,len,id,card}=item,finish=start+len
  playing={id,source,label:item.label};transport()
  card.classList.add('playing');if(!isBlind){$('play').classList.add('playing');$('play').setAttribute('aria-label','暂停')}
  if(source==='short')$('short').classList.add('playing')
  try{
   audio.currentTime=start;await audio.play()
   if(ticket!==serial)return
   const began=performance.now()
   await new Promise((resolve,reject)=>{
    release=resolve
    function update(){
     if(ticket!==serial)return resolve()
     let t=audio.currentTime,off=Math.max(0,t-start)
     if(performance.now()-began>len*1000+6000)return reject(Error('timeout'))
     if(!audio.seeking){
      if(isBlind){
       card.querySelector('.meter i').style.width=Math.min(100,100*off/len)+'%'
       card.querySelector('small').textContent=Math.min(15,off).toFixed(1)+' / 15 秒'
       if(!trial().heard[id]&&off>=2&&performance.now()-began>=1900){trial().heard[id]=true;card.classList.add('heard');answerState()}
      }else{
       position(Math.min(t,finish));$('now').textContent=id==='track'?'原曲播放中':'正在听 '+id.toUpperCase()
       if(id!=='track')$(id+'m').style.width=Math.min(100,off/len*100)+'%'
      }
      if(t>=finish-.015||audio.ended){audio.pause();return resolve()}
     }
     frame=requestAnimationFrame(update)
    }
    update()
   })
   if(ticket!==serial)return
   release=null;card.classList.remove('playing')
  }catch{if(ticket===serial){stop();msg('播放中断，请检查原文件或换用支持该格式的浏览器。')}return}
 }
 if(ticket===serial)stop()
}
function pair(s,len=15){play([...s].map(k=>({start:k==='a'?anchor:target,len,id:k,card:$(k+'Play')})),s.length===2?(len===6?'short':'full'):s)}
$('play').onclick=()=>{if(playing||practicing||splitPlayer||aligned)return stop();if(current>=song.duration-.05)position(0);play([{start:current,len:song.duration-current,id:'track',card:$('play')}],'track')}
$('seek').oninput=e=>{stop();position(+e.target.value)}
$('mark').onclick=()=>mark(current,-1,'我的标记')
$('short').onclick=()=>pair('ab',6);$('full').onclick=()=>pair('ab')
$('aPlay').onclick=()=>pair('a');$('bPlay').onclick=()=>pair('b');$('stop').onclick=stop
function answers(){if(manual)return [manual.b/5];return (old?song.prior:model.result)[anchor/5]||[]}
function render(){
 const list=answers(),found=!!list.length&&!atlas.stationary
 show('opening',false);show('result',found);show('empty',!found)
 $('position').textContent=''
 target=found?5*list[which]:-1;wave();$('am').style.width=$('bm').style.width='0%'
 $('choices').replaceChildren()
 if(!found){describeSelection();return}
 const label=t=>time(t)+' – '+time(t+15)
 $('found').textContent=(manual?'编配转折':'片段呼应')+' · 相隔 '+time(Math.abs(target-anchor))
 $('aRange').textContent=label(anchor);$('bRange').textContent=label(target)
 $('bNote').textContent=manual?'进入后':'第 '+(which+1)+' 处推荐'
 list.forEach((q,i)=>{
  const b=document.createElement('button');b.textContent=(i+1)+' · '+time(5*q)
  b.className=i===which?'active':'';b.setAttribute('aria-pressed',String(i===which))
  b.onclick=()=>{stop();which=i;render();$('choices').children[i].focus({preventScroll:true})};$('choices').append(b)
 })
 $('compare').textContent=old?'回到 RC11 推荐':'对照 RC7 排序'
 $('compare').disabled=!!manual||!(song.prior[anchor/5]?.length&&model.result[anchor/5]?.length)
 for(const b of $('guide').querySelectorAll('button'))b.setAttribute('aria-pressed','false')
 $('feeling').textContent='';describeSelection()
}
let markSource='自动选段'
function mark(t,preset=-1,reason='自动选段'){
 markSource=reason
 manual=false
 stop();position(t);msg('');markTime=current;anchor=5*Math.min(song.prior.length-1,Math.max(0,Math.floor(current/5)-1))
 if(current>=anchor+15||!song.valid.includes(anchor/5)){
  show('opening',false);show('result',false);show('empty',true);target=-1;$('position').textContent='此处没有完整的 15 秒，请向前移动';wave();anchor=-1;describeSelection();return
 }
 model??=infer11(bundle,song);old=false;which=Math.max(0,model.result[anchor/5].indexOf(preset));render()
}
$('compare').onclick=()=>{stop();old=!old;which=0;render()}
for(const b of $('guide').querySelectorAll('button'))b.onclick=()=>{
 for(const p of $('guide').querySelectorAll('button'))p.setAttribute('aria-pressed',String(p===b))
 entry().feeling=b.textContent;$('feeling').textContent=b===b.parentNode.querySelector('button:last-of-type')?'已在赏析卡片中标为听感错例。':'已加入当前片段的赏析卡片。'
}
const trial=()=>session.items[session.idx],random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296
function startBlind(){
 if(!sessions.has(song.key)){
  const items=samples.find(s=>s.key===song.key).pairs.map(([q,a,b])=>{
   const flip=random()<.5;return {pos:flip?[q,b,a]:[q,a,b],flip,heard:[false,false,false],answer:-1}
  })
  for(let i=items.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[items[i],items[j]]=[items[j],items[i]]}
  sessions.set(song.key,{name:samples.find(s=>s.key===song.key).short,idx:0,items})
 }
 session=sessions.get(song.key);draw()
}
function draw(){
 stop();msg('');$('cards').replaceChildren()
 titles.forEach((name,i)=>{
  const b=document.createElement('button');b.className='clip'+(trial().heard[i]?' heard':'')
  b.innerHTML='<i class="morph"></i><span><b>'+name+'</b><small>15 秒</small></span><span class="meter"><i></i></span>'
  b.onclick=()=>play([{id:i,start:trial().pos[i],len:15,card:b}],'blind'+i)
  $('cards').append(b)
 })
 $('answers').replaceChildren()
 labels.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=name
  b.onclick=()=>{stop();trial().answer=i;answerState()}
  $('answers').append(b)
 })
 answerState()
}
function answerState(){
 const r=trial(),ready=r.heard.every(Boolean),n=session.items.length,filled=session.items.filter(t=>t.answer>=0).length
 $('done').style.width=100*filled/n+'%';$('status').textContent='第 '+(session.idx+1)+' 组 / 共 '+n+' 组'
 $('answered').textContent='本曲已答 '+filled+' 组'
 for(const [i,b] of [...$('answers').children].entries()){b.disabled=!ready;b.setAttribute('aria-pressed',String(r.answer===i))}
 $('help').textContent=!ready?'每段至少听 2 秒后可作答，已听 '+r.heard.filter(Boolean).length+' / 3 段。':r.answer<0?'三段都听过了，请选择你的判断。':'已记录，可以修改或继续。'
 $('prev').disabled=session.idx===0;$('next').disabled=r.answer<0;$('next').textContent=session.idx===n-1?'完成并导出':'下一组　→'
 $('export').disabled=!total();footer()
}
let exported=''
function csv(){
 const lines=['曲目,原段起点秒,甲起点秒,乙起点秒,选择,甲版本,乙版本,偏好版本']
 for(const s of sessions.values())for(const r of s.items)if(r.answer>=0){
  const codes=r.flip?['RC11','RC7']:['RC7','RC11']
  lines.push([csvField(s.name),...r.pos,labels[r.answer],...codes,codes[r.answer]||'未区分'].join(','))
 }
 return lines.join('\r\n')
}
function save(){
 stop();const a=document.createElement('a'),body=csv()
 a.href=URL.createObjectURL(new Blob(['\ufeff'+body],{type:'text/csv;charset=utf-8'}))
 a.download='MuseScope-试听记录.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 exported=body;msg('已请求导出 '+total()+' 条记录。文件含版本信息，建议全部答完再打开。')
}
$('prev').onclick=()=>{if(session.idx>0){session.idx--;draw()}}
$('next').onclick=()=>{if(trial().answer<0)return;if(session.idx===session.items.length-1)return save();session.idx++;draw()}
$('export').onclick=save
$('about').onclick=()=>{
 stop()
 $('details').innerHTML=isBlind?'<p>原段之后的甲、乙来自两个版本，顺序随机。听够每段 2 秒即可选择，也可以听完 15 秒再判断。</p><p>切换模式或曲目会保留已答内容。答案只保留在当前页面，关闭前请导出。文件会揭示版本对应关系。</p>':'<p>选择已准备好特征的原曲，点击波形或播放到喜欢的位置，再标记这一刻。选一处推荐，按「快听」对照两段。</p><p>每 5 秒取一个 15 秒片段。基于已提取的特征和 RC7 候选，三组自训网络在本机对比结构、音高走向和时间对齐。证据不足时可能不推荐。</p><p>蓝色为原段，橙色为推荐。波形高度代表声音强弱，听感由你判断，听感仅在当前页面保留，可以随卡片导出。结构为约 5 秒粒度的估计，主题编号表示对应片段，其他区间按声音变化划分。情绪轨迹以电平、起音密度与高频占比估算听觉张力，不判定具体情绪。</p>'
 $('details').innerHTML+='<p>按 Esc 停止。'+(personal?'换曲时重新运行「选曲试听」。':live?'直接导入或拖入获准使用的 MP3、WAV、FLAC。分析临时文件在本机处理结束后清理。换歌不用重启。':'离线演示页支持两份示范原文件。导入新歌请双击项目目录中的「打开 MuseScope」。')+'</p>'
 $('dialog').showModal()
}
$('close').onclick=()=>$('dialog').close()
document.addEventListener('keydown',e=>{if(e.key==='Escape')stop()})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
window.addEventListener('resize',wave)
window.addEventListener('beforeunload',e=>{if(total()&&csv()!==exported){e.preventDefault();e.returnValue=true}})
window.addEventListener('pagehide',e=>{stop();if(!e.persisted&&fileUrl)URL.revokeObjectURL(fileUrl)})
/* LISTEN */
mode(isBlind)
