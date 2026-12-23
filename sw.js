// FinTrack (Edição Mobile + Chat Sync) — Service Worker (Network-First para HTML/CSS/JS próprio; SWR para ./vendor/* e imagens)
const CACHE_NAME = 'fintrack-irmas-v2-cache-1';
const NETWORK_TIMEOUT_MS = 4000;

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

function isVendorAsset(url) {
  return url.pathname.toLowerCase().includes('/vendor/');
}

function isOwnCodeOrDocRequest(req, url, rootUrl, indexUrl) {
  if (req.mode === 'navigate') return true;
  if (url.href === rootUrl || url.href === indexUrl) return true;
  if (isVendorAsset(url)) return false;
  const p = url.pathname.toLowerCase();
  return (
    p.endsWith('/') ||
    p.endsWith('.html') ||
    p.endsWith('.css') ||
    p.endsWith('.js') ||
    p.endsWith('.mjs')
  );
}

async function networkFirst(fetchUrl, cacheKeys, fallbackReq) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    const res = await fetch(fetchUrl, {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (res && res.ok) {
      const cache = await caches.open(CACHE_NAME);
      for (const key of cacheKeys) {
        try {
          await cache.put(key, res.clone());
        } catch (e) {}
      }
      return res;
    }
  } catch (err) {
    clearTimeout(timer);
  }

  for (const key of cacheKeys) {
    const cached = await caches.match(key);
    if (cached) return cached;
  }
  if (fallbackReq) {
    const cachedReq = await caches.match(fallbackReq);
    if (cachedReq) return cachedReq;
  }
  return fetch(fallbackReq || fetchUrl);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        CORE_ASSET_PATHS.map((rel) => {
          const fullUrl = resolveScoped(rel);
          return fetch(fullUrl, { cache: 'no-store' })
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

  // Network-First (4000ms, cache: 'no-store') para navegação HTML, .html, .css e JS próprio
  if (isOwnCodeOrDocRequest(req, url, rootUrl, indexUrl)) {
    const isIndexNav =
      req.mode === 'navigate' ||
      url.href === rootUrl ||
      url.href === indexUrl ||
      url.pathname.endsWith('/index.html') ||
      url.pathname.endsWith('/');

    if (isIndexNav) {
      event.respondWith(networkFirst(indexUrl, [indexUrl, rootUrl], req));
    } else {
      event.respondWith(networkFirst(req.url, [req.url], req));
    }
    return;
  }

  // Bibliotecas locais (./vendor/*), imagens, ícones, SVG e manifest: Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const cached = await caches.match(req);
      const refresh = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(refresh);
        return cached;
      }
      const fresh = await refresh;
      if (fresh) return fresh;
      return fetch(req);
    })()
  );
});
