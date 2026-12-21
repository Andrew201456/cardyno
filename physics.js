// SI units internally. Timestamps are epoch seconds.
const g=9.80665
export const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
export const mass=c=>c.weight+c.driver+c.load
export const ratios=c=>c.gears.trim().split(/[ ,/]+/).map(Number)
export function rpm(c,gear,v){
  const circumference=c.roll/1000 || Math.PI*(c.rim*.0254+2*c.width*c.aspect/100000)
  return 60*v*ratios(c)[gear-1]*c.final/circumference
}
export function power(c,e,v,a){
  const m=mass(c), angle=Math.atan(e.grade/100)
  const density=e.pressure*100/(287.05*(e.temp+273.15))
  const air=v+e.wind/3.6
  const road=m*g*(c.crr*Math.cos(angle)+Math.sin(angle))
  const drag=.5*density*c.cd*c.area*air*Math.abs(air)
  const wheel=((m+c.rot)*a+road+drag)*v
  const engine=wheel/(1-c.loss/100)
  const rev=e.lock ? rpm(c,e.gear,v) : null
  return {wheel:wheel/745.699872,kw:engine/1000,hp:engine/745.699872,ps:engine/735.49875,
    nm:rev?engine*30/(Math.PI*rev):null,rev}
}
function check(ok,msg){if(!ok)throw Error(msg)}
export function slope(fixes,distance){
  if(distance<150||fixes.length<7||fixes.some(p=>!Number.isFinite(p.alt)||!(p.vert>0&&p.vert<=3)))return null
  let d=0
  const x=fixes.map((p,i)=>{if(i)d+=(p.v+fixes[i-1].v)*(p.t-fixes[i-1].t)/2;return d})
  const y=fixes.map(p=>p.alt),mx=mean(x),my=mean(y)
  const b=mean(x.map((s,i)=>(s-mx)*(y[i]-my)))/mean(x.map(s=>(s-mx)**2))
  const err=Math.hypot(fixes[0].vert,fixes.at(-1).vert)/d
  if(err>.01||Math.abs(b)>.12||mean(y.map((h,i)=>(h-my-b*(x[i]-mx))**2))>1)return null
  return b*100
}
const motionIssue=m=>m.turn>10?'Μεταβολή κλίσης της βάσης':
  m.spin>24?'Γρήγορη περιστροφή του κινητού':
  Math.abs(m.x)>3?'Έντονη πλάγια επιτάχυνση':
  Math.abs(m.z)>16?'Έντονο διαμήκες χτύπημα':''
function cleanMotion(samples){
  const flags=samples.map(motionIssue), recent=[]
  let cleaned=0, accumulated=0
  const out=samples.slice()
  for(let i=0;i<samples.length;){
    if(!flags[i]){i++;continue}
    const start=i
    while(i<samples.length&&flags[i])i++
    const first=samples[start],last=samples[i-1],prev=samples[start-1],next=samples[i]
    const before=prev?first.t-prev.t:next?next.t-last.t:0
    const after=next?next.t-last.t:before
    const span=last.t-first.t+(before+after)/2
    const label=flags[i-1]
    check(span>0&&span<=.08&&(prev||next)&&before<.15&&after<.15,
      label+' ('+Math.round(span*1000)+' ms)')
    while(recent.length&&first.t-recent[0].t>1)accumulated-=recent.shift().span
    accumulated+=span
    check(accumulated<=.12,label+' (επαναλαμβανόμενα δείγματα)')
    recent.push({t:first.t,span})
    for(let j=start;j<i;j++){
      const left=prev||next,right=next||prev
      const w=prev&&next?(samples[j].t-prev.t)/(next.t-prev.t):0
      out[j]={...samples[j],x:left.x+(right.x-left.x)*w,z:left.z+(right.z-left.z)*w}
      cleaned++
    }
  }
  return {out,cleaned}
}
// Complementary filter: integrate longitudinal IMU between GPS anchors.
// Distribute endpoint residual over the interval to remove slow bias.
export function fuse(fixes,motion){
  check(fixes.length>=4,'Λίγα δείγματα GPS')
  const points=[],errors=[]
  const {out:usable,cleaned}=cleanMotion(motion.filter(m=>m.t>=fixes[0].t&&m.t<fixes.at(-1).t))
  let distance=0,sign=0
  for(let i=1;i<fixes.length;i++){
    const p=fixes[i-1],q=fixes[i],dt=q.t-p.t
    check(dt>0&&dt<=1.65&&[p,q].every(f=>f.acc>0&&f.acc<=18&&Number.isFinite(f.v)&&f.v>=0),'Κενό ή χαμηλή ακρίβεια GPS')
    const samples=usable.filter(m=>m.t>=p.t&&m.t<q.t)
    check(samples.length>=dt*12,'Ανεπαρκές δείγμα κίνησης')
    const avg=samples.reduce((sum,m,j)=>sum+m.z*((samples[j+1]?.t??q.t)-(j?m.t:p.t)),0)/dt
    const gps=(q.v-p.v)/dt
    if(!sign&&Math.abs(avg)>.35&&Math.abs(gps)>.35)sign=Math.sign(avg*gps)
    const s=sign||1
    errors.push(Math.abs(gps-s*avg))
    let v=p.v
    for(let j=0;j<samples.length;j++){
      const m=samples[j],t=j?m.t:p.t,h=(samples[j+1]?.t??q.t)-t
      check(h>0&&h<.2,'Κενό αισθητήρα')
      const a=gps+s*(m.z-avg),next=v+a*h
      points.push({t,a,v:Math.max(0,v),d:distance})
      distance+=Math.max(0,(v+next)/2)*h
      v=next
    }
    // Verify the weighted integral matches the GPS endpoint.
    check(Math.abs(v-q.v)<.4,'Ασταθής χρονισμός')
  }
  const last=fixes.at(-1)
  points.push({t:last.t,v:last.v,a:points.at(-1).a,d:distance})
  const error=Math.sqrt(mean(errors.map(x=>x*x)))
  check(sign&&error<1.25&&Math.max(...errors)<2.7,'Ασυμφωνία GPS και επιταχυνσιόμετρου')
  return {points,error,distance,cleaned}
}
function crossing(points,k,value){
  const i=points.findIndex(p=>p[k]>=value)
  check(i>0,'Δεν καταγράφηκε ολόκληρο το διάστημα')
  const p=points[i-1],q=points[i]
  return p.t+(q.t-p.t)*(value-p[k])/(q[k]-p[k])
}
export function analyze(c,env,fixes,motion){
  const {points,error,distance,cleaned}=fuse(fixes,motion)
  const auto=slope(fixes,distance)
  const e={...env,grade:env.auto&&auto!=null?auto:env.grade,estimatedGrade:env.auto&&auto!=null}
  const hz=(fixes.length-1)/(fixes.at(-1).t-fixes[0].t)
  const quality=!cleaned&&error<.45&&hz>=4&&fixes.every(p=>p.acc<=6)?'Υψηλή':'Μέτρια'
  let start
  if(e.from===0){
    check(fixes[0].v<.5,'Απουσιάζει ακίνητη εκκίνηση')
    const launch=points.find((p,i)=>p.a>.45&&points[i+1]?.a>.45&&points[i+2]?.a>.45&&p.v<.8)
    check(launch,'Ασαφής εκκίνηση')
    start=launch.t
  }else start=crossing(points,'v',e.from/3.6)
  const origin=points.find(p=>p.t>=start)
  const end=e.metres?crossing(points,'d',origin.d+e.metres):crossing(points,'v',e.to/3.6)
  const duration=end-start
  check(duration>0,'Μη έγκυρο διάστημα')
  const result={e,quality,duration,hz,error,filteredImu:cleaned,secondsError:1/hz}
  if(e.perf)return result
  check(duration>=3&&fixes.filter(p=>p.t>=start&&p.t<=end).length>=3,'Πολύ σύντομο πέρασμα για τη συχνότητα GPS')
  const data=points.filter(p=>p.t>=start&&p.t<=end)
  // Time-window least squares derivative, independent of sample count.
  const curve=data.map(p=>{
    const window=points.filter(q=>Math.abs(p.t-q.t)<=.36)
    const center=mean(window.map(q=>q.t)),speed=mean(window.map(q=>q.v))
    const a=mean(window.map(q=>(q.t-center)*(q.v-speed)))/mean(window.map(q=>(q.t-center)**2))
    return {t:p.t-start,v:p.v,a,raw:p.a,...power(c,e,p.v,a)}
  })
  check(curve.every(p=>p.a>.05&&p.a<13&&p.ps>0&&(!p.rev||p.rev<=c.limit*1.04)),'Διακοπή επιτάχυνσης, αλλαγή σχέσης ή ασύμβατες RPM')
  const peak=key=>curve.reduce((p,q)=>p[key]>q[key]?p:q)
  const best=peak('ps'),torque=peak('nm')
  // Sensitivity scenario, not a statistical confidence interval.
  const high=power({...c,weight:c.weight+mass(c)*.02,loss:c.loss+3,crr:c.crr+.003,cd:c.cd*1.1},
    {...e,grade:e.grade+1,wind:e.wind+5},best.v+.3,best.a+Math.max(error,.2))
  return {...result,curve,best,torque,maxG:peak('a').a/g,perTon:best.ps*1000/mass(c),uncertainty:high.ps-best.ps}
}

// GPS-only mode: no IMU, no fabricated speed samples. Boundary interpolation
// gives indicative timing without requiring high-frequency GNSS.
export function analyzeGPS(c,env,points,maxGap){
  const duration=points.at(-1).t-points[0].t
  check(duration>0,'Δεν καταγράφηκαν και τα δύο όρια ταχύτητας.')
  const hz=maxGap>0?1/maxGap:(points.length-1)/duration
  const result={e:{...env,auto:false,estimatedGrade:false},source:'gps',quality:'Ενδεικτική · GPS μόνο',
    duration,hz,secondsError:maxGap||duration,error:null}
  if(env.perf)return result
  if(points.length<3||!Number.isFinite(c?.weight)||c.weight<=0){
    return {...result,powerUnavailable:'Ο χρόνος καταγράφηκε. Δεν υπάρχουν αρκετά δείγματα GPS για εκτίμηση ισχύος.'}
  }
  const curve=points.map((p,i)=>{
    const l=points[Math.max(0,i-1)],r=points[Math.min(points.length-1,i+1)]
    const a=(r.v-l.v)/(r.t-l.t)
    return {t:p.t-points[0].t,v:p.v,a,raw:a,...power(c,env,p.v,a)}
  }).filter(p=>[p.ps,p.a].every(Number.isFinite))
  const positive=curve.filter(p=>p.ps>0)
  if(positive.length<2)return {...result,powerUnavailable:'Χρόνος GPS διαθέσιμος, χωρίς αρκετά δείγματα για εκτίμηση ισχύος.'}
  const peak=key=>positive.reduce((p,q)=>p[key]>q[key]?p:q)
  const best=peak('ps'),torque=peak('nm')
  return {...result,curve,best,torque,maxG:peak('a').a/g,perTon:best.ps*1000/mass(c),uncertainty:null}
}
