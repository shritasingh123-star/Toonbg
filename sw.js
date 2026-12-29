const SHELL_CACHE = 'toonbg-shell-v14';
const IMG_CACHE = 'toonbg-images-v4';
const MAX_CACHED_IMAGES = 300;

const SHELL_FILES = [
  './',
  './index.html',
  './photo.html',
  './about.html',
  './privacy.html',
  './terms.html',
  './contact.html',
  './css/styles.css',
  './js/config.js',
  './js/showcase.js',
  './js/firebase-service.js',
  './js/utils.js',
  './js/ai-chat.js',
  './assets/logo.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_FILES)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== IMG_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    await cache.delete(keys[0]);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;

  const isThumbnail =
    request.destination === 'image' &&
    !url.pathname.includes('fl_attachment');

  // Cache-first for gallery preview thumbnails so repeated scrolling uses zero extra data/RAM
  if (isThumbnail) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const networkRes = await fetch(request);
          if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
            cache.put(request, networkRes.clone());
            trimCache(IMG_CACHE, MAX_CACHED_IMAGES);
          }
          return networkRes;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // Network-first for app pages & JS
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
  }
});
