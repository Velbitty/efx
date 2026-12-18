
/* Velvitty PWA controls. No analytics; application files remain in the browser. */
(() => {
  'use strict';
  if (window.top !== window || !/^https?:$/.test(location.protocol) || !('serviceWorker' in navigator)) return;
  const base = new URL('./', location.href);
  const english = () => document.documentElement.lang.startsWith('en');
  const words = (ko, en) => english() ? en : ko;
  let installEvent = null;
  let registration = null;
  let reloading = false;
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
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){check();reg.update().catch(()=>{})}});
    follow();
  }
// Readiness belongs to the selected registration, even inside the Suite.
async function preparePWA(base,notify,watch=()=>{}){
 const scope=new URL('./',base).href;
 const sw=navigator.serviceWorker;
 if(!sw){notify('이 브라우저에서는 오프라인 저장을 지원하지 않습니다.',false);return}
 notify('오프라인 실행을 준비하고 있습니다.',false);
 try{
  const reg=await sw.register(new URL('sw.js',scope),{scope,updateViaCache:'none'}).catch(()=>sw.getRegistration(scope));
  if(!reg||reg.scope!==scope)throw Error('scope');
  watch(reg);
  const worker=reg.active||reg.installing||reg.waiting;
  if(!worker)throw Error('worker');
  if(worker.state!=='activated')await new Promise((resolve,reject)=>{
   const state=()=>{if(worker.state==='activated'){worker.removeEventListener('statechange',state);resolve()}
    else if(worker.state==='redundant'){worker.removeEventListener('statechange',state);reject(Error('install'))}};
   worker.addEventListener('statechange',state);state();
  });
  const ch=new MessageChannel();
  let timeout;
  function expire(){
   clearTimeout(timeout);
   timeout=setTimeout(()=>{ch.port1.close();notify('저장 상태를 확인하지 못했습니다. 연결 후 앱을 다시 열어 주세요.',false)},120000);
  }
  ch.port1.onmessage=e=>{
   const {state,count,total}=e.data;
   const progress=total?' · 모델 '+count+'/'+total:'';
   if(state==='models'){notify('앱 저장 완료'+progress+' 저장 중',false);expire();return}
   clearTimeout(timeout);ch.port1.close();
   notify(state==='ready'?'오프라인 실행 준비 완료'+progress:
     '저장 미완료'+progress+' · 연결과 여유 공간을 확인한 뒤 다시 열어 주세요.',state==='ready');
  };
  expire();worker.postMessage({type:'PREPARE'},[ch.port2]);
 }catch{notify('오프라인 저장 미완료 · 연결과 저장 공간을 확인해 주세요.',false)}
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
      ? words('새 버전이 준비되었습니다. 작업을 저장한 뒤 업데이트해 주세요. 화면이 새로고침됩니다.', 'A new version is ready. Save your work before updating; the page will reload.')
      : installEvent
        ? words('이 도구를 독립된 앱 창에서 열 수 있습니다.', 'Open this tool in its own app window.')
        : words('브라우저 메뉴의 앱 설치 또는 홈 화면에 추가를 이용해 주세요. iPhone·iPad에서는 공유 메뉴에서 홈 화면에 추가를 선택할 수 있습니다.', 'Use Install app or Add to Home Screen in your browser menu. On iPhone and iPad, use Share, then Add to Home Screen.');
    $('status').textContent = detail;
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
  $('update').addEventListener('click', () => { if (registration?.waiting) { reloading = true; registration.waiting.postMessage({type: 'SKIP_WAITING'}); } });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) { reloading = false; location.reload(); } });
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
    window.addEventListener('online',prepare);
    navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!reloading)prepare()});
  }
  if(document.readyState!=='loading')start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
