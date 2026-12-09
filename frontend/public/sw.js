// Focentia Decommissioning Service Worker (Safe Unregister + Cache Cleanup)
// Automatically removes any previously installed PWA service worker and clears old caches.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map((key) => caches.delete(key)));
      } catch {}
      try {
        await self.registration.unregister();
      } catch {}
      try {
        await self.clients.claim();
      } catch {}
    })()
  );
});
