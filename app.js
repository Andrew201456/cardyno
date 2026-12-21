import {Recorder} from './sensors.js'
import {mass,mean,ratios,rpm} from './physics.js'
import {chart} from './chart.js'
const $=s=>document.querySelector(s)
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const n=(x,d=1)=>Number.isFinite(x)?x.toFixed(d):'—'
const name=c=>esc(c.make+' '+c.model)
const date=r=>new Date(r.date).toLocaleString('el-GR')
const button=(text,action,style='')=>`<button class="${style}" data-action="${action}">${text}</button>`
const row=(k,v)=>`<div class="row"><span>${k}</span><b>${v}</b></div>`
const metric=(k,v,u='')=>`<article><small>${k}</small><strong>${v} <i>${u}</i></strong></article>`
const box=s=>'<section>'+s+'</section>'
const heading=(k,t)=>`<small>${k}</small><h1>${t}</h1>`
const check=(id,text,on=false)=>`<label class="check"><input type="checkbox" id="${id}" ${on?'checked':''}>${text}</label>`
const field=([key,label,min,max],obj={})=>{
 const val=esc(obj[key])
 const input=Array.isArray(min)?`<select name="${key}">${min.map(x=>`<option ${String(x)===val?'selected':''}>${esc(x)}</option>`).join('')}</select>`:
 `<input name="${key}" value="${val}" ${typeof min==='number'?`type="number" step="any" min="${min}" max="${max}" inputmode="${min<0?'text':'decimal'}"`:'maxlength="100"'} ${key==='mods'?'':'required'}>`
 return `<label>${label}${input}</label>`
}
const grid=(fields,obj)=>'<div class="grid">'+fields.map(f=>field(f,obj)).join('')+'</div>'
function read(form){
 return Object.fromEntries([...new FormData(form)].map(([key,v])=>[key,form.elements.namedItem(key).type==='number'?Number(v):v.trim()]))
}
let db,cars=[],runs=[],car,rec,page=0,draft,step=0,perf=false,env,view=[],install,pending=false
const request=indexedDB.open('carDyno',1)
request.onupgradeneeded=()=>['cars','runs'].forEach(s=>request.result.createObjectStore(s,{keyPath:'id'}))
function storage(store,method,data){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(store,method==='getAll'?'readonly':'readwrite')
  const req=tx.objectStore(store)[method](data)
  tx.oncomplete=()=>resolve(req.result)
  tx.onabort=()=>reject(tx.error)
 })
}
request.onerror=()=>alert('Χρειάζεται διαθέσιμο IndexedDB. Άνοιξε σε κανονική καρτέλα.')
request.onsuccess=async()=>{
 db=request.result
 cars=await storage('cars','getAll')
 runs=(await storage('runs','getAll')).sort((a,b)=>b.date-a.date)
 car=cars.find(c=>c.id===localStorage.active)||cars[0]
 if(!car)newCar()
 else go(0)
}
const icons=['M3 19a10 10 0 1 1 18 0H3m9-5 5-6','M3 15v5h3v-3h12v3h3v-8l-3-7H6l-3 7v3m0-4h18M6 14h2m8 0h2','M2 13h5l3-9 4 16 3-10 2 3h3','M13 2 4 14h7l-1 8 10-13h-8z','M3 11a9 9 0 1 1 2 7M3 4v7h6m3-4v6l4 2']
function render(html){
 window.onresize=null
 $('main').innerHTML=html
 $('nav').innerHTML=['Αρχική','Γκαράζ','Dyno','Επιδόσεις','Ιστορικό'].map((t,i)=>button(`<svg viewBox="0 0 24 24"><path d="${icons[i]}"/></svg>${t}`,'go:'+i,page===i?'active':'')).join('')
 scrollTo(0,0)
}
function go(p){
 rec?.close();rec=null;page=p
 if(!car&&p!==1)return newCar()
 ;[home,garage,()=>setup(false),()=>setup(true),historyPage][p]()
}
const mine=()=>runs.filter(r=>r.car.id===car.id)
const selector=()=>`<select aria-label="Αυτοκίνητο" id="car">${cars.map(c=>`<option value="${c.id}" ${car.id===c.id?'selected':''}>${name(c)} · ${c.year}</option>`).join('')}</select>`
function gauge(value,limit,detail){
 const f=Math.min(1,(value||0)/limit)
 return `<div class="gauge"><svg viewBox="0 0 300 216"><g transform="rotate(150 150 148)">
 <circle cx="150" cy="148" r="118" pathLength="360" stroke="#333842" stroke-dasharray="240 360"/>
 <circle cx="150" cy="148" r="130" pathLength="360" stroke="#90969e" stroke-width="5" stroke-dasharray="1 3" style="clip-path:polygon(50% 50%,100% 50%,100% 100%,0 100%,0 0,21% 0)"/>
 <circle id="arc" cx="150" cy="148" r="118" pathLength="360" stroke="#ff3346" stroke-dasharray="${240*f} 360"/>
 </g></svg><div><small>${detail}</small><strong id="digits">${n(value,0)}</strong><i>${detail==='RPM'?'ΕΚΤΙΜΗΣΗ':'PS'}</i></div></div>`
}
function home(){
 const list=mine().filter(r=>r.best),r=list[0]
 render(heading('01   /   OVERVIEW','Πίνακας οργάνων')+selector()+box(gauge(r?.best.ps,Math.max(car.stock*1.25,r?.best.ps||0),'ΤΕΛΕΥΤΑΙΟ RUN')+
 '<div class="grid">'+metric('Ροπή',n(r?.torque.nm),'Nm')+metric('Ρεκόρ',list.length?n(Math.max(...list.map(r=>r.best.ps))):'—','PS')+'</div>')+
 button('Έναρξη Dyno  ›','go:2','primary')+button('Μέτρηση επιδόσεων','go:3')+
 box(row('Συνολική μάζα',mass(car)+' kg')+row('Μετρήσεις',mine().length)+'<p>Εκτιμήσεις στο καταγεγραμμένο εύρος. Μόνο σε κλειστή πίστα.</p>')+
 button('Εγκατάσταση εφαρμογής','install'))
}
const steps=[
 ['Ταυτότητα',[['make','Μάρκα'],['model','Μοντέλο'],['year','Έτος',1886,new Date().getFullYear()+1],['cc','Κυβισμός · cm³',1,20000],['stock','Εργοστασιακά PS',1,5000],['stockNm','Ροπή · Nm',1,10000],['fuel','Καύσιμο',['Βενζίνη','Diesel','LPG','CNG','E85','Υβριδικό','Άλλο']],['boost','Τροφοδοσία',['Ατμοσφαιρικό','Turbo','Supercharged']],['drive','Κίνηση',['FWD','RWD','AWD']],['box','Κιβώτιο',['Χειροκίνητο','Αυτόματο']],['mods','Βελτιώσεις (προαιρετικό)']]],
 ['Μάζα & ελαστικά',[['weight','Όχημα με καύσιμο · kg',100,10000],['driver','Οδηγός · kg',20,400],['load','Επιβάτες & φορτίο · kg',0,5000],['width','Πλάτος · mm',80,500],['aspect','Προφίλ · %',15,100],['rim','Ζάντα · ίντσες',8,40],['roll','Περιφέρεια κύλισης · mm¹',0,4000]],'¹ Βάλε 0 για γεωμετρική εκτίμηση από το ελαστικό. Προτίμησε μετρημένη περιφέρεια με φορτίο.'],
 ['Μετάδοση',[['gears','Σχέσεις με κενό (π.χ. 3.4 2.1 1.4)'],['final','Διαφορικό',.1,20],['limit','Όριο RPM',1000,25000],['loss','Απώλειες · %',0,50]],'Από την 1η και με τελεία για τα δεκαδικά. Οι απώλειες είναι παραδοχή του μοντέλου.'],
 ['Αντιστάσεις',[['cd','Αεροδυναμική Cd',.1,1.5],['area','Μετωπική επιφάνεια · m²',.4,10],['crr','Κύλιση Crr',.001,.1],['rot','Ισοδύναμη μάζα περιστροφής · kg',0,1000]],'Έλεγξε τις αρχικές παραδοχές. Για περιστρεφόμενα μέρη χρησιμοποίησε Σ I·(ω/v)² στη σχέση δοκιμής. Οι απώλειες αφορούν μόνο την απόδοση μετάδοσης.']
]
function newCar(){
 page=1;step=0;draft={id:crypto.randomUUID(),load:0,roll:0,loss:15,crr:.012};wizard()
}
function wizard(){
 const [title,fields,note]=steps[step]
 render(heading('MY GARAGE   /   0'+(step+1)+'  —  04',title)+
 `<progress max="4" value="${step+1}"></progress><form>${box(grid(fields,draft)+(note?'<p>'+note+'</p>':''))}<button class="primary">${step===3?'Αποθήκευση':'Συνέχεια  ›'}</button></form>`+(step?button('Πίσω','back'):''))
 $('form').onsubmit=async ev=>{
  ev.preventDefault();Object.assign(draft,read(ev.target))
  if(!draft.make||!draft.model||step===0&&!Number.isInteger(draft.year))return alert('Συμπλήρωσε μάρκα, μοντέλο και έτος.')
  if(step===1&&draft.roll&&draft.roll<500)return alert('Έλεγξε την περιφέρεια.')
  if(step===2&&ratios(draft).some(x=>!(x>0&&x<=20)))return alert('Έλεγξε τις σχέσεις.')
  if(step<3){step++;return wizard()}
  await storage('cars','put',draft)
  car=draft;localStorage.active=car.id;cars=[...cars.filter(c=>c.id!==car.id),car];go(0)
 }
}
function garage(){
 render(heading('02   /   MY GARAGE','Τα οχήματά μου')+cars.map(c=>box(`<small>${c.id===car.id?'ΕΝΕΡΓΟ • ':''}${c.year} / ${c.drive}</small><h2>${name(c)}</h2>${row(c.cc+' cc',c.stock+' PS · '+c.stockNm+' Nm')}<p>${esc(c.mods)}</p><div class="grid">${button('Επιλογή','select:'+c.id)}${button('Επεξεργασία','edit:'+c.id)}</div>`)).join('')+button('+ Νέο αυτοκίνητο','new','primary'))
}
const presets=['0–60','0–100','60–100','80–120','100–200','400 m','¼ mile','Προσαρμογή']
function setup(test){
 perf=test
 render(heading(test?'04   /   PERFORMANCE':'03   /   DYNO','Προετοιμασία')+selector()+
 `<form>${box((test?field(['preset','Δοκιμή · km/h',presets]):'<h2>Εύρος σταθερής σχέσης</h2>')+
 '<div id="range">'+grid([['from','Αρχή · km/h',test?0:5,400],['to','Τέλος · km/h',1,450]],test?{}:{from:40,to:90})+'</div>'+
 '<p>Μόνο σε κλειστή πίστα με επαρκή χώρο ακινητοποίησης. Σταμάτησε με ασφάλεια αν χρειαστεί. Καμία επαφή με την οθόνη εν κινήσει.</p>')}
 ${box('<h2>Συνθήκες πίστας</h2>'+grid([['temp','Θερμοκρασία · °C',-50,65],['weather','Συνθήκες',['Στεγνό','Υγρασία','Βρεγμένο','Άλλο']],...(test?[]:[['pressure','Τοπική πίεση · hPa',500,1100],['wind','Αντίθετος άνεμος · km/h',-100,100],['grade','Κλίση ανόδου · %',-15,15]])],{temp:20,pressure:1013.25,wind:0,grade:0})+(test?'':check('auto','Κλίση GPS όταν επαρκούν τα υψόμετρα'))+'<p>Επιβεβαίωσε τις προεπιλογές. Αρνητικές τιμές για ούριο άνεμο ή κατηφόρα.</p>')}
 <button class="primary">Έλεγχος αισθητήρων</button></form>`)
 if(test){
  const change=()=>{
   $('#range').hidden=$('[name=preset]').value!==presets.at(-1)
   $('#range').querySelectorAll('input').forEach(el=>el.disabled=$('#range').hidden)
  }
  $('[name=preset]').onchange=change;change()
 }
 $('form').onsubmit=ev=>{
  ev.preventDefault();env={...read(ev.target),perf,auto:!!$('#auto')?.checked}
  if(test&&env.preset!==presets.at(-1)){
   const i=presets.indexOf(env.preset)
   if(i>=5)Object.assign(env,{from:0,metres:i===5?400:402.336})
   else [env.from,env.to]=env.preset.split('–').map(Number)
  }
  if(!env.metres&&env.to<=env.from)return alert('Έλεγξε το διάστημα.')
  rec=new Recorder(status,finish)
  status(rec);rec.open()
 }
}
let lastPhase
function status(r){
 if(r!==rec)return
 const p=r.phase
 if(p!==lastPhase||!$('#live')){
  lastPhase=p
  const titles={check:'Έλεγχος αισθητήρων',cal:'Βαθμονόμηση',gear:perf?'Επιβεβαίωση':'Σχέση κιβωτίου',armed:'Έτοιμο για εκκίνηση',record:'Καταγραφή',process:'Επεξεργασία'}
  const running=['record','armed','process'].includes(p)
  render(heading('LIVE   /   '+(perf?'PERFORMANCE':'DYNO'),titles[p])+
  (running?(!perf&&env.lock?gauge(null,car.limit,'RPM'):'')+'<p>Αυτόματη έναρξη και λήξη. Κράτησε την προσοχή σου στην πίστα.</p>':
  '<p>Σε στάση, με σταθερή βάση, οθόνη κατακόρυφη και στραμμένη προς το πίσω μέρος του οχήματος. Κράτησε ανοιχτή την εφαρμογή.</p>')+
  '<section id="live"></section>'+
  (p==='check'?button('Βαθμονόμηση','cal','primary'):p==='gear'?box((perf?'':field(['gear','Σταθερή σχέση',ratios(car).map((_,i)=>i+1)])+check('lock','Σταθερή σχέση χωρίς ολίσθηση και αξιόπιστη μετάδοση. Ενεργοποίηση RPM και Nm.')+'<p id="revs"></p>')+check('safe','Βρίσκομαι σε ελεγχόμενο χώρο. Θα περάσω το διάστημα χωρίς χειρισμό κινητού.')+button('Όπλιση','arm','primary')):'')+
  button('Ακύρωση','go:'+page))
  document.body.classList.toggle('running',running)
 }
 const f=r.last
 $('#live').innerHTML=row('GPS · '+n(r.hz)+' Hz',n(f?.acc)+' m')+
 row('Ταχύτητα',n(f?.v==null?null:f.v*3.6)+' km/h')+
 row('Επιταχυνσιόμετρο',n(r.rate,0)+' Hz')+row('Γυροσκόπιο / Προσανατολισμός',(r.gyro?'✓':'—')+' / '+(r.angle?'✓':'—'))+
 row('GPS + IMU',r.good?'Έτοιμο':'Αναμονή')+
 (['check','cal','gear'].includes(p)?row('Ακινησία',!r.good?'Αναμονή αισθητήρων':!r.stationary?'Σταμάτησε το όχημα':!r.aligned?'Στερέωσε το κινητό κατακόρυφα':!r.stable?'Αναμονή σταθεροποίησης':p==='cal'?n(Math.max(0,3-Date.now()/1000+r.since))+' s':'Έτοιμο'):'')+
 (!r.good?'<p>Απαιτούνται ταχύτητα GPS, ακρίβεια ≤18 m, κίνηση ≥15 Hz και γυροσκόπιο ή προσανατολισμός. Αν λείπουν, έλεγξε δικαιώματα και συμβατότητα.</p>':'')+
 (!r.lock?'<p>Χωρίς κλείδωμα αφύπνισης. Απενεργοποίησε την αυτόματη αναστολή πριν την εκκίνηση.</p>':'')
 if($('#digits')){
  const v=r.liveRPM()
  $('#digits').textContent=n(v,0);$('#arc').setAttribute('stroke-dasharray',Math.min(240,v/car.limit*240)+' 360')
 }
 if($('#revs'))$('#revs').textContent='Εύρος εκτίμησης '+[env.from,env.to].map(v=>n(rpm(car,+$('[name=gear]').value,v/3.6),0)).join(' – ')+' RPM'
 const b=$('.primary')
 if(b)b.disabled=p==='check'?!r.good:!r.still
}
async function finish(result,error){
 rec=null;document.body.classList.remove('running')
 if(error)return render(heading('STOP','Απόρριψη δοκιμής')+box(esc(error))+button('Επιστροφή','go:'+page))
 const run={...result,car,id:crypto.randomUUID(),date:Date.now(),notes:''}
 runs.unshift(run)
 try{await storage('runs','put',run)}catch{alert('Αποτυχία αποθήκευσης. Κάνε εξαγωγή πριν κλείσεις.')}
 navigator.vibrate?.([80,70,80])
 view=[run];page=4;results()
}
const interval=e=>e.metres?e.metres+' m':e.from+'–'+e.to+' km/h'
function historyPage(){
 const list=mine(),dyn=list.filter(r=>r.best)
 render(heading('05   /   HISTORY','Ιστορικό')+selector()+
 (dyn.length?box(row('Ρεκόρ ισχύος',n(Math.max(...dyn.map(r=>r.best.ps)))+' PS')):'')+
 (list.length?'<p>Επίλεξε δύο ή περισσότερες μετρήσεις. Η παλαιότερη είναι η βάση σύγκρισης.</p>'+button('Σύγκριση & μέσος όρος','compare','primary'):
 box('Δεν έχουν αποθηκευτεί μετρήσεις.'))+
 list.map(r=>box(check(r.id,date(r))+
 row(interval(r.e),r.best?n(r.best.ps)+' PS':n(r.duration,2)+' s')+
 (!r.best&&r.duration===Math.min(...list.filter(q=>!q.best&&interval(q.e)===interval(r.e)).map(q=>q.duration))?'<small>PERSONAL BEST</small>':'')+
 '<p>'+esc(r.car.mods)+' '+esc(r.notes)+'</p>'+button('Αποτελέσματα','show:'+r.id))).join(''))
}
function results(){
 const r=view[0],e=r.e,b=r.best,base=view.at(-1)
 const delta=(x,y)=>x!=null&&y>0?n(x-y)+' ('+n(100*(x/y-1))+'%)':'—'
 const comparison=view.length>1?box('<h2>Σύγκριση</h2>'+row('Μέσος όρος',b?n(mean(view.map(q=>q.best.ps)))+' PS':n(mean(view.map(q=>q.duration)),2)+' s')+
 (b&&view.every(q=>q.torque.nm)?row('Μέση μέγιστη ροπή',n(mean(view.map(q=>q.torque.nm)))+' Nm'):'')+
 view.map((q,i)=>`<h3>${i?'Διακεκομμένη '+i:'Κύρια'} · ${date(q)}</h3><p>${esc(q.car.mods)} · ${interval(q.e)}</p>`+
 (b?row(n(q.best.ps)+' PS',delta(q.best.ps,base.best.ps))+row(n(q.torque.nm)+' Nm',delta(q.torque.nm,base.torque.nm)):row(n(q.duration,2)+' s',delta(q.duration,base.duration)))).join('')):''
 render(heading('RESULTS   /   '+interval(e),name(r.car))+'<p>'+date(r)+' · '+esc(r.car.mods)+'</p>'+
 (b?`<section><small>ΕΚΤΙΜΗΣΗ ΚΙΝΗΤΗΡΑ</small><h1>${n(b.ps)} PS</h1>
 ${row(n(b.hp)+' HP',n(b.kw)+' kW')}${row('Τροχοί',n(b.wheel)+' WHP')}
 ${row('Μέγιστη ροπή',n(r.torque.nm)+' Nm')}${row('RPM ισχύος / ροπής',n(b.rev,0)+' / '+n(r.torque.rev,0))}
 ${row('Επιτάχυνση',n(r.maxG,2)+' G')}${row('Ισχύς / βάρος',n(r.perTon)+' PS/t')}
 ${row('Εργοστασιακά '+r.car.stock+' PS',delta(b.ps,r.car.stock))}
 ${row('Ευαισθησία ισχύος','+'+n(r.uncertainty)+' PS')}
 <details><summary>Αβεβαιότητα εκτίμησης</summary><p>Μεταβολή με ταυτόχρονη αύξηση μάζας 2%, κλίσης 1 μονάδα %, απωλειών 3 μονάδες %, Cd 10%, Crr 0,003, ανέμου 5 km/h, ταχύτητας 0,3 m/s και επιτάχυνσης ${n(Math.max(.2,r.error),2)} m/s². Πρόκειται για σενάριο ευαισθησίας χωρίς στατιστική κάλυψη. Οι κορυφές αφορούν μόνο το διάστημα δοκιμής. Οι RPM εκτιμώνται από τη μετάδοση.</p></details></section>
 <section class="plot"><canvas></canvas><div id="tools">${['−','+','raw','PNG','PDF','CSV'].map(x=>'<button data-op="'+x+'">'+(x==='raw'?'Raw':x)+'</button>').join('')}</div>
 <p>Άγγιξε για τιμές, σύρε μετά το zoom. ${view.every(q=>q.best.rev)?'':'Χωρίς βέβαιη σχέση προβάλλεται μόνο ισχύς ως προς ταχύτητα.'}</p></section>`:'')+
 box(row('Εκτ. χρόνος',n(r.duration,2)+' s')+row('Ποιότητα',r.quality)+row('GPS',n(r.hz)+' Hz')+row('Βήμα χρόνου GPS',n(r.secondsError,2)+' s')+row('Απόκλιση IMU RMS',n(r.error,2)+' m/s²')+row(e.weather,e.temp+' °C')+
 (b?row('Κλίση '+(e.estimatedGrade?'GPS':'εισαγωγής'),n(e.grade,2)+'%')+row(e.pressure+' hPa',e.wind+' km/h')+row('Σχέση',e.gear):'<p>Εκτίμηση με παρεμβολή. Η ακρίβεια χρόνου εξαρτάται από GPS και καθυστέρηση αισθητήρων.</p>'))+
 comparison+box('<label>Σημειώσεις<textarea maxlength="800">'+esc(r.notes)+'</textarea></label>'+button('Αποθήκευση','notes'))+
 button('Ιστορικό','go:4','primary')+button('Διαγραφή μέτρησης','delete'))
 if(b)chart(view)
}
document.onchange=ev=>{
 if(ev.target.id==='car'){
  localStorage.active=ev.target.value;car=cars.find(c=>c.id===localStorage.active);go(page)
 }
}
document.onclick=async ev=>{
 const action=ev.target.closest('button')?.dataset.action
 if(!action)return
 const [op,id]=action.split(':'),c=cars.find(c=>c.id===id)
 switch(op){
  case 'go':document.body.classList.remove('running');go(+id);break
  case 'select':car=c;localStorage.active=id;go(0);break
  case 'edit':draft={...c};step=0;wizard();break
  case 'new':newCar();break
  case 'back':Object.assign(draft,read($('form')));step--;wizard();break
  case 'cal':rec.calibrate();break
  case 'arm':
   if(!$('#safe').checked)return alert('Επιβεβαίωσε τον χώρο δοκιμής.')
   env.lock=!!$('#lock')?.checked;env.gear=+$('[name=gear]')?.value||1
   if(env.lock&&rpm(car,env.gear,env.to/3.6)>car.limit)return alert('Το διάστημα ξεπερνά το όριο RPM.')
   rec.arm(car,env);break
  case 'compare':
   view=mine().filter(r=>document.getElementById(r.id)?.checked)
   if(view.length<2||view.some(q=>q.e.perf!==view[0].e.perf||interval(q.e)!==interval(view[0].e)||q.e.gear!==view[0].e.gear))return alert('Επίλεξε τουλάχιστον δύο δοκιμές ίδιου τύπου, διαστήματος και σχέσης.')
   results();break
  case 'show':view=[runs.find(r=>r.id===id)];results();break
  case 'notes':view[0].notes=$('textarea').value;await storage('runs','put',view[0]);ev.target.textContent='Αποθηκεύτηκε ✓';break
  case 'delete':
   if(confirm('Οριστική διαγραφή αυτής της μέτρησης;')){
    await storage('runs','delete',view[0].id);runs=runs.filter(q=>q!==view[0]);go(4)
   }break
  case 'install':
   if(install){await install.prompt();install=null}
   else alert('iPhone: Safari → Κοινοποίηση → Προσθήκη στην οθόνη αφετηρίας. Android: Chrome → ⋮ → Προσθήκη στην αρχική οθόνη.');break
  case 'full':document.documentElement.requestFullscreen?.().catch(()=>alert('Άνοιξε από την αρχική οθόνη.'));break
 }
}
addEventListener('beforeinstallprompt',ev=>{ev.preventDefault();install=ev})
if('serviceWorker' in navigator){
 const controlled=!!navigator.serviceWorker.controller
 navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
  addEventListener('online',()=>reg.update())
  addEventListener('focus',()=>reg.update())
 }).catch(()=>$('#offline').textContent='Offline μη διαθέσιμο')
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controlled)pending=true})
}
