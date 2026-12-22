/* Сервис-воркер «Шпоры»: кэширует всё приложение целиком при установке,
   поэтому после первого открытия сайт работает без интернета. */
const VERSION = 'shpora-v2';

const PRECACHE = [
  './',
  './index.html',
  './css/app.css',
  './js/app.js',
  './js/data.js',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './img/school-er.png',
  './img/task10-data.png',
  './img/task10-schema.png'
];

const resolve = (path) => new URL(path, self.location.href).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) =>
        cache.addAll(
          PRECACHE.map((path) => new Request(resolve(path), { cache: 'reload' }))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('shpora-') && key !== VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Любая навигация (в том числе по прямым ссылкам) отдаёт кэшированный index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      caches
        .open(VERSION)
        .then((cache) => cache.match(resolve('./index.html')))
        .then((cached) => cached || fetch(request))
    );
    return;
  }

  // Остальные локальные ресурсы: сначала кэш, потом сеть (с докладыванием в кэш)
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(resolve('./index.html')));
    })
  );
});
