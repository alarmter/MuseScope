// Listening-side evidence only. No change to candidates or their order.
let probe=null,probeTimer=0,deck=null,focusMode='mix',focusSpot=null,levelView='level',personalPeak=null
const modeName={mix:'原曲',vocals:'人声',music:'伴奏'}
const medianOf=a=>pct([...a].sort((x,y)=>x-y),.5)
function cancelProbe(){
 clearTimeout(probeTimer)
 if(probe)probe.abort()
 probe=null
 $('cancelProbe').hidden=true
 $('probeState').textContent=''
}
$('cancelProbe').onclick=()=>{cancelProbe();$('probeState').textContent='已取消，可在下方手动分离。'}
function scheduleProbe(){
 clearTimeout(probeTimer)
 if(wholeJob||!live||!song||!sourceFile||!atlas||home||isBlind||old||atlas.stationary||anchor<0||target<0||cacheParts.has(cellKey())||task||probe)return
 const key=cellKey()
 probeTimer=setTimeout(async()=>{
  if(wholeJob||key!==cellKey()||home||isBlind||task||cacheParts.has(key))return
  const token=probe=new AbortController()
  $('probeState').textContent='本机正在比较人声与伴奏…'
  $('cancelProbe').hidden=false
  try{
   const clips=await analyze(sourceFile,song.key,[anchor,target],token)
   if(probe!==token||key!==cellKey())return
   const rows=makeRows(clips)
   if(cacheParts.size>=3)cacheParts.delete(cacheParts.keys().next().value)
   cacheParts.set(key,rows)
   $('probeState').textContent='声部已就绪'
   renderMix()
  }catch(e){
   if(probe===token)$('probeState').textContent='自动拆听暂未完成，下方可手动重试。'
  }finally{
   if(probe===token){probe=null;$('cancelProbe').hidden=true}
  }
 },1450)
}
function pitchDifference(v,plan){
 if(!v||v.length!==2||!plan.valid||v.some(x=>x.level< -22||!x.trace?.length))return null
 const lag=Math.round(plan.dt*10),start=Math.max(0,lag),n=150-Math.abs(lag)
 const changes=[]
 for(let i=0;i<n;i++){
  const a=v[0].trace[i+start],b=v[1].trace[i+start-lag]
  if(a!=null&&b!=null&&Math.abs(a-b)<=8)changes.push({i,d:b-a})
 }
 if(changes.length<Math.max(30,.28*n))return null
 let best=null
 for(let i=0;i<=n-20;i+=5){
  const cur=changes.filter(x=>x.i>=i&&x.i<i+20).map(x=>x.d)
  if(cur.length<13)continue
  const delta=medianOf(cur)
  if(Math.abs(delta)<1.4||cur.filter(x=>Math.abs(x-delta)<1.3).length<.76*cur.length)continue
  if(!best||cur.length>best.count)best={offset:i/10,d:delta,count:cur.length}
 }
 const mid=medianOf(changes.map(x=>x.d))
 const steady=changes.filter(x=>Math.abs(x.d-mid)<=1.2).length/changes.length
 return {mid,best,steady,n:changes.length}
}
function accent(rows,plan){
 if(!plan.valid||manual)return null
 const relative=(x,t,k)=>x.envelope[k]-atlas.frames[t+k][0]
 const shift=Math.round(plan.dt),start=Math.max(0,shift),n=15-Math.abs(shift)
 let best=null
 for(const row of rows.slice(0,4)){
  const [a,b]=row.ab
  if(!a?.envelope||!b?.envelope||Math.max(a.level,b.level)<-20)continue
  for(let i=0;i<=n-3;i++){
   const aa=[0,1,2].map(k=>relative(a,anchor,i+start+k))
   const bb=[0,1,2].map(k=>relative(b,target,i+start-shift+k))
   const ds=aa.map((x,k)=>bb[k]-x),d=medianOf(ds),m=Math.max(medianOf(aa),medianOf(bb))
   if(!Number.isFinite(d)||m< -16||m>2||ds.some(x=>x*Math.sign(d)<2.2)||Math.abs(d)<3.5)continue
   const score=Math.min(12,Math.abs(d))+.4*m
   if(!best||score>best.score){
    const mode=row.key==='vocals'?'vocals':'music'
    const desc={drums:'节奏的落点',bass:'低音的支撑',guitar:'吉他的纹理',vocals:'演唱的轮廓'}[row.key]
    best={offset:i,mode,score,head:row.title+'在 B 段'+(d>0?'更突出':'退到后方'),
     text:'从 '+time(anchor+i+start)+' 与 '+time(target+i+start-shift)+' 起约 3 秒，'+row.title+'相对混音的电平持续'+(d>0?'更高':'更低')+'。对比两段，'+desc+(d>0?'更鲜明。':'随之后退。')}
   }
  }
 }
 return best
}
function contourDetail(rows){
 const [a,b]=rows[1].ab
 const choices=[]
 for(const [i,v] of [a,b].entries()){
  if(v.level< -22||!v.trace?.length)continue
  for(let s=0;s<=110;s+=5){
   const p=v.trace.slice(s,s+20).filter(x=>x!=null),q=v.trace.slice(s+20,s+40).filter(x=>x!=null)
   if(p.length<15||q.length<15)continue
   const d=medianOf(q)-medianOf(p)
   if(Math.abs(d)<2.5||Math.abs(d)>8)continue
   const spread=x=>medianOf(x.map(y=>Math.abs(y-medianOf(x))))
   if(spread(p)>1.4||spread(q)>1.4)continue
   choices.push({i,s,d,score:Math.abs(d)-spread(p)-spread(q)})
  }
 }
 const sync=syncPlan()
 const c=choices.sort((x,y)=>y.score-x.score).find(x=>{
  const dt=x.s/10-(x.i?sync.B-target:sync.A-anchor)
  return dt>=0&&dt+4<=sync.length
 })
 if(!c)return null
 const start=c.i?target:anchor
 const t=start+c.s/10
 const offset=t-(c.i?syncPlan().B:syncPlan().A)
 if(offset<0||offset+4>syncPlan().length)return null
 const side=c.i?'B':'A',other=c.i?'A':'B'
 const plan=syncPlan(),peer=c.i?a:b
 const k=Math.round(((c.i?plan.A:plan.B)+offset-(c.i?anchor:target))*10)
 const half=j=>peer.trace.slice(j,j+20).filter(x=>x!=null)
 const p=half(k),q=half(k+20)
 let echo='两段对齐后，大部分人声音高接近。这里描述的是 '+side+' 段内部的变化。'
 if(peer.level>=-22&&p.length>=15&&q.length>=15&&[p,q].every(x=>medianOf(x.map(y=>Math.abs(y-medianOf(x))))<=1.4)){
  const alt=medianOf(q)-medianOf(p)
  if(Math.abs(alt-c.d)<1.25&&Math.abs(alt)>2)
   echo=other+' 段 '+time((c.i?plan.A:plan.B)+offset)+' 也有相近的起伏。两处的演唱走向相似。'
  else if(Math.abs(alt)<.9)echo=other+' 段 '+time((c.i?plan.A:plan.B)+offset)+' 的前后音高更接近，起伏幅度较小。'
 }
 const when=time(t),up=c.d>0
 return {offset,i:c.i,mode:'vocals',head:when+' · '+side+' 段后半句'+(up?'向上扬起':'往下落'),
 text:'从 '+when+' 起听四秒。后两秒的人声比前两秒'+(up?'更高，音区向上展开。':'更低，句尾有了下落感。')+echo,
 evidence:side+' 段前后两秒的人声音高中位数相差约 '+Math.abs(c.d).toFixed(1)+' 个半音。'}
}
function reportFor(rows){
 const base=selectionStory()
 if(!rows||target<0)return base
 const v=rows.find(r=>r.key==='vocals').ab,m=rows.find(r=>r.key==='music').ab
 const plan=syncPlan(),p=pitchDifference(v,plan)
 const strong=v.every(x=>x.level>=-22)
 const d=v[1].level-v[0].level
 const backing=m.map((x,i)=>x.level+clipStats(i?target:anchor).db)
 const stable=m.every(x=>x.level>=-20)&&Math.abs(backing[1]-backing[0])<1.5&&Math.abs(m[1].hits-m[0].hits)<=5
 const warning=v.some(x=>x.bleed)?'分离的人声与伴奏仍有重叠，可能存在串音。':''
 const detail=arrangement(rows)
 const micro=!manual&&!old&&nuance(v,plan,p)
 if(micro)return localReport(micro,plan,stable)
 if(p?.best&&!manual){
  const all=Math.abs(p.mid)>=1.4&&p.steady>=.72&&Math.sign(p.mid)===Math.sign(p.best.d)
  const diff=all?p.mid:p.best.d
  const when=time(plan.A+p.best.offset),then=time(plan.B+p.best.offset)
  const title=then+' · B 段的演唱'+(diff>0?'抬高了音区':'落在更低的音区')
  const phrase='对照 A 的 '+when+' 和 B 的 '+then+'。'+(all?'这种差别在多处都能观察到。':'这两秒里，B 的人声比 A 更'+(diff>0?'高。':'低。'))
  const context=stable?'伴奏的力度和疏密接近，演唱的变化更容易听清。':'切回伴奏，单独核对节奏和力度的变化。'
  return [title,phrase+context+warning,{...p.best,i:1,mode:'vocals'},(all?'共同有效位置':'这两秒')+'的音高中位差约 '+Math.abs(diff).toFixed(1)+' 个半音。音高差不能确认转调。']
 }
 if(strong&&Math.abs(d)>=2){
  return [time(target)+' · '+(d>0?'B 段人声走到前景':'B 段人声退后'),detail+warning,{i:1,offset:0,mode:'mix'},'B 段人声相对混音的电平'+(d>0?'上升 ':'下降 ')+Math.abs(d).toFixed(1)+' dB。']
 }
 const event=accent(rows,plan)
 if(event)return [event.head,event.text+(p&&p.steady>.72&&Math.abs(p.mid)<.7?'大部分对应人声音高接近，熟悉的旋律衬出了这处编配变化。':'')+warning,{...event,i:1}]
 if(p&&p.steady>.72&&Math.abs(p.mid)<.7&&!manual){
  const local=contourDetail(rows)
  if(local)return [local.head,local.text+warning,local,local.evidence]
  return ['两段的演唱保持了相近的音高','在能对齐的位置，两段人声大多落在相近的音区。'+detail+warning]
 }
 return [base[0],base[1]+detail+warning]
}
function renderFocus(rows){
 const [head,text,spot,evidence]=reportFor(rows)
 focusSpot=spot||null
 showDuet(rows,head,text,spot)
 const planCue=target>=0?syncPlan():null
 const cue=spot&&planCue?'A '+time(planCue.A+spot.offset)+'　↔　B '+time(planCue.B+spot.offset):''
 $('cueTimes').hidden=!cue
 $('cueTimes').textContent=cue?'▶ '+modeName[spot.mode]+'局部对照　'+cue:''
 $('cueTimes').onclick=()=>{
  if(!cue)return
  $('pairSpan').value='detail'
  $('pairSpan').onchange()
  $(spot.mode==='vocals'?'singPair':spot.mode==='music'?'bedPair':'mixPair').click()
 }
 $('cardPreview').textContent=[head,cue,text,jointNote(rows)].filter(Boolean).join('\n')
 $('moreLabel').hidden=!rows
 $('hearLead').textContent=spot?'▶ 听变化处':'▶ 快听两段'
 $('hearLead').onclick=()=>spot?$('repeatDetail').click():$('short').click()
 $('evidence').hidden=!evidence&&!rows&&anchor<0
 $('channelStats').replaceChildren()
 for(const r of rows||[]){
  const line=document.createElement('p')
  line.textContent=r.title+' · '+r.ab.map((x,i)=>(i?'B ':'A ')+x.level+' dB（相对混音）'+(r.key==='guitar'?' · 高频 '+x.bright+'%':'')+(r.key==='drums'?' · 起音 '+x.hits+' 次':'')).join(' / ')
  $('channelStats').append(line)
 }
 $('proof').textContent=evidence||''
 if(target>=0)$('found').textContent=head
 $('storyTitle').textContent=head;$('storyText').textContent=text
 $('voiceChart').replaceChildren();$('voiceChart').hidden=true
 for(const b of $('sourceSelect').querySelectorAll('[data-mode]')){
  b.disabled=b.dataset.mode!=='mix'&&!rows
  b.setAttribute('aria-pressed',String(focusMode===b.dataset.mode))
 }
 $('repeatDetail').hidden=$('peerDetail').hidden=true
 const oldSpot=$('insights').querySelector('.newFinding')
 if(oldSpot)oldSpot.remove()
 if(!rows||target<0)return
 const feature=button('',()=>{$('sync').scrollIntoView({block:'center'});if(focusSpot)$('repeatDetail').click();else switchSide(0)},$('insights'))
 feature.className='newFinding'
 for(const [tag,line] of [['strong',head],['small',cue||'回听两段，比较重复时的变化。'],['b','▶ 核对当前两段']]){
  const el=document.createElement(tag);el.textContent=line;feature.append(el)
 }
 const v=rows.find(r=>r.key==='vocals').ab,plan=syncPlan()
 const p=pitchDifference(v,plan)
 const area=$('voiceChart')
 area.hidden=false
 $('repeatDetail').hidden=$('peerDetail').hidden=!focusSpot
 if(focusSpot){
  $('repeatDetail').textContent='▶ '+(spot.i?'B':'A')+' 变化处'
  $('peerDetail').textContent='▶ '+(spot.i?'A':'B')+' 对应处'
 }
 if(!p){area.textContent='两段共同可用的稳定音高或对齐证据不足。保留原声和分轨试听，不判定音高走向。';return}

 const lag=Math.round(plan.dt*10)
 const series=v.map((s,i)=>s.trace.slice(Math.max(0,i?-lag:lag),150-Math.max(0,i?lag:-lag)))
 const values=series.flat().filter(x=>x!=null)
 const min=Math.min(...values),span=Math.max(5,Math.max(...values)-min)
 const paths=series.map((line,i)=>{
  let path=''
  line.forEach((value,k)=>{
   if(value!=null)path+=(k&&line[k-1]!=null?'L':'M')+(k*1000/line.length).toFixed(1)+' '+(76-69*(value-min)/span).toFixed(1)+' '
  })
  return '<path vector-effect="non-scaling-stroke" fill="none" stroke="'+(i?'var(--rust)':'var(--blue)')+'" d="'+path+'"/>'
 })
 area.innerHTML='<strong>人声音高　<span>A 原段</span>　<em>B 对照</em></strong><svg viewBox="0 0 1000 82" preserveAspectRatio="none" role="img" aria-label="人声相对音高走势">'+(spot?.local?'<rect x="'+Math.max(0,1000*spot.offset/plan.length-15)+'" width="47" height="82" fill="var(--rust)" opacity=".18"/>':'')+paths.join('')+'</svg>'
 const desc=document.createElement('p')
 desc.textContent=(spot?.local?'色带标出两段差异的位置。':'')+'共同有效约 '+(p.n/10).toFixed(1)+' 秒。线越高音越高，空白为弱声或估计不稳定。合唱时只估计主导音高。'
 area.append(desc)
}
function dropDeck(){
 if(!deck)return
 const d=deck;deck=null
 cancelAnimationFrame(d.frame);cancelAnimationFrame(d.fade)
 for(const p of d.players){
  p.el.pause();p.el.removeAttribute('src');p.el.load()
  if(p.url)URL.revokeObjectURL(p.url)
 }
 practiceAudio=null
}
function createDeck(plan){
 const players=[]
 const build=(mode,i)=>{
  const row=cacheParts.get(cellKey())?.find(r=>r.key===mode)
  const start=i?plan.B:plan.A
  const el=new Audio();el.preload='auto';el.volume=0;el.preservesPitch=true
  let url=null
  if(row){
   const bytes=Uint8Array.from(atob(row.ab[i].audio),c=>c.charCodeAt(0))
   url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
  }
  el.src=url||fileUrl;el.playbackRate=speed()
  const origin=url?start-(i?target:anchor):start
  el.currentTime=origin
  const db=plan.db.map((v,k)=>v+(row?row.ab[k].level:0))
  const p={mode,i,start,el,url,origin,db}
  players.push(p);return p
 }
 const ensure=(mode)=>{if(!players.some(p=>p.mode===mode))for(const i of [0,1])build(mode,i)}
 ensure('mix')
 if(cacheParts.has(cellKey())){ensure('vocals');ensure('music')}
 return {players,ensure,plan,active:null}
}
function switchSide(i,at,sequence=null){
 const mode=focusMode
 if(deck&&Boolean(sequence?.raw)!==Boolean(deck.plan.raw))stop()
 if(!deck){
  stop();const p=syncPlan()
  deck=createDeck(sequence?.raw?{...p,raw:true,A:anchor,B:target,length:15}:p)
 }
 const d=deck
 d.ensure(mode)
 const prev=d.active,offset=at??(prev?Math.max(0,prev.el.currentTime-prev.origin):0)
 const next=d.players.find(p=>p.i===i&&p.mode===mode)
 const len=d.plan.length
 const rel=offset>len-.06?0:offset
 d.active=next
 const {el,start,origin,db}=next
 const gain=$('levelMatch').checked?Math.pow(10,(Math.min(...db)-db[i])/20):1
 aligned={name:i?'syncB':'syncA',start:origin,length:len}
 practiceAudio=el;position(start+rel)
 $('syncTime').textContent=modeName[mode]+' '+(i?'B':'A')+'　'+time(current)+'　+'+rel.toFixed(1)+' 秒'
 const handleFail=()=>{if(deck===d&&d.active===next){stop();msg('同步播放未完成，可用连续试听。')}}
 for(const p of d.players){
  if(p!==next&&p!==prev){p.el.volume=0;p.el.pause()}
 }
 cancelAnimationFrame(d.frame);cancelAnimationFrame(d.fade)
 if(prev!==next||at!==undefined)el.currentTime=origin+rel
 el.playbackRate=speed()
 const vol=prev?.el.volume||0
 if(!prev||prev===next)el.volume=gain
 else el.volume=0
 el.play().then(()=>{
  if(deck!==d||d.active!==next)return
  if(prev&&prev!==next){
   const t0=performance.now()
   function fade(t){
    if(deck!==d||d.active!==next)return
    const k=clamp01((t-t0)/38)
    el.volume=gain*k;prev.el.volume=vol*(1-k)
    if(k<1)d.fade=requestAnimationFrame(fade);else prev.el.pause()
   }
   d.fade=requestAnimationFrame(fade)
  }
 }).catch(handleFail)
 $('syncA').setAttribute('aria-pressed',String(!i));$('syncB').setAttribute('aria-pressed',String(!!i))
 function tick(){
  if(deck!==d||d.active!==next)return
  const cursor=Math.max(0,el.currentTime-origin)
  if(!el.seeking){
   position(start+cursor)
   $('syncTime').textContent=modeName[mode]+' '+(i?'B':'A')+'　'+time(current)+'　+'+cursor.toFixed(1)+' 秒'
   if(sequence&&(el.ended||cursor>=sequence.end-.015)){
    if(i===0)switchSide(1,sequence.from,sequence)
    else if($('pairLoop').checked)switchSide(0,sequence.from,sequence)
    else stop()
    return
   }
   if(el.ended||cursor>=len-.015){
    if(!$('cyclePair').checked)return stop()
    el.currentTime=origin;el.play().catch(handleFail)
   }
  }
  d.frame=requestAnimationFrame(tick)
 }
 tick()
}
for(const b of $('sourceSelect').querySelectorAll('[data-mode]'))b.onclick=()=>{
 focusMode=b.dataset.mode
 for(const other of $('sourceSelect').querySelectorAll('[data-mode]'))other.setAttribute('aria-pressed',String(b===other))
 switchSide(deck?.active?.i??0)
}
$('repeatDetail').onclick=()=>replayDetail(false)
$('peerDetail').onclick=()=>replayDetail(true)
function replayDetail(peer){
 if(!focusSpot)return
 focusMode=focusSpot.mode
 for(const b of $('sourceSelect').querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===focusMode))
 switchSide(peer?1-focusSpot.i:focusSpot.i,Math.max(0,focusSpot.offset-.45))
}

function resetFocus(){
 $('pairLoop').checked=false;$('pairSpan').value='6'
 personalPeak=null;levelView='level';focusMode='mix';$('withData').checked=false;$('moreLabel').hidden=true;$('cardPreview').textContent=''
 $('plotLegend').textContent='';$('views').hidden=true
}
function plotLevels(){
 if(!stems)return
 $('views').hidden=false
 const roof=Math.max(-55,...stems.levels.flat())
 const power=stems.levels[0].map((_,t)=>sum(stems.levels.map(v=>10**(v[t]/10))))
 document.querySelectorAll('.channel').forEach((row,i)=>{
  const v=stems.levels[i]
  const active=v.filter(x=>x>roof-32).sort((a,b)=>a-b)
  const base=active.length?pct(active,.12):roof
  const span=active.length?Math.max(5,pct(active,.94)-base):5
  const data=v.map((x,t)=>{
   if(levelView==='dynamic')return x>roof-32 ? .14+.84*(x-base)/span:0
   if(levelView==='share')return power[t]>10**((roof-38)/10)?10**(x/10)/power[t]:0
   return (x-roof+40)/40
  })
  const pts=data.map((x,t)=>((t+.5)*1000/data.length).toFixed(2)+','+(37-34*clamp01(x)).toFixed(1)).join(' ')
  row.querySelector('polyline').setAttribute('points','0,40 '+pts+' 1000,40')
 })
 for(const b of $('views').children)b.setAttribute('aria-pressed',String(b.dataset.view===levelView))
 $('plotLegend').textContent={level:'五行共用 40 dB 范围，适合看声部进出。',dynamic:'每行按自身有效电平范围放大。只比较同一行的起伏，过弱处留空。',share:'每秒各声部能量占五路总和的比例。静音、调节音量不会改写分析。'}[levelView]
}
for(const b of $('views').children)b.onclick=()=>{levelView=b.dataset.view;plotLevels()}
function refreshPeaks(){
 const box=$('landmarks');box.replaceChildren()
 if(atlas.stationary){box.textContent='声音变化过小，未标记突出高点。';return}
 const peak=(name,v,hint)=>{
  let best=-Infinity,at=0
  for(let i=0;i+10<=v.length;i++){
   const m=avg(v.slice(i,i+10))
   if(m>best){best=m;at=i}
  }
  if(!Number.isFinite(best)||best<=.015||Math.max(...v)-Math.min(...v)<.04)return
  const b=button('',()=>{stop();position(at);play([{start:at,len:Math.min(10,song.duration-at),id:'track',card:b}],'candidate')},box)
  const t=document.createElement('strong'),label=document.createElement('span')
  t.textContent='▶ '+time(at)+'　'+name;label.textContent=hint;b.append(t,label)
 }
 peak('持续张力',atlas.drive,'强弱、起音和明亮度的综合表现')
 peak('密集起音',atlas.frames.map(f=>f[1]),'声音变化密集处，起音数不等于拍数')
 if(stems){
  const roof=Math.max(...stems.levels.flat())
  const active=stems.levels[0].map((_,t)=>stems.levels.reduce((a,v)=>a+clamp01((v[t]-roof+26)/16),0))
  peak('声部汇合',active,'多路分轨同时较强，不能据此断定合唱')
  if(Math.max(...stems.levels[0])>roof-25)peak('人声突出',stems.levels[0].map(x=>clamp01((x-roof+28)/28)),'估计人声持续较强，包含独唱或多人声')
 }else if(live)button('生成全曲分轨，查看人声与编配高点',()=>$('whole').click(),box).dataset.generate='true'
}
function personalMark(){
 $('replayPeak').hidden=$('forgetPeak').hidden=personalPeak===null
 if(personalPeak!==null)$('replayPeak').textContent='▶ 我的高潮 '+time(personalPeak)
}
$('myPeak').onclick=()=>{personalPeak=current;personalMark()}
$('forgetPeak').onclick=()=>{personalPeak=null;personalMark()}
$('replayPeak').onclick=()=>{
 const t=Math.max(0,Math.min(song.duration-12,personalPeak-4))
 stop();play([{start:t,len:12,id:'track',card:$('replayPeak')}],'ownPeak')
}
function initFocus(){
 personalMark();refreshPeaks()
 const a=song.theory||{}
 $('theory').replaceChildren()
 for(const [label,v] of [['脉冲候选',a.tempo?.length?a.tempo.join(' / ')+' BPM':''],['主调候选',a.key],['常见三和弦候选',a.chords?.join(' · ')]]){
  const p=document.createElement('div'),name=document.createElement('small'),s=document.createElement('strong')
  name.textContent=label;s.textContent=atlas.stationary||!v?'证据不足':v
  p.append(name,s);$('theory').append(p)
 }
}
for(const b of document.querySelectorAll('#quick [data-to]'))b.onclick=()=>{
 const destination=b.dataset.to==='sync'&&target<0?(anchor<0?'opening':'empty'):b.dataset.to
 $(destination==='sync'?'pairhead':destination).scrollIntoView({block:'start'})
}

function hasAudio(){return !!(playing||practiceAudio||splitPlayer)}
$('endAll').onclick=stop
function transport(){
 if(isBlind)return
 const on=hasAudio()
 let name=''
 if(deck?.active)name='同步 '+(deck.active.i?'B':'A')+' · '+modeName[deck.active.mode]
 else if(splitPlayer)name=$('mixState').textContent.split('　')[0].replace('正在播放 ','')
 else if(practicing){
  const cut=mixNames.filter((_,i)=>muted[i]||!gains[i])
  name=!mixed?'拆听 · 原曲':solo>=0?(gains[solo]?mixNames[solo]+'独听':'独听音量为零'):cut.length===5?'全部静音':cut.length?cut.join('、')+'静音':'分轨混音'
 }else if(playing)name=playing.label||(playing.id==='track'?'原曲':'原曲 · '+playing.id.toUpperCase())
 const set=(id,s)=>{if($(id).textContent!==s)$(id).textContent=s}
 $('transport').hidden=!on
 set('onAir',on?time(current)+'　'+name:'')
 set('listenNow',on?'暂停':'播放')
 const label=on?'暂停':'播放原曲'
 if($('play').getAttribute('aria-label')!==label)$('play').setAttribute('aria-label',label)
 $('play').classList.toggle('playing',on)
}
const sections=['overview','pairhead','deep','consoleBox','study','journal']
function navState(){
 if(home||isBlind||presenting)return
 const y=$('dock').getBoundingClientRect().bottom+96
 let ix=0
 sections.forEach((k,i)=>{
  const el=$(k)
  if(el.offsetHeight&&el.getBoundingClientRect().top<=y)ix=i
 })
 if(scrollY+innerHeight>=document.documentElement.scrollHeight-2)ix=5
 document.querySelectorAll('#quick button').forEach((b,i)=>b.classList.toggle('here',i===ix))
}
window.addEventListener('scroll',navState,{passive:true})
window.addEventListener('resize',navState)
