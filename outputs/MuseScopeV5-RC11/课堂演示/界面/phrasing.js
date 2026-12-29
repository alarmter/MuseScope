// Relative contours only. Times use the common playback clock, in 100 ms bins.
function pairedLines(v,plan){
 const lag=Math.round(plan.dt*10)
 return v.map((x,i)=>x.trace.slice(Math.max(0,i?-lag:lag),150-Math.max(0,i?lag:-lag)))
}
function nuance(v,plan,p){
 if(!plan.valid||!p||p.steady<.74||Math.abs(p.mid)>1||v.some(x=>x.bleed||x.level< -22))return null
 const lines=pairedLines(v,plan)
 const valid=Number.isFinite,abs=Math.abs
 let best=null
 for(const i of [0,1]){
  const x=lines[i],y=lines[1-i],base=i?p.mid:-p.mid
  for(let k=4;k<x.length-4;k++){
   // Require a voiced approach, two consistent samples and a return or a shared pause.
   // An abrupt onset can fail the pitch estimator's within-bin consistency check.
   // Keep three observed approach bins; never fill a missing pitch with zero.
   const gap=x[k-1]==null?1:0
   const pre=x.slice(k-3-gap,k-gap)
   if(!pre.every(valid)||!x.slice(k,k+2).every(valid)||!y.slice(k-3-gap,k+2).every(valid))continue
   const before=medianOf(pre),other=medianOf(y.slice(k-3-gap,k-gap))
   if(abs(before-other-base)>.65||pre.some(z=>abs(z-before)>1))continue
   const dir=Math.sign(x[k]-before)
   if(abs(x[k+1]-x[k])>2||abs(y[k+1]-y[k])>1.8)continue
   const rise=Math.min(...[k,k+1].map(j=>dir*(x[j]-before)))
   const diff=Math.min(...[k,k+1].map(j=>dir*(x[j]-y[j]-base)))
   if(rise<1.35||diff<1.25||Math.max(...x.slice(k,k+2).map(z=>abs(z-before)))>5.5)continue
   const peak=Math.max(...x.slice(k,k+2).map(z=>dir*(z-before)))
   const back=[k+2,k+3].find(j=>x.slice(k+2,j+1).every(valid)&&abs(x[j]-before)<.95&&peak-dir*(x[j]-before)>1.35)
   const end=lines.every(a=>a.slice(k+2,k+5).every(z=>z==null))
   if(!back&&!end)continue
   if(gap&&(!back||diff<1.8||!valid(x[back+1])||abs(x[back+1]-before)>.9))continue
   // Reject a similar turn displaced by up to 200 ms, or a simple early transition.
   const similar=[-2,-1,0,1,2].some(h=>{
    const group=y.slice(k+h,k+h+2)
    if(!group.every(valid))return false
    const high=Math.max(...group.map(z=>dir*(z-other)))
    return high>=peak-.85&&(end||y.slice(k+h+2,k+h+4).some(z=>valid(z)&&abs(z-other)<1))
   })
   if(similar)continue
   const score=diff+.25*rise
   if(!best||score>best.score)best={i,offset:k/10,dir,score,peak,back:!!back,mode:'vocals',local:true}
  }
 }
 return best||sustained(lines)
}
function localReport(s,plan,stable){
 const side=s.i?'B':'A',peer=s.i?'A':'B',a=time(plan.A+s.offset),b=time(plan.B+s.offset)
 if(s.bins)return [(s.i?b:a)+' · '+side+' 段人声延续得更久','对照 A '+a+' 与 B '+b+'。两段在相近的音高上停留，'+peer+' 的音高线先中断，'+side+' 多保持了一小段，收束得更缓。',s,'稳定音高多延续约 '+(s.bins/10).toFixed(1)+' 秒。弱声、气声也会使音高线中断，不能单靠曲线确认拖音。']
 const turn=s.dir>0?(s.back?'短暂上扬后回落':'在停顿前上扬'):(s.back?'短暂下探后回升':'在停顿前下落')
 const head=(s.i?b:a)+' · '+side+' 段人声'+turn
 const text='对照 A '+a+' 和 B '+b+'。两次演唱的大致走向相近，'+side+' 在这里多了一次'+(s.back?'快速的音高折返':'停顿前的音高变化')+'，比 '+peer+' 多了一点'+(s.dir>0?'跳动感。':'起伏感。')+(stable?'伴奏的响度和疏密相近，细微的变化更容易从人声里听出来。':'先单听人声，再切回原曲听这一处。')
 return [head,text,s,'以两段音级轮廓的估计偏移对齐。'+side+' 段相对前约 0.3 秒偏移约 '+s.peak.toFixed(1)+' 个半音。短时估计不能确定唱法或情绪。']
}
function passage(v,p,spot){
 const key=$('pairSpan').value,t=spot?.offset??Math.min(3,p.length/2)
 if(key==='15')return {from:0,end:15,raw:true,label:'原段起点'}
 if(key==='phrase'&&p.valid&&v?.every(x=>x.level>=-22&&x.trace?.length&&!x.bleed)){
  const lines=pairedLines(v,p),cuts=[]
  for(let j=0;j<=lines[0].length-3;j++){
   if(lines.every(a=>a.slice(j,j+3).every(z=>z==null)))cuts.push((j+1)/10)
  }
  const from=cuts.filter(x=>x<t-.45).at(-1),end=cuts.find(x=>x>t+.55)
  if(end-from>=1.5&&lines.every(a=>a.slice(Math.round(from*10),Math.round(end*10)).filter(Number.isFinite).length>=10))
   return {from,end,label:'按共同停顿估计乐句'}
 }
 const len=key==='detail'?4:key==='6'?6:p.length
 const from=Math.max(0,Math.min(p.length-len,t-len*.45))
 return {from,end:from+len,label:key==='phrase'?'句界不清 · 播放完整重叠区':p.valid?'已对齐':'按原段起点'}
}
function sideNote(key,title,a,b){
 if(Math.max(a.level,b.level)<-26)return '两段都偏弱，暂不判断变化。'
 if(Math.min(a.level,b.level)<-26)return (b.level>a.level?'B':'A')+' 段更清楚，另一段较弱。'
 const d=b.level-a.level,h=b.hits-a.hits
 const level=Math.abs(d)>=2?'B 的'+title+(d>0?'更突出。':'相对退后。'):'两段的'+title+'分量接近。'
 if(key==='guitar'&&Math.abs(b.bright-a.bright)>=.8)return level+(b.bright>a.bright?'B 的高频更突出，音色偏亮。':'B 的高频较少，音色偏暗。')
 if(key==='drums'||key==='music')return level+(Math.abs(h)>=5?(h>0?'B 的起音更密。':'B 的起音更疏。'):'起音疏密相近。')
 return level
}

// A longer voiced sustain is reported only between matched notes and common rests.
function sustained(lines){
 let best=null
 for(const i of [0,1]){
  const x=lines[i],y=lines[1-i]
  for(let k=5;k<x.length-9;k++){
   const same=y.slice(k-5,k).every((z,j)=>Number.isFinite(z)&&Number.isFinite(x[k-5+j])&&Math.abs(z-x[k-5+j])<.75)
   if(!same||y[k]!=null)continue
   const ref=medianOf(x.slice(k-4,k))
   let j=k
   while(j<x.length&&Number.isFinite(x[j])&&Math.abs(x[j]-ref)<.9)j++
   if(j-k<5||j-k>14||j+3>x.length||y.slice(k,j+3).some(z=>z!=null)||x.slice(j,j+3).some(z=>z!=null))continue
   if(!best||j-k>best.bins)best={i,offset:k/10,bins:j-k,mode:'vocals',local:true}
  }
 }
 return best
}
