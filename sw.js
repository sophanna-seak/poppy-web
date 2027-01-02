/*
 * Poppy web app: keeps a copy of Poppy's OWN files on the phone, so the
 * app still opens when the web host cannot be reached.
 *
 * - Only Poppy's own files, and only the ones listed here.
 * - The internet copy is always tried first; the kept copy is used only
 *   when that fails. So an update arrives the next time the phone is online.
 * - Nothing from YouTube or Google is touched, kept or changed here: the
 *   player, its adverts, the pictures and the data service go straight to
 *   the internet as before. Videos cannot play without internet.
 * - No saved list, key or PIN is in here (those are in the browser's own
 *   storage and never leave the phone).
 */
'use strict';
var CACHE = 'poppy-files-10';
var FILES = ['app.html', 'app.css', 'theme.js', 'rules.js', 'library.js', 'shelves.js', 'time.js', 'share.js', 'api.js', 'app.js',
  'baloo2.ttf', 'icon-180.png', 'icon-512.png', 'app.webmanifest'];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (event) {
  var req = event.request, url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;      // YouTube, Google: not ours, not touched
  var scope = new URL('./', self.location.href).pathname;
  if (url.pathname.indexOf(scope) !== 0) return;
  var name = url.pathname.slice(scope.length);
  if (FILES.indexOf(name) < 0) return;                                          // anything else of the host: as usual
  event.respondWith(
    // 'no-cache' = always ask the host whether the file changed, so an update is never held back by the browser's own store.
    fetch(req, { cache: 'no-cache' }).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (cache) { cache.put(name, copy); }); }
      return res;
    }).catch(function () {
      return caches.open(CACHE).then(function (cache) { return cache.match(name); }).then(function (hit) { return hit || Response.error(); });
    })
  );
});
