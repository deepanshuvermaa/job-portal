// __BUILD_ID__ is replaced at build time (vite.config.ts, swVersion plugin) so each deploy gets a fresh cache.
const CACHE = 'localjobs-__BUILD_ID__';
const SCOPE = self.registration.scope; // e.g. https://example.com/local-job-portal/
const SHELL = `${SCOPE}index.html`;
// A page that has not started arriving by now is on a stuck connection: open the cached app instead.
// The shell is about 3 KB, under a second even on slow 4G, so this only fires when the network hangs.
const NAVIGATION_TIMEOUT_MS = 5000;

/**
 * Network first, with a deadline. The fresh page wins if it comes in time; after the deadline, or at once
 * if the network fails, the cached shell answers. With no cached shell there is nothing better to show,
 * so it keeps waiting for the network.
 */
function navigateWithTimeout(request) {
  return new Promise((resolve, reject) => {
    let answered = false;
    const answer = (response) => {
      if (answered || !response) return false;
      answered = true;
      resolve(response);
      return true;
    };
    const timer = setTimeout(() => caches.match(SHELL).then(answer), NAVIGATION_TIMEOUT_MS);
    fetch(request).then(
      (response) => {
        clearTimeout(timer);
        answer(response);
      },
      (error) => {
        clearTimeout(timer);
        caches.match(SHELL).then((cached) => {
          if (!answer(cached) && !answered) reject(error);
        });
      }
    );
  });
}

self.addEventListener('install', (event) => {
  // No skipWaiting here: the app asks the user before switching to a new version.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([SHELL])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('localjobs-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const isCacheable = (response) => response && response.ok && response.type === 'basic';

// The API shares the site's origin (one service), so these paths must never be answered or cached here:
// a cached API response would be served to whoever uses the device next.
const API_PATH = /^\/(api|health|ready)(\/|$)/;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only our own static files. API calls (/api, /health, /ready, any /api/ path, other origins) always go to the network.
  if (url.origin !== self.location.origin || API_PATH.test(url.pathname) || url.pathname.includes('/api/') || !url.href.startsWith(SCOPE)) return;

  if (request.mode === 'navigate') {
    // Network first so users get the latest app; the cached shell keeps the app opening offline or on a stuck connection.
    event.respondWith(navigateWithTimeout(request));
    return;
  }

  if (url.pathname.includes('/assets/')) {
    // Hashed build files never change, so cache first.
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (isCacheable(response)) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});

// FCM data messages arrive as { data: { title, body, url } }; the server sends no `notification` block,
// so this handler draws the one and only notification, already in the user's language.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const data = payload.data || payload;
  event.waitUntil(
    self.registration.showNotification(data.title || 'LocalJobs', {
      body: data.body || '',
      icon: `${SCOPE}logo.svg`,
      badge: `${SCOPE}logo.svg`,
      data: { url: data.url || '/notifications' },
    })
  );
});

// Opens the deep link inside the app: focuses an open window and navigates it, or opens a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || '/notifications';
  const target = new URL(path.replace(/^\//, ''), SCOPE).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(SCOPE));
      return open ? open.focus().then((client) => client.navigate(target)) : self.clients.openWindow(target);
    })
  );
});
