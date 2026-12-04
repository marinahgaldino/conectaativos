import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ *
 * Cache na borda (Cloudflare) da página inicial e da lista pública de
 * anúncios. Quem abre o site/app recebe na hora a última versão pronta;
 * se ela tiver mais de 1 minuto, uma nova é montada por trás para a
 * próxima visita. A chave inclui a versão do build: depois de cada
 * publicação a página guardada é descartada (os arquivos antigos de
 * JS/CSS deixam de existir).
 * ------------------------------------------------------------------ */
declare const __BUILD_ID__: string | undefined;
const VERSAO_BUILD = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "";
const CAMINHOS_EM_CACHE = new Set(["/", "/api/public/equipments"]);
const FRESCO_MS = 60_000;
const GUARDA_SEG = 24 * 60 * 60;

type Ctx = { waitUntil?: (p: Promise<unknown>) => void };
type Renderizar = (request: Request) => Promise<Response>;

function cacheDaBorda(): Cache | undefined {
  const c = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
  return c?.default;
}

async function comCacheDaBorda(request: Request, ctx: unknown, renderizar: Renderizar): Promise<Response> {
  const url = new URL(request.url);
  const cache = cacheDaBorda();
  if (
    !VERSAO_BUILD ||
    !cache ||
    request.method !== "GET" ||
    url.search ||
    !CAMINHOS_EM_CACHE.has(url.pathname)
  ) {
    return renderizar(request);
  }

  const chave = new Request(`${url.origin}/__cache-borda/${VERSAO_BUILD}${url.pathname}`);

  const montarEGuardar = async (): Promise<Response | null> => {
    // Monta sem cookies nem login: o conteúdo dessas duas páginas é igual para todos.
    const limpo = new Request(`${url.origin}${url.pathname}`, {
      headers: { accept: request.headers.get("accept") ?? "*/*" },
    });
    const res = await renderizar(limpo);
    if (res.status !== 200) return null;
    const corpo = await res.text();
    const tipo = res.headers.get("content-type") ?? "text/html; charset=utf-8";
    const cacheControlOriginal = res.headers.get("cache-control") ?? "public, max-age=0";
    await cache.put(
      chave,
      new Response(corpo, {
        headers: {
          "content-type": tipo,
          "cache-control": `public, s-maxage=${GUARDA_SEG}`,
          "x-gerado-em": String(Date.now()),
          "x-cache-control-original": cacheControlOriginal,
        },
      }),
    );
    return new Response(corpo, {
      headers: { "content-type": tipo, "cache-control": cacheControlOriginal, "x-borda": "MISS" },
    });
  };

  try {
    const salvo = await cache.match(chave);
    if (salvo) {
      const idade = Date.now() - Number(salvo.headers.get("x-gerado-em") ?? 0);
      if (idade > FRESCO_MS) {
        const atualizar = montarEGuardar().catch((e) => console.error(e));
        (ctx as Ctx | undefined)?.waitUntil?.(atualizar);
      }
      return new Response(salvo.body, {
        headers: {
          "content-type": salvo.headers.get("content-type") ?? "text/html; charset=utf-8",
          "cache-control": salvo.headers.get("x-cache-control-original") ?? "public, max-age=0",
          "x-borda": idade > FRESCO_MS ? "STALE" : "HIT",
        },
      });
    }
    const novo = await montarEGuardar();
    return novo ?? renderizar(request);
  } catch (e) {
    console.error(e);
    return renderizar(request);
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      return await comCacheDaBorda(request, ctx, async (req) => {
        const response = await handler.fetch(req, env, ctx);
        return await normalizeCatastrophicSsrResponse(response);
      });
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
