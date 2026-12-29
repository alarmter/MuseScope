$('download').onclick=()=>{
 const c=document.createElement('canvas');c.width=1200;c.height=4400
 const ctx=c.getContext('2d'),ink='#191d2d',blue='#364bb8',rust='#ae421b',paper='#f7f5ef'
 const box=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
 const print=(s,x,y,size,color=ink,bold=500)=>{
  ctx.font=bold+' '+size+'px "Microsoft YaHei", sans-serif'
  ctx.fillStyle=color;ctx.fillText(s,x,y)
 }
 let y=204
 function paragraph(s,size=32,color=ink,bold=500,x=76){
  print('',x,y,size,color,bold)
  let line=''
  for(const ch of s.replace(/\s+/gu,' ')){
   if(ctx.measureText(line+ch).width>1104-x&&!/[。，、！？；：）】”]/u.test(ch)){ctx.fillText(line,x,y);y+=size*1.55;line=''}
   line+=ch
  }
  ctx.fillText(line,x,y);y+=size*1.55
 }
 const line=()=>{box(76,y,1048,2,'#dcdad3');y+=70}
 box(0,0,1200,4400,paper);box(0,0,1200,125,blue)
 print('MuseScope   /   回响',76,79,42,paper,700)
 print('L I S T E N I N G    N O T E S',715,77,22,paper)
 ctx.beginPath();ctx.arc(1094,63,30,0,2*Math.PI);ctx.fillStyle='#ff8251';ctx.fill()
 paragraph($('title').textContent,49,ink,700)
 paragraph($('artist').textContent+'    /    '+time(song.duration),27,blue)
 y+=12
 for(const s of atlas.spans){
  const x=76+1048*s.a/song.duration,w=1048*(s.b-s.a)/song.duration
  box(x,y,Math.max(1,w-3),52,[blue,rust,ink][s.group]||'#deddd7')
  if(w>28)print(s.group>=0?String(s.group+1):w>65?s.text:'',x+6,y+35,23,s.group>=0?paper:ink)
 }
 y+=74;ctx.beginPath()
 atlas.drive.forEach((d,i)=>ctx.lineTo(76+1048*i/(atlas.drive.length-1),y+125*(1-d)))
 ctx.strokeStyle=blue;ctx.lineWidth=4;ctx.stroke()
 for(const [t,color] of [[anchor,blue],[target,rust]])if(t>=0)box(76+1048*t/song.duration,y+130,1048*15/song.duration,7,color)
 y+=182
 paragraph('同编号标记主题呼应   ·   曲线表示听觉张力，依据强弱、起音及明亮度估算',25,blue)
 if(anchor<0||$('withData').checked){y+=12;paragraph($('arcText').textContent)}y+=10
 if(anchor>=0){
  line()
  paragraph('A   '+time(anchor)+' – '+time(anchor+15)+(target<0?'':'       /       B   '+time(target)+' – '+time(target+15)),30,rust,700)
  const [title,body,spot,proof]=reportFor(cacheParts.get(cellKey()))
  y+=14;paragraph(title,40,blue,700);paragraph(body)
  const rows=cacheParts.get(cellKey())
  const ensemble=jointNote(rows)
  if(ensemble){y+=8;paragraph(ensemble,28,ink)}
  if(spot){
   y+=8;paragraph('回听 · '+modeName[spot.mode]+'　A '+time(syncPlan().A+spot.offset)+'　↔　B '+time(syncPlan().B+spot.offset)+(spot.local?'　建议 0.8 倍速':''),26,rust,700)
  }
  if(rows&&!$('withData').checked)paragraph('声部为模型估计，可能存在串音。',23,rust)
  if($('withData').checked&&rows){
   if(proof)paragraph(proof,25,blue)
   y+=14;line()
   for(const r of rows.slice(0,5)){print(r.title,76,y,29,blue,700);paragraph(r.note+(r.measure||""),29,ink,500,218);y+=10}
   paragraph('声部由模型估计，存在串音。延音层包含持续伴奏，电子音色仅作线索。',24,rust)
  }
 }
 if(personalPeak!==null)paragraph('我的情感高潮　'+time(personalPeak),30,rust,700)
 const {feeling,note}=entry()
 if(feeling||note.trim()){
  y+=12;line();paragraph('我的听感'+(feeling?'    /    B 相比 A · '+feeling:''),30,rust,700)
  if(note.trim())paragraph(note)
 }
 y+=26;box(76,y,1048,2,ink);print('M U S E S C O P E    /    RC11',76,y+56,23,blue,700)
 print('结构边界为估计值    ·    本机赏析',759,y+56,23)
 const out=document.createElement('canvas');out.width=1200;out.height=Math.ceil(y+108)
 out.getContext('2d').drawImage(c,0,0)
 const name=$('title').textContent.replace(/[\\/:*?"<>|]/g,'_')
 out.toBlob(blob=>{
  if(!blob)return msg('图片生成失败。')
  const a=document.createElement('a');a.download='回响 - '+name+'.png';a.href=URL.createObjectURL(blob)
  a.click();msg('图片已生成，请在浏览器下载列表查看。');setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 })
}
