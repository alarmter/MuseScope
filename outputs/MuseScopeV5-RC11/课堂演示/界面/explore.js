// Session-local PCM. IndexedDB contains only versioned numeric features.
const study=/* STUDY */
const speed=()=>Number($('tempo').value)
const mixNames=['人声','鼓组','贝斯','吉他','其他']
let stems=null,partsUrl='',practiceAudio=null,practiceId=0,practicing=false,looped=false,lo=0,hi=0,solo=-1,mixed=false
let gains=[],muted=[],aligned=null,practiceFrame=0,cacheHint='',stars=[]
function featureDB(action){
 if(!live)return Promise.resolve()
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('musescope-listening-1',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('features')
  open.onerror=()=>reject(open.error)
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('features','readwrite')
   tx.oncomplete=()=>{db.close();resolve(req?.result)}
   tx.onabort=()=>{db.close();reject(tx.error)}
   let req
   try{req=action(tx.objectStore('features'))}catch(e){tx.abort()}
  }
 })
}
async function readSong(hash,f){
 const key='rc11-profile-4/'+hash
 let s
 try{s=(await featureDB(db=>db.get(key)))?.data}catch{}
 if(s?.key===hash&&s.profile?.length&&s.feat?.length&&s.prior?.length){
  cacheHint='已复用本机特征'
  return {...s,name:f.name.replace(/\.[^.]+$/,'').slice(0,90),custom:true,artist:'本机分析 · '+f.name.split('.').pop().toUpperCase()}
 }
 s=await analyze(f,hash)
 try{
  await featureDB(db=>{
   const q=db.getAllKeys()
   q.onsuccess=()=>{
    const keys=q.result.filter(k=>k!==key)
    const times=[]
    keys.forEach(k=>{
     const r=db.get(k)
     r.onsuccess=()=>{
      times.push([r.result.at,k])
      if(times.length===keys.length)for(const [,oldKey] of times.sort((a,b)=>b[0]-a[0]).slice(5))db.delete(oldKey)
     }
    })
    db.put({at:Date.now(),data:{...s,name:'',artist:''}},key)
   }
  })
  cacheHint='本机特征已缓存'
 }catch{cacheHint='浏览器未保存缓存，本页可正常使用'}
 return s
}
$('flush').onclick=async()=>{
 try{await featureDB(db=>db.clear());$('cacheText').textContent='已清除持久缓存，当前页面仍可回听。'}
 catch{$('cacheText').textContent='当前浏览器未允许操作缓存。'}
}
function results(){
 const value=+$('condition').value
 $('studyRows').replaceChildren()
 const pick=s=>value<0?s.all:s.conditions[value]
 for(const [label,s] of Object.entries(study)){
  const tr=document.createElement('tr'),[a,b,c,p,n]=pick(s)
  for(const v of [label,a+'/'+p,b+'/'+p,c+'/'+n]){
   const td=document.createElement('td');td.textContent=v;tr.append(td)
  }
  $('studyRows').append(tr)
 }
 const [a,,c]=pick(study.RC11),[x,,y]=pick(study['传统融合'])
 const diff=v=>v===0?'相同':(v>0?'增加':'减少')+Math.abs(v)+' 次'
 $('tradeoff').textContent='与传统融合相比，RC11 首位命中'+diff(a-x)+'，无目标误报'+diff(c-y)+'。'
}
$('condition').onchange=results
results()
function acceptPCM(state,c){
 if(!Number.isInteger(c.size)||c.size>14400001||c.size<1||c.offset!==state.received||c.n<1||c.offset+c.n>c.size)throw Error('分轨时间轴不完整。')
 if(!state.data){state.data=mixNames.map(()=>new Int16Array(c.size));state.levels=mixNames.map(()=>[])}
 const bytes=Uint8Array.from(atob(c.pcm),ch=>ch.charCodeAt(0)),samples=new Int16Array(bytes.buffer)
 if(samples.length!==c.n*5||state.data[0].length!==c.size)throw Error('分轨数据不完整。')
 state.data.forEach((v,i)=>{v.set(samples.subarray(c.n*i,c.n*(i+1)),c.offset);state.levels[i].push(...c.levels[i])})
 state.received+=c.n
}
function clearMixFile(){
 if(partsUrl)URL.revokeObjectURL(partsUrl)
 partsUrl=''
}
function releaseSong(){
 cancelWhole();cancelProbe();resetFocus()
 haltPractice();clearMixFile();stems=null;mixed=false;solo=-1;looped=false
 $('events').replaceChildren();$('channels').replaceChildren();$('mixRead').textContent='';$('tempo').value='1'
 $('motifs').replaceChildren();$('insights').replaceChildren();$('axes').replaceChildren()
}
function haltPractice(){
 dropDeck()
 practiceId++;cancelAnimationFrame(practiceFrame)
 if(practiceAudio){practiceAudio.pause();practiceAudio.onended=null;practiceAudio.removeAttribute('src');practiceAudio.load();practiceAudio=null}
 aligned=null;practicing=false;transport()
 $('listenNow').textContent='播放';$('syncTime').textContent=''
 for(const el of [$('syncA'),$('syncB')])el.setAttribute('aria-pressed','false')
}
function mixFile(){
 if(partsUrl)return partsUrl
 const n=stems.received,buf=new ArrayBuffer(44+2*n),v=new DataView(buf)
 function text(i,t){for(const c of t)v.setUint8(i++,c.charCodeAt(0))}
 text(0,'RIFF');v.setUint32(4,36+2*n,true);text(8,'WAVEfmt ')
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true)
 v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,2*n,true)
 const channels=stems.data,g=gains.map((x,i)=>muted[i]||solo>=0&&solo!==i?0:x/100)
 const dst=new Int16Array(buf,44)
 for(let i=0;i<n;i++){
  const s=channels[0][i]*g[0]+channels[1][i]*g[1]+channels[2][i]*g[2]+channels[3][i]*g[3]+channels[4][i]*g[4]
  dst[i]=Math.min(32767,Math.max(-32768,Math.round(s*1.8)))
 }
 partsUrl=URL.createObjectURL(new Blob([buf],{type:'audio/wav'}));return partsUrl
}
function practiceTime(t){
 $('scrub').value=t;$('clockNow').textContent=time(t)+' / '+time(song.duration)
 $('deep').style.setProperty('--tick',100*t/song.duration+'%')
 $('consoleBox').style.setProperty('--tick',100*t/song.duration+'%')
}
function practice(start=current,ab=null){
 stop();const id=practiceId
 const a=practiceAudio=new Audio()
 aligned=ab;practicing=true
 const end=ab?ab.start+ab.length:looped?hi:song.duration
 const begin=ab?ab.start:looped?lo:0
 if(start>=end-.02||start<begin)start=begin
 a.src=ab||!mixed?fileUrl:mixFile()
 a.preservesPitch=true;a.playbackRate=speed();a.volume=ab?.volume??1
 a.currentTime=start
 position(start);$('listenNow').textContent='暂停'
 if(ab)$(ab.name).setAttribute('aria-pressed','true')
 const fail=()=>{if(id===practiceId){haltPractice();msg('播放未完成。请重新选择片段。')}}
 const tick=()=>{
  if(practiceId!==id)return
  if(!a.seeking){
   position(a.currentTime)
   if(ab)$('syncTime').textContent=(ab.name==='syncA'?'A':'B')+'　'+time(a.currentTime)+'　·　对应位置 +'+Math.max(0,a.currentTime-begin).toFixed(1)+' 秒'
   if(a.ended||a.currentTime>=end-.012){
    if(ab?$('cyclePair').checked:looped){a.currentTime=begin;if(a.paused)a.play().catch(fail)}
    else{haltPractice();return}
   }
  }
  practiceFrame=requestAnimationFrame(tick)
 }
 a.play().then(tick).catch(fail)
}
function syncPlan(){
 const r=manual?null:model?.table[anchor/5]?.get(target/5)
 const valid=r&&r.align>=.35&&r.quality>=.45&&Math.abs(r.lag)<=50
 const dt=valid?r.lag/10:0
 const A=anchor+Math.max(0,dt),B=target+Math.max(0,-dt)
 const db=[clipStats(anchor).db,clipStats(target).db]
 return {valid,dt,A,B,length:15-Math.abs(dt),db}
}
$('syncA').onclick=()=>switchSide(0);$('syncB').onclick=()=>switchSide(1)
$('levelMatch').onchange=()=>{if(aligned)switchSide(aligned.name==='syncB'?1:0)}
$('syncStop').onclick=stop
$('tempo').onchange=()=>{$('pairRate').value=$('tempo').value;if(practiceAudio)practiceAudio.playbackRate=speed();if(deck)for(const x of deck.players)x.el.playbackRate=speed()}
$('listenNow').onclick=()=>hasAudio()?stop():practice()
$('scrub').oninput=e=>{const t=+e.target.value;stop();position(t)}
function rangeNotice(){
 $('interval').textContent='已选 '+time(lo)+' – '+time(hi)+'　·　'+(hi-lo).toFixed(1)+' 秒'+(looped?'　·　循环已开启':'')
 $('repeat').setAttribute('aria-pressed',String(looped))
 $('useA').disabled=anchor<0
}
$('repeat').onclick=()=>{looped=!looped;rangeNotice();if(looped||practicing)practice(looped?lo:current)}
$('setIn').onclick=()=>{stop();lo=Math.min(current,song.duration-1);if(hi-lo<1)hi=Math.min(song.duration,lo+15);rangeNotice()}
$('setOut').onclick=()=>{if(current-lo<1)return msg('终点需比起点至少晚 1 秒。');stop();hi=current;rangeNotice()}
$('useA').onclick=()=>{if(anchor>=0){stop();lo=anchor;hi=Math.min(lo+15,song.duration);position(lo);rangeNotice()}}
function saveStars(){
 try{localStorage.setItem('ms:clips:'+song.key,JSON.stringify(stars))}
 catch{msg('存储空间不足，收藏暂时只保留在本页。')}
 renderStars()
}
function renderStars(){
 $('favorites').replaceChildren()
 stars.forEach(([a,b],i)=>{
  const div=document.createElement('div');div.className='bookmark'
  button('▶　'+time(a)+' – '+time(b),()=>{lo=a;hi=b;looped=true;rangeNotice();practice(a)},div)
  button('取消收藏',()=>{stars.splice(i,1);saveStars()},div)
  $('favorites').append(div)
 })
}
$('star').onclick=()=>{
 if(stars.some(([a,b])=>Math.abs(a-lo)<.05&&Math.abs(b-hi)<.05))return msg('这一段已收藏。')
 stars.push([lo,hi]);saveStars()
}
function sourceButtons(){
 $('busHint').textContent=!stems?'':mixed?'拆听使用分轨混音':'拆听使用原曲 · 独听、静音和推子暂不生效'
 $('bus').hidden=$('resetBus').hidden=!stems
 $('original').setAttribute('aria-pressed',String(!mixed))
 $('bus').setAttribute('aria-pressed',String(mixed))
}
function resumeStrip(){
 if(looped&&(current<lo||current>=hi)){looped=false;rangeNotice()}
 practice(current)
}
function updateBus(rebuild=true,resume=true){
 if(rebuild)clearMixFile()
 mixed=true;sourceButtons()
 document.querySelectorAll('.channel').forEach((row,i)=>{
  const [s,m]=row.querySelectorAll('button.channelAction')
  s.setAttribute('aria-pressed',String(i===solo));m.setAttribute('aria-pressed',String(muted[i]))
  row.querySelector('input').value=gains[i];row.querySelector('output').textContent=gains[i]+'%'
 })
 if(resume&&hasAudio())resumeStrip()
}
$('original').onclick=()=>{mixed=false;sourceButtons();if(hasAudio())resumeStrip()}
$('bus').onclick=()=>updateBus(false)
$('resetBus').onclick=()=>{solo=-1;muted=mixNames.map(()=>false);gains=mixNames.map(()=>100);updateBus()}
function strip(parent,series,label,onseek){
 const b=button('',e=>{
  const rect=b.getBoundingClientRect()
  onseek(e.detail?Math.max(0,Math.min(song.duration-.1,(e.clientX-rect.left)/rect.width*song.duration)):current)
 },parent)
 b.className='strip';b.setAttribute('aria-label',label+'，点击定位播放')
 const pts=series.map((x,i)=>((i+.5)*1000/series.length).toFixed(2)+','+(37-34*clamp01(x)).toFixed(1)).join(' ')
 b.innerHTML='<svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true"><polyline vector-effect="non-scaling-stroke" points="0,40 '+pts+' 1000,40"/></svg>'
}
function channelMap(){
 $('channels').replaceChildren()
 const roof=Math.max(-55,...stems.levels.flat())
 stems.levels.forEach((v,i)=>{
  const row=document.createElement('div');row.className='channel'
  const name=document.createElement('strong');name.textContent=mixNames[i];row.append(name)
  strip(row,v.map(x=>(x-roof+40)/40),name.textContent,t=>{looped=false;rangeNotice();practice(t)})
  const action=(txt,fn)=>{
   const b=button(txt,()=>{fn();updateBus()},row)
   b.className='channelAction';b.setAttribute('aria-label',name.textContent+txt)
  }
  action('独听',()=>{solo=solo===i?-1:i;muted[i]=false})
  action('静音',()=>{muted[i]=!muted[i];if(solo===i)solo=-1})
  const slider=document.createElement('input');slider.type='range';slider.min=0;slider.max=100;slider.setAttribute('aria-label',name.textContent+'音量')
  const out=document.createElement('output')
  slider.oninput=()=>out.textContent=slider.value+'%'
  slider.onchange=()=>{gains[i]=+slider.value;updateBus()}
  row.append(slider,out);$('channels').append(row)
 })
 const events=$('events')
 stems.levels.forEach((v,i)=>{
  const power=a=>10*Math.log10(avg(a.map(z=>10**(z/10))))
  let first=null
  for(let t=5;t<=v.length-5;t++){
   const last=power(v.slice(t-5,t)),next=power(v.slice(t,t+5))
   if(next>roof-21&&last<roof-27&&next-last>=9&&v.slice(t,t+5).filter(z=>z>roof-24).length>=4){first=t;break}
  }
  if(first!==null)button('▶ '+mixNames[i]+'增强  '+time(first),()=>{
   lo=first-5;hi=Math.min(song.duration,first+5);looped=true;rangeNotice()
   muted[i]=false;solo=i;updateBus(true,false);practice(lo)
  },events)
 })
 if(events.children.length){
  const help=document.createElement('p')
  help.textContent='按钮定位到该声部前后 5 秒明显增强的首个窗口。点击独听循环，再切回原曲听整体效果。'
  events.append(help)
 }
 levelView='dynamic';solo=-1;muted=mixNames.map(()=>false);gains=mixNames.map(()=>100);updateBus(true,false);mixed=false;sourceButtons()
 $('wholeInfo').textContent='点击轨道定位。可切换三种视图。其他声部含键盘与剩余伴奏。分轨为单声道预览，可能串音。'
 readChanges();refreshPeaks();plotLevels()
}
function readChanges(){
 if(!stems)return
 const t=atlas.turn?.t
 if(!t){$('mixRead').textContent='未检出明显的张力上升转折。';return}
 const rms=v=>10*Math.log10(avg(v.map(x=>10**(x/10))))
 const arr=stems.levels.map((v,i)=>{
  const a=rms(v.slice(t-15,t)),b=rms(v.slice(t,t+15))
  return {d:b-a,i,top:Math.max(a,b)}
 }).filter(v=>v.top>-45&&Math.abs(v.d)>=2).sort((a,b)=>Math.abs(b.d)-Math.abs(a.d))
 $('mixRead').textContent=time(t)+' 前后各 15 秒，'+(arr.length?arr.slice(0,2).map(({i,d})=>mixNames[i]+'自身平均电平'+(d>0?'上升 ':'下降 ')+Math.abs(d).toFixed(1)+' dB').join('，')+'。':'主要声部没有明显的电平落差。')
}
let wholeJob=null
function workUpdate(token,text,step=0){
 if(token!==wholeJob)return
 $('workText').textContent=text
 if(step)$('workMeter').value=step
 else $('workMeter').removeAttribute('value')
}
function endWhole(){
 wholeJob=null;$('workLine').hidden=true;$('whole').disabled=false
 $('whole').textContent='生成分轨'
 $('isolate').disabled=false
 for(const b of $('landmarks').querySelectorAll('[data-generate]'))b.disabled=false
}
function cancelWhole(){
 if(!wholeJob)return
 wholeJob.abort();endWhole()
}
$('abortWhole').onclick=()=>{cancelWhole();msg('已取消全曲分轨，当前播放不受影响。');scheduleProbe()}
$('whole').onclick=async()=>{
 if(task||!live||stems||wholeJob)return
 const token=new AbortController(),file=sourceFile
 cancelProbe()
 wholeJob=token
 $('whole').disabled=$('isolate').disabled=true
 for(const b of $('landmarks').querySelectorAll('[data-generate]'))b.disabled=true
 $('whole').textContent='正在后台分轨'
 $('workLine').hidden=false;workUpdate(token,'准备全曲分轨，可继续试听')
 try{
  const data=await analyze(file,song.key,'whole',token)
  if(token!==wholeJob||sourceFile!==file)return
  stems=data;channelMap();$('whole').hidden=true
  msg('全曲分轨已就绪，打开「全曲拆听」即可独听。')
 }catch(e){
  if(token===wholeJob&&e.name!=='AbortError'){
   stems=null;$('wholeInfo').textContent=e.message+' 可重新生成。';msg(e.message)
  }
 }finally{
  if(token===wholeJob){endWhole();scheduleProbe()}
 }
}
function syncInfo(){
 $('syncTime').textContent=''
 if(anchor<0||target<0)return
 const p=syncPlan()
 $('syncHelp').textContent=(p.valid?'按音级轮廓估算固定偏移 '+Math.abs(p.dt).toFixed(1)+' 秒，'+(p.dt===0?'两段起点一致。':(p.dt>0?'A':'B')+' 从偏移处开始。'):'这组仅按片段起点对应。')+' 播放中点另一侧，继续听对应位置。电平匹配只衰减较响的一段。'
}
function showPair(q,t){
 mark(q*5+7,t)
 $('pairhead').scrollIntoView({block:'center'})
}
function routes(){
 const targetBox=$('motifs')
 for(const [k,v] of atlas.pairs.entries()){
  const accepted=[v.q,v.t]
  const candidates=model.result[v.q].filter(t=>{
   const r=model.table[v.q].get(t)
   return r&&r.quality>=.45&&r.align>=.42&&r.context>=.33&&model.result[t]?.includes(v.q)
  })
  for(const t of candidates)if(accepted.every(x=>Math.abs(t-x)>=4))accepted.push(t)
  const div=document.createElement('div'),label=document.createElement('strong')
  label.textContent='主题 '+(k+1);div.className='route';div.append(label)
  button('▶ '+time(v.q*5),()=>{mark(v.q*5+7,v.t);play([{start:v.q*5,len:15,id:'track',card:$('play')}],'theme')},div)
  const rest=accepted.slice(1).sort((a,b)=>a-b)
  for(const t of rest)button((t<v.q?'较早 ':'再现 ')+time(5*t),()=>{showPair(v.q,t);switchSide(1)},div)
  const details=document.createElement('span')
  const ds=rest.map(t=>Math.round((clipStats(t*5).db-clipStats(v.q*5).db)*10)/10)
  details.textContent='相对电平 '+ds.map(d=>(d>0?'+':'')+d.toFixed(1)+' dB').join(' / ')
  div.append(details);targetBox.append(div)
 }
 if(!atlas.pairs.length)targetBox.textContent='没有足够的相邻匹配或双向证据，保留原曲自由定位。'
}
function discoveries(){
 const box=$('insights')
 function item(head,text,action,run){
  const b=button('',run,box)
  for(const [tag,value] of [['strong',head],['small',text],['b','▶  '+action]]){
   const el=document.createElement(tag);el.textContent=value;b.append(el)
  }
 }
 const v=atlas.pairs[0]
 if(v){
  const a=v.q*5,b=v.t*5,d=clipStats(b).db-clipStats(a).db
  const tag=a<song.duration*.2&&b+15>song.duration*.8?'首尾呼应':'主题回归'
  item(tag,time(a)+' 与 '+time(b)+' 有对应的音级走向。'+(Math.abs(d)<1.5?'两次出现的平均力度接近，形成稳定的重复。':'后一次电平'+(d>0?'上升 ':'下降 ')+Math.abs(d).toFixed(1)+' dB，重复中出现力度反差。'),'对比两次出现',()=>{showPair(v.q,v.t);$('short').click()})
 }
 if(atlas.turn){
  const t=atlas.turn.t,a=clipStats(t-15),b=clipStats(t),d=b.hits-a.hits
  item('铺垫与进入',time(t)+' 前后各 15 秒，听觉张力明显上升。'+(Math.abs(d)>=4?'后段明显起音'+(d>0?'增加 ':'减少 ')+Math.abs(d)+' 次。':'起音数接近，变化体现在声音强弱与明暗上。'),'听转折前后',()=>{contrast(t);$('pairhead').scrollIntoView({block:'center'});$('full').click()})
 }
 let best=null
 if(!atlas.stationary&&atlas.full)for(let t=8;t<song.duration-10;t++){
  const power=(a,b)=>10*Math.log10(avg(atlas.frames.slice(a,b).map(x=>10**(x[0]/10))))
  const middle=power(t,t+2),left=power(t-5,t),right=power(t+2,t+7)
  const drop=Math.min(left,right)-middle
  if(drop>6&&left>-40&&right>-40&&(!best||best.drop<drop))best={drop,t}
 }
 if(best){
  const {drop,t}=best
  item('短暂收束',time(t)+' 开始的两秒比两侧五秒至少低 '+drop.toFixed(1)+' dB。短暂减弱衬托了随后声音的进入。','听 '+time(t-5)+' 起的 12 秒',()=>{looped=false;rangeNotice();mark(t);play([{start:t-5,len:12,id:'track',card:$('play')}],'breath')})
 }else if(!atlas.stationary&&atlas.turn){
  const t=atlas.turn.t,a=clipStats(t-15),b=clipStats(t),d=b.bright-a.bright
  if(Math.abs(d)>=1)item('音色反差',time(t)+' 后的高频能量占比'+(d>0?'增加 ':'下降 ')+Math.abs(d).toFixed(1)+' 个百分点。整体色彩更加'+(d>0?'明亮。':'柔和。'),'听音色变化',()=>{contrast(t);$('short').click()})
 }
 if(!box.children.length)box.textContent='当前没有证据充分的创作亮点，仍可通过曲线自由试听。'
}
function initStudio(){
 lo=Math.max(0,anchor);hi=Math.min(song.duration,lo+15)
 $('scrub').max=song.duration
 $('whole').hidden=!live||atlas.stationary
 $('wholeInfo').textContent=!live?'全曲分轨需要桌面本机版。下方仍可用原曲循环练习。':atlas.stationary?'持续均匀的声音不显示乐器推断。':'按需在本机生成五路试听，耗时随时长增加，支持取消。生成前可先用原曲练习。'
 $('flush').hidden=!live;$('cacheText').textContent=live?cacheHint:'双曲离线版不写入分析缓存。'
 stars=[]
 try{stars=JSON.parse(localStorage.getItem('ms:clips:'+song.key)||'[]').filter(v=>Array.isArray(v)&&v[0]>=0&&v[1]<=song.duration&&v[1]-v[0]>=1)}catch{}
 sourceButtons();rangeNotice();renderStars();routes();discoveries();initFocus();initShow()
 const t=atlas.turn?.t
 const data=[['张力',atlas.drive],['起音密度',atlas.normalized[1]],['明亮度',atlas.normalized[2]]]
 $('dimensions').textContent=t?time(t)+' 后相对前 15 秒，'+data.map(([name,v],i)=>{
  const change=avg(v.slice(t,t+15))-avg(v.slice(t-15,t))
  return name+(Math.abs(change)<.09?'接近':change>0?['上升','增大','偏亮'][i]:['下降','减小','偏暗'][i])
 }).join('，')+'。':'没有明显的张力上升转折，保留各维度的曲内走势。'
 for(const [name,v] of data){
  const div=document.createElement('div'),b=document.createElement('strong')
  b.textContent=name;div.className='axis';div.append(b)
  strip(div,v,name,t=>{stop();position(t);play([{start:t,len:Math.min(12,song.duration-t),id:'track',card:$('play')}],'axis')})
  $('axes').append(div)
 }
}
$('backMap').onclick=()=>$('trackHead').scrollIntoView({block:'start'})
$('goCard').onclick=()=>$('toNote').click()
$('jump').onclick=()=>$('deep').scrollIntoView({block:'start'})
$('goMix').onclick=()=>$('consoleBox').scrollIntoView({block:'start'})
