// Listening comparisons share the existing transport and frozen RC11 outputs.
let presenting=false,homePanel=null,visiblePanel='',lastSegment=null,scrollBack=0
const panelNames=['tour','duet','duel']
function jointNote(rows){
 if(!rows||target<0)return ''
 const [drums,voice,bass,guitar]=rows
 const ok=r=>r.ab.length===2&&r.ab.every(x=>Number.isFinite(x.level)&&x.level>=-24)
 const change=r=>r.ab[1].level-r.ab[0].level
 const stable=r=>ok(r)&&Math.abs(change(r))<1.6
 const pulse=stable(drums)&&drums.ab.every(v=>Number.isFinite(v.hits)&&v.hits>=5)&&Math.abs(drums.ab[1].hits-drums.ab[0].hits)<=4
 const support=stable(bass)
 const notes=[]
 if(pulse&&support)notes.push('鼓点的疏密和低音的分量都接近，两个片段有相似的节奏支撑')
 else if(support)notes.push('贝斯在两段中的相对分量接近，低音保持着相似的支撑')
 else if(pulse)notes.push('两段鼓点的疏密接近，律动有了共同的参照')
 const names=['鼓组','人声','低音','吉他']
 const phrases=['节奏的落点','演唱的轮廓','低音的厚度','吉他的纹理']
 const moves=rows.slice(0,4).map((r,i)=>({i,d:ok(r)?change(r):0})).filter(x=>Math.abs(x.d)>=2).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))
 const front=ok(voice)&&Math.abs(change(voice))>=2&&focusSpot?.mode==='mix'
 if(front){
  notes.push(change(voice)>0?'先听人声进入时的落点，再去掉人声，对照伴奏本身的起伏':'切换至伴奏，听清人声退后时留下的节奏和音色')
 }else if(moves.length){
  const {i,d}=moves[0],other=moves.find(x=>x.d*d<0)
  notes.push('B 段里'+names[i]+(d>0?'更靠前':'退到后方')+(other?'，'+names[other.i]+(d>0?'相对退后':'相对突出'):'')+'。'+phrases[i]+(d>0?'更容易被听见':'随之减弱'))
 }else if(stable(voice)&&notes.length){
  const local=focusSpot
  notes.push(local?.bins?'单听人声，注意两句停下来的先后':local?.local?'两次人声的分量接近，建议用 0.8 倍速听清短促的转折':local?.mode==='vocals'?'人声的相对强度也相近。这次先听演唱的高低起伏，再去掉人声，核对伴奏是否也有同样的走向':'人声的分量也接近。切到伴奏，比较每一句下方的节奏落点')
 }
 else if(stable(guitar)&&!support)notes.push('吉他在两段里的分量相近')
 if(rows.slice(0,4).filter(ok).length<2||!notes.length)return '清晰的声部对比有限，暂不推断配器变化。'
 if(notes.length===1&&!moves.length&&!pulse)return '声部变化的证据较少，保留分轨供单独核对。'
 return notes.join('。')+'。'
}
function showDuet(rows,head,text,spot){
 $('duet').hidden=target<0
 $('chapters').children[1].disabled=target<0
 $('useMark').disabled=anchor<0||!song.classic?.[anchor/5]
 if(target<0&&presenting&&visiblePanel==='duet')chapter('tour')
 if(target<0)return
 $('pairLine').textContent=head
 $('duetBrief').textContent=text
 const note=jointNote(rows)
 $('ensemble').textContent=note||'原曲可直接对照。片段分离完成后，可分别核对演唱和伴奏。'
 $('singPair').disabled=$('bedPair').disabled=!rows
 const p=syncPlan(),v=rows?.[1].ab
 const range=passage(v,p,spot)
 const {from,end,raw,label}=range
 $('pairSpan').onchange=()=>{stop();showDuet(rows,head,text,spot)}
 $('pairRate').value=$('tempo').value
 $('pairRate').onchange=()=>{$('tempo').value=$('pairRate').value;$('tempo').onchange()}
 $('pairHelp').textContent='A '+time((raw?anchor:p.A)+from)+' → B '+time((raw?target:p.B)+from)+'　各 '+Number((end-from).toFixed(1))+' 秒 · '+label+(rows?' · 分离可能残留人声':'')
 for(const [id,mode] of [['mixPair','mix'],['singPair','vocals'],['bedPair','music']]){
  $(id).onclick=()=>{
   stop();focusMode=mode
   for(const b of $('sourceSelect').querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode))
   switchSide(0,from,range)
  }
 }
}
$('stopPair').onclick=$('stopRace').onclick=stop
function queueClips(items,source){
 stop()
 const seq=items.map(({start,label,card,len=6})=>({start,len:Math.min(song.duration-start,len),id:'track',card,label}))
 if(seq.length)play(seq,source)
}
function listenCard(box,label,start,detail,kind){
 const b=button('',()=>queueClips([{start,label,card:b}],kind),box)
 for(const [tag,text] of [['small',label],['strong','▶ '+time(start)],['span',detail]]){
  const el=document.createElement(tag);el.textContent=text;b.append(el)
 }
 return {start,label,card:b}
}
function buildTour(){
 const list=[],first=atlas.pairs[0],turn=atlas.turn
 const add=(start,label,detail)=>{
  start=Math.max(0,Math.min(start,song.duration-6))
  if(list.every(x=>Math.abs(x.start-start)>=6))list.push({start,label,detail})
 }
 if(first){
  const a=Math.min(first.q,first.t)*5,b=Math.max(first.q,first.t)*5
  add(a,'主题线索','记住这句的起伏')
  const d=clipStats(b).db-clipStats(a).db
  add(b,'主题回归',Math.abs(d)<1.5?'相近的力度再次出现':d>0?'整体更响':'整体变轻')
 }
 if(turn&&(!turn.opening||!first))add(turn.t-3,'进入前后',time(turn.t)+' 张力上升')
 if(!atlas.stationary&&atlas.full)add(atlas.peak-3,'强度高点',time(atlas.peak)+' 附近')
 const box=$('moments');box.replaceChildren()
 const items=list.sort((x,y)=>x.start-y.start).map(x=>listenCard(box,x.label,x.start,x.detail,'tourOne'))
 $('tourPlay').disabled=!items.length
 $('tourPlay').onclick=()=>queueClips(items,'tourAll')
 $('tourSummary').textContent=items.length?list.map(x=>x.label).join('  →  ')+'。按时间顺序各听六秒，强度高点仅反映声音变化。':'未发现足够清晰的转折，可以通过地图自由试听。'
}
function drawContest(){
 const box=$('contest'),q=Number($('comparison').value)
 box.replaceChildren()
 const pick=song.classic?.[q],rc=(model??=infer11(bundle,song)).result[q]?.[0]
 const items=[]
 $('race').disabled=!pick
 $('useMark').disabled=anchor<0||!song.classic?.[anchor/5]
 if(!pick){$('verdict').textContent='这首歌没有可用的传统对照，保留结构和原曲试听。';return}
 const [t,score,ok]=pick
 const add=(name,j,info)=>items.push(listenCard(box,name,j*5,info,'soloCase'))
 add('原段',q,'同一查询')
 add('传统融合',t,(ok?'首位':'未过线 · 仅核听')+'　'+score.toFixed(3)+' / 阈值 '+study['传统融合'].cut.toFixed(3))
 if(rc!=null)add('RC11',rc,'模型首位')
 else{
  const p=document.createElement('p');p.textContent='RC11 未推荐';box.append(p)
 }
 $('verdict').textContent=(rc==null?(ok?'仅传统融合给出推荐。':'两种方法均未推荐。'):!ok?'传统融合未过阈值，RC11 给出了候选。':rc===t?'两种方法选择了同一段。':'两种方法选择了不同的段落。')+'连听顺序为原段、传统最高分'+(rc!=null?'、模型首位':'')+'，各六秒。'
 $('race').onclick=()=>queueClips(items,'compareAll')
}
function initContest(){
 const sel=$('comparison');sel.replaceChildren()
 const base=study['传统融合'].all,net=study.RC11.all
 $('balance').textContent='另测 60 组合成片段　·　传统 → RC11　　首位命中 '+base[0]+'/'+base[3]+' → '+net[0]+'/'+net[3]+'　　无目标误报 '+base[2]+'/'+base[4]+' → '+net[2]+'/'+net[4]+'（越低越好）'
 const options=[]
 for(const q of song.valid){
  const pick=song.classic?.[q]
  if(!pick)continue
  const [t,,ok]=pick,r=model.result[q]?.[0]
  const group=r==null?ok?3:4:!ok?2:r===t?1:0
  options.push({q,group})
 }
 for(const {q,group} of options.sort((a,b)=>a.group-b.group||a.q-b.q)){
  sel.add(new Option(time(q*5)+'　'+['首位不同','首位相同','仅模型推荐','仅传统推荐','均未推荐'][group],q))
 }
 sel.disabled=!options.length
 sel.onchange=()=>{stop();drawContest()}
 $('useMark').onclick=()=>{if(anchor>=0){stop();sel.value=String(anchor/5);drawContest()}}
 drawContest()
}
function initShow(){
 buildTour();initContest()
 $('showTitle').textContent=$('title').textContent
 $('stageMode').disabled=false
 lastSegment=null
}
function showTick(t){
 if(!presenting)return
 const i=atlas.spans.findIndex(x=>x.a<=t&&x.b>t)
 if(i===lastSegment)return
 lastSegment=i
 Array.from($('ribbon').children).forEach((b,k)=>b.classList.toggle('sounding',i===k))
}
function restorePanel(){
 if(homePanel){homePanel.replaceWith($(visiblePanel));homePanel=null}
}
function chapter(k){
 stop();restorePanel()
 visiblePanel=k
 const panel=$(k)
 homePanel=document.createComment('showcase')
 panel.before(homePanel);$('slot').append(panel)
 for(const b of $('chapters').children)b.setAttribute('aria-pressed',String(b.dataset.page===k))
 window.scrollTo(0,0);showTick(current)
}
function exitShow(){
 stop();restorePanel();presenting=false
 document.body.classList.remove('presenting')
 $('slot').hidden=$('showHead').hidden=true
 for(const b of $('ribbon').children)b.classList.remove('sounding')
 if(document.fullscreenElement===document.documentElement)document.exitFullscreen().catch(()=>{})
 fitMap();wave();window.scrollTo(0,scrollBack);navState()
}
$('stageMode').onclick=()=>{
 if(!atlas||isBlind||home)return
 drawContest()
 scrollBack=scrollY;presenting=true;lastSegment=null
 document.body.classList.add('presenting')
 $('showHead').hidden=$('slot').hidden=false
 $('chapters').children[1].disabled=target<0
 chapter('tour');fitMap()
}
for(const b of $('chapters').children)b.onclick=()=>chapter(b.dataset.page)
$('exitShow').onclick=exitShow
$('wide').onclick=async()=>{
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
 catch{msg('浏览器不支持全屏，请使用窗口展示。')}
}
document.addEventListener('fullscreenchange',()=>{$('wide').textContent=document.fullscreenElement?'退出全屏':'全屏';fitMap()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&presenting&&!document.fullscreenElement)exitShow()})

