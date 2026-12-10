// BK RDS Web - cevrimdisi calisma icin onbellek. Yeni surumde SURUM degistirilir.
const SURUM = 'bkrds-web-1.2';
const DOSYALAR = ['./', 'index.html', 'core.js', 'transport.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SURUM).then(c => c.addAll(DOSYALAR))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== SURUM).map(x => caches.delete(x)))));
  self.clients.claim();
});
// once ag (guncel surum; tarayicinin 10 dk'lik onbellegini atlar), ag yoksa onbellek
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    const kopya = r.clone(); caches.open(SURUM).then(c => c.put(e.request, kopya)); return r;
  }).catch(() => caches.match(e.request)));
});
