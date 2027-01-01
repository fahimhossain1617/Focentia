// Focentia Progressive Web App Service Worker
const CACHE_NAME = 'focentia-build-1798789179750';
const IMMUTABLE_CACHE = 'focentia-immutable-static-v3';
const IS_LOCALHOST =
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1' ||
  self.location.hostname === '[::1]' ||
  self.location.hostname === '::1';

const APP_SHELL_OFFLINE_ASSETS = [
  '/app',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-192x192.png',
  '/icons/icon-maskable-512x512.png',
];

function getNotificationOrbIcon(moodOrCategory) {
  switch (moodOrCategory) {
    case 'celebrating':
    case 'task_completed':
      return '/icons/orb/orb-celebrating.png';
    case 'happy':
    case 'focus_completed':
      return '/icons/orb/orb-happy.png';
    case 'proud':
    case 'streak_milestone':
      return '/icons/orb/orb-proud.png';
    case 'thinking':
    case 'task_pre_reminder':
      return '/icons/orb/orb-thinking.png';
    case 'curious':
    case 'daily_plan':
    case 'skill_reminder':
    case 'learning':
      return '/icons/orb/orb-curious.png';
    case 'concerned':
    case 'task_incomplete':
      return '/icons/orb/orb-concerned.png';
    case 'sulky':
    case 'inactivity':
      return '/icons/orb/orb-sulky.png';
    case 'sleepy':
    case 'break_time':
    case 'diary_reminder':
    case 'diary':
      return '/icons/orb/orb-sleepy.png';
    case 'playful':
    case 'ai_companion':
      return '/icons/orb/orb-playful.png';
    case 'sad':
      return '/icons/orb/orb-sad.png';
    default:
      return '/icons/orb/orb-attentive.png';
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (IS_LOCALHOST) {
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL_OFFLINE_ASSETS.map(async (asset) => {
          try {
            const res = await fetch(asset, { cache: 'no-store' });
            if (res && res.status === 200) {
              await cache.put(asset, res);
            }
          } catch {}
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (IS_LOCALHOST || (key !== CACHE_NAME && key !== IMMUTABLE_CACHE)) {
              return caches.delete(key);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING' || event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (IS_LOCALHOST) return;
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API calls, APK binaries, /download, or version manifests
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/downloads/') ||
    url.pathname === '/version.json' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/download' ||
    url.pathname.startsWith('/download/') ||
    url.pathname.endsWith('.apk')
  ) {
    return;
  }

  // Immutable content-hashed Next.js static chunks: cache-first
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      (async () => {
        const immutableCache = await caches.open(IMMUTABLE_CACHE);
        const cached = await immutableCache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        const networkResponse = await fetch(request);
        if (networkResponse && networkResponse.status === 200) {
          immutableCache.put(request, networkResponse.clone()).catch(() => {});
        }
        return networkResponse;
      })()
    );
    return;
  }

  // HTML navigations (landing page & /app): strictly Network-First with cache: 'no-store'
  // so a new deploy is ALWAYS served fresh and never stuck on an old cached page.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request, { cache: 'no-store' });
          if (networkResponse && networkResponse.status === 200 && url.pathname.startsWith('/app')) {
            const cache = await caches.open(CACHE_NAME);
            cache.put('/app', networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          if (url.pathname.startsWith('/app')) {
            const cachedApp =
              (await caches.match(request, { ignoreSearch: true })) ||
              (await caches.match('/app', { ignoreSearch: true }));
            if (cachedApp) return cachedApp;
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })()
    );
  }
});

self.addEventListener('push', (event) => {
  // Never display web push notifications from the retired focus-forge-* origin
  if (self.location.hostname.includes('focus-forge')) {
    return;
  }
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: 'Focentia', body: event.data.text() };
    }
  }
  const category = data.category || data.type || 'system';
  const actionRoute = data.actionRoute || (data.data && data.data.actionRoute) || '';
  const options = {
    body: data.body || data.message || 'You have an update.',
    icon: data.icon || '/icons/icon-192x192.png',
    badge: data.badge || '/icons/badge-large.png?v=focentia-3',
    tag: data.tag || `focentia-${category}`,
    data: {
      ...data.data,
      actionRoute,
      targetUrl: data.targetUrl || (actionRoute ? `/app?page=${encodeURIComponent(actionRoute)}` : '/app'),
      category,
    },
  };
  event.waitUntil(self.registration.showNotification(data.title || 'Focentia', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const notifData = event.notification.data || {};
  const targetUrl = notifData.targetUrl || '/app';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('postMessage' in client && notifData.actionRoute) {
            client.postMessage({ type: 'NAVIGATE', route: notifData.actionRoute });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
