// Guarda o app no aparelho para a tela "Sem sinal" abrir sem internet.
const ARQUIVOS = ['./', 'index.html', 'app.js', 'app.webmanifest', 'icone.png'];
self.addEventListener('install', e => e.waitUntil(caches.open('tv-carro').then(c => c.addAll(ARQUIVOS))));
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const copia = r.clone();
    caches.open('tv-carro').then(c => c.put(e.request, copia));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
