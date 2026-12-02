// agy web service worker.
// - /vendor/*  : stale-while-revalidate (third-party libs)
// - /js, /css, /icons, manifest : network-first, cache fallback (always fresh code, works when the server is briefly down)
// - everything else (/api/*, SSE, pages, WebSockets) : untouched, straight to the network.
const CACHE = 'agyweb-v2.1';
const ASSET = /^\/(js|css|icons)\/|^\/manifest\.webmanifest$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Never store the login page (served with 200 for unauthenticated requests) as an asset.
function cacheable(res) {
  return res && res.ok && res.type === 'basic' && !/text\/html/.test(res.headers.get('content-type') || '');
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/vendor/')) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      const refresh = fetch(req).then(res => { if (cacheable(res)) cache.put(req, res.clone()); return res; });
      if (hit) { e.waitUntil(refresh.catch(() => {})); return hit; } // stale-while-revalidate
      return refresh;
    })());
  } else if (ASSET.test(p)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (cacheable(res)) cache.put(req, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(req);
        if (hit) return hit;
        throw err;
      }
    })());
  }
});
