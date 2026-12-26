const C = "bande-son-17", FILES = ["/", "/app.js", "/manifest.webmanifest", "/icon-180.png", "/icon-512.png", "/plate.webp", "/wood.webp", "/ring.webp", "/knurl.webp", "/knob.webp", "/ring-or.webp", "/knurl-or.webp", "/knob-or.webp", "/ring-noir.webp", "/knurl-noir.webp", "/knob-noir.webp", "/ring-blanc.webp", "/knurl-blanc.webp", "/knob-blanc.webp", "/carbon.webp", "/leather.webp", "/marble.webp", "/gold.webp", "/field.webp", "/candy.webp", "/neon.webp", "/galaxy.webp", "/spotify", "/spotify.js", "/spotify.webmanifest", "/platine-180.png", "/platine-512.png"];
self.oninstall = (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
self.onactivate = (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C && x !== "bande-son-art").map((x) => caches.delete(x)))).then(() => self.clients.claim()));
self.onfetch = (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith(caches.match(e.request.mode === "navigate" ? (u.pathname.startsWith("/spotify") ? "/spotify" : "/") : e.request).then((r) => r || fetch(e.request)));
};
