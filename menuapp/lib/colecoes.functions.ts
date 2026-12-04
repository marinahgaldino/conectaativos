import type { Database } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { limparCacheCatalogo } from "@/lib/catalogo-cache";
import { SELECT_COLUMNS, signRowsMedia, type EquipmentRow } from "@/lib/equipments-map";
import { ordenarPorCapacidade } from "@/lib/ordem-capacidade";
import { slugColecao } from "./colecoes";

export const listAdminColecoes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { data, error } = await context.supabase
      .from("colecoes")
      .select("*, colecao_equipments(equipment_id), cliente_colecoes(cliente_id)")
      .order("ordem")
      .order("nome");
    if (error) throw new Error(error.message);
    const { data: com } = await context.supabase
      .from("colecao_precificacao")
      .select("colecao_id, comissao_padrao_pct");
    const mapa = new Map((com ?? []).map((c) => [c.colecao_id, c.comissao_padrao_pct]));
    return (data ?? []).map((c) => ({ ...c, comissao_padrao_pct: mapa.get(c.id) ?? null }));
  });

export interface ColecaoInput {
  id?: string | undefined;
  nome: string;
  slug: string;
  descricao: string;
  capa_equipment_id: string | null;
  estado?: string | null;
  ativa: boolean;
  mostrar_na_home: boolean;
  ordem: number;
  equipmentIds: string[];
  /** Só admin; tabela colecao_precificacao, nunca pública. */
  comissao_padrao_pct?: number | null;
  /** Cliente dono dos equipamentos (tabela cliente_colecoes); só usado na tela de projetos. */
  clienteId?: string | null;
}
export const changeProjectMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projetoId: string; equipmentId: string; adicionar: boolean }) => d)
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const q = context.supabase.from("colecao_equipments");
    const { error } = data.adicionar
      ? await q.upsert(
          { colecao_id: data.projetoId, equipment_id: data.equipmentId },
          { onConflict: "colecao_id,equipment_id" },
        )
      : await q.delete().eq("colecao_id", data.projetoId).eq("equipment_id", data.equipmentId);
    if (error) throw new Error(error.message);
    if (!data.adicionar) {
      const { error: e } = await context.supabase
        .from("colecoes")
        .update({ capa_equipment_id: null })
        .eq("id", data.projetoId)
        .eq("capa_equipment_id", data.equipmentId);
      if (e) throw new Error(e.message);
    }
    limparCacheCatalogo();
    return { ok: true };
  });
export const saveColecao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: ColecaoInput) => {
    if (!d.nome.trim() || !d.slug || slugColecao(d.slug) !== d.slug)
      throw new Error("Preencha nome e endereço válido do projeto.");
    if (!Number.isInteger(d.ordem)) throw new Error("Ordem inválida");
    return d;
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { data: id, error } = await context.supabase.rpc("salvar_colecao", {
      _id: data.id ?? null,
      _nome: data.nome,
      _slug: data.slug,
      _descricao: data.descricao.trim() || null,
      _capa: data.capa_equipment_id,
      _ativa: data.ativa,
      _home: data.mostrar_na_home,
      _ordem: data.ordem,
      _equipments: [...new Set(data.equipmentIds)],
    } as unknown as Database["public"]["Functions"]["salvar_colecao"]["Args"]);
    if (error)
      throw new Error(
        error.code === "23505" ? "Já existe um projeto com este endereço." : error.message,
      );
    if (id && data.estado !== undefined) {
      const { error: e } = await context.supabase
        .from("colecoes")
        .update({ estado: data.estado?.trim() || null })
        .eq("id", id as string);
      if (e) throw new Error(e.message);
    }
    if (id && data.comissao_padrao_pct !== undefined) {
      const { error: e } = await context.supabase
        .from("colecao_precificacao")
        .upsert(
          {
            colecao_id: id as string,
            comissao_padrao_pct: data.comissao_padrao_pct,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "colecao_id" },
        );
      if (e) throw new Error(e.message);
    }
    limparCacheCatalogo();
    return { id };
  });

export const getPublicColecao = createServerFn({ method: "GET" })
  .inputValidator((d: { slug: string }) => ({ slug: d.slug.slice(0, 200) }))
  .handler(async ({ data }) => {
    const { publicClient } = await import("./public-client.server");
    let client = publicClient();
    const { data: ativa, error } = await client
      .from("colecoes")
      .select("*")
      .eq("slug", data.slug)
      .eq("ativa", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    let colecao = ativa;
    let soLink = false;
    if (!colecao) {
      // Projeto interno com página só por link: abre pelo endereço próprio, sem aparecer no site.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: pp, error: e1 } = await supabaseAdmin
        .from("prospeccao_projetos")
        .select("colecao_id, nome_publico, slug_publico, descricao_publica")
        .eq("slug_publico", data.slug)
        .eq("so_link", true)
        .maybeSingle();
      if (e1) throw new Error(e1.message);
      if (!pp) return null;
      const { data: interna, error: e2 } = await supabaseAdmin
        .from("colecoes")
        .select("*")
        .eq("id", pp.colecao_id)
        .maybeSingle();
      if (e2) throw new Error(e2.message);
      if (!interna) return null;
      colecao = {
        ...interna,
        nome: pp.nome_publico || interna.nome,
        slug: pp.slug_publico as string,
        descricao: pp.descricao_publica ?? null,
      };
      soLink = true;
      client = supabaseAdmin as unknown as typeof client;
    }
    const rows: (EquipmentRow & { ordem_exibicao: number | null; created_at: string })[] = [];
    for (let start = 0; ; start += 500) {
      const { data: lote, error: e } = await client
        .from("equipments")
        .select(
          `${SELECT_COLUMNS}, ordem_exibicao, created_at, colecao_equipments!inner(colecao_id)`,
        )
        .eq("colecao_equipments.colecao_id", colecao.id)
        .eq("publicado", true)
        .eq("rascunho", false)
        .neq("aprovacao", "recusado")
        .order("id")
        .range(start, start + 499);
      if (e) throw new Error(e.message);
      rows.push(...((lote ?? []) as unknown as typeof rows));
      if ((lote ?? []).length < 500) break;
    }
    const { getEquipmentLinkCodes } = await import("./equipment-links.server");
    const codes = await getEquipmentLinkCodes();
    // Private equipment media needs privileged signing only after public RLS filtered the rows.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const equipments = await signRowsMedia(
      supabaseAdmin,
      ordenarPorCapacidade(rows).map((r) => ({ ...r, linkCode: codes.get(r.id) })),
    );
    const capa = equipments.find((e) => e.id === colecao.capa_equipment_id)?.imagem ?? "";
    return { colecao, equipments, capa, soLink };
  });

export const getHomeColecoes = createServerFn({ method: "GET" }).handler(async () => {
  const { publicClient } = await import("./public-client.server");
  const client = publicClient();
  const { data, error } = await client
    .from("colecoes")
    .select("id,nome,slug,estado,capa_equipment_id,colecao_equipments(equipment_id)")
    .eq("ativa", true)
    .eq("mostrar_na_home", true)
    .order("ordem")
    .order("nome");
  if (error) throw new Error(error.message);
  const lista = data ?? [];
  if (!lista.length) return [];
  // Só anúncios públicos (RLS do relacionamento já filtra) entram na contagem e na capa.
  const ids = [
    ...new Set(
      lista
        .flatMap((c) => [c.capa_equipment_id, ...c.colecao_equipments.map((e) => e.equipment_id)])
        .filter((x): x is string => Boolean(x)),
    ),
  ];
  const { data: eqs, error: e2 } = await client
    .from("equipments")
    .select(`${SELECT_COLUMNS}, ordem_exibicao, created_at`)
    .in("id", ids)
    .eq("publicado", true)
    .eq("rascunho", false)
    .neq("aprovacao", "recusado");
  if (e2) throw new Error(e2.message);
  const rows = (eqs ?? []) as unknown as (EquipmentRow & {
    ordem_exibicao: number | null;
    created_at: string;
  })[];
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const result = [];
  for (const c of lista) {
    const membros = new Set(c.colecao_equipments.map((e) => e.equipment_id));
    const itens = ordenarPorCapacidade(rows.filter((r) => membros.has(r.id)));
    const capaRow = rows.find((r) => r.id === c.capa_equipment_id) ?? itens[0];
    const [capa] = capaRow ? await signRowsMedia(supabaseAdmin, [capaRow]) : [];
    result.push({
      id: c.id,
      nome: c.nome,
      slug: c.slug,
      estado: c.estado ?? "",
      capa: capa?.imagemThumb || capa?.imagem || "",
      total: itens.length,
    });
  }
  return result;
});

/** Apaga o projeto (e, se pedido, os anúncios que só estão nele). Sem volta. */
export const deleteColecao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; apagarAnuncios: boolean }) => {
    if (!d?.id) throw new Error("Dados inválidos");
    return { id: d.id, apagarAnuncios: !!d.apagarAnuncios };
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const sb = context.supabase;
    const { data: itens, error: e1 } = await sb
      .from("colecao_equipments")
      .select("equipment_id")
      .eq("colecao_id", data.id);
    if (e1) throw new Error(e1.message);
    const ids = (itens ?? []).map((i) => i.equipment_id);
    let apagar: string[] = [];
    if (data.apagarAnuncios && ids.length) {
      // Anúncio que também está em outro projeto fica (só sai deste).
      const { data: outros, error: e2 } = await sb
        .from("colecao_equipments")
        .select("equipment_id")
        .in("equipment_id", ids)
        .neq("colecao_id", data.id);
      if (e2) throw new Error(e2.message);
      const emOutro = new Set((outros ?? []).map((o) => o.equipment_id));
      apagar = ids.filter((id) => !emOutro.has(id));
    }
    const { error: e3 } = await sb.from("colecao_equipments").delete().eq("colecao_id", data.id);
    if (e3) throw new Error(e3.message);
    await sb.from("colecao_precificacao").delete().eq("colecao_id", data.id);
    const { error: e4 } = await sb.from("colecoes").delete().eq("id", data.id);
    if (e4) throw new Error(e4.message);
    if (apagar.length) {
      const { error: e5 } = await sb.from("equipments").delete().in("id", apagar);
      if (e5) throw new Error(`Projeto apagado, mas os anúncios não: ${e5.message}`);
    }
    limparCacheCatalogo();
    const apagados = apagar.length;
    const mantidos = data.apagarAnuncios ? ids.length - apagar.length : ids.length;
    return { apagados, mantidos };
  });

/** Projeto (público) do qual o anúncio faz parte — para o botão "Mais itens do projeto". */
export const getProjetoDoEquipamento = createServerFn({ method: "GET" })
  .inputValidator((d: { id: string }) => ({ id: String(d?.id ?? "").slice(0, 64) }))
  .handler(async ({ data }) => {
    if (!data.id) return null;
    const { publicClient } = await import("./public-client.server");
    const { data: rows, error } = await publicClient()
      .from("colecoes")
      .select("slug, nome, colecao_equipments!inner(equipment_id)")
      .eq("ativa", true)
      .eq("colecao_equipments.equipment_id", data.id)
      .order("ordem")
      .limit(1);
    if (error) return null;
    const c = (rows ?? [])[0] as { slug?: string; nome?: string } | undefined;
    return c?.slug ? { slug: c.slug, nome: c.nome ?? "" } : null;
  });
