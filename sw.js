// FinTrack (Edição Mobile + Chat Sync) — Service Worker 100% Offline-First e Relativo ao Scope
const CACHE_NAME = 'fintrack-irmas-v1-cache-2';
const CORE_ASSET_PATHS = [
  './',
  './index.html',
  './manifest.json',
  './logo.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './vendor/tailwind.js',
  './vendor/chart.umd.min.js',
  './vendor/xlsx.full.min.js',
  './vendor/lucide.min.js'
];

function resolveScoped(relPath) {
  return new URL(relPath, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        CORE_ASSET_PATHS.map((rel) => {
          const fullUrl = resolveScoped(rel);
          return fetch(fullUrl, { cache: 'no-cache' })
            .then((res) => {
              if (res && res.ok) return cache.put(fullUrl, res);
            })
            .catch(() => {});
        })
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const oldKeys = keys.filter((k) => k !== CACHE_NAME);
      await Promise.all(oldKeys.map((k) => caches.delete(k)));
      await self.clients.claim();
      if (oldKeys.length > 0) {
        const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windowClients) {
          try {
            await client.navigate(client.url);
          } catch (e) {
            // Ignora janelas que estejam fechando
          }
        }
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  const indexUrl = resolveScoped('./index.html');
  const rootUrl = resolveScoped('./');

  // Navegação / index.html: Network-First com timeout de 4s + fallback para cache offline
  if (req.mode === 'navigate' || url.href === rootUrl || url.href === indexUrl || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        try {
          const res = await fetch(indexUrl, {
            cache: 'no-store',
            signal: controller.signal
          });
          clearTimeout(timer);
          if (res && res.ok) {
            const cloneIndex = res.clone();
            const cloneRoot = res.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(indexUrl, cloneIndex);
              cache.put(rootUrl, cloneRoot);
            });
            return res;
          }
        } catch (err) {
          clearTimeout(timer);
        }
        const cached = (await caches.match(indexUrl)) || (await caches.match(rootUrl));
        if (cached) return cached;
        return fetch(req);
      })()
    );
    return;
  }

  // Assets locais (./vendor/*, ícones, manifest): Cache-First
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    })
  );
});
