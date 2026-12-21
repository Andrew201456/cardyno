import {power} from './physics.js'
function save(blob,ext){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download='CarDyno-'+Date.now()+'.'+ext
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
// Single-page PDF with an embedded JPEG of the plotted canvas.
function pdf(canvas){
  const jpeg=Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.98).split(',')[1]),x=>x.charCodeAt(0))
  const parts=[],offsets=[]
  let size=0
  function add(data){parts.push(data);size+=data.length}
  function obj(body){offsets.push(size);add(offsets.length+' 0 obj\n'+body+'\nendobj\n')}
  add('%PDF-1.4\n')
  obj('<< /Type /Catalog /Pages 2 0 R >>')
  obj('<< /Type /Pages /Count 1 /Kids [3 0 R] >>')
  const h=Math.round(720*canvas.height/canvas.width)
  obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 '+h+'] /Resources << /XObject << /Graph 5 0 R >> >> /Contents 4 0 R >>')
  const stream='q 720 0 0 '+h+' 0 0 cm /Graph Do Q'
  obj('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream')
  offsets.push(size)
  add('5 0 obj\n<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /Width '+canvas.width+' /Height '+canvas.height+' /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n')
  add(jpeg);add('\nendstream\nendobj\n')
  const xref=size
  add('xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+xref+'\n%%EOF')
  save(new Blob(parts,{type:'application/pdf'}),'pdf')
}
export function chart(runs){
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
  const rev=runs.every(r=>r.best.rev)
  const x=p=>rev?p.rev:p.v*3.6
  const all=runs.flatMap(r=>r.curve)
  const min=all.reduce((a,p)=>Math.min(a,x(p)),Infinity),max=all.reduce((a,p)=>Math.max(a,x(p)),0)
  let zoom=1,left=min,mark,drag,raw=false
  const span=()=>(max-min)/zoom
  function draw(){
    const w=canvas.clientWidth,h=320,l=40,b=273,width=w-80
    canvas.width=w*3;canvas.height=h*3;ctx.scale(3,3)
    const X=p=>l+(x(p)-left)/span()*width
    ctx.fillStyle='#111419';ctx.fillRect(0,0,w,h)
    function label(str,x,y,color='#b5bdcc',align='center'){
      ctx.font='bold 11px Arial';ctx.textAlign=align;ctx.fillStyle=color;ctx.fillText(str,x,y)
    }
    function line(x,y,u,v,color='#30343d'){
      ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke()
    }
    const series=runs.map(r=>raw?r.curve.map(p=>({...p,...power(r.car,r.e,p.v,p.raw)})):r.curve)
    label('CarDyno   /   '+(raw?'RAW':'FILTERED')+'   •   '+new Date(runs[0].date).toLocaleDateString('el'),w/2,18)
    for(let i=0;i<=4;i++){
      const a=l+i*width/4,y=b-i*50
      line(a,b,a,73);line(l,y,w-l,y)
      label((left+i*span()/4).toFixed(rev?0:1),a,b+17)
    }
    label(rev?'RPM':'km/h',w/2,310)
    const selected=mark==null?null:series[0].reduce((a,p)=>Math.abs(X(p)-mark)<Math.abs(X(a)-mark)?p:a)
    if(selected){line(X(selected),73,X(selected),b,'white');label(x(selected).toFixed(0),w/2,55,'white')}
    for(const [key,color,unit,right] of [['ps','#ff4856','PS',false],['nm','#53a9ff','Nm',true]]){
      if(right&&!rev)continue
      const top=Math.max(1,series.flat().reduce((a,p)=>Math.max(a,p[key]),0)*1.08)
      const Y=p=>b-200*p[key]/top
      for(let i=0;i<=4;i++)label((top*i/4).toFixed(0),right?w-18:18,b-i*50+4,color)
      label(unit+' '+(selected?selected[key].toFixed(1):'↑ '+(right?runs[0].torque:runs[0].best)[key]?.toFixed(1)),right?w-l:l,48,color,right?'right':'left')
      ctx.save();ctx.beginPath();ctx.rect(l,73,width,200);ctx.clip()
      series.forEach((s,i)=>{
        ctx.setLineDash(i?[i*3,4]:[]);ctx.globalAlpha=i?.65:1;ctx.strokeStyle=color;ctx.lineWidth=i?1.6:2.5
        ctx.beginPath();s.forEach(p=>ctx.lineTo(X(p),Y(p)));ctx.stroke()
      })
      if(selected){
        ctx.setLineDash([]);line(l,Y(selected),w-l,Y(selected),color)
        ctx.beginPath();ctx.arc(X(selected),Y(selected),4,0,7);ctx.fillStyle=color;ctx.fill()
      }
      ctx.restore()
    }
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.offsetX,left];mark=e.offsetX;draw()}
  canvas.onpointermove=e=>{
    if(drag&&zoom>1)left=Math.max(min,Math.min(max-span(),drag[1]+(drag[0]-e.offsetX)*span()/(canvas.clientWidth-80)))
    mark=Math.max(40,Math.min(canvas.clientWidth-40,e.offsetX));draw()
  }
  canvas.onlostpointercapture=()=>drag=null
  document.querySelector('#tools').onclick=e=>{
    const op=e.target.dataset.op
    if(!op)return
    if(op==='PNG')return canvas.toBlob(b=>save(b,'png'))
    if(op==='PDF')return pdf(canvas)
    if(op==='CSV'){
      const rows=['date,seconds,kmh,rpm,raw_a_m_s2,filtered_a_m_s2,PS,HP,kW,WHP,Nm,raw_PS,raw_Nm']
      for(const r of runs)for(const p of r.curve){
        const q=power(r.car,r.e,p.v,p.raw)
        rows.push([new Date(r.date).toISOString(),p.t,p.v*3.6,p.rev,p.raw,p.a,p.ps,p.hp,p.kw,p.wheel,p.nm,q.ps,q.nm].join(','))
      }
      return save(new Blob([rows.join('\n')],{type:'text/csv'}),'csv')
    }
    if(op==='raw'){raw=!raw;e.target.textContent=raw?'Φίλτρο':'Raw'}
    else{
      const center=left+span()/2
      zoom=Math.min(16,Math.max(1,zoom*(op==='+'?2:.5)))
      left=Math.max(min,Math.min(max-span(),center-span()/2))
    }
    mark=null;draw()
  }
  draw()
  window.onresize=draw
}
