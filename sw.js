const CACHE='my-travel-map-v8';
const ASSETS=['./','./index.html','./styles.css?v=8','./vault.js?v=8','./app.js?v=8','./sync.js?v=8','./world.json','./vendor/leaflet.js','./vendor/leaflet.css','./vendor/exifr.js','./manifest.webmanifest','./album-icon.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('my-travel-map-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin)return;if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).catch(()=>caches.match('./index.html')));return}event.respondWith(caches.match(event.request).then(r=>r||fetch(event.request)))});

