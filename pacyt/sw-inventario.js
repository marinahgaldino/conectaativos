/* Conecta Ativos — app de inventário sem internet e mais rápido para abrir.
 * - Arquivos /assets/ (nome muda a cada versão): saem direto da cópia do celular, sem esperar a rede.
 * - Telas do app: tenta a rede por até 2,5 s; se demorar (sinal fraco), abre a cópia guardada.
 * - Sem internet: tudo abre da cópia guardada. */
const CACHE = "conecta-inventario-v3";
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
  const daRede = () =>
    fetch(req).then((r) => {
      if (r.ok) {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(req, copia));
      }
      return r;
    });

  // Arquivos com versão no nome nunca mudam: cópia do celular primeiro (abre na hora).
  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(
      caches
        .open(CACHE)
        .then((c) => c.match(req))
        .then((g) => g || daRede())
        .catch(() => Response.error()),
    );
    return;
  }

  // Telas do app: rede com limite de 2,5 s quando já existe cópia guardada.
  if (navegacao) {
    e.respondWith(
      (async () => {
        const c = await caches.open(CACHE);
        const guardada = await c.match(req, { ignoreSearch: true });
        const rede = daRede();
        if (!guardada) return rede.catch(() => semRede(url, navegacao));
        const limite = new Promise((ok) => setTimeout(() => ok(null), 2500));
        const r = await Promise.race([rede.catch(() => null), limite]);
        return r || guardada;
      })(),
    );
    return;
  }

  e.respondWith(
    daRede()
      .catch(() => semRede(url, navegacao, req)),
  );
});

async function semRede(url, navegacao, req) {
  const c = await caches.open(CACHE);
  const guardada = req ? await c.match(req, { ignoreSearch: navegacao }) : await c.match(url.pathname, { ignoreSearch: true });
  if (guardada) return guardada;
  if (!navegacao) return Response.error();
  // Tela do app nunca aberta neste celular: volta para o início do app, que está guardado.
  if (url.pathname.startsWith("/app") && url.pathname !== "/app" && (await c.match("/app")))
    return new Response('<meta http-equiv="refresh" content="0;url=/app">', { headers: { "content-type": "text/html; charset=utf-8" } });
  return new Response(
    '<meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:24px;color:#1E2533"><h2>Sem internet</h2><p>Abra o app uma vez com internet neste celular para poder usar sem sinal.</p></body>',
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
