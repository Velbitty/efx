/* Install bundle. Cache only named application assets, never user requests. */
'use strict';
const VERSION = "cd8514559c8379bf";
const APP = "efx";
const FILES = ["analog-soul-dsp.html","analog-soul-engineering.html","analog-soul-guide.html","analog-soul-internals.html","analog-soul-manual.html","analog-soul-plain.html","apple-touch-icon.png","index.html","manifest.webmanifest","pwa-icon-192.png","pwa-icon-512.png","pwa-icon-maskable.png","pwa.js","studio.html"];
const MODELS = {};
const SCOPE = self.registration.scope;
const PREFIX = 'velvitty-pwa:' + APP + ':' + encodeURIComponent(SCOPE) + ':';
const SHELL = PREFIX + VERSION + ':shell';
const asset = path => new URL(path, SCOPE).href;
const files = new Map(FILES.map(file => [asset(file),file]));
const entry = files.has(asset('index.html')) ? 'index.html' : 'studio.html';
const models = new Map(Object.entries(MODELS).map(([file,meta])=>[asset(file),meta]));
const running = new Map();
const modelKey = meta => PREFIX + 'model:' + meta.sha256;
async function fill(cache,file) {
  const url = asset(file);
  const response = await fetch(url,{cache:'reload',credentials:'same-origin'});
  if (!response.ok || response.status !== 200 || response.redirected) throw Error(file);
  if (/\.(?:js|png|webmanifest|json)$/.test(file) && /text\/html/i.test(response.headers.get('Content-Type')||'')) throw Error(file);
  await cache.put(url,response);
}
async function bundle() {
  const cache = await caches.open(SHELL);
  for(let i=0;i<FILES.length;i+=4) await Promise.all(FILES.slice(i,i+4).map(file=>fill(cache,file)));
}
self.addEventListener('install',event=>event.waitUntil(bundle()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keep = new Set([SHELL,...Array.from(models.values(),modelKey)]);
  await Promise.all((await caches.keys()).filter(k=>k.startsWith(PREFIX)&&!keep.has(k)).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
async function loadModel(url,meta) {
  const cache = await caches.open(modelKey(meta));
  const saved = await cache.match(url);
  if(saved)return saved;
  const r = await fetch(meta.url || url,{credentials:meta.url?'omit':'same-origin',referrerPolicy:'no-referrer',redirect:'error'});
  if(!r.ok)throw Error('model');
  const bytes = await r.arrayBuffer();
  if(bytes.byteLength!==meta.bytes)throw Error('size');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==meta.sha256)throw Error('integrity');
  const response = new Response(bytes,{headers:{'Content-Type':'text/javascript; charset=utf-8','Content-Length':String(bytes.byteLength)}});
  try {await cache.put(url,response.clone())} catch { /* Still usable online. */ }
  return response;
}
function model(url,meta) {
  if(!running.has(url))running.set(url,loadModel(url,meta).finally(()=>running.delete(url)));
  return running.get(url).then(r=>r.clone());
}
async function prepare(port) {
  let count=0, total=models.size;
  const report=state=>port.postMessage({state,count,total,version:VERSION});
  try {
    const cache=await caches.open(SHELL);
    const stored=new Set((await cache.keys()).map(k=>k.url));
    for(const [url,file] of files)if(!stored.has(url))await fill(cache,file);
    if(total)report('models');
    for(const [url,meta] of models) {
      const key=modelKey(meta);
      if(!await caches.match(url,{cacheName:key})){
        await model(url,meta);
        if(!await caches.match(url,{cacheName:key}))throw Error('space');
      }
      count++; report('models');
    }
    report('ready');
  } catch { report('incomplete') }
}
self.addEventListener('message',event=>{
  if(event.data?.type==='SKIP_WAITING')event.waitUntil(self.skipWaiting());
  if(event.data?.type==='PREPARE' && event.ports[0])event.waitUntil(prepare(event.ports[0]));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(!['GET','HEAD'].includes(req.method)||req.headers.has('range')||req.headers.has('authorization'))return;
  const u=new URL(req.url);
  if(u.origin!==self.location.origin||!u.href.startsWith(SCOPE))return;
  u.search='';u.hash='';
  let key=u.href===SCOPE?asset(entry):u.href;
  if(files.has(key+'.html'))key+='.html';
  if(!files.has(key)&&!models.has(key))return;
  event.respondWith((async()=>{
    let result;
    if(models.has(key))result=await model(key,models.get(key));
    else {
      try{result=await caches.match(key,{cacheName:SHELL})}catch{}
      if(!result)return fetch(req);
    }
    if(req.method==='HEAD')return new Response(null,{status:result.status,headers:result.headers});
    return result;
  })());
});
