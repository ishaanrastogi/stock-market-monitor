// Offline support. Every request goes to the network first (revalidating the browser
// cache), so a new version shows up on the next open. The cache is only a fallback offline.
const CACHE = "mm-v10";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const same = new URL(req.url).origin === self.location.origin;
  e.respondWith(
    fetch(same ? new Request(req, { cache: "no-cache" }) : req)
      .then((r) => { if (r.ok && same) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
