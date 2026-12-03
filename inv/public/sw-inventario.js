/* Conecta Ativos — inventário sem internet.
 * Com internet, tudo vem da rede (nada muda no site). Sem internet, as telas do inventário
 * e da coleta abrem a partir da cópia guardada no celular. */
const CACHE = "conecta-inventario-v1";
const TELAS = /^\/(admin\/inventarios|coleta)(\/|$)/;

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
        return (
          (await c.match(req, { ignoreSearch: navegacao })) ||
          (navegacao ? new Response("<h1>Sem internet</h1><p>Abra esta tela uma vez com internet para poder usar sem sinal.</p>", { headers: { "content-type": "text/html; charset=utf-8" } }) : Response.error())
        );
      }),
  );
});
