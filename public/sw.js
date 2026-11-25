// Minimal service worker: enables "Add to Home screen" (PWA). Network-first, no offline caching of API data.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
