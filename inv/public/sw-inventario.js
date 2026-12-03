/* Conecta Ativos — app de inventário sem internet.
 * Com internet, tudo vem da rede (nada muda no site). Sem internet, o app (/app) e as telas
 * do inventário abrem a partir da cópia guardada no celular. */
const CACHE = "conecta-inventario-v2";
const TELAS = /^\/(app|admin\/inventarios)(\/|$)/;

// Versões antigas do cache saem sozinhas.
self.addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("conecta-inventario-") && k !== CACHE).map((k) => caches.delete(k))))),
);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// A página manda a lista do que ela carregou (scripts, estilos, a própria tela) para guardar.
self.addEventListener("message", (e) => {
  const urls = (e.data && e.data.guardar) || [];
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(
        urls
          .filter((u) => new URL(u, self.location.origin).origin === self.location.origin)
          .map((u) => fetch(u, { credentials: "same-origin" }).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => null)),
      ),
    ),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_server") || url.pathname.startsWith("/api/")) return;
  const navegacao = req.mode === "navigate";
  const guardavel = (navegacao && TELAS.test(url.pathname)) || url.pathname.startsWith("/assets/") || /\.(js|css|woff2?|png|svg|webmanifest)$/.test(url.pathname);
  if (!guardavel) return;
  e.respondWith(
    fetch(req)
      .then((r) => {
        if (r.ok) {
          const copia = r.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return r;
      })
      .catch(async () => {
        const c = await caches.open(CACHE);
        const guardada = await c.match(req, { ignoreSearch: navegacao });
        if (guardada) return guardada;
        if (!navegacao) return Response.error();
        // Tela do app nunca aberta neste celular: volta para o início do app, que está guardado.
        if (url.pathname.startsWith("/app") && url.pathname !== "/app" && (await c.match("/app")))
          return new Response('<meta http-equiv="refresh" content="0;url=/app">', { headers: { "content-type": "text/html; charset=utf-8" } });
        return new Response(
          '<meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:24px;color:#1E2533"><h2>Sem internet</h2><p>Abra o app uma vez com internet neste celular para poder usar sem sinal.</p></body>',
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }),
  );
});
