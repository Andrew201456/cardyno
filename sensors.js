import {mean,analyze,rpm} from './physics.js'
const now=()=>Date.now()/1000
const stamp=t=>t>1e12?t/1000:(performance.timeOrigin+t)/1000
export class Recorder{
  fixes=[];motion=[];phase='check';bad='';closed=false
  constructor(update,finish){
    this.update=update;this.finish=finish
  }
  async open(){
    try{
      if(!isSecureContext||!navigator.geolocation||!window.DeviceMotionEvent)throw Error('Χρειάζεται HTTPS, GPS και Device Motion')
      const consent=await Promise.all([window.DeviceMotionEvent,window.DeviceOrientationEvent].map(api=>api?.requestPermission?.()??'granted'))
      if(consent[0]!=='granted')throw Error('Δεν δόθηκε άδεια κίνησης')
      if(this.closed)return
      addEventListener('devicemotion',this.onMotion)
      addEventListener('deviceorientation',this.onOrientation)
      document.addEventListener('visibilitychange',this.visible)
      this.watch=navigator.geolocation.watchPosition(this.onGPS,()=>this.abort('Αδυναμία GPS. Έλεγξε άδεια ακριβούς τοποθεσίας και σήμα.'),{enableHighAccuracy:true,maximumAge:0,timeout:18000})
      this.timer=setInterval(()=>this.tick(),250)
      navigator.wakeLock?.request('screen').then(lock=>{if(this.closed)lock.release();else this.lock=lock}).catch(()=>{})
    }catch(err){this.abort(err.message)}
  }
  visible=()=>{if(document.hidden)this.abort('Η εφαρμογή πέρασε στο παρασκήνιο')}
  onOrientation=ev=>{
    if(Number.isFinite(ev.beta)&&Number.isFinite(ev.gamma))this.angle={b:ev.beta,r:ev.gamma,t:now()}
  }
  onMotion=ev=>{
    const a=ev.acceleration,r=ev.rotationRate,h=ev.accelerationIncludingGravity
    if(![a?.x,a?.z,h?.z].every(Number.isFinite))return
    const t=stamp(ev.timeStamp)
    if(t<=this.motion.at(-1)?.t)return
    const gyro=[r?.alpha,r?.beta,r?.gamma].every(Number.isFinite)
    const turn=this.base&&this.angle?Math.max(Math.abs(this.angle.b-this.base.b),Math.abs(this.angle.r-this.base.r)):0
    this.motion.push({t,x:a.x,z:a.z-(this.bias||0),tilt:h.z,spin:gyro?Math.hypot(r.alpha,r.beta,r.gamma):null,turn})
    if(this.phase!=='record'&&this.motion.length>2400)this.motion.splice(0,600)
  }
  onGPS=pos=>{
    const c=pos.coords,t=stamp(pos.timestamp)
    if(t<=this.fixes.at(-1)?.t)return
    const prev=this.fixes.at(-1)
    if(prev&&this.phase==='record'){
      const north=(c.latitude-this.lat)*111195,east=(c.longitude-this.lon)*111195*Math.cos(c.latitude*Math.PI/180)
      if(Math.hypot(north,east)>Math.max(0,c.speed,prev.v)*(t-prev.t)+c.accuracy+prev.acc+5)return this.abort('Άλμα θέσης GPS')
    }
    this.lat=c.latitude;this.lon=c.longitude
    this.fixes.push({t,v:c.speed,acc:c.accuracy,alt:c.altitude,vert:c.altitudeAccuracy})
    if(this.phase!=='record')this.fixes=this.fixes.slice(-12)
    if(!['armed','record'].includes(this.phase))return
    if(!Number.isFinite(c.speed)||c.accuracy>18||!prev||t-prev.t>1.65)return this.abort('Απώλεια ταχύτητας ή ακρίβειας GPS')
    const e=this.env
    if(this.phase==='armed'){
      if(c.speed<=(e.from?e.from/3.6:.55))return
      this.fixes=this.fixes.slice(e.from?-2:-3)
      this.phase='record';this.distance=0
      if(!e.from&&this.fixes.length===3)this.distance+=(prev.t-this.fixes[0].t)*(prev.v+this.fixes[0].v)/2
    }
    this.distance+=(c.speed+prev.v)*(t-prev.t)/2
    if(e.metres?this.distance>e.metres+8:c.speed*3.6>=e.to){
      this.phase='process';this.update(this)
      setTimeout(()=>{
        if(this.closed)return
        try{
          const result=analyze(this.car,e,this.fixes,this.motion)
          this.close();this.finish(result)
        }catch(err){this.abort(err.message)}
      },350)
    }else if(c.speed<prev.v-1.5||t-this.fixes[0].t>90)this.abort('Το πέρασμα διακόπηκε')
  }
  tick(){
    const t=now(),m=this.motion.filter(p=>p.t>t-2),f=this.fixes.slice(-4)
    this.last=f.at(-1);this.rate=m.length/2;this.gyro=m.at(-1)?.spin!=null
    this.hz=f.length>1?(f.length-1)/(f.at(-1).t-f[0].t):0
    this.good=f.length>=(this.phase==='record'?2:3)&&f.every(p=>Number.isFinite(p.v)&&p.acc<=18)&&t-this.last.t<1.6&&this.hz>.61&&this.rate>=15
      &&(this.gyro||this.angle?.t>t-1)
    this.stationary=this.good&&this.last.v<.5
    this.stable=m.length>0&&m.filter(p=>Math.abs(p.z)<.65&&Math.abs(p.x)<.65&&(p.spin==null||p.spin<5)).length/m.length>=.95
    this.aligned=m.length>0&&Math.abs(mean(m.map(p=>p.tilt)))<3.4
    this.still=this.stationary&&this.stable&&this.aligned
    if(this.phase==='cal'){
      if(!this.still)this.since=t
      if(this.still&&t-this.since>=3){
        this.bias=mean(m.map(p=>p.z));this.base=this.angle
        this.phase='gear'
      }
    }
    if(['armed','record'].includes(this.phase)&&(!this.good||t-this.armedAt>180))return this.abort('Λήξη χρόνου ή ανεπαρκής ροή αισθητήρων')
    this.update(this)
  }
  calibrate(){this.phase='cal';this.since=now()}
  arm(c,e){
    if(!this.still)return this.abort('Η όπλιση απαιτεί ακινησία και καλό GPS')
    this.car=c;this.env=e;this.armedAt=now();this.phase='armed'
    navigator.vibrate?.(80)
  }
  liveRPM(){return this.env?.lock&&this.last?.v!=null?rpm(this.car,this.env.gear,this.last.v):null}
  abort(msg){this.close();this.finish(null,msg)}
  close(){
    this.closed=true;clearInterval(this.timer)
    if(this.watch!=null)navigator.geolocation.clearWatch(this.watch)
    removeEventListener('devicemotion',this.onMotion)
    removeEventListener('deviceorientation',this.onOrientation)
    document.removeEventListener('visibilitychange',this.visible)
    this.lock?.release()
  }
}
