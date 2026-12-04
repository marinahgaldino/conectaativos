import { createFileRoute } from "@tanstack/react-router";

import { podeSerPublica } from "@/lib/foto-publica";

/**
 * Entrega a foto pública de um anúncio com cache de 1 ano (o nome do arquivo nunca muda:
 * foto nova = arquivo novo). Ordem: cache da Cloudflare → R2 (sem custo de tráfego) →
 * Supabase (só na primeira vez; a foto é copiada para o R2 e não sai mais do Supabase).
 */
const BUCKET = "equipamentos";
const TIPOS: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};
const CACHE_LONGO = "public, max-age=31536000, immutable";

function decodificar(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export const Route = createFileRoute("/api/public/foto/$")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const path = decodificar((params as { _splat?: string })._splat ?? "");
        if (!podeSerPublica(path)) return new Response("Não encontrado", { status: 404 });
        const borda = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
        const chave = new Request(new URL(request.url).origin + "/api/public/foto/" + path.split("/").map(encodeURIComponent).join("/"));
        if (borda) {
          const guardada = await borda.match(chave);
          if (guardada) return guardada;
        }
        const ext = (path.split(".").pop() ?? "").toLowerCase();
        const tipoPadrao = TIPOS[ext] ?? "application/octet-stream";
        const guardarNaBorda = async (resposta: Response) => {
          if (!borda) return;
          try {
            await borda.put(chave, resposta.clone());
          } catch {
            /* sem cache na borda: segue entregando direto */
          }
        };

        // 1) R2: sem custo de tráfego de saída.
        const { r2Ativo, r2Ler, r2Gravar } = await import("@/lib/r2.server");
        if (r2Ativo()) {
          try {
            const doR2 = await r2Ler(BUCKET + "/" + path);
            if (doR2) {
              const resposta = new Response(doR2.body, {
                headers: { "Content-Type": doR2.headers.get("content-type") || tipoPadrao, "Cache-Control": CACHE_LONGO },
              });
              await guardarNaBorda(resposta);
              return resposta;
            }
          } catch {
            /* R2 indisponível: busca no Supabase */
          }
        }

        // 2) Supabase (primeira vez): entrega e copia para o R2.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.storage.from(BUCKET).download(path);
        if (error || !data)
          return new Response("Não encontrado", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
        const bytes = await data.arrayBuffer();
        const tipo = TIPOS[ext] ?? (data.type || "application/octet-stream");
        if (r2Ativo()) {
          try {
            await r2Gravar(BUCKET + "/" + path, bytes, tipo);
          } catch {
            /* se não gravar agora, grava na próxima visita */
          }
        }
        const resposta = new Response(bytes, { headers: { "Content-Type": tipo, "Cache-Control": CACHE_LONGO } });
        await guardarNaBorda(resposta);
        return resposta;
      },
    },
  },
});
