import test from 'node:test'
import assert from 'node:assert/strict'
import {Recorder} from './sensors.js'

const base=1_800_000_000
const car={weight:900,driver:80,load:20,rot:0,loss:20,cd:0,area:2,crr:0,roll:2000,gears:'3 2 1',final:4,limit:8000}
const env={pressure:1013.25,temp:15,wind:0,grade:0,gear:3,lock:true,from:36,to:72}

async function fixture(fn,opts={}){
 const run={...env,...opts}
 let finish
 const done=new Promise(resolve=>{finish=resolve})
 const r=new Recorder(()=>{},(result,error)=>finish({result,error}),run)
 r.close=()=>{r.closed=true}
 const original=Date.now
 const clock=t=>{Date.now=()=>(base+t)*1000}
 const gps=(t,v,d=0,accuracy=2)=>{
  clock(t)
  r.onGPS({timestamp:(base+t)*1000,coords:{speed:v,accuracy,latitude:38+d/111195,longitude:21}})
 }
 const motion=(from,to,z=0,tilt=0,spin=0,jolt=false)=>{
  const a={x:0,y:-z*Math.sin(tilt),z:z*Math.cos(tilt)}
  const g={x:0,y:9.81*Math.cos(tilt),z:9.81*Math.sin(tilt)}
  for(let i=from*60;i<to*60;i++){
   const spike=jolt&&i===420?8:0
   r.onMotion({timeStamp:(base+i/60)*1000,acceleration:{...a,x:spike},
    accelerationIncludingGravity:{x:spike+g.x,y:a.y+g.y,z:a.z+g.z},rotationRate:{alpha:0,beta:spin,gamma:0}})
  }
 }
 const park=({speed=null,d=0,tilt=0,spin=0}={})=>{
  for(let t=0;t<=3;t++)gps(t,speed,d*t)
  motion(1,3,0,tilt,spin)
  clock(3)
  r.tick()
 }
 try{await fn({r,run,done,clock,gps,motion,park})}finally{Date.now=original}
}
for(const tilt of [0,Math.PI*.3,Math.PI*.5])test('full rolling run without parked speed at tilt '+tilt,()=>fixture(async({r,run,done,gps,motion,park})=>{
 park({tilt})
 assert.equal(r.phase,'ready')
 assert.equal(r.arm(car,run),true)
 gps(4,null)
 assert.equal(r.phase,'armed')
 motion(4,13,2,tilt,0,true)
 for(let t=5;t<=12;t++){
  const n=t-5
  gps(t,8+2*n,8*n+n*n)
  r.tick()
 }
 const {result,error}=await done
 assert.equal(error,undefined)
 assert.equal(result.duration,5)
 assert.ok(result.best.kw>0)
 assert.equal(result.filteredImu,1)
 assert.ok(r.fixes.every(p=>Number.isFinite(p.v)))
}))
test('missing lower speed anchor rejects instead of inventing a launch',()=>fixture(async({r,run,done,gps,park})=>{
 park()
 assert.equal(r.arm(car,run),true)
 gps(4,null)
 gps(5,12)
 assert.match((await done).error,/αρχή του διαστήματος/)
}))
test('loss of speed once recording begins rejects the run',()=>fixture(async({r,run,done,gps,park})=>{
 park()
 assert.equal(r.arm(car,run),true)
 gps(4,8)
 gps(5,10,9)
 assert.equal(r.phase,'record')
 gps(6,null)
 assert.match((await done).error,/Απώλεια ταχύτητας/)
}))
test('motion, displacement, rotating mount and stale GPS each block arming',()=>fixture(async({r,run,clock,park})=>{
 park({speed:1})
 assert.equal(r.arm(car,run),false)
 r.fixes=[];r.motion=[];park({d:4})
 assert.equal(r.arm(car,run),false)
 r.fixes=[];r.motion=[];park({spin:8})
 assert.equal(r.arm(car,run),false)
 r.fixes=[];r.motion=[];park();clock(7)
 assert.equal(r.arm(car,run),false)
}))
test('standing-start mode does not treat unknown speed as zero',()=>fixture(async({r,run,park})=>{
 park()
 assert.equal(r.arm(car,run),false)
 assert.match(r.readyIssue,/εκκίνηση από 0/)
 r.fixes=[];r.motion=[];park({speed:0})
 assert.equal(r.arm(car,run),true)
},{from:0,perf:true}))
