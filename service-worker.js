/*
 * BEE ASSISTANT PRO — V7 PWA CACHE FIX R1
 * Zgodny z V7 SESSION RECOVERY FIX R2.
 * Cache zawiera tylko publiczne pliki aplikacji; nie zmienia danych pasieki.
 */
'use strict';

const ROOT = self.registration.scope;
const INDEX = new URL('./index.html', ROOT).href;
const CACHE_PREFIX = 'bee-pasieka-shell:' + encodeURIComponent(ROOT) + ':';
const CACHE_NAME = CACHE_PREFIX + 'v7-pwa-cache-fix-r1';
const LEGACY_CACHE = 'bee-pasieka-offline-v9-feeding-fix1';

const ASSETS = new Map([
  [new URL('./manifest.json', ROOT).href, 'manifest'],
  [new URL('./bee_icon_128x128.png', ROOT).href, 128],
  [new URL('./bee_icon_192x192.png', ROOT).href, 192],
  [new URL('./bee_icon_512x512.png', ROOT).href, 512]
]);

// Wyłącznie jawnie wskazane, wersjonowane biblioteki publiczne.
const LIBS = new Map([
  ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'css'],
  ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'js'],
  ['https://cdn.jsdelivr.net/npm/davidshimjs-qrcodejs@0.0.2/qrcode.min.js', 'js']
]);

function typeOf(response) {
  return (response.headers.get('content-type') || '').toLowerCase();
}

async function validResponse(response, kind) {
  if (!response || !response.ok || response.status !== 200 || response.type === 'opaque') return false;
  const type = typeOf(response);
  if (kind === 'html') {
    if (!type.includes('text/html')) return false;
    const text = await response.clone().text();
    return text.includes('bee-compact-view') &&
      text.includes('bee-live-sync-engine') &&
      /<\/html>\s*$/i.test(text);
  }
  if (kind === 'manifest') {
    if (!type.includes('json')) return false;
    try {
      const data = await response.clone().json();
      return !!data && typeof data.name === 'string' &&
        Array.isArray(data.icons) && typeof data.start_url === 'string';
    } catch (_) { return false; }
  }
  if (typeof kind === 'number') {
    if (!type.includes('image/png')) return false;
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    if (bytes.length < 45 ||
        ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Sygnatura PNG, nagłówek IHDR, rozmiar i końcowy znacznik IEND.
    return view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 &&
      view.getUint32(16) === kind && view.getUint32(20) === kind &&
      view.getUint32(bytes.length - 12) === 0 &&
      view.getUint32(bytes.length - 8) === 0x49454E44;
  }
  if (kind === 'css' && !type.includes('text/css')) return false;
  if (kind === 'js' && !/javascript|ecmascript/.test(type)) return false;
  if (kind === 'css' || kind === 'js') {
    const body = await response.clone().text();
    return body.trim().length > 100 && !/^\s*<(?:!doctype|html)/i.test(body);
  }
  return false;
}

// Limit obejmuje także pobranie i sprawdzenie treści, nie tylko nagłówków.
async function fetchChecked(url, kind, timeout = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const external = LIBS.has(url);
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      credentials: external ? 'omit' : 'same-origin',
      mode: external ? 'cors' : 'same-origin',
      redirect: 'error'
    });
    if (!await validResponse(response, kind)) throw new Error('Nieprawidłowa odpowiedź: ' + url);
    return response;
  } finally { clearTimeout(timer); }
}

async function putBestEffort(cache, url, response) {
  // Brak miejsca w cache nie blokuje poprawnej odpowiedzi z sieci.
  if (!cache) return;
  try { await cache.put(url, response.clone()); }
  catch (_) { /* Aktualna odpowiedź pozostaje dostępna. */ }
}

async function readCache() {
  try { return await caches.open(CACHE_NAME); }
  catch (_) { return null; }
}

async function cachedValid(cache, url, kind) {
  if (!cache) return null;
  try {
    const response = await cache.match(url);
    return await validResponse(response, kind) ? response : null;
  } catch (_) { return null; }
}

// Stara pamięć podręczna jest używana tylko do odzyskania jawnych bibliotek.
// Nie kasujemy globalnego cache V9 ani żadnego cache spoza zakresu aplikacji.
async function previousLibrary(url, kind) {
  try {
    const keys = await caches.keys();
    for (const name of keys.filter(k => k === LEGACY_CACHE ||
      (k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME))) {
      const response = await cachedValid(await caches.open(name), url, kind);
      if (response) return response;
    }
  } catch (_) {}
  return null;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const required = [[INDEX, 'html'], ...ASSETS];
    // Najpierw sprawdź komplet krytycznych plików. Nie aktywuj niepełnej wersji.
    const complete = await Promise.all(required.map(async ([url, kind]) =>
      [url, await fetchChecked(url, kind, 20000)]));
    await Promise.all(complete.map(([url, response]) => cache.put(url, response)));

    // Brak internetu do CDN nie blokuje aktualizacji samej aplikacji.
    await Promise.allSettled([...LIBS].map(async ([url, kind]) => {
      let response;
      try { response = await fetchChecked(url, kind); }
      catch (_) { response = await previousLibrary(url, kind); }
      if (response) await cache.put(url, response);
    }));

    // Nie wymuszamy odświeżenia otwartych formularzy.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Sprzątanie ograniczone do własnych, nowych cache w tym dokładnym scope.
    try {
      const names = await caches.keys();
      await Promise.allSettled(names.filter(name =>
        name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME
      ).map(name => caches.delete(name)));
    } catch (_) {}
    await self.clients.claim();
  })());
});

async function networkFirst(url, kind) {
  const cache = await readCache();
  try {
    const response = await fetchChecked(url, kind);
    await putBestEffort(cache, url, response);
    return response;
  } catch (_) {
    const fallback = await cachedValid(cache, url, kind);
    return fallback || Response.error();
  }
}

async function libraryFirst(url, kind) {
  const cache = await readCache();
  const saved = await cachedValid(cache, url, kind);
  if (saved) return saved;
  try {
    const response = await fetchChecked(url, kind);
    await putBestEffort(cache, url, response);
    return response;
  } catch (_) {
    const previous = await previousLibrary(url, kind);
    if (previous) {
      await putBestEffort(cache, url, previous);
      return previous;
    }
    return Response.error();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range') ||
      request.headers.has('authorization')) return;
  const url = new URL(request.url);

  // Każdy ruch Firebase, pogody, GPS, kafelków mapy i pozostałych API
  // omija cache Service Workera. Dotyczy też wszystkich operacji zapisu.
  if (LIBS.has(url.href)) {
    event.respondWith(libraryFirst(url.href, LIBS.get(url.href)));
    return;
  }
  if (url.origin !== new URL(ROOT).origin) return;
  const canonical = url.origin + url.pathname;
  if (request.mode === 'navigate' &&
      (canonical === ROOT || canonical === INDEX)) {
    event.respondWith(networkFirst(INDEX, 'html'));
    return;
  }
  if (ASSETS.has(canonical)) {
    // Ikony i manifest: sieć ma pierwszeństwo, również przy ?v=...
    event.respondWith(networkFirst(canonical, ASSETS.get(canonical)));
  }
});
