import {analyzeGPS} from './physics.js'

const lerp=(a,b,f)=>a+(b-a)*f
const atSpeed=(a,b,v)=>{
  const f=(v-a.v)/(b.v-a.v)
  return {t:lerp(a.t,b.t,f),v,alt:null,vert:null}
}

export class Recorder{
  phase='armed';closed=false;points=[];distance=0
  constructor(update,finish,env,car){
    this.update=update;this.finish=finish;this.env=env;this.car=car
  }
  open(){
    if(!navigator.geolocation)return this.abort('Η συσκευή δεν παρέχει GPS.')
    this.watch=navigator.geolocation.watchPosition(this.onGPS,error=>{
      if(error.code===1)return this.abort('Δώσε άδεια τοποθεσίας στο CarDyno.')
      this.waiting=true;this.update(this)
    },{enableHighAccuracy:true,maximumAge:0,timeout:15000})
    navigator.wakeLock?.request('screen').then(lock=>{if(this.closed)lock.release();else this.lock=lock}).catch(()=>{})
    document.addEventListener('visibilitychange',this.visible)
  }
  visible=()=>{if(document.hidden)this.abort('Η εφαρμογή έκλεισε πριν ολοκληρωθεί η εγγραφή.')}
  onGPS=({coords:c,timestamp})=>{
    if(this.closed||this.phase==='process')return
    const t=timestamp/1000
    if(!Number.isFinite(t)||t<=(this.last?.t??-Infinity))return
    this.last={t,v:Number.isFinite(c.speed)&&c.speed>=0?c.speed:null,acc:c.accuracy,alt:c.altitude,vert:c.altitudeAccuracy}
    this.waiting=false
    if(this.last.v===null){this.update(this);return}
    const q=this.last,p=this.previous
    this.previous=q
    if(!p){this.update(this);return}
    if(this.phase==='armed'){
      const limit=this.env.from>0?this.env.from/3.6:.5
      if(p.v>=limit||q.v<limit){this.update(this);return}
      this.points=[atSpeed(p,q,limit)]
      this.phase='record'
      this.startedAt=Date.now()
      this.update(this)
      globalThis.navigator?.vibrate?.(150)
    }
    this.maxGap=Math.max(this.maxGap||0,q.t-p.t)
    const a=this.points.at(-1),d=(q.t-a.t)*(q.v+a.v)/2
    if(this.env.metres&&this.distance+d>=this.env.metres){
      // Integrate the linear speed segment up to the exact distance crossing.
      let lo=0,hi=1
      for(let i=0;i<32;i++){
        const f=(lo+hi)/2,part=f*(q.t-a.t)*(a.v+lerp(a.v,q.v,f))/2
        if(this.distance+part<this.env.metres)lo=f;else hi=f
      }
      const f=(lo+hi)/2
      this.points.push({t:lerp(a.t,q.t,f),v:lerp(a.v,q.v,f)})
      this.complete()
    }else if(!this.env.metres&&q.v>=this.env.to/3.6){
      this.points.push(atSpeed(a,q,this.env.to/3.6))
      this.complete()
    }else{
      if(q.t>a.t)this.points.push(q)
      this.distance+=d
      this.update(this)
    }
  }
  complete(){
    this.phase='process'
    setTimeout(()=>{
      if(this.closed)return
      this.update(this)
      try{
        const result=analyzeGPS(this.car,this.env,this.points,this.maxGap)
        this.close();this.finish(result)
      }catch(err){this.abort(err.message)}
    },Math.max(0,800-(Date.now()-this.startedAt)))
  }
  abort(error){if(!this.closed){this.close();this.finish(null,error)}}
  close(){
    this.closed=true
    if(this.watch!=null)navigator.geolocation.clearWatch(this.watch)
    globalThis.document?.removeEventListener('visibilitychange',this.visible)
    this.lock?.release()
  }
}
