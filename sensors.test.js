import test from 'node:test'
import assert from 'node:assert/strict'
import {Recorder} from './sensors.js'

const base=1_800_000_000
function simulate(samples,{tilt=1,start=4,until=10,imu=true}={}){
 const recorder=new Recorder(()=>{},()=>{})
 const original=Date.now
 const byTime=new Map(samples.map(([t,v,acc=2])=>[t,{v,acc}]))
 let completedAt=null,allowedWhileWaiting=false
 try{
  for(let t=0;t<=until;t+=.25){
   Date.now=()=>(base+t)*1000
   const gps=byTime.get(t)
   if(gps)recorder.onGPS({timestamp:(base+t)*1000,coords:{speed:gps.v,accuracy:gps.acc,latitude:38,longitude:21}})
   if(imu)for(let i=14;i>=0;i--)recorder.motion.push({t:base+t-i/60,x:0,z:0,tilt,spin:0})
   if(t===start)recorder.calibrate()
   recorder.tick()
   if(recorder.phase==='gear'&&completedAt===null){completedAt=t;allowedWhileWaiting=recorder.still}
  }
 }finally{Date.now=original}
 return {recorder,completedAt,allowedWhileWaiting}
}
const seq=Array.from({length:11},(_,t)=>t)
test('parked 1 Hz GPS completes calibration, not before three seconds',()=>{
 const {completedAt,recorder}=simulate(seq.map(t=>[t,0]))
 assert.ok(completedAt>=7&&completedAt<=8)
 assert.equal(recorder.still,true)
})
test('isolated missing speed does not restart calibration or weaken the arming gate',()=>{
 const {completedAt,allowedWhileWaiting,recorder}=simulate(seq.map(t=>[t,t===5?null:0]))
 assert.equal(completedAt,7)
 assert.equal(allowedWhileWaiting,false)
 assert.equal(recorder.still,true)
})
test('occasional delays do not block parked calibration',()=>{
 const {completedAt}=simulate([0,2,4,6,8,10].map(t=>[t,0]))
 assert.equal(completedAt,7)
})
test('no, stale or inaccurate GPS never completes calibration',()=>{
 for(const fixes of [[],seq.map(t=>[t,null]),seq.map(t=>[t,-1]),[[0,0],[1,0],[2,0],[3,0]],seq.map(t=>[t,0,50])])
  assert.equal(simulate(fixes).completedAt,null)
})
test('movement interrupts the countdown; tilt and missing IMU prevent completion',()=>{
 const parked=seq.map(t=>[t,0])
 assert.equal(simulate(parked.map(([t])=>[t,t===6?2:0])).completedAt,null)
 assert.equal(simulate(parked,{tilt:5}).completedAt,null)
 assert.equal(simulate(parked,{imu:false}).completedAt,null)
})
