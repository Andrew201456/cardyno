const cacheName='cardyno-1'
const files=['./','./index.html','./style.css','./app.js','./sensors.js','./physics.js','./chart.js','./logo.svg','./manifest.webmanifest','./192.png','./512.png']
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(files.map(path=>new Request(path,{cache:'reload'})))
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('cardyno-')&&key!==cacheName)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 if(event.request.method==='GET'&&new URL(event.request.url).origin===location.origin)
 event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(event.request,{ignoreSearch:true}))||fetch(event.request)))
})
