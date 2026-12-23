/* Two jobs: keep the app working with no connection, and add the isolation headers that
   let the engine use several CPU threads on hosts that cannot set headers themselves. */
const CACHE = "cashvision-__BUILD__";
const FILES = /*__FILES__*/[];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith("cashvision-") && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
const isolate = r => {
  if (!r || r.status === 0) return r;
  const h = new Headers(r.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin"); h.set("Cross-Origin-Embedder-Policy", "require-corp"); h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};
self.addEventListener("fetch", e => {
  const q = e.request;
  if (q.method !== "GET" || new URL(q.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (q.mode === "navigate") { try { return isolate(await fetch(q)); } catch { return isolate(await c.match("./")); } }
    return isolate((await c.match(q, { ignoreSearch: true })) ?? (await fetch(q)));
  })());
});
