/* BEE ASSISTANT PRO — offline shell, no user data deletion. */
const CACHE_NAME = 'bee-pasieka-offline-v9-feeding-fix1';
const INDEX = new URL('./index.html', self.registration.scope).href;
const ROOT = self.registration.scope;
const ASSETS = ['./manifest.json','./bee_icon_192x192.png','./bee_icon_512x512.png'];
const LIBS = ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css','https://unpkg.com/leaflet@1.9.4/dist/leaflet.js','https://cdn.jsdelivr.net/npm/davidshimjs-qrcodejs@0.0.2/qrcode.min.js'];
async function timedFetch(request, ms=6000) {
 const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),ms);
 try{return await fetch(request,{signal:controller.signal,cache:'no-cache'});}finally{clearTimeout(timer);}
}
async function validHTML(response){
 if(!response.ok || !(response.headers.get('content-type')||'').includes('text/html')) return false;
 const text=await response.clone().text();
 return text.includes('bee-compact-view') && text.includes('bee-live-sync-engine') && /<\/html>\s*$/i.test(text);
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE_NAME);
 const response=await timedFetch(INDEX,20000);
 if(!await validHTML(response)) throw Error('Niekompletny HTML — poprzedni worker pozostaje aktywny');
 await cache.put(INDEX,response);
 await Promise.allSettled([...ASSETS.map(x=>new URL(x,ROOT).href),...LIBS].map(async url=>{
  const r=await timedFetch(url);if(r.ok)await cache.put(url,r);
 }));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const url=new URL(req.url);
 if(LIBS.includes(url.href)){
  event.respondWith((async()=>{const cache=await caches.open(CACHE_NAME);const old=await cache.match(url.href);if(old)return old;const r=await timedFetch(url.href);if(r.ok)await cache.put(url.href,r.clone());return r;})());return;
 }
 if(url.origin!==self.location.origin || !url.href.startsWith(ROOT))return;
 if(req.mode==='navigate' && (url.pathname===new URL(ROOT).pathname || url.pathname===new URL(INDEX).pathname)){
  event.respondWith((async()=>{const cache=await caches.open(CACHE_NAME);try{const r=await timedFetch(INDEX);if(await validHTML(r)){await cache.put(INDEX,r.clone());return r;}}catch(e){}return await cache.match(INDEX)||Response.error();})());return;
 }
 if(!ASSETS.some(x=>new URL(x,ROOT).href===url.href))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE_NAME);const old=await cache.match(req);if(old)return old;const r=await timedFetch(req);if(r.ok)await cache.put(req,r.clone());return r;})());
});
