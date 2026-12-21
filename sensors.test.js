import test from 'node:test'
import assert from 'node:assert/strict'
import {Recorder} from './sensors.js'
const car={weight:900,driver:80,load:20,rot:0,loss:20,cd:0,area:2,crr:0,roll:2000,gears:'3 2 1',final:4}
const env={from:40,to:90,pressure:1013.25,temp:20,wind:0,grade:0,gear:3,lock:true}
const setup=(e={})=>{
 let finish
 const done=new Promise(resolve=>{finish=resolve})
 const phases=[]
 const r=new Recorder(rec=>phases.push(rec.phase),(result,error)=>finish({result,error}),{...env,...e},car)
 const gps=(t,kmh)=>r.onGPS({coords:{speed:kmh===null?null:kmh/3.6,accuracy:2},timestamp:1_800_000_000_000+t*1000})
 return {r,gps,phases,done}
}
test('40–90 starts exactly on the lower crossing, finishes on upper and ignores no-speed samples',async()=>{
 const {r,gps,phases,done}=setup()
 gps(0,null);gps(1,35)
 assert.equal(r.phase,'armed')
 gps(2,40)
 assert.equal(r.phase,'record')
 gps(3,50);gps(4,null);gps(5,70);gps(6,80);gps(7,90)
 const {result,error}=await done
 assert.equal(error,undefined)
 assert.deepEqual([...new Set(phases)],['armed','record','process'])
 assert.equal(result.duration,5)
 assert.equal(result.secondsError,2)
 assert.equal(result.source,'gps')
 assert.ok(result.best.ps>0)
})
test('already above the threshold never starts an incomplete run',()=>{
 const {r,gps}=setup()
 gps(0,55);gps(1,60);gps(2,90)
 assert.equal(r.phase,'armed')
 gps(3,35);gps(4,45)
 assert.equal(r.phase,'record')
})
test('crossing both limits between samples reports interpolated time, not invented power',async()=>{
 const {gps,phases,done}=setup()
 gps(0,30);gps(1,100)
 const {result}=await done
 assert.equal(result.best,undefined)
 assert.ok(Math.abs(result.duration-5/7)<1e-6)
 assert.ok(phases.includes('record'))
})
test('standing mode waits for measured near-zero GPS and integrates distance',async()=>{
 const {r,gps,done}=setup({from:0,metres:40,perf:true})
 gps(0,null);gps(1,8)
 assert.equal(r.phase,'armed')
 gps(2,0);gps(3,18);gps(4,36);gps(5,54);gps(6,72);gps(7,90)
 const {result}=await done
 assert.ok(Math.abs(result.duration-(Math.sqrt((40+.025)/2.5)-.1))<.001)
})
