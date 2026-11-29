/* Breakout-Check Service Worker
   App-Hülle: cache-first (versioniert). Daten (data.js, profiles.js, snapshot.js): network-first, damit neue Rückrechnungen sofort ankommen,
   offline aus dem Cache. Google Fonts: stale-while-revalidate. */
const VERSION = "v3";
const SHELL = `breakout-shell-${VERSION}`;
const RUNTIME = "breakout-runtime";
const ASSETS = [
  "./", "index.html", "app.css", "app.js", "data.js", "profiles.js", "snapshot.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png",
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

  const dataFile = ["data.js", "profiles.js", "snapshot.js"].find((f) => url.pathname.endsWith("/" + f)) || null;
  if (dataFile) {
    e.respondWith((async () => {
      try {
        const r = await fetch(req, { cache: "no-store" });
        if (r.ok) (await caches.open(SHELL)).put(dataFile, r.clone());
        return r;
      } catch (_) {
        return (await caches.match(dataFile)) || Response.error();
      }
    })());
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(async () => (await caches.match("index.html")) || Response.error()));
    return;
  }

  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
