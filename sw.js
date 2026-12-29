/* Généré par scripts/build-sw.mjs — ne pas modifier à la main. */
const CACHE_NAME = "julu-maison-my1fc8oh-2";
const PRECACHE = [
  "./",
  "./entretien/",
  "./assets/dm-sans-latin-ext-wght-normal-BOFOeGcA.woff2",
  "./assets/dm-sans-latin-wght-normal-Xz1IZZA0.woff2",
  "./assets/fraunces-latin-ext-wght-normal-BEz0SrGU.woff2",
  "./assets/fraunces-latin-wght-normal-rT_7SC_4.woff2",
  "./assets/fraunces-vietnamese-wght-normal-C9DpIQ5T.woff2",
  "./assets/index-BZB1cNpO.js",
  "./assets/index-Kl9RntMi.css",
  "./entretien/app.js",
  "./entretien/icon-192.png",
  "./entretien/icon-512.png",
  "./entretien/styles.css",
  "./favicon.svg",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./manifest.webmanifest",
  "./sauvegarde-drive.js",
  "./shell.css"
];
const REMINDER_CACHE = 'carnet-reminders';
const scope = self.registration.scope;
const ROOT_URL = scope;
const ENTRETIEN_URL = new URL('entretien/', scope).href;
const INDEX_URL = new URL('index.html', scope).href;
const ENTRETIEN_INDEX_URL = new URL('entretien/index.html', scope).href;
const ENTRETIEN_PATH = new URL(ENTRETIEN_URL).pathname;

self.addEventListener('install', (event) => {
  const urls = [...new Set(PRECACHE.map((path) => new URL(path, scope).href))];
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(urls))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== REMINDER_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    const isEntretien = url.pathname === ENTRETIEN_PATH || url.pathname.startsWith(ENTRETIEN_PATH);
    const pageUrl = isEntretien ? ENTRETIEN_URL : ROOT_URL;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && !response.redirected) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(pageUrl, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cachedPage = await cache.match(pageUrl);
          if (cachedPage) return cachedPage;
          const cachedRoot = await cache.match(ROOT_URL);
          if (cachedRoot) return cachedRoot;
          const cachedIndex = await cache.match(INDEX_URL);
          if (cachedIndex && !cachedIndex.redirected) return cachedIndex;
          if (isEntretien) {
            const cachedEntretien = await cache.match(ENTRETIEN_INDEX_URL);
            if (cachedEntretien && !cachedEntretien.redirected) return cachedEntretien;
          }
          return Response.error();
        }),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && !response.redirected) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});

/* Rappel de fond du carnet d'entretien (Chrome Android, application installée). */
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'carnet-rappels') return;
  event.waitUntil(checkReminders());
});

async function checkReminders() {
  try {
    const cache = await caches.open(REMINDER_CACHE);
    const dataReply = await cache.match('/reminders.json');
    const lastReply = await cache.match('/last-notified.txt');
    const data = dataReply ? await dataReply.json() : null;
    const last = lastReply ? await lastReply.text() : '';
    if (!data || !Array.isArray(data.items) || data.items.length === 0) return;
    if (last === data.date) return;

    const late = data.items.filter((item) => item.days < 0).length;
    const today = data.items.filter((item) => item.days === 0).length;
    const week = data.items.filter((item) => item.days > 0).length;
    const parts = [];
    if (late) parts.push(late + ' en retard');
    if (today) parts.push(today + " à faire aujourd'hui");
    if (week) parts.push(week + ' dans les 7 jours');

    const iconUrl = new URL('./icons/icon-192.png', scope).href;
    await self.registration.showNotification("Carnet d'entretien de la maison", {
      body: parts.join(', ') + '. Ouvre le carnet pour voir les tâches.',
      icon: iconUrl,
      badge: iconUrl,
      tag: 'carnet-rappel',
    });
    await cache.put('/last-notified.txt', new Response(data.date));
  } catch (error) {
    /* Rappel non affiché : on réessaiera plus tard. */
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(ENTRETIEN_URL);
    }),
  );
});
