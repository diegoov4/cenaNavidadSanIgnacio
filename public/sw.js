// Service worker de la web de la comida de Navidad.
// Guarda la web y la última lista en el móvil, para que se pueda ver aunque
// los operadores bloqueen Cloudflare durante el fútbol.
const VERSION = "v4";
const CACHE = "cachimba-" + VERSION;
const SHELL = ["./", "img/icono.jpg", "img/portada.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("cachimba-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Red primero (con tiempo límite); si falla, lo último guardado.
async function networkFirst(request, cacheKey, ms) {
  const cache = await caches.open(CACHE);
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    const res = await fetch(request, { signal: ac.signal });
    clearTimeout(t);
    if (res.ok) { cache.put(cacheKey, res.clone()); return res; }
    // Error del servidor (p. ej. 404 o 5xx): mejor la copia guardada, si la hay.
    const saved = await cache.match(cacheKey);
    if (!saved) return res;
    throw new Error("respuesta " + res.status);
  } catch (e) {
    const hit = await cache.match(cacheKey);
    if (!hit) throw e;
    // Se marca para que la página sepa que es la copia guardada.
    const headers = new Headers(hit.headers);
    headers.set("x-desde-cache", "1");
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
  }
}

// Caché primero, refrescando por detrás (imágenes y tipografías).
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const net = fetch(request).then((res) => { if (res.ok || res.type === "opaque") cache.put(request, res.clone()); return res; }).catch(() => hit);
  return hit || net;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.pathname.includes("/api/fotos")) return; // las fotos van siempre por red
  if (url.pathname.endsWith("/api/asistentes")) {
    event.respondWith(networkFirst(req, "lista", 6000));
    return;
  }
  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req, "./", 5000));
    return;
  }
  if (url.origin === location.origin || url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com")) {
    event.respondWith(staleWhileRevalidate(req));
  }
});
