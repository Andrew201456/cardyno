import {mean,analyze,rpm} from './physics.js'
const now=()=>Date.now()/1000
const stamp=t=>t>1e12?t/1000:(performance.timeOrigin+t)/1000
const speedOK=p=>Number.isFinite(p?.v)&&p.v>=0
const fixOK=p=>Number.isFinite(p?.acc)&&p.acc>0&&p.acc<=18&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)
const metres=(p,q)=>Math.hypot((q.lat-p.lat)*111195,(q.lon-p.lon)*111195*Math.cos(q.lat*Math.PI/180))
const pairOK=(p,q)=>fixOK(p)&&fixOK(q)&&speedOK(p)&&speedOK(q)&&q.t>p.t&&q.t-p.t<=1.65
export class Recorder{
  fixes=[];motion=[];phase='ready';closed=false;armReady=false
  constructor(update,finish,env={}){
    this.update=update;this.finish=finish;this.env=env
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
    const prev=this.fixes.at(-1),q={t,v:c.speed,acc:c.accuracy,alt:c.altitude,vert:c.altitudeAccuracy,lat:c.latitude,lon:c.longitude}
    if(!Number.isFinite(t)||t<=prev?.t)return
    this.fixes.push(q)
    if(this.phase!=='record')this.fixes=this.fixes.slice(-12)
    if(!['armed','record'].includes(this.phase))return
    const e=this.env
    if(this.phase==='armed'){
      const limit=e.from?e.from/3.6:.55
      // An unknown speed while waiting is not a zero or an anchor.
      if(!speedOK(q)||q.v<limit)return
      if(!pairOK(prev,q)||prev.v>=limit)return this.abort('Δεν καταγράφηκε η αρχή του διαστήματος με έγκυρη ταχύτητα GPS')
      const lead=this.fixes.at(-3)
      if(!e.from&&(!pairOK(lead,prev)||lead.v>=.5||prev.v>=.5))
        return this.abort('Λείπει έγκυρη ταχύτητα GPS στην ακίνητη εκκίνηση')
      this.fixes=this.fixes.slice(e.from?-2:-3)
      this.phase='record';this.distance=0
      if(!e.from)this.distance+=(prev.t-lead.t)*(prev.v+lead.v)/2
    }
    if(!pairOK(prev,q))return this.abort('Απώλεια ταχύτητας ή ακρίβειας GPS')
    if(metres(prev,q)>Math.max(q.v,prev.v)*(q.t-prev.t)+q.acc+prev.acc+5)return this.abort('Άλμα θέσης GPS')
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
    const speedOK=p=>Number.isFinite(p?.v)&&p.v>=0
    const accuracyOK=p=>Number.isFinite(p?.acc)&&p.acc>=0&&p.acc<=18
    const age=t-(this.last?.t??-Infinity)
    const imuReady=this.rate>=15&&(this.gyro||this.angle?.t>t-1)
    const positionIssue=!this.last?'Δεν έχει φτάσει σήμα GPS':
      age>=1.6?'Το τελευταίο δείγμα GPS είναι παλιό':
      !fixOK(this.last)?'Χρειάζεται ακριβής θέση GPS (έως 18 m)':
      f.length<(this.phase==='record'?2:3)||this.hz<=.61?'Αργές ενημερώσεις GPS':
      !f.every(fixOK)?'Αναμονή για συνεχόμενες ακριβείς θέσεις GPS':
      !imuReady?'Αναμονή για επιταχυνσιόμετρο ή προσανατολισμό':''
    this.good=!positionIssue&&f.every(speedOK)
    const recent=f.slice(-3)
    const stationary=m.length>=30&&m.at(-1).t-m[0].t>=1&&m.filter(p=>Math.abs(p.z)<.65&&Math.abs(p.x)<.65&&(p.spin==null||p.spin<5)).length/m.length>=.95
    const aligned=m.length>0&&Math.abs(mean(m.map(p=>p.tilt)))<3.4
    const moving=recent.some((p,i)=>speedOK(p)&&p.v>=.5||i>0&&recent.slice(0,i).some(q=>metres(q,p)>7))
    this.readyIssue=positionIssue||
      (this.phase==='ready'?(moving?'Σταμάτησε το όχημα':
        !aligned?'Στερέωσε το κινητό κατακόρυφα':!stationary?'Περίμενε να σταθεροποιηθεί το κινητό':
        !this.env.from&&!this.good?'Η εκκίνηση από 0 χρειάζεται ένδειξη ταχύτητας GPS. Δοκίμασε διάστημα που αρχίζει πάνω από 0.':''):
        this.phase==='armed'&&!speedOK(this.last)?'Αναμονή για μέτρηση ταχύτητας GPS':'')
    this.armReady=this.phase==='ready'&&!this.readyIssue
    this.restMotion=m
    if(this.phase==='armed'&&(age>=3||!imuReady||t-this.armedAt>180)||
       this.phase==='record'&&(!this.good||t-this.armedAt>180))
      return this.abort('Λήξη χρόνου ή ανεπαρκής ροή αισθητήρων')
    this.update(this)
  }
  arm(c,e){
    this.tick()
    if(!this.armReady)return false
    this.bias=mean(this.restMotion.map(p=>p.z));this.base=this.angle
    this.car=c;this.env=e;this.armedAt=now();this.phase='armed'
    globalThis.navigator?.vibrate?.(80)
    this.update(this)
    return true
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
