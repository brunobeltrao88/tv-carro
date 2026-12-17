// Abre do aparelho na hora e atualiza por trás, para funcionar com sinal fraco.
const CACHE = 'tv-carro-2';
const MQTT_JS = 'https://cdnjs.cloudflare.com/ajax/libs/mqtt/5.10.1/mqtt.min.js';
const ARQUIVOS = ['./', 'index.html', 'app.js', 'app.webmanifest', 'icone.png', MQTT_JS];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(u => new Request(u, { cache: 'reload', mode: 'cors' })))));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ns => Promise.all(ns.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const url = e.request.url;
  if (new URL(url).origin !== location.origin && url !== MQTT_JS) return;
  const rede = fetch(url, { cache: 'no-cache' }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(url.split('?')[0], r.clone());
    return r;
  });
  e.respondWith(caches.match(url, { ignoreSearch: true }).then(guardado => guardado || rede));
  e.waitUntil(rede.catch(() => {}));
});
