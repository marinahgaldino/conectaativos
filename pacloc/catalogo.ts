import { createFileRoute } from "@tanstack/react-router";

import { BUCKET, SELECT_COLUMNS, toEquipment, type EquipmentRow } from "@/lib/equipments-map";
import { registrarCacheCatalogo, versaoCacheCatalogo } from "@/lib/catalogo-cache";
import { ordenarPorCapacidade } from "@/lib/ordem-capacidade";
import { buscarAnuncios } from "@/lib/busca";
import { fotoPublica, podeSerPublica } from "@/lib/foto-publica";
import { anuncioNoLocal } from "@/lib/regioes";

// Catálogo completo da página /marketplace: lotes de 12 anúncios com filtros
// (busca, categoria, setor). Traz só a capa de cada anúncio — a galeria
// completa é buscada sob demanda quando o visitante abre os detalhes.
const POR_PAGINA = 12;
const TTL_MS = 60 * 1000;
const MAX_CHAVES = 50;
const cache = new Map<string, { at: number; body: string }>();
const emAndamento = new Map<string, Promise<string>>();

// Criar/editar/publicar/excluir anúncio zera as memórias deste catálogo.
registrarCacheCatalogo(() => {
  cache.clear();
  emAndamento.clear();
});

function limparTexto(valor: string | null): string {
  return (valor ?? "").trim().slice(0, 100);
}

async function montarLote(chave: string, params: URLSearchParams): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const pagina = Math.max(1, Number(params.get("pagina")) || 1);
  const q = limparTexto(params.get("q"));
  const categoria = limparTexto(params.get("categoria"));
  const setores = [...new Set(params.getAll("setor").map(limparTexto).filter(Boolean))].slice(
    0,
    20,
  );
  // Estado (UF, ex.: "SP") ou região (ex.: "Sudeste").
  const local = limparTexto(params.get("local"));

  const porCapacidade = params.get("ordem") !== "recentes";
  let query = supabaseAdmin
    .from("equipments")
    .select(`${SELECT_COLUMNS}, ordem_exibicao, created_at${q ? ", descricao" : ""}`, {
      count: "exact",
    })
    .eq("publicado", true)
    .eq("rascunho", false)
    .neq("aprovacao", "recusado");

  if (params.get("ordem") === "recentes") {
    query = query.order("created_at", { ascending: false }).order("id");
  } else {
    // Ordem final (fixados, tema, capacidade) é aplicada abaixo, após ler todos.
    query = query.order("created_at", { ascending: false }).order("id");
  }

  if (categoria) query = query.eq("categoria", categoria);
  // Vários setores marcados = anúncios de qualquer um deles.
  if (setores.length > 0) query = query.overlaps("setores", setores);
  // Com busca, lê tudo e filtra aqui (sem acento, plural, qualquer campo, por relevância).
  const inicio = (pagina - 1) * POR_PAGINA;
  const leTudo = porCapacidade || !!q || !!local;
  const { data, error, count } = leTudo
    ? await query.range(0, 1999)
    : await query.range(inicio, inicio + POR_PAGINA - 1);
  if (error) throw new Error(error.message);

  type Linha = EquipmentRow & {
    ordem_exibicao: number | null;
    created_at: string;
    descricao?: string | null;
  };
  let todas = (data ?? []) as unknown as Linha[];
  if (porCapacidade) todas = ordenarPorCapacidade(todas);
  if (local) todas = todas.filter((row) => anuncioNoLocal(row.estado, local));
  if (q) todas = buscarAnuncios(todas, q);
  const rows = leTudo ? todas.slice(inicio, inicio + POR_PAGINA) : todas;

  // Assina só a capa de cada anúncio, em uma única chamada em lote.
  const capas = rows.map((row) => row.imagem ?? row.fotos?.find(Boolean) ?? "");
  const mapa = new Map<string, string>();
  const caminhos = [...new Set(capas.filter(Boolean))];
  if (caminhos.length > 0) {
    const { data: assinadas } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrls(caminhos, 60 * 60 * 24 * 7);
    for (const item of assinadas ?? []) {
      if (item?.path && item.signedUrl) mapa.set(item.path, item.signedUrl);
    }
  }

  const { getEquipmentLinkCodes } = await import("@/lib/equipment-links.server");
  const codes = await getEquipmentLinkCodes();
  const itens = rows.map((row, i) =>
    toEquipment(
      { ...row, linkCode: codes.get(row.id) },
      mapa.has(capas[i] ?? "")
        ? podeSerPublica(capas[i] ?? "")
          ? fotoPublica(capas[i] ?? "")
          : (mapa.get(capas[i] ?? "") ?? "")
        : "",
      [],
    ),
  );
  const total = q || local ? todas.length : (count ?? 0);
  return JSON.stringify({ itens, total, temMais: inicio + itens.length < total });
}

export const Route = createFileRoute("/api/public/catalogo")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const chave = url.search.slice(1) || "todos";
          const agora = Date.now();
          const versao = versaoCacheCatalogo();
          const hit = cache.get(chave);

          if (hit && agora - hit.at <= TTL_MS) {
            return new Response(hit.body, { headers: respostaHeaders });
          }

          let promessa = emAndamento.get(chave);
          if (!promessa) {
            promessa = montarLote(chave, url.searchParams).finally(() => emAndamento.delete(chave));
            emAndamento.set(chave, promessa);
          }

          const body = await promessa;
          if (versao === versaoCacheCatalogo()) {
            cache.set(chave, { at: Date.now(), body });
            if (cache.size > MAX_CHAVES) cache.delete(cache.keys().next().value!);
          }
          return new Response(body, { headers: respostaHeaders });
        } catch (error) {
          console.error("Falha ao carregar catálogo paginado", error);
          return Response.json(
            { itens: [], total: 0, temMais: false },
            { headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});

const respostaHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "public, max-age=60, s-maxage=60",
};
