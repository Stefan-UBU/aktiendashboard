/* Service Worker für Stefans Aktien-Dashboard
   App-Hülle: cache-first (versioniert).
   Daten (universe.js, snapshot.js, data/<KÜRZEL>.json): network-first, offline aus dem Cache.
   Aktien-Dateien landen erst im Cache, wenn sie einmal geöffnet wurden.
   Google Fonts: stale-while-revalidate. */
const VERSION = "v6";
const SHELL = `breakout-shell-${VERSION}`;
const DATA = "breakout-data";
const RUNTIME = "breakout-runtime";
const ASSETS = [
  "./", "index.html", "app.css", "app.js", "universe.js", "snapshot.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("breakout-shell-") && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });

async function networkFirst(req, cacheName, key) {
  const cache = await caches.open(cacheName);
  try {
    const r = await fetch(req, { cache: "no-store" });
    if (r.ok) cache.put(key || req, r.clone());
    return r;
  } catch (_) {
    return (await cache.match(key || req)) || (await caches.match(key || req)) || Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith((async () => {
      const cache = await caches.open(RUNTIME);
      const hit = await cache.match(req);
      const net = fetch(req).then((r) => { if (r.ok || r.type === "opaque") cache.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })());
    return;
  }
  if (url.origin !== location.origin) return;

  const top = ["universe.js", "snapshot.js"].find((f) => url.pathname.endsWith("/" + f));
  if (top) { e.respondWith(networkFirst(req, SHELL, top)); return; }
  if (url.pathname.includes("/data/") && url.pathname.endsWith(".json")) { e.respondWith(networkFirst(req, DATA)); return; }

  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(async () => (await caches.match("index.html")) || Response.error()));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
