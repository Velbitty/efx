
/* Velvitty PWA controls. No analytics; application files remain in the browser. */
(() => {
  'use strict';
  if (window.top !== window || !/^https?:$/.test(location.protocol) || !('serviceWorker' in navigator)) return;
  const base = new URL('./', location.href);
  let registration = null;
  let detail = '';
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


  // Keep the editor and any unsaved work open while update.html prepares the release.
  const editor = () => document.querySelector('iframe#application, iframe[allowfullscreen]');
  function draw() {
    const link = document.getElementById('btnUpdate') || editor()?.contentDocument?.getElementById('btnUpdate');
    if (!link) return;
    link.toggleAttribute('data-pending', pending);
    link.setAttribute('aria-label', pending ? '새 버전 있음 · 업데이트 (새 탭)' : '업데이트 (새 탭)');
    link.title = (pending ? '새 버전 있음' : '앱 설치 및 업데이트') + ' (새 탭)' + (detail ? ' · ' + detail : '');
  }
  function prepare() {
    preparePWA(base, text => { detail = text; draw(); }, reg => { if (reg !== registration) changed(reg); });
  }
  function start() {
    editor()?.addEventListener('load', draw);
    draw();
    prepare();
    setInterval(()=>{if(!document.hidden&&registration)updatePWA(registration).catch(()=>{})},5*60*1000);
    window.addEventListener('online',prepare);
    navigator.serviceWorker.addEventListener('controllerchange',()=>{prepare()});
  }
  if(document.readyState!=='loading')start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
