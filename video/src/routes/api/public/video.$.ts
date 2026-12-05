import { createFileRoute } from "@tanstack/react-router";

import { podeSerVideoPublico } from "@/lib/foto-publica";

/**
 * Entrega o vídeo de um anúncio a partir do R2 (sem custo de tráfego de saída), com suporte a
 * "Range" (o navegador pede o vídeo em pedaços ao tocar e ao avançar).
 * Na primeira vez o vídeo é copiado do Supabase para o R2; dali em diante não sai mais do Supabase.
 * Sem R2 configurado, devolve um link assinado do Supabase (como antes).
 */
const BUCKET = "equipamentos";
const TIPOS: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};
const CACHE = "public, max-age=31536000, immutable";

function decodificar(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function resposta(r: Response, tipo: string, metodo: string): Response {
  const h = new Headers({ "Content-Type": tipo, "Cache-Control": CACHE, "Accept-Ranges": "bytes" });
  for (const k of ["content-length", "content-range", "etag", "last-modified"]) {
    const v = r.headers.get(k);
    if (v) h.set(k, v);
  }
  return new Response(metodo === "HEAD" ? null : r.body, { status: r.status === 206 ? 206 : 200, headers: h });
}

async function entregar(request: Request, splat: string): Promise<Response> {
  const path = decodificar(splat);
  if (!podeSerVideoPublico(path)) return new Response("Não encontrado", { status: 404 });
  const ext = (path.split(".").pop() ?? "").toLowerCase();
  const tipo = TIPOS[ext] ?? "video/mp4";
  const intervalo = request.headers.get("range");
  const chave = BUCKET + "/" + path;

  const { r2Ativo, r2Ler, r2Gravar } = await import("@/lib/r2.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  if (r2Ativo()) {
    try {
      const doR2 = await r2Ler(chave, intervalo);
      if (doR2) return resposta(doR2, tipo, request.method);
      // Primeira vez: copia do Supabase para o R2 e entrega do R2.
      const { data, error } = await supabaseAdmin.storage.from(BUCKET).download(path);
      if (error || !data) return new Response("Não encontrado", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
      const bytes = await data.arrayBuffer();
      await r2Gravar(chave, bytes, tipo);
      const copiado = await r2Ler(chave, intervalo);
      if (copiado) return resposta(copiado, tipo, request.method);
      return new Response(request.method === "HEAD" ? null : bytes, {
        headers: { "Content-Type": tipo, "Cache-Control": CACHE, "Accept-Ranges": "bytes" },
      });
    } catch {
      /* R2 indisponível: cai no link do Supabase abaixo */
    }
  }

  const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (!data?.signedUrl) return new Response("Não encontrado", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, "Cache-Control": "private, max-age=300" } });
}

export const Route = createFileRoute("/api/public/video/$")({
  server: {
    handlers: {
      GET: async ({ request, params }) => entregar(request, (params as { _splat?: string })._splat ?? ""),
      HEAD: async ({ request, params }) => entregar(request, (params as { _splat?: string })._splat ?? ""),
    },
  },
});
