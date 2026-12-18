/* Cache only the static connection screen and installation metadata. */
'use strict';
const SCOPE = self.registration.scope;
const PREFIX = 'velvitty-pwa:efx:' + encodeURIComponent(SCOPE) + ':';
const SHELL = PREFIX + '8d1f3d2202d15df9:shell';
const asset = path => new URL(path, SCOPE).href;
const core = ['offline.html', 'manifest.webmanifest', 'pwa-icon-192.png',
  'pwa-icon-512.png', 'pwa-icon-maskable.png', 'apple-touch-icon.png'].map(asset);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache =>
    cache.addAll(core.map(url => new Request(url, {cache: 'reload'})))
  ));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== SHELL)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
// Never replace a running app automatically while the user is working.
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
async function notice() {
  const page = await caches.match(asset('offline.html'), {cacheName: SHELL});
  if (page) return page;
  return new Response('인터넷 연결 상태가 불안정하여 어플리케이션을 실행할 수 없습니다.\n\n네트워크 환경을 확인해 주세요.', {
    status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}
  });
}
async function navigate(request) {
  if (self.navigator.onLine === false) return notice();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(request, {cache: 'no-store', signal: controller.signal});
    return response.status >= 500 ? notice() : response;
  } catch (_) {
    return notice();
  } finally {
    clearTimeout(timer);
  }
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE) || request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
  } else if (core.includes(request.url)) {
    event.respondWith(caches.match(request.url, {cacheName: SHELL})
      .then(response => response || fetch(request)));
  }
});
