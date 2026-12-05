import { createFileRoute } from "@tanstack/react-router";

import { registrarCacheCatalogo, versaoCacheCatalogo } from "@/lib/catalogo-cache";
import { contarLocais } from "@/lib/regioes";

// Etiquetas do topo do catálogo: setores e categorias realmente usados nos
// anúncios publicados. Cache de 5 minutos, igual ao restante da vitrine.
const TTL_MS = 60 * 1000;
let cache: { at: number; body: string } | null = null;
let emAndamento: Promise<string> | null = null;

// Criar/editar/publicar/excluir anúncio zera as memórias das etiquetas.
registrarCacheCatalogo(() => {
  cache = null;
  emAndamento = null;
});

const respostaHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "public, max-age=60, s-maxage=60",
};

async function montarTags(): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("equipments")
    .select("categoria, setores, estado")
    .eq("publicado", true)
    .eq("rascunho", false)
    .neq("aprovacao", "recusado");
  if (error) throw new Error(error.message);

  const setores = new Map<string, number>();
  const categorias = new Map<string, number>();
  for (const row of data ?? []) {
    if (row.categoria) categorias.set(row.categoria, (categorias.get(row.categoria) ?? 0) + 1);
    for (const s of new Set((row.setores ?? []).map((v: string) => (v ?? "").trim()))) {
      if (s) setores.set(s, (setores.get(s) ?? 0) + 1);
    }
  }
  const lista = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "pt-BR"))
      .map(([nome, total]) => ({ nome, total }));
  return JSON.stringify({
    setores: lista(setores),
    categorias: lista(categorias),
    locais: contarLocais((data ?? []).map((row) => row.estado)),
    total: (data ?? []).length,
  });
}

export const Route = createFileRoute("/api/public/catalogo-setores")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const agora = Date.now();
          const versao = versaoCacheCatalogo();
          if (cache && agora - cache.at <= TTL_MS) return new Response(cache.body, { headers: respostaHeaders });
          emAndamento ??= montarTags().finally(() => { emAndamento = null; });
          const body = await emAndamento;
          if (versao === versaoCacheCatalogo()) cache = { at: Date.now(), body };
          return new Response(body, { headers: respostaHeaders });
        } catch (error) {
          console.error("Falha ao carregar etiquetas do catálogo", error);
          return Response.json({ setores: [], categorias: [] }, { headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
