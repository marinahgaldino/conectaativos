import { atualizarReducao, precisaConfirmarReducao, type DecisaoReducao } from "./preco-reduzido";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SELECT_COLUMNS, signRowMedia, type EquipmentRow } from "@/lib/equipments-map";
import { isAdminUser } from "@/lib/roles.server";
import { limparCacheCatalogo } from "@/lib/catalogo-cache";
import { compactEquipmentId, equipmentCodeFromParam } from "@/lib/equipment-link";
import { fotoPublica, podeSerPublica, podeSerVideoPublico, videoPublico } from "@/lib/foto-publica";

/**
 * Capa das listas do painel pelo endereço do site (R2 + cache), não pelo link do Supabase:
 * cada abertura da lista baixava as capas de novo do Supabase e estourou o tráfego do plano.
 */
function urlCapa(c: string, mapaMini: Map<string, string>, mapa: Map<string, string>): string | null {
  const mini = `${c}.thumb.webp`;
  if (mapaMini.has(mini) && podeSerPublica(mini)) return fotoPublica(mini);
  if (podeSerPublica(c)) return fotoPublica(c);
  return mapaMini.get(mini) ?? mapa.get(c) ?? null;
}

/** Lista pública dos equipamentos publicados (usada na Home). */
export const listPublishedEquipments = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data, error } = await supabaseAdmin
    .from("equipments")
    .select(SELECT_COLUMNS)
    .eq("publicado", true)
    .eq("rascunho", false)
    .neq("aprovacao", "recusado")
    .order("destaque", { ascending: false })
    .order("destaque_ordem", { ascending: true, nullsFirst: false })
    .order("ordem_exibicao", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(24);

  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as EquipmentRow[];

  const { getEquipmentLinkCodes } = await import("./equipment-links.server");
  const codes = await getEquipmentLinkCodes();
  return Promise.all(
    rows.map((row) => signRowMedia(supabaseAdmin, { ...row, linkCode: codes.get(row.id) })),
  );
});

export interface EquipmentInput {
  titulo: string | null;
  fabricante: string;
  modelo: string;
  categoria: string;
  empresa: string | null;
  cidade: string | null;
  estado: string;
  ano: number | null;
  descricao: string | null;
  preco_promocional?: number | null;
  reducao?: DecisaoReducao | undefined;
  modo_preco?: "preco" | "consulta" | "oferta";
  colecaoIds?: string[];
  preco_min: number | null;
  preco_max: number | null;
  sob_consulta: boolean;
  status: string;
  verificado: boolean;
  destaque: boolean;
  novo: boolean;
  tecnicos: Record<string, string>;
  fotos: string[];
  videos: string[];
  video_url: string | null;
  imagem: string | null;
  publicado: boolean;
  setores: string[];
  watermark_opacity: number;
  watermark_size: number;
  legacy_watermark_photos: string[];
  /** O que acompanha o equipamento (texto livre). */
  itens_inclusos: string | null;
  /** Valor negociável (coluna própria; não vai mais em tecnicos). */
  negociavel: boolean;
  /** true = rascunho do cadastro, não aparece no site. */
  rascunho: boolean;
  /** Anotações internas (só admin; gravadas em equipment_notas_internas, nunca na tabela pública). */
  notasInternas?: string | undefined;
  /** Valor do cliente e comissão (só admin; tabela equipment_precificacao, nunca pública). */
  precificacao?: Precificacao | undefined;
}

export interface Precificacao {
  valor_cliente: number | null;
  comissao_pct: number | null;
}

export const updateEquipmentQuickPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      items: {
        id: string;
        preco_min?: number | null | undefined;
        /** Preço promocional (opcional; sem ele, mantém o atual; null remove). */
        preco_promocional?: number | null | undefined;
        /** Como o preço aparece no site (opcional; sem ele, mantém o atual). */
        modo_preco?: "preco" | "consulta" | "oferta" | undefined;
        precificacao?: Precificacao;
        reducao?: DecisaoReducao | undefined;
      }[];
    }) => {
      if (!Array.isArray(d.items) || !d.items.length || d.items.length > 2000)
        throw new Error("Seleção inválida");
      for (const item of d.items) {
        if (
          typeof item.id !== "string" ||
          (item.preco_min != null && (!Number.isFinite(item.preco_min) || item.preco_min < 0)) ||
          (item.preco_promocional != null &&
            (!Number.isFinite(item.preco_promocional) || item.preco_promocional < 0))
        )
          throw new Error("Preço inválido");
        if (item.modo_preco != null && !["preco", "consulta", "oferta"].includes(item.modo_preco))
          throw new Error("Forma de preço inválida");
        if (
          item.precificacao &&
          [item.precificacao.valor_cliente, item.precificacao.comissao_pct].some(
            (v) => v != null && (!Number.isFinite(v) || v < 0),
          )
        )
          throw new Error("Valor ou comissão inválidos");
      }
      return d;
    },
  )
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { data: rows, error } = await context.supabase
      .from("equipments")
      .select("id, publicado, preco_min, preco_anterior, preco_reduzido_em")
      .in(
        "id",
        data.items.map((i) => i.id),
      );
    if (error) throw new Error(error.message);
    for (const item of data.items) {
      const atual = rows?.find((r) => r.id === item.id);
      if (!atual) throw new Error("Anúncio não encontrado");
      if (
        item.preco_min !== undefined &&
        precisaConfirmarReducao(atual, item.preco_min) &&
        !item.reducao
      )
        throw new Error("Confirme se deseja mostrar como preço reduzido.");
    }
    try {
      for (const item of data.items) {
        const atual = rows?.find((r) => r.id === item.id);
        if (!atual) continue;
        if (
          item.preco_min !== undefined ||
          item.modo_preco !== undefined ||
          item.preco_promocional !== undefined
        ) {
          const { error: e } = await context.supabase
            .from("equipments")
            .update({
              ...(item.preco_min !== undefined
                ? {
                    preco_min: item.preco_min,
                    preco_max: null,
                    ...atualizarReducao(atual, item.preco_min, item.reducao),
                  }
                : {}),
              ...(item.modo_preco !== undefined
                ? { modo_preco: item.modo_preco, sob_consulta: item.modo_preco === "consulta" }
                : {}),
              ...(item.preco_promocional !== undefined
                ? { preco_promocional: item.preco_promocional }
                : {}),
              updated_at: new Date().toISOString(),
            })
            .eq("id", item.id);
          if (e) throw new Error(e.message);
        }
        await salvarPrecificacao(context.supabase, item.id, item.precificacao);
      }
    } finally {
      limparCacheCatalogo();
    }
    return { ok: true };
  });

async function salvarPrecificacao(
  supabase: { from: (t: "equipment_precificacao") => any },
  id: string,
  p: Precificacao | undefined,
) {
  if (!p) return;
  const { error } = await supabase.from("equipment_precificacao").upsert(
    {
      equipment_id: id,
      valor_cliente: p.valor_cliente,
      comissao_pct: p.comissao_pct,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "equipment_id" },
  );
  if (error) throw new Error(error.message);
}

function normalizeWatermark(values: EquipmentInput): EquipmentInput {
  return {
    ...values,
    watermark_opacity: Math.min(
      100,
      Math.max(0, Math.round(Number(values.watermark_opacity) || 15)),
    ),
    watermark_size: Math.min(60, Math.max(15, Math.round(Number(values.watermark_size) || 30))),
  };
}

/** Diz se a pessoa logada é a administradora do marketplace. */
export const getMyAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    // Vendedora: conta ligada a uma vendedora (vendedoras.user_id) vê só o painel dela.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sbVend = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
    const { data: vend } = await sbVend
      .from("vendedoras")
      .select("slug, nome, cor")
      .eq("user_id", context.userId)
      .maybeSingle();
    return {
      isAdmin,
      userId: context.userId,
      vendedora: (vend as { slug: string; nome: string; cor: string } | null) ?? null,
    };
  });

/** Quantidade de destaques já marcados (somente administradora). */
export const MAX_DESTAQUES = 4;

export const countFeaturedEquipments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode ver os destaques.");
    const { count, error } = await context.supabase
      .from("equipments")
      .select("id", { count: "exact", head: true })
      .eq("destaque", true);
    if (error) throw new Error(error.message);
    return count ?? 0;
  });

/** Setores já usados em qualquer anúncio (sugestões do cadastro). */
export const listSetores = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("equipments").select("setores");
    if (error) throw new Error(error.message);
    const set = new Set<string>();
    for (const r of data ?? [])
      for (const s of (r.setores ?? []) as string[]) if (s?.trim()) set.add(s.trim());
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
  });

/**
 * Cria o anúncio. A administradora publica direto; qualquer outra pessoa
 * logada envia o equipamento para análise (não publicado).
 */
export const createEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: EquipmentInput & { draftId?: string | undefined }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    // Anotações internas não são coluna de equipments — ficam em tabela separada (só admin).
    const {
      notasInternas,
      colecaoIds,
      precificacao,
      reducao: _reducao,
      draftId: _draftId,
      ...dadosEquipamento
    } = normalizeWatermark(data) as ReturnType<typeof normalizeWatermark> & {
      draftId?: string | undefined;
    };
    const notas = isAdmin ? (notasInternas ?? "").trim().slice(0, 10000) : "";

    let destaqueOrdem: number | null = null;
    if (isAdmin && data.destaque) {
      const { count } = await context.supabase
        .from("equipments")
        .select("id", { count: "exact", head: true })
        .eq("destaque", true);
      if ((count ?? 0) >= MAX_DESTAQUES) {
        throw new Error("Você já tem 4 destaques. Tire um antes de adicionar outro.");
      }
      const { data: ultimo } = await context.supabase
        .from("equipments")
        .select("destaque_ordem")
        .eq("destaque", true)
        .order("destaque_ordem", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      destaqueOrdem = (ultimo?.destaque_ordem ?? 0) + 1;
    }

    const valores = isAdmin
      ? {
          ...dadosEquipamento,
          rascunho: false,
          aprovacao: "aprovado",
          destaque_ordem: destaqueOrdem,
          motivo_recusa: null,
        }
      : {
          ...dadosEquipamento,
          rascunho: false,
          publicado: false,
          aprovacao: "pendente",
          verificado: false,
          destaque: false,
          destaque_ordem: null,
          novo: false,
          motivo_recusa: null,
        };

    let id: string;
    if (data.draftId && !isAdmin) {
      // Cliente: a regra de acesso só permite editar rascunhos, então o envio
      // cria a linha "em análise" e apaga o rascunho em seguida.
      const { data: row, error } = await context.supabase
        .from("equipments")
        .insert({ ...valores, created_by: context.userId })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      id = row.id as string;
      await context.supabase
        .from("equipments")
        .delete()
        .eq("id", data.draftId)
        .eq("rascunho", true);
    } else if (data.draftId) {
      // Publicar um rascunho já salvo no banco vira uma atualização da mesma linha.
      const { data: row, error } = await context.supabase
        .from("equipments")
        .update({ ...valores, updated_at: new Date().toISOString() })
        .eq("id", data.draftId)
        .eq("created_by", context.userId)
        .eq("rascunho", true)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      id = row.id as string;
    } else {
      const { data: row, error } = await context.supabase
        .from("equipments")
        .insert({ ...valores, created_by: context.userId })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      id = row.id as string;
    }

    if (isAdmin && colecaoIds) {
      const { error } = await context.supabase.rpc("definir_colecoes_equipment", {
        _equipment: id,
        _colecoes: colecaoIds,
      });
      if (error) throw new Error(error.message);
    }

    if (isAdmin) await salvarPrecificacao(context.supabase, id, precificacao);

    if (notas) {
      const { error: erroNotas } = await context.supabase
        .from("equipment_notas_internas")
        .upsert({ equipment_id: id, notas }, { onConflict: "equipment_id" });
      if (erroNotas) throw new Error(erroNotas.message);
    }

    limparCacheCatalogo();
    return { id, emAnalise: !isAdmin };
  });

/** Lista todos os equipamentos para o painel (somente administradora). */
export const listAdminEquipments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("equipments")
      .select(
        "id, titulo, fabricante, modelo, cidade, estado, publicado, status, aprovacao, destaque, destaque_ordem, ordem_exibicao, created_at",
      )
      .eq("rascunho", false)
      .order("destaque", { ascending: false })
      .order("destaque_ordem", { ascending: true, nullsFirst: false })
      .order("ordem_exibicao", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/** Anúncios enviados por clientes e ainda não analisados (somente administradora). */
export const listPendingEquipments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode analisar anúncios.");

    const { data, error } = await context.supabase
      .from("equipments")
      .select("id, titulo, fabricante, modelo, categoria, cidade, estado, ano, empresa, created_at")
      .eq("aprovacao", "pendente")
      .eq("rascunho", false)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/** Anúncios enviados pela própria pessoa logada (página "Meus anúncios"). */
export const listMyEquipments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("equipments")
      .select(
        "id, titulo, fabricante, modelo, cidade, estado, publicado, aprovacao, motivo_recusa, created_at",
      )
      .eq("created_by", context.userId)
      .eq("rascunho", false)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/** Aprova um anúncio, publicando na hora ou apenas liberando para revisão. */
export const approveEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; publicar: boolean }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode aprovar anúncios.");

    const { error } = await context.supabase
      .from("equipments")
      .update({
        aprovacao: "aprovado",
        publicado: data.publicar,
        motivo_recusa: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Recusa um anúncio enviado por cliente, com motivo opcional. */
export const rejectEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; motivo: string | null }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode recusar anúncios.");

    const { error } = await context.supabase
      .from("equipments")
      .update({
        aprovacao: "recusado",
        publicado: false,
        motivo_recusa: data.motivo,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Busca um anúncio completo para edição (somente administradora). */
export const getEquipmentById = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("equipments")
      .select(
        "id, titulo, fabricante, modelo, categoria, empresa, cidade, estado, ano, descricao, preco_min, preco_max, preco_anterior, preco_reduzido_em, sob_consulta, status, verificado, destaque, novo, tecnicos, fotos, videos, video_url, imagem, publicado, setores, watermark_opacity, watermark_size, legacy_watermark_photos, itens_inclusos, negociavel, rascunho, preco_promocional, modo_preco, colecao_equipments(colecao_id)",
      )
      .eq("id", data.id)
      .single();

    if (error) throw new Error(error.message);
    let precificacao: Precificacao | null = null;
    if (await isAdminUser(context.supabase, context.userId)) {
      const { data: p } = await context.supabase
        .from("equipment_precificacao")
        .select("valor_cliente, comissao_pct")
        .eq("equipment_id", data.id)
        .maybeSingle();
      precificacao = p ?? null;
    }
    return { ...row, colecaoIds: row.colecao_equipments.map((c) => c.colecao_id), precificacao };
  });

/** Links temporários das fotos já salvas no anúncio, para exibir no editor. */
export const getEquipmentPhotoUrls = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { paths: string[] }) => input)
  .handler(async ({ data, context }) => {
    const todos = data.paths.filter(Boolean);
    if (todos.length === 0) return {} as Record<string, string>;

    // Fotos de anúncio pelo endereço fixo do site (cache da Cloudflare e do navegador): abrir o
    // editor de novo não baixa as fotos outra vez do Supabase. Só o que não é foto é assinado.
    const mapa: Record<string, string> = {};
    for (const p of todos) if (podeSerPublica(p)) mapa[p] = fotoPublica(p);
    // Vídeos também pelo site (R2): abrir o editor não baixa o vídeo do Supabase de novo.
    for (const p of todos) if (!mapa[p] && podeSerVideoPublico(p)) mapa[p] = videoPublico(p);
    const paths = todos.filter((p) => !mapa[p]);
    if (paths.length === 0) return mapa;

    const { data: assinadas } = await context.supabase.storage
      .from("equipamentos")
      .createSignedUrls(paths, 60 * 60 * 24);

    for (const item of assinadas ?? []) {
      if (item?.path && item.signedUrl) mapa[item.path] = item.signedUrl;
    }
    return mapa;
  });

/** Atualiza um anúncio existente (somente administradora). */
export const updateEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; values: EquipmentInput }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode editar equipamentos.");

    const { data: atual, error: atualError } = await context.supabase
      .from("equipments")
      .select("destaque, destaque_ordem, preco_min, preco_anterior, preco_reduzido_em, publicado")
      .eq("id", data.id)
      .single();
    if (atualError) throw new Error(atualError.message);

    let destaqueOrdem = atual.destaque_ordem as number | null;
    if (data.values.destaque && !atual.destaque) {
      const { count } = await context.supabase
        .from("equipments")
        .select("id", { count: "exact", head: true })
        .eq("destaque", true);
      if ((count ?? 0) >= MAX_DESTAQUES) {
        throw new Error("Você já tem 4 destaques. Tire um antes de adicionar outro.");
      }
      const { data: ultimo } = await context.supabase
        .from("equipments")
        .select("destaque_ordem")
        .eq("destaque", true)
        .order("destaque_ordem", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      destaqueOrdem = (ultimo?.destaque_ordem ?? 0) + 1;
    } else if (!data.values.destaque) {
      destaqueOrdem = null;
    }

    // Anotações internas não são coluna de equipments — edição usa o InternalNotes.
    const {
      notasInternas: _ignorar,
      colecaoIds,
      precificacao,
      reducao,
      ...valoresEdicao
    } = normalizeWatermark(data.values);

    if (precisaConfirmarReducao(atual, valoresEdicao.preco_min) && !reducao)
      throw new Error("Confirme se deseja mostrar como preço reduzido.");
    const { error } = await context.supabase
      .from("equipments")
      .update({
        ...valoresEdicao,
        ...atualizarReducao(atual, valoresEdicao.preco_min, reducao),
        destaque_ordem: destaqueOrdem,
        aprovacao: "aprovado",
        motivo_recusa: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) throw new Error(error.message);
    if (colecaoIds) {
      const { error: e } = await context.supabase.rpc("definir_colecoes_equipment", {
        _equipment: data.id,
        _colecoes: colecaoIds,
      });
      if (e) throw new Error(e.message);
    }
    await salvarPrecificacao(context.supabase, data.id, precificacao);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Move um destaque uma posição para cima ou para baixo (somente administradora). */
export const moveFeaturedEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; direction: "up" | "down" }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode ordenar os destaques.");

    const { data: rows, error } = await context.supabase
      .from("equipments")
      .select("id, destaque_ordem, created_at")
      .eq("destaque", true)
      .order("destaque_ordem", { ascending: true, nullsFirst: false })
      .order("ordem_exibicao", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    const ordered = rows ?? [];
    const index = ordered.findIndex((row) => row.id === data.id);
    const targetIndex = data.direction === "up" ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) return { id: data.id };

    const current = ordered[index];
    const target = ordered[targetIndex];
    if (!current || !target) return { id: data.id };
    const currentOrder = current.destaque_ordem ?? index + 1;
    const targetOrder = target.destaque_ordem ?? targetIndex + 1;

    const { error: firstError } = await context.supabase
      .from("equipments")
      .update({ destaque_ordem: targetOrder })
      .eq("id", current.id);
    if (firstError) throw new Error(firstError.message);
    const { error: secondError } = await context.supabase
      .from("equipments")
      .update({ destaque_ordem: currentOrder })
      .eq("id", target.id);
    if (secondError) throw new Error(secondError.message);

    limparCacheCatalogo();
    return { id: data.id };
  });

/** Ativa ou desativa a exibição do anúncio no site (somente administradora). */
export const setEquipmentPublished = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; publicado: boolean }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode ativar ou desativar anúncios.");

    const { error } = await context.supabase
      .from("equipments")
      .update({
        publicado: data.publicado,
        // Pôr no ar tira o anúncio de rascunho (senão ele não aparece no site).
        ...(data.publicado ? { rascunho: false } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id, publicado: data.publicado };
  });

/** Exclui definitivamente um anúncio (somente administradora). */
export const deleteEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode excluir anúncios.");

    const { error } = await context.supabase.from("equipments").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Um anúncio publicado, para a página pública /equipamento/$id. Retorna null se não existir. */
export const getPublicEquipment = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => {
    if (!data || typeof data.id !== "string") throw new Error("id inválido");
    return { id: data.id };
  })
  .handler(async ({ data }) => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.id);
    let id = data.id;
    if (!uuid) {
      const code = equipmentCodeFromParam(data.id);
      if (!code) return null;
      const { getEquipmentLinkCodes } = await import("./equipment-links.server");
      const codes = await getEquipmentLinkCodes();
      const matches = [...codes.keys()].filter((key) => compactEquipmentId(key).startsWith(code));
      if (matches.length !== 1) return null;
      const match = matches[0];
      if (!match) return null;
      id = match;
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("equipments")
      .select(`${SELECT_COLUMNS}, descricao, updated_at`)
      .eq("id", id)
      .eq("publicado", true)
      .eq("rascunho", false)
      .neq("aprovacao", "recusado")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return null;
    const r = row as unknown as EquipmentRow & { descricao: string | null; updated_at: string };
    const { getEquipmentLinkCodes } = await import("./equipment-links.server");
    const codes = await getEquipmentLinkCodes();
    const equipment = await signRowMedia(supabaseAdmin, { ...r, linkCode: codes.get(r.id) });
    return { equipment, descricao: r.descricao ?? "" };
  });

/** Anotações internas do anúncio (somente administradora; tabela separada, nunca pública). */
export const getEquipmentNotes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode ver as anotações.");
    const { data: row, error } = await context.supabase
      .from("equipment_notas_internas")
      .select("notas")
      .eq("equipment_id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { notas: (row?.notas as string | null) ?? "" };
  });

export const saveEquipmentNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; notas: string }) => ({
    id: input.id,
    notas: String(input.notas ?? "").slice(0, 10000),
  }))
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode salvar anotações.");
    const { error } = await context.supabase
      .from("equipment_notas_internas")
      .upsert(
        { equipment_id: data.id, notas: data.notas.trim() || null },
        { onConflict: "equipment_id" },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Troca a foto de capa de um anúncio na hora (somente administradora). */
export const setEquipmentCover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; path: string }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode trocar a capa.");
    const { data: row, error: e1 } = await context.supabase
      .from("equipments")
      .select("fotos")
      .eq("id", data.id)
      .single();
    if (e1) throw new Error(e1.message);
    if (!((row.fotos ?? []) as string[]).includes(data.path))
      throw new Error("Foto não pertence ao anúncio.");
    const { error } = await context.supabase
      .from("equipments")
      .update({ imagem: data.path, updated_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Define a posição de exibição de um anúncio no site; null = sem posição (somente administradora). */
export const setEquipmentOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; ordem: number | null }) => {
    const o = input.ordem;
    if (o !== null && (!Number.isInteger(o) || o < 1 || o > 9999))
      throw new Error("Posição inválida");
    return input;
  })
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode ordenar anúncios.");
    const { error } = await context.supabase
      .from("equipments")
      .update({ ordem_exibicao: data.ordem })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { ok: true };
  });

/** Fixa no topo (próximo número livre em ordem_exibicao) ou desafixa (null) — somente administradora. */
export const setEquipmentPinned = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; fixar: boolean }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode fixar anúncios.");
    let ordem: number | null = null;
    if (data.fixar) {
      const { data: ultimo, error: e1 } = await context.supabase
        .from("equipments")
        .select("ordem_exibicao")
        .not("ordem_exibicao", "is", null)
        .order("ordem_exibicao", { ascending: false })
        .limit(1);
      if (e1) throw new Error(e1.message);
      ordem = Math.min(9999, (ultimo?.[0]?.ordem_exibicao ?? 0) + 1);
    }
    const { error } = await context.supabase
      .from("equipments")
      .update({ ordem_exibicao: ordem })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { ok: true };
  });

/** Lista do painel "Anúncios": inclui capa assinada, setores e preço (somente administradora). */
export const listAdminAnuncios = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { incluirRascunhos?: boolean }) => ({ incluirRascunhos: !!d?.incluirRascunhos }))
  .handler(async ({ data: entrada, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode ver os anúncios.");
    const { data, error } = await context.supabase
      .from("equipments")
      .select(
        "id, titulo, fabricante, modelo, cidade, estado, publicado, rascunho, status, aprovacao, destaque, destaque_ordem, ordem_exibicao, created_at, setores, preco_min, preco_max, preco_anterior, preco_reduzido_em, sob_consulta, preco_promocional, modo_preco, negociavel, itens_inclusos, ano, updated_at, imagem, fotos, tecnicos, whatsapp_cliques(count)",
      )
      .in("rascunho", entrada.incluirRascunhos ? [true, false] : [false])
      .order("destaque", { ascending: false })
      .order("destaque_ordem", { ascending: true, nullsFirst: false })
      .order("ordem_exibicao", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id");
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const { data: precos } = await context.supabase
      .from("equipment_precificacao")
      .select("equipment_id, valor_cliente, comissao_pct");
    const precoMap = new Map((precos ?? []).map((p) => [p.equipment_id, p]));
    const { getEquipmentLinkCodes } = await import("./equipment-links.server");
    const linkCodes = await getEquipmentLinkCodes();
    const capas = rows.map((r) => r.imagem || (r.fotos as string[] | null)?.[0] || null);
    const paths = [...new Set(capas.filter((p): p is string => !!p && !p.startsWith("http")))];
    // Capa da lista: miniatura leve (WebP) quando existe; senão, a foto original.
    // URLs reaproveitadas entre visitas, para o navegador guardar as fotos em cache.
    let mapa = new Map<string, string>();
    let mapaMini = new Map<string, string>();
    if (paths.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { assinarComCache } = await import("@/lib/equipments-map");
      const { caminhoMiniatura } = await import("@/lib/miniatura");
      const bucket = supabaseAdmin.storage.from("equipamentos");
      [mapa, mapaMini] = await Promise.all([
        assinarComCache(bucket, paths, false),
        assinarComCache(bucket, paths.map(caminhoMiniatura), true),
      ]);
    }
    return rows.map(({ imagem: _i, fotos: _f, whatsapp_cliques: cliques, ...r }, i) => {
      const c = capas[i];
      return {
        ...r,
        linkCode: linkCodes.get(r.id),
        numFotos: ((_f as string[] | null) ?? []).length || (_i ? 1 : 0),
        whatsappCliques: cliques?.[0]?.count ?? 0,
        valorCliente: precoMap.get(r.id)?.valor_cliente ?? null,
        comissaoPct: precoMap.get(r.id)?.comissao_pct ?? null,
        setores: (r.setores as string[] | null) ?? [],
        capaUrl: c
          ? c.startsWith("http")
            ? c
            : urlCapa(c, mapaMini, mapa)
          : null,
      };
    });
  });

/** Liga/desliga destaque com um clique, respeitando o máximo (somente administradora). */
export const toggleEquipmentFeatured = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; destaque: boolean }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode alterar destaques.");
    let destaqueOrdem: number | null = null;
    if (data.destaque) {
      const { count } = await context.supabase
        .from("equipments")
        .select("id", { count: "exact", head: true })
        .eq("destaque", true)
        .neq("id", data.id);
      if ((count ?? 0) >= MAX_DESTAQUES) {
        throw new Error("Você já tem 4 destaques. Tire um antes de adicionar outro.");
      }
      const { data: ultimo } = await context.supabase
        .from("equipments")
        .select("destaque_ordem")
        .eq("destaque", true)
        .order("destaque_ordem", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      destaqueOrdem = (ultimo?.destaque_ordem ?? 0) + 1;
    }
    const { error } = await context.supabase
      .from("equipments")
      .update({
        destaque: data.destaque,
        destaque_ordem: destaqueOrdem,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Marca como vendido e tira do site (somente administradora). */
export const markEquipmentSold = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode alterar anúncios.");
    const { error } = await context.supabase
      .from("equipments")
      .update({
        status: "vendido",
        publicado: false,
        destaque: false,
        destaque_ordem: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Duplica um anúncio como cópia fora do ar (somente administradora). */
export const duplicateEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const isAdmin = await isAdminUser(context.supabase, context.userId);
    if (!isAdmin) throw new Error("Apenas a administradora pode duplicar anúncios.");
    const { data: row, error } = await context.supabase
      .from("equipments")
      .select("*")
      .eq("id", data.id)
      .single();
    if (error) throw new Error(error.message);
    const { id: _id, created_at: _c, updated_at: _u, ...resto } = row as Record<string, unknown>;
    const base =
      (row.titulo as string | null)?.trim() || `${row.fabricante ?? ""} ${row.modelo ?? ""}`.trim();
    const { data: nova, error: e2 } = await context.supabase
      .from("equipments")
      .insert({
        ...resto,
        titulo: `${base} (cópia)`,
        publicado: false,
        destaque: false,
        destaque_ordem: null,
        ordem_exibicao: null,
        created_by: context.userId,
      } as never)
      .select("id")
      .single();
    if (e2) throw new Error(e2.message);
    return { id: nova.id as string };
  });

/** Dados de um rascunho salvo no banco (todos opcionais, sem validação de obrigatórios). */
export type DraftValues = Omit<
  EquipmentInput,
  "notasInternas" | "rascunho" | "publicado" | "verificado" | "destaque"
>;

/** Cria ou atualiza o rascunho do cadastro no banco (não aparece no site). */
export const saveEquipmentDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id?: string | undefined; values: DraftValues }) => input)
  .handler(async ({ data, context }) => {
    const {
      notasInternas: _semNotas,
      colecaoIds,
      precificacao,
      reducao: _reducao,
      ...base
    } = normalizeWatermark({
      ...data.values,
      rascunho: true,
      publicado: false,
      verificado: false,
      destaque: false,
    } as EquipmentInput) as ReturnType<typeof normalizeWatermark> & { notasInternas?: string };
    void _semNotas;
    const valores = {
      ...base,
      rascunho: true,
      publicado: false,
      aprovacao: "pendente",
      verificado: false,
      destaque: false,
      destaque_ordem: null,
      updated_at: new Date().toISOString(),
    };
    if (data.id) {
      const { data: row, error } = await context.supabase
        .from("equipments")
        .update(valores)
        .eq("id", data.id)
        .eq("created_by", context.userId)
        .eq("rascunho", true)
        .select("id, updated_at")
        .single();
      if (error) throw new Error(error.message);
      if (colecaoIds && (await isAdminUser(context.supabase, context.userId))) {
        const { error: e } = await context.supabase.rpc("definir_colecoes_equipment", {
          _equipment: row.id,
          _colecoes: colecaoIds,
        });
        if (e) throw new Error(e.message);
      }
      if (precificacao && (await isAdminUser(context.supabase, context.userId)))
        await salvarPrecificacao(context.supabase, row.id as string, precificacao);
      limparCacheCatalogo();
      return { id: row.id as string, updatedAt: row.updated_at as string };
    }
    const { data: row, error } = await context.supabase
      .from("equipments")
      .insert({ ...valores, created_by: context.userId })
      .select("id, updated_at")
      .single();
    if (error) throw new Error(error.message);
    if (colecaoIds && (await isAdminUser(context.supabase, context.userId))) {
      const { error: e } = await context.supabase.rpc("definir_colecoes_equipment", {
        _equipment: row.id,
        _colecoes: colecaoIds,
      });
      if (e) throw new Error(e.message);
    }
    if (precificacao && (await isAdminUser(context.supabase, context.userId)))
      await salvarPrecificacao(context.supabase, row.id as string, precificacao);
    limparCacheCatalogo();
    return { id: row.id as string, updatedAt: row.updated_at as string };
  });

/** Rascunhos do banco da pessoa logada (aba Rascunhos). */
export const listMyEquipmentDrafts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("equipments")
      .select("id, titulo, fabricante, modelo, setores, estado, imagem, fotos, updated_at")
      .eq("created_by", context.userId)
      .eq("rascunho", true)
      .order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const capas = rows.map((r) => r.imagem || (r.fotos as string[] | null)?.[0] || null);
    const paths = [...new Set(capas.filter((p): p is string => !!p && !p.startsWith("http")))];
    const mapa = new Map<string, string>();
    for (const p of paths) if (podeSerPublica(p)) mapa.set(p, fotoPublica(p));
    const privados = paths.filter((p) => !mapa.has(p));
    if (privados.length) {
      const { data: signed } = await context.supabase.storage
        .from("equipamentos")
        .createSignedUrls(privados, 60 * 60);
      for (const s of signed ?? []) if (s?.path && s.signedUrl) mapa.set(s.path, s.signedUrl);
    }
    return rows.map(({ imagem: _i, fotos: _f, ...r }, i) => {
      const c = capas[i];
      return {
        ...r,
        setores: (r.setores as string[] | null) ?? [],
        capaUrl: c ? (c.startsWith("http") ? c : (mapa.get(c) ?? null)) : null,
      };
    });
  });

/** Exclui um rascunho do banco (só o próprio dono). */
export const deleteEquipmentDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("equipments")
      .delete()
      .eq("id", data.id)
      .eq("created_by", context.userId)
      .eq("rascunho", true);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { id: data.id };
  });

/** Ordem manual por arrastar: grava ordem_exibicao 1..n na sequência recebida (somente administradora). */
export const setEquipmentsOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ids: string[] }) => {
    if (
      !Array.isArray(input.ids) ||
      input.ids.length > 2000 ||
      input.ids.some((id) => typeof id !== "string")
    )
      throw new Error("Lista inválida");
    return { ids: [...new Set(input.ids)] };
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId)))
      throw new Error("Apenas a administradora pode ordenar anúncios.");
    const resultados = await Promise.all(
      data.ids.map((id, i) =>
        context.supabase
          .from("equipments")
          .update({ ordem_exibicao: i + 1 })
          .eq("id", id),
      ),
    );
    const falha = resultados.find((r) => r.error);
    if (falha?.error) throw new Error(falha.error.message);
    limparCacheCatalogo();
    return { ok: true };
  });
