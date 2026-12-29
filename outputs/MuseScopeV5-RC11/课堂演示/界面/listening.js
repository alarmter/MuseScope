// Presentation logic only. RC11 rankings remain unchanged.
let atlas=null,manual=false,sourceFile=null,splitPlayer=null,splitUrl='',partSerial=0
const pageNotes=new Map(),cacheParts=new Map()
const avg=a=>a.length?sum(a)/a.length:0,clamp01=x=>Math.max(0,Math.min(1,x))
const pct=(v,x)=>v[Math.floor((v.length-1)*x)]
function resetListening(){releaseSong();stopParts();sourceFile=null;manual=false;atlas=null;cacheParts.clear();$('parts').replaceChildren();$('mixState').textContent=''}
function cellKey(){return [song.key,anchor,target].join('/')}
function entry(){
 const k=cellKey()
 if(!pageNotes.has(k))pageNotes.set(k,{feeling:'',note:''})
 return pageNotes.get(k)
}
function restoreNotes(){
 if(!song)return
 $('note').value=entry().note
 for(const b of $('guide').querySelectorAll('button'))b.setAttribute('aria-pressed',String(entry().feeling===b.textContent))
 $('cardHint').textContent=anchor<0?'全曲概览':(target<0?'当前片段 '+time(anchor):'当前对照 '+time(anchor)+' 与 '+time(target))
 $('feeling').textContent=entry().feeling?'已加入当前片段的赏析卡片。':''
}
$('note').oninput=()=>entry().note=$('note').value
$('toNote').onclick=()=>{$('journal').scrollIntoView({block:'center'});$('note').focus({preventScroll:true})}
function button(text,handler,parent){
 const b=document.createElement('button');b.textContent=text;b.onclick=handler;parent.append(b);return b
}
function trackTime(t){
 if(!atlas||!song)return
 practiceTime(t);showTick(t)
 $('cursorLine').style.left=100*t/song.duration+'%'
 $('arcSeek').value=t
 $('arcSeek').setAttribute('aria-valuetext',time(t))
}
function features(s){
 const full=!!s.profile
 const frames=s.profile||Array.from({length:Math.ceil(s.duration)},(_,i)=>[avg(s.bars.slice(i*4,i*4+4)),0,0,0])
 const smooth=frames.map((_,i)=>[0,1,2,3].map(k=>avg(frames.slice(Math.max(0,i-2),i+3).map(v=>v[k]))))
 const normalized=[0,1,2,3].map((k)=>{
  const vals=smooth.map(r=>r[k]).sort((a,b)=>a-b),lo=pct(vals,.1),hi=pct(vals,.9)
  return smooth.map(v=>clamp01(.5+(v[k]-(lo+hi)/2)/Math.max(hi-lo,[4,2,2,10][k])))
 })
 const drive=smooth.map((v,i)=>full?Math.min(1,Math.max(0,(v[0]+65)/22))*(.55*normalized[0][i]+.3*normalized[1][i]+.15*normalized[2][i]):normalized[0][i])
 const win=(t,len=15)=>avg(drive.slice(t,t+len))
 const range=k=>{const v=smooth.map(f=>f[k]).sort((a,b)=>a-b);return pct(v,.9)-pct(v,.1)}
 const stationary=full&&range(0)<.8&&range(2)<2&&range(3)<2
 const turns=[]
 for(let t=15;t+15<=s.duration;t+=5){
  const before=win(t-15),after=win(t)
  const opening=t<=Math.min(40,s.duration*.18)
  turns.push({t,before,after,delta:after-before,opening,priority:(after-before)*(opening ? .42 : 1)})
 }
 const peak=drive.reduce((k,v,i)=>v>drive[k]?i:k,0)
 const turn=turns.filter(x=>x.delta>.075).sort((a,b)=>b.priority-a.priority)[0]
 return {stationary,full,frames,normalized,drive,peak,turn:!stationary&&turn?.delta>.075?turn:null,win}
}
// Use consecutive top-three links, consistent time offsets and aligned support.
// Never promote a new item into the frozen candidate list.
function echoes(s,m){
 const links=[]
 for(const q of s.valid){
  for(const [rank,t] of m.result[q].entries()){
   if(t-q<5)continue
   const r=m.table[q].get(t),back=m.result[t]?.includes(q)
   if(!r||r.quality<.45||r.align<.29)continue
   const adjacent=[-1,1].filter(h=>m.result[q+h]?.includes(t+h)&&Math.abs(m.table[q+h].get(t+h).lag-r.lag)<=4)
   if(!adjacent.length&&!(back&&r.align>=.48&&r.context>=.38))continue
   const score=r.align+.35*r.context+.1*adjacent.length+.08*Number(back)-.065*rank
   links.push({q,t,score,r,back,adjacent})
  }
 }
 links.sort((a,b)=>b.score-a.score||a.q-b.q)
 const pairs=[],regions=[]
 for(const v of links){
  const {q,t}=v
  let lo=0,hi=0
  const same=h=>links.some(l=>l.q===q+h&&l.t===t+h&&Math.abs(l.r.lag-v.r.lag)<=4)
  while(lo>-4&&same(lo-1))lo--
  while(hi<4&&same(hi+1))hi++
  while(hi-lo+3>t-q){if(-lo>hi)lo++;else hi--}
  const chunks=[q,t].map(u=>({a:(u+lo)*5,b:(u+hi)*5+15}))
  if(chunks.some(c=>regions.some(x=>Math.min(c.b,x.b)>Math.max(c.a,x.a))))continue
  if(pairs.some(x=>Math.abs(x.q-q)<4||Math.abs(x.t-t)<4))continue
  const group=pairs.length
  regions.push(...chunks.map((x,i)=>({...x,group,instance:i,focus:i?t:q})))
  pairs.push(v)
  if(pairs.length===3)break
 }
 return {regions:regions.sort((a,b)=>a.a-b.a),pairs}
}
function structure(s,m){
 const all=features(s),{regions,pairs}=all.stationary?{regions:[],pairs:[]}:echoes(s,m),spans=[]
 function gap(a,b){
  if(b<=a)return
  const points=[]
  for(let t=Math.ceil((a+15)/5)*5;t<=b-15;t+=5){
   const delta=all.normalized.map(channel=>Math.abs(avg(channel.slice(t-8,t))-avg(channel.slice(t,t+8))))
   const n=.4*delta[0]+.24*delta[1]+.16*delta[2]+.2*delta[3]
   if(!all.stationary&&n>.22)points.push({t,n})
  }
  const cuts=[a,b]
  for(const v of points.sort((u,v)=>v.n-u.n)){
   if(cuts.length>=Math.ceil((b-a)/28)+1)break
   if(cuts.every(c=>Math.abs(v.t-c)>=18))cuts.push(v.t)
  }
  cuts.sort((x,y)=>x-y)
  cuts.slice(1).forEach((end,i)=>{
   const start=cuts[i],w=all.win(start,Math.ceil(end-start))
   const text=start===0&&end===s.duration?'全曲':start===0?'开篇':end===s.duration?'尾段':w>.63?'强段':w<.36?'轻段':'过渡'
   spans.push({a:start,b:end,text,group:-1})
  })
 }
 let tail=0
 for(const r of regions){
  if(r.a-tail<8)r.a=tail
  gap(tail,r.a)
  spans.push({...r,text:'主题 '+String(r.group+1)+(r.instance?' · 再现':'')});tail=r.b
 }
 if(spans.length&&s.duration-tail<8)spans.at(-1).b=s.duration
 else gap(tail,s.duration)
 return {...all,spans,pairs}
}
function overview(){
 const {drive,spans,peak,pairs,turn,full}=atlas
 $('segmentsText').textContent=spans.length+' 个区间 · '+(pairs.length?pairs.length+' 组呼应':'未检出连续主题')+' · 估计边界'
 $('ribbon').replaceChildren()
 for(const s of spans){
  const b=button(s.text,()=>{stop()
   if(s.group>=0){const v=pairs[s.group];mark(v.q*5+7,v.t);}
   else {const t=Math.max(0,Math.min(song.duration-15,s.a+Math.max(0,(s.b-s.a-15)/2)));mark(5*Math.floor(t/5)+7)}
   position(s.a);play([{start:s.a,len:Math.min(12,s.b-s.a),id:'track',card:$('play')}],'track')
  },$('ribbon'))
  b.title=s.text+' '+time(s.a)+' – '+time(s.b)
  b.setAttribute('aria-label',b.title)
  b.style.width=100*(s.b-s.a)/song.duration+'%'
  b.className='seg g'+s.group+(s.instance?' return':'')
  b.dataset.full=s.text;b.dataset.small=s.group<0?s.text[0]:String(s.group+1)
 }
 fitMap()
 const coords=drive.map((v,i)=>(1000*(i+.5)/drive.length).toFixed(2)+','+(55-49*v).toFixed(2))
 const path='M0,'+(55-49*drive[0])+' L'+coords.join(' ')+' L1000,'+(55-49*drive.at(-1))
 $('curve').innerHTML='<defs><linearGradient id="fillLine" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs><path d="'+path+'V58H0Z" fill="url(#fillLine)" stroke="none"/><path d="'+path+'" vector-effect="non-scaling-stroke"/><circle r="4" fill="var(--orange)" stroke="none" cx="'+(1000*(peak+.5)/drive.length)+'" cy="'+(55-49*drive[peak])+'"/>'
 $('times').replaceChildren()
 for(let i=0;i<=4;i++){const span=document.createElement('span');span.textContent=time(song.duration*i/4);$('times').append(span)}
 $('arcSeek').max=song.duration
 const flat=atlas.stationary||Math.max(...drive)-Math.min(...drive)<.1
 const above=turn&&!turn.opening?time(turn.t-15)+' 起的 15 秒形成铺垫，'+time(turn.t)+' 后听觉张力上升。':''
 $('arcText').textContent=flat?'整曲表现强度接近，未见明显高低差。':above+time(peak)+' 附近'+(full?'是声学强度高点。':'声音最强。')
 $('journey').title='以 5 秒邻域内的电平、起音密度和高频占比描述听觉张力。高低不代表悲喜。'
 $('peak').hidden=flat
 $('peak').onclick=()=>{const t=Math.max(0,Math.min(song.duration-12,peak-5));mark(peak);play([{start:t,len:12,id:'track',card:$('play')}],'track')}
 $('highlights').replaceChildren()
 pairs.forEach((v,k)=>button('主题 '+String(k+1)+'　'+time(v.q*5)+' ↔ '+time(v.t*5),()=>mark(v.q*5+7,v.t),$('highlights')))
 if(turn)button('铺垫与进入　'+time(turn.t),()=>contrast(turn.t),$('highlights'))
}
function fitMap(){
 for(const b of $('ribbon').children){
  b.textContent=b.clientWidth>=100?b.dataset.full:b.clientWidth>=45?b.dataset.full.split(' ·')[0]:b.clientWidth>19?b.dataset.small:''
 }
}
window.addEventListener('resize',fitMap)
$('arcSeek').oninput=e=>{stop();position(+e.target.value)}
function contrast(t){
 if(!model)model=infer11(bundle,song)
 stop();manual={b:t};which=0;anchor=t-15;old=false;markTime=anchor+7;position(anchor);render()
}
function discover(){
 model=infer11(bundle,song)
 atlas=structure(song,model);overview()
 const lead=atlas.pairs[0]
 if(lead)mark(lead.q*5+7,lead.t)
 else if(atlas.turn)contrast(atlas.turn.t)
 else if(!atlas.stationary&&song.valid.length)mark(song.valid[Math.floor(song.valid.length/2)]*5+7)
 position(0)
}
function clipStats(t){
 const xx=atlas.frames.slice(t,t+15)
 const power=sum(xx.map(v=>10**(v[0]/10)))
 const hits=sum(xx.map(v=>v[1]))
 return {db:10*Math.log10(Math.max(1e-10,power/xx.length)),hits,bright:sum(xx.map(v=>v[2]*10**(v[0]/10)))/Math.max(power,1e-10),strength:atlas.win(t)}
}
function selectionStory(){
 const a=clipStats(anchor),b=target>=0?clipStats(target):null
 const grade=v=>v>.65?'张力较高':v<.35?'较为舒缓':'张力适中'
 if(!atlas.full)return ['片段定位',time(anchor)+' 是当前选段的起点。']
 if(!b){
  if(atlas.stationary)return ['声音变化较小','全曲电平与高低频占比平稳，没有检出清晰的主题变化。']
  const delta=atlas.win(anchor+10,5)-atlas.win(anchor,5)
  const motion=delta>.12?'声音由松到紧，尾部的推进感更强。':delta<-.12?'声音从紧张转向舒缓，尾部留下了呼吸感。':'开头和结尾的听觉张力接近。'
  return [grade(a.strength)+'的片段',time(anchor)+' 至 '+time(anchor+15)+' 检测到 '+a.hits+' 次明显起音。'+motion]
 }
 const r=manual?null:model.table[anchor/5]?.get(target/5)
 const strong=r&&r.align>.45&&r.context>.33&&r.quality>=.45
 const db=b.db-a.db,dh=b.hits-a.hits,br=b.bright-a.bright
 const main=manual?'铺垫后的进入':strong?'旋律轮廓重现':'段落相似候选'
 const mechanism=manual?'两段紧邻，适合对照转折前后的声音。':strong?'两段的音级走向和相邻片段都能对上，重复为听觉提供了熟悉的落点。':'模型找到了相近的声音结构，旋律重现的证据有限。'
 const action=Math.abs(db)>=1.5?'B 的平均电平比 A '+(db>0?'高':'低')+Math.abs(db).toFixed(1)+' dB，'+(db>0?'形成更强的进入感。':'让声音退后，留出呼吸感。'):Math.abs(dh)>=5?'B 的明显起音比 A '+(dh>0?'多':'少')+Math.abs(dh)+' 次，'+(dh>0?'声音更密集，推进感更强。':'声响之间留出了更多空隙。'):Math.abs(br)>=1?'B 的高频能量占比'+(br>0?'上升':'下降')+Math.abs(br).toFixed(1)+' 个百分点，音色整体更'+(br>0?'明亮。':'柔和。'):'两段的电平、起音密度和明亮度接近，整体力度延续。'
 const cue=Math.abs(db)>=1.5?(db>0?'声音推向前景':'声音轻了下来'):Math.abs(dh)>=5?(dh>0?'节奏落点更密':'声响间留出空隙'):Math.abs(br)>=1?(br>0?'音色更明亮':'音色更柔和'):'延续了相近的力度'
 const listen=Math.abs(db)>=1.5?(db>0?'整体响度增加，进入时更有冲击力。':'整体响度减弱，乐句有了呼吸的空间。'):Math.abs(dh)>=5?(dh>0?'声音接连出现，推进感更强。':'相邻声响之间的空隙更明显。'):Math.abs(br)>=1?(br>0?'高频成分增加，声音的边缘更清晰。':'高频成分减少，声音更柔和。'):'两段的响度、疏密和明亮度接近。'
 return [time(target)+' · '+(manual?'进入后':'B 段')+cue,mechanism+listen,null,action]
}
$('single').onclick=()=>play([{start:anchor,len:15,id:'track',card:$('single')}],'single')
function describeSelection(){
 if(!atlas)return
 cancelProbe();clearMix();restoreNotes();syncInfo();rangeNotice();focusMode='mix';scheduleProbe()
 $('single').hidden=anchor<0
 $('empty').querySelector('p').textContent=anchor<0?'当前位置缺少可分析的完整 15 秒片段。':'本段的重复证据不足，可单独拆听这一段的编配。'
 for(const b of $('highlights').children)b.classList.remove('active')
 show('insight',anchor>=0)
 $('rankRow').hidden=anchor<0||target<0||!!manual
 $('rankText').textContent=old?'当前使用 RC7 旧排序':'当前使用 RC11 融合推荐'
 if(anchor<0){showDuet(null,'','',null);$('cardPreview').textContent='全曲结构与起伏';$('moreLabel').hidden=true;$('insights').querySelector('.newFinding')?.remove();return}
 
 $('measures').replaceChildren()
 for(const [side,t] of [['A',anchor],['B',target]]){
  if(t<0)continue
  const x=clipStats(t),p=document.createElement('p')
  p.textContent=side+'　'+(atlas.full?x.hits+' 次起音　'+x.db.toFixed(1)+' dBFS':time(t));$('measures').append(p)
 }
 $('choices').hidden=!!manual
 $('compare').hidden=!!manual
 $('position').textContent=manual?'编配转折 · 相邻两个 15 秒片段':(old?'对照排序':markSource)+(markSource==='我的标记'?' '+time(markTime):'')+' · 片段从 '+time(anchor)+' 开始'
 $('aPlay').querySelector('small').textContent=manual?'进入前':'原段'
 for(const [k,b] of [...$('highlights').children].entries()){
  const v=atlas.pairs[k]
  b.classList.toggle('active',v?(!manual&&v.q*5===anchor&&v.t*5===target):!!manual)
 }
 renderMix()
}
$('isolate').onclick=async()=>{
 if(wholeJob)return msg('全曲分轨完成后可拆听片段。')
 if(!live||task||anchor<0)return
 stop();const key=cellKey()
 try{
  const clips=await analyze(sourceFile,song.key,target<0?[anchor]:[anchor,target])
  const rows=makeRows(clips)
  if(cacheParts.size>=3)cacheParts.delete(cacheParts.keys().next().value)
  cacheParts.set(key,rows)
  if(key===cellKey()){renderMix();$('findings').scrollIntoView({block:'nearest'})}
 }catch(e){if(e.name!=='AbortError')msg(e.message)}
}
function stopParts(){
 partSerial++
 if(splitPlayer){splitPlayer.pause();splitPlayer.onended=null;splitPlayer=null}
 if(splitUrl){URL.revokeObjectURL(splitUrl);splitUrl=''}
 $('parts').querySelectorAll('.playing').forEach(b=>b.classList.remove('playing'))
 $('mixState').textContent='';transport()
}
function clearMix(){$('parts').replaceChildren();$('mixFoot').textContent=''}
function makeRows(sides){
 return [['drums','鼓组'],['vocals','人声'],['bass','贝斯'],['guitar','吉他'],['bed','延音层'],['music','伴奏']].map(([key,title])=>{
  const [a,b]=sides.map(s=>s[key]),ab=[a,b].filter(Boolean),strong=ab.filter(x=>x.level>=-26)
  const measure=ab.map((z,i)=>(i?'B':'A')+' 相对混音 '+z.level+' dB').join(' / ')
  if(b)return {title,key,ab,note:sideNote(key,title,a,b),measure}
  let note=''
  const x=a
  const prefix='A 段'
  if(!strong.length)note=key==='bed'?'延音层很弱，没有足够的合成器证据。':'声部很弱，未检出清晰的独立表现。'
  else if(key==='drums'){
   const delta=x.late-x.early
   note=prefix+'最初和最后 5 秒的鼓组起音从 '+x.early+' 次到 '+x.late+' 次。'+(delta>=3?'尾部更密，形成推进。':delta<=-3?'尾部更疏，留出空间。':'起音密度稳定，维持律动。')
  }else if(key==='guitar'){
   note=x.bright>5?'吉他高频较明显，拨弦边缘更清楚。':'吉他以中低频为主。'
  }else if(key==='bed'){
   const synth=ab.some(v=>v.synth>=.15&&v.level>=-26)
   note=ab.every(v=>v.synth==null)?'电子音色检测不可用，仅保留持续伴奏。':(synth?'多个时间窗出现合成器音色线索。':'合成器证据不足。')+'此处保留键盘及其他伴奏的持续音，呈现和声铺底。'
  }else if(key==='vocals')note=prefix+(x.body>-4?'人声电平较平稳。':'人声强弱错落，句间留有空间。')
  else if(key==='bass')note=prefix+(x.body>-3?'贝斯持续托住低音，重心平稳。':'贝斯的起伏拉开了低音的层次。')
  else note='去掉估计人声后，鼓、贝斯与和声的层次更容易分辨。'
  return {title,key,ab,note,measure}
 })
}
function arrangement(rows){
 if(!rows||target<0)return ''
 const shifts=rows.slice(0,4).filter(r=>r.ab.some(x=>x.level>=-26)).map(r=>({title:r.title,d:r.ab[1].level-r.ab[0].level}))
 const greater=shifts.filter(s=>s.d>=2).sort((a,b)=>b.d-a.d)[0]
 const lower=shifts.filter(s=>s.d<=-2).sort((a,b)=>a.d-b.d)[0]
 if(greater&&lower)return 'B 段的'+lower.title+'退到后方，'+greater.title+'更突出。'+(greater.title==='人声'?'伴奏为演唱让出空间，语气与咬字更容易被听见。':'听觉重心随之转移到'+greater.title+'。')
 if(greater)return 'B 段的'+greater.title+'在混音中更突出。'+({人声:'演唱走到前景，歌词的语气更容易被听见。',鼓组:'节奏的落点更鲜明。',贝斯:'低音支撑更厚实。',吉他:'弦声的纹理更清晰。'})[greater.title]
 if(lower)return 'B 段的'+lower.title+'在混音中后退，给其他声部留出了空间。'
 return shifts.length>=3?'主要声部的相对电平变化都在 2 dB 以内，编配重心保持稳定。':''
}
function renderMix(){
 clearMix()
 const rows=cacheParts.get(cellKey())
 renderFocus(rows)
 show('isolate',live&&!rows&&!atlas.stationary)
 $('mixHint').textContent=atlas.stationary?'声音持续且均匀，未检出清晰的编配起伏。':!live?'从桌面「打开 MuseScope」进入本机版，可以分离人声和乐器。':rows?'各声部可单独试听。连续对照时先播放 A，再播放 B。':'按需分离 15 秒原段'+(target>=0?'与对照段':'')+'。鼓组、人声、贝斯和吉他使用本机分轨模型。'
 if(!rows)return
 for(const row of rows){
  const div=document.createElement('div');div.className='instrument'
  const title=document.createElement('strong');title.textContent=row.title
  const p=document.createElement('p');p.textContent=row.key==='vocals'&&focusSpot?.local?row.note+' '+$('storyTitle').textContent+'。':row.note
  const ctrl=document.createElement('div');ctrl.className='buttons'
  div.append(title,p,ctrl);$('parts').append(div)
  const playButton=(label,order)=>{
   const b=button(label,()=>audition(row,[...order],b),ctrl)
   b.setAttribute('aria-label',row.title+' '+label+'，再次点击停止')
  }
  playButton('▶ A',[0])
  if(row.ab.length===2){playButton('▶ B',[1]);playButton('连听',[0,1])}
 }
 $('mixFoot').textContent='分轨为模型估计，可能串音。延音层可含合成器、键盘和弦乐，不能等同于纯电子音轨。起音次数为声响变化估计，不是拍数。'
}
function audition(row,order,b){
 const was=b.classList.contains('playing')
 stop();if(was)return
 const id=partSerial
 b.classList.add('playing')
 function next(){
  if(id!==partSerial)return
  if(!order.length)return stopParts()
  const i=order.shift(),raw=atob(row.ab[i].audio),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))
  if(splitUrl)URL.revokeObjectURL(splitUrl)
  splitUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
  splitPlayer=new Audio(splitUrl)
  $('mixState').textContent='正在播放 '+row.title+' · '+(i?'B':'A')+'　再次点击或按 Esc 停止'
  const player=splitPlayer
  player.ontimeupdate=()=>{if(splitPlayer===player)position((i?target:anchor)+player.currentTime)}
  position(i?target:anchor);transport()
  splitPlayer.onended=next
  splitPlayer.play().catch(()=>{if(id===partSerial){stopParts();msg('当前浏览器无法播放分轨。')}})
 }
 next()
}

