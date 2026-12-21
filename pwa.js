
/* Velvitty PWA controls. No analytics; application files remain in the browser. */
(() => {
  'use strict';
  if (window.top !== window || !/^https?:$/.test(location.protocol) || !('serviceWorker' in navigator)) return;
  const base = new URL('./', location.href);
  const english = () => document.documentElement.lang.startsWith('en');
  const words = (ko, en) => english() ? en : ko;
  let installEvent = null;
  let registration = null;
function requestSavedUpdate(reg,button,report,complete){
  if(button.disabled)return;
  const worker=reg?.waiting;
  if(!worker){report('대기 중인 업데이트가 없습니다.');return}
  const channel=new MessageChannel(),old=button.textContent;
  button.disabled=true;button.textContent='작업 저장 중…';
  let finished=false;
  function finish(ok,reason){
    if(finished)return;
    finished=true;clearTimeout(timer);channel.port1.close();
    worker.removeEventListener('statechange',changed);
    button.disabled=false;button.textContent=old;
    if(ok)complete();
    else report('업데이트 보류 · '+(reason||'저장 완료를 확인할 수 없습니다. 작업창을 그대로 두고 다시 시도해 주세요.'));
  }
  const timer=setTimeout(()=>finish(false),70000);
  const changed=()=>{if(worker.state==='redundant')finish(false,'새 버전을 다시 확인해 주세요.')};
  worker.addEventListener('statechange',changed);
  channel.port1.onmessage=event=>finish(event.data?.ok,event.data?.message);
  channel.port1.onmessageerror=()=>finish(false);
  try{worker.postMessage({type:'YEONY_SAVE_AND_APPLY'},[channel.port2])}catch{finish(false)}
}
  let updateNote="";
  let ready = false, detail='';
  let pending = false;
  function changed(reg) {
    registration = reg;
    const check = () => {
      pending = !!reg.waiting && !!reg.active;
      draw();
    };
    function follow() {
      reg.installing?.addEventListener('statechange',check);
      check();
    }
    reg.addEventListener('updatefound',follow);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){check();updatePWA(reg).catch(()=>{})}});
    follow();
  }
// Readiness belongs to the selected registration, even inside the Suite.
const pwaJobs=new Map(),pwaScopes=new Map(),pwaUpdates=new WeakMap();
const pwaDelays=[2000,8000,30000];
function pwaScope(scope){
 if(!pwaScopes.has(scope))pwaScopes.set(scope,{});
 return pwaScopes.get(scope);
}
navigator.serviceWorker?.addEventListener('message',event=>{
 const info=event.data,slot=pwaScopes.get(info?.scope);
 if(!slot||info.type!=='YEONY_STORAGE_ERROR'||event.source?.scriptURL!==new URL('sw.js',info.scope).href)return;
 slot.failure=info;
 const reason=String(info.reason||'오프라인 저장을 완료하지 못했습니다.').slice(0,200);
 if(slot.reason===reason&&Date.now()-slot.shown<30000)return;
 slot.reason=reason;slot.shown=Date.now();
 slot.warn?.(reason);
});
function waitPWA(ms){
 return new Promise(resolve=>{
  function resume(){
   if(navigator.onLine===false||document.hidden)return;
   window.removeEventListener('online',resume);
   document.removeEventListener('visibilitychange',resume);
   resolve();
  }
  setTimeout(()=>{
   window.addEventListener('online',resume);
   document.addEventListener('visibilitychange',resume);
   resume();
  },ms);
 });
}
// update() can resolve well before the new worker finishes installing.
function monitorPWA(reg){
 if(pwaUpdates.has(reg))return pwaUpdates.get(reg);
 const status={attempt:0},slot=pwaScope(reg.scope);
 pwaUpdates.set(reg,status);
 status.retry=()=>{
  if(status.retrying||status.attempt>=pwaDelays.length||slot.failure?.code==='space')return;
  status.retrying=waitPWA(pwaDelays[status.attempt++]).then(()=>{
   status.retrying=null;
   if(!reg.waiting&&!reg.installing&&reg.active&&slot.failure?.code!=='space')updatePWA(reg,true).catch(()=>{});
  });
 };
 function observe(){
  const worker=reg.installing;
  if(!worker||worker===status.worker)return;
  status.worker=worker;
  worker.addEventListener('statechange',()=>{
   if(worker!==status.worker)return;
   if(worker.state==='redundant'&&reg.active&&!reg.waiting)status.retry();
   if(worker.state==='installed'||worker.state==='activated'){
    status.attempt=0;slot.failure=null;
   }
  });
 }
 reg.addEventListener('updatefound',observe);observe();
 return status;
}
async function updatePWA(reg,retrying=false){
 const status=monitorPWA(reg);
 if(status.check)return status.check;
 if(reg.installing||reg.waiting||navigator.onLine===false)return;
 if(!retrying)status.attempt=0;
 pwaScope(reg.scope).failure=null;
 status.check=reg.update().catch(error=>{status.retry();throw error}).finally(()=>{status.check=null});
 return status.check;
}
async function registerPWA(scope){
 const sw=navigator.serviceWorker,slot=pwaScope(scope);
 slot.failure=null;
 let reg;
 try{reg=await sw.register(new URL('sw.js',scope).href,{scope,updateViaCache:'none'})}
 catch(error){
  reg=await sw.getRegistration(scope);
  if(reg?.scope!==scope||!reg.active)throw error;
  monitorPWA(reg).retry();
 }
 if(reg?.scope!==scope)throw {code:'scope'};
 const worker=reg.active||reg.installing||reg.waiting;
 if(!worker)throw Error('worker');
 if(worker.state!=='activated')await new Promise((resolve,reject)=>{
  function finish(ok){
   clearTimeout(timer);
   worker.removeEventListener('statechange',state);
   if(ok)resolve();else reject(slot.failure||Error('install'));
  }
  function state(){
   if(worker.state==='activated')finish(true);
   else if(worker.state==='redundant')finish(false);
  }
  const timer=setTimeout(()=>finish(false),180000);
  worker.addEventListener('statechange',state);state();
 });
 monitorPWA(reg);
 return reg;
}
async function retryPWA(scope,action,notify){
 const slot=pwaScope(scope);
 for(let attempt=0;;attempt++){
  try{return await action()}
  catch(error){
   const issue=slot.failure||error;
   const stop=['space','scope','legacy'].includes(issue.code)||issue.name==='SecurityError'||attempt>=pwaDelays.length;
   const next=navigator.onLine===false?'연결되면 다시 시도합니다.':'잠시 후 다시 시도합니다.';
   notify((issue.reason||'오프라인 저장을 완료하지 못했습니다.')+(stop?'':' · '+next),false);
   if(stop)return;
   await waitPWA(pwaDelays[attempt]);
  }
 }
}
function preparePWA(base,notify,watch=()=>{},suite=false){
 const scope=new URL('./',base).href;
 if(!navigator.serviceWorker){notify('이 브라우저에서는 오프라인 저장을 지원하지 않습니다.',false);return}
 const current=pwaJobs.get(scope);
 if(current){
  current.listeners.set(notify,watch);
  if(current.reg)watch(current.reg);
  notify(current.text,false);
  return current.done;
 }
 const slot=pwaScope(scope);
 if(!slot.warn)slot.warn=reason=>notify('업데이트 미완료 · '+reason,false);
 const job={listeners:new Map([[notify,watch]])};
 pwaJobs.set(scope,job);
 function tell(text,ready){
  job.text=text;
  for(const fn of job.listeners.keys())fn(text,ready);
 }
 tell('오프라인 실행을 준비하고 있습니다.',false);
 job.done=retryPWA(scope,async()=>{
  const reg=job.reg=await registerPWA(scope);
  for(const fn of job.listeners.values())fn(reg);
  await new Promise((resolve,reject)=>{
   const ch=new MessageChannel();
   let timer;
   const close=()=>{clearTimeout(timer);ch.port1.close()};
   function expire(legacy=false){
    clearTimeout(timer);
    timer=setTimeout(()=>{
     close();
     reject(legacy?{code:'legacy',reason:'스위트를 다시 열어 저장 상태를 확인하세요.'}:{reason:'저장 상태를 확인하지 못했습니다.'});
    },legacy?10000:120000);
   }
   ch.port1.onmessage=e=>{
    const {state,count,total,bytes,expected,reason,code}=e.data;
    const progress=total?' · 모델 '+count+'/'+total:'';
    if(state==='saving'||state==='models'){
     const size=expected&&Number.isFinite(bytes)?' ('+(bytes/1e6).toFixed(1)+' / '+(expected/1e6).toFixed(1)+' MB)':'';
     tell(state==='saving'?'오프라인 저장 중':'앱 저장 완료'+progress+size+' 저장 중',false);
     expire();return;
    }
    close();
    if(state==='ready'){tell('오프라인 실행 준비 완료'+progress,true);resolve()}
    else reject({code,reason:'저장 미완료'+progress+' · '+(reason||'연결과 저장 공간을 확인해 주세요.')});
   };
   expire(suite);
   try{reg.active.postMessage({type:'PREPARE'},[ch.port2])}
   catch(error){close();reject(error)}
  });
 },tell).finally(()=>pwaJobs.delete(scope));
 return job.done;
}


  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const host = document.createElement('velvitty-pwa');
  const shadow = host.attachShadow({mode: 'open'});
  shadow.innerHTML = `<style>
    :host{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));z-index:10000;font:13px/1.55 system-ui,-apple-system,sans-serif;color:#f5f5f5;text-align:left;letter-spacing:normal}
    *{box-sizing:border-box}button{font:inherit;cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid #c5b5ff;outline-offset:3px}
    .open{border:1px solid #ffffff3d;border-radius:99px;padding:9px 13px;background:#222128;color:#fff;box-shadow:0 3px 16px #0002;min-height:40px}
    .panel{width:min(310px,calc(100vw - 24px));margin-bottom:8px;padding:18px;border:1px solid #ffffff38;border-radius:18px;background:#24232b;box-shadow:0 8px 40px #0004}
    [hidden]{display:none!important}h2{font-size:16px;margin:0 0 9px}p{margin:8px 0;color:#dddce5}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
    .action{border:1px solid #ffffff38;border-radius:9px;background:#eee9ff;color:#24202e;padding:8px 12px;min-height:40px}.close{background:transparent;color:#fff}.status{font-size:12px;color:#c4c1d0}
    @media print{:host{display:none}}
  </style><section class="panel" id="panel" aria-labelledby="title" hidden><h2 id="title"></h2><p id="message"></p><p class="status" id="status" role="status" aria-live="polite"></p><div class="actions"><button class="action" id="install" hidden></button><button class="action" id="update" hidden></button><button class="action close" id="close"></button></div></section><button class="open" id="open" aria-expanded="false" aria-controls="panel"></button>`;
  const $ = id => shadow.getElementById(id);
  function draw() {
    $('title').textContent = words('앱으로 사용하기', 'Use as an app');
    $('open').textContent = pending ? words('새 버전 있음', 'Update available') : words('앱 설치', 'Install app');
    if(standalone()&&!pending&&!ready)$('open').textContent=words('오프라인 준비 상태','Offline status');
    $('open').hidden = standalone() && !pending && ready;
    $('install').hidden = !installEvent || standalone();
    $('install').textContent = words('설치하기', 'Install');
    $('update').hidden = !pending;
    $('update').textContent = words('저장 후 업데이트', 'Update after saving');
    $('close').textContent = words('닫기', 'Close');
    $('message').textContent = registration?.waiting
      ? words('열린 작업을 이 기기에 저장하고 업데이트합니다. 저장에 실패하면 업데이트를 보류합니다.', 'Your work will be saved on this device before updating. If saving fails, the update will wait.')
      : installEvent
        ? words('이 도구를 독립된 앱 창에서 열 수 있습니다.', 'Open this tool in its own app window.')
        : words('브라우저 메뉴의 앱 설치 또는 홈 화면에 추가를 이용해 주세요. iPhone·iPad에서는 공유 메뉴에서 홈 화면에 추가를 선택할 수 있습니다.', 'Use Install app or Add to Home Screen in your browser menu. On iPhone and iPad, use Share, then Add to Home Screen.');
    $('status').textContent = updateNote || (pending ? words('업데이트 준비 완료','Update ready') : detail);
  }
  function close() { $('panel').hidden = true; $('open').setAttribute('aria-expanded', 'false'); $('open').focus(); }
  $('open').addEventListener('click', () => { const open = $('panel').hidden; $('panel').hidden = !open; $('open').setAttribute('aria-expanded', String(open)); if(open) $('close').focus(); });
  $('close').addEventListener('click', close);
  shadow.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  $('install').addEventListener('click', async () => {
    if (!installEvent) return;
    const event = installEvent;
    installEvent = null;
    try { await event.prompt(); await event.userChoice; } catch (_) { /* Menu installation remains available. */ }
    draw();
  });
  $('update').addEventListener('click', () => {
    updateNote='';draw();
    requestSavedUpdate(registration,$('update'),text=>{updateNote=text;draw()},()=>{
      updateNote='작업 저장 완료 · 업데이트 적용 중';draw();
      if(document.querySelector('iframe#application,iframe[allowfullscreen]')===null&&!window.__yeonyWork)location.reload();
    });
  });
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installEvent = event; draw(); });
  window.addEventListener('appinstalled', () => { installEvent = null; $('panel').hidden = true; draw(); });
  window.addEventListener('online', draw);
  window.addEventListener('offline', draw);
  new MutationObserver(draw).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']});
  matchMedia('(display-mode: standalone)').addEventListener?.('change', draw);
  function prepare(){
    preparePWA(base,(text,ok)=>{detail=text;ready=ok;draw()},reg=>{if(reg!==registration)changed(reg)});
  }
  function start(){
    if(document.querySelector('velvitty-pwa'))return;
    document.body.append(host);draw();prepare();
    setInterval(()=>{if(!document.hidden&&registration)updatePWA(registration).catch(()=>{})},5*60*1000);
    window.addEventListener('online',prepare);
    navigator.serviceWorker.addEventListener('controllerchange',()=>{prepare()});
  }
  if(document.readyState!=='loading')start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
