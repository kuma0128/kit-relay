// Keeps a copy of the app's own files so it opens with no connection, a stalled one or a failing host.
//
// Each release is one cache, stored whole or not at all, and the copy always answers first. The
// network is asked only when a new release is stored or when a file is missing from the copy.
// A new release waits until every tab of the old one is closed. It never takes over a page that is
// open, so files of two releases do not meet in one page.

// Change this name with every release. Without that, visitors keep the files they already have.
const CACHE = 'kit-relay-v8';
const FILES = [
  './',
  './index.html',
  './styles.css',
  './icon.svg',
  './src/app.js',
  './src/art.js',
  './src/example.js',
  './src/explain.js',
  './src/forms.js',
  './src/html.js',
  './src/model.js',
  './src/print.js',
  './src/replan.js',
  './src/solver.js',
  './src/store.js',
  './src/view.js',
];

const addressOf = (path) => new URL(path, self.location.href).href;
const HOME = addressOf('./');
const BUILT_IN = new Set(FILES.map(addressOf));

self.addEventListener('install', (event) => {
  // Past the browser's own HTTP cache, which could still hold files from the release before.
  // If one file fails, addAll stores none, and the release already in use stays.
  const files = FILES.map((path) => new Request(path, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(
    names.filter((name) => name.startsWith('kit-relay-') && name !== CACHE).map((name) => caches.delete(name)),
  )));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { origin, pathname } = new URL(request.url);
  const address = origin + pathname; // without the query, which changes nothing here
  if (!BUILT_IN.has(address)) return;
  // Both page addresses are the same page. The folder address is the one hosts do not redirect.
  event.respondWith(answer(request.mode === 'navigate' ? HOME : address, request.redirect));
});

async function answer(address, redirect) {
  const cache = await caches.open(CACHE);
  const copy = await cache.match(address, { ignoreVary: true });
  if (copy) return copy;
  const fresh = await fetch(address, { cache: 'no-cache', redirect });
  if (fresh.ok) await cache.put(address, fresh.clone());
  return fresh;
}
