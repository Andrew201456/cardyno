import test from 'node:test'
import assert from 'node:assert/strict'
import {power,mass,rpm,fuse,slope,analyze,displayRun} from './physics.js'
const c={weight:900,driver:80,load:20,rot:0,loss:20,cd:0,area:2,crr:0,roll:2000,gears:'3 2 1',final:4,limit:8000}
const e={pressure:1013.25,temp:15,wind:0,grade:0,gear:3,lock:true,from:36,to:72}
const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
function data(v=8,a=2,end=8){
 const fixes=[],imu=[]
 for(let i=0;i<=end;i++)fixes.push({t:i,v:v+a*i,acc:4})
 for(let i=0;i<end*50;i++)imu.push({t:i/50,z:-a,x:0,spin:0,turn:0})
 return [fixes,imu]
}
test('inertia, efficiency, ratios, torque and units',()=>{
 assert.equal(mass(c),1000)
 const p=power(c,e,20,2)
 close(p.kw,50);close(p.wheel*745.699872,40000);close(p.ps,67.98108,.001)
 close(p.rev,2400);close(p.nm,198.94368,.001)
 close(power({...c,rot:100},e,20,2).kw,55)
 close(rpm({...c,roll:0,width:205,aspect:55,rim:16},3,20),4800/(Math.PI*.6319))
})
test('unlocked transmission and factory independence',()=>{
 assert.equal(power(c,{...e,lock:false},20,2).nm,null)
 assert.deepEqual(power(c,e,20,2),power({...c,stock:900},e,20,2))
})
test('drag with headwind, rolling and hill force',()=>{
 const p=power({...c,cd:.3,crr:.01,loss:0},{...e,grade:10,wind:18},20,0)
 close(p.kw,(.3*1.225*25**2+9806.65*.11/Math.sqrt(1.01))*.02,.002)
})
test('IMU sign, GPS anchors and dyno interval',()=>{
 const r=analyze(c,e,...data())
 close(r.duration,5);close(r.best.kw,50);close(r.maxG,2/9.80665)
 assert.ok(r.uncertainty>0)
})
test('stationary launch and quarter mile integration',()=>{
 const d=data(0,2,22)
 close(analyze(c,{...e,perf:true,from:0,metres:402.336},...d).duration,Math.sqrt(402.336),.001)
 close(analyze(c,{...e,perf:true,from:0,to:60},...d).duration,60/7.2)
})
test('reject bad GPS, motion gaps, disagreement and incomplete interval',()=>{
 const [f,m]=data()
 assert.throws(()=>fuse(f,[]))
 assert.throws(()=>fuse(f,m.map(p=>({...p,z:8}))))
 assert.throws(()=>analyze(c,{...e,to:150},f,m))
 f[1].v=null;assert.throws(()=>fuse(f,m))
})
test('grade needs accurate altitude and baseline',()=>{
 const [f]=data(20,0,20)
 assert.equal(slope(f,400),null)
 close(slope(f.map(p=>({...p,alt:10+.4*p.t,vert:1})),400),2)
})

test('one jolted IMU sample is cleaned without fabricating a run',()=>{
 const [f,m]=data()
 m[100]={...m[100],x:6,z:24,spin:40}
 const result=analyze(c,e,f,m)
 assert.equal(result.filteredImu,1)
 assert.equal(result.quality,'Μέτρια')
 close(result.duration,5)
 close(result.best.kw,50)
})
test('lasting tilt, rotation and lateral acceleration have distinct rejection reasons',()=>{
 for(const [key,value,label] of [['turn',12,/κλίσης/],['spin',30,/περιστροφή/],['x',4,/πλάγια/]]){
  const [f,m]=data()
  for(let i=100;i<120;i++)m[i][key]=value
  assert.throws(()=>analyze(c,e,f,m),label)
 }
})
test('recurring brief vibrations are not smoothed into a valid run',()=>{
 const [f,m]=data()
 for(let i=100;i<134;i+=5)m[i].x=5
 assert.throws(()=>analyze(c,e,f,m),/επαναλαμβανόμενα/)
})

test('historical GPS-only power is hidden without mutating its saved timestamp or duration',()=>{
 const old={source:'gps',id:'a',date:123,duration:5.2,best:{ps:300},torque:{nm:500},curve:[4],maxG:3,perTon:200,uncertainty:null,notes:'kept'}
 const shown=displayRun(old)
 assert.deepEqual([shown.id,shown.date,shown.duration,shown.notes],['a',123,5.2,'kept'])
 for(const key of ['best','torque','curve','maxG','perTon','uncertainty'])assert.ok(!(key in shown))
 assert.equal(old.best.ps,300)
 const nonGPS={best:{ps:90},duration:4}
 assert.equal(displayRun(nonGPS),nonGPS)
})
