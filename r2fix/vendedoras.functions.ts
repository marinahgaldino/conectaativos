import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fotoPublica, podeSerPublica } from "@/lib/foto-publica";
import { isAdminUser } from "@/lib/roles.server";
import { corValida, ehVendedora, VENDEDORAS_PADRAO, type VendedoraSlug } from "@/lib/vendedoras";

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };

async function exigirAdmin(context: Ctx) {
  if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
}

/**
 * Painel da vendedora: a administradora vê qualquer painel; a vendedora logada
 * (vendedoras.user_id) vê só o dela. Para a vendedora a leitura roda no servidor
 * com a chave de serviço, porque as tabelas são só da administradora (RLS).
 */
async function acessoPainel(context: Ctx, slug: string): Promise<{ sb: SupabaseClient; admin: boolean }> {
  if (await isAdminUser(context.supabase, context.userId))
    return { sb: context.supabase as unknown as SupabaseClient, admin: true };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as unknown as SupabaseClient;
  const { data } = await sb
    .from("vendedoras")
    .select("slug")
    .eq("slug", slug)
    .eq("user_id", context.userId)
    .maybeSingle();
  if (!data) throw new Error("Acesso negado");
  return { sb, admin: false };
}

export interface VendedoraInfo {
  slug: VendedoraSlug;
  nome: string;
  cor: string;
}

/** Vendedoras com a cor salva (para o menu e a Prospecção). */
export const listVendedoras = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<VendedoraInfo[]> => {
    await exigirAdmin(context);
    const { data, error } = await context.supabase
      .from("vendedoras")
      .select("slug, nome, cor")
      .order("nome");
    if (error) throw new Error(error.message);
    const salvas = new Map((data ?? []).map((v) => [v.slug, v]));
    return (Object.keys(VENDEDORAS_PADRAO) as VendedoraSlug[]).map((slug) => {
      const s = salvas.get(slug);
      const p = VENDEDORAS_PADRAO[slug];
      return { slug, nome: s?.nome ?? p.nome, cor: corValida(s?.cor) ? s.cor : p.cor };
    });
  });

export const saveVendedoraCor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { slug: string; cor: string }) => {
    if (!ehVendedora(d?.slug) || !corValida(d?.cor)) throw new Error("Dados inválidos");
    return d;
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { error } = await context.supabase
      .from("vendedoras")
      .update({ cor: data.cor, updated_at: new Date().toISOString() })
      .eq("slug", data.slug);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Anúncio → vendedora (na mesma linha do destaque/repasse da Prospecção). */
export const saveAnuncioVendedora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string; vendedora: string | null }) => {
    if (!d?.equipmentId) throw new Error("Dados inválidos");
    if (d.vendedora != null && !ehVendedora(d.vendedora)) throw new Error("Vendedora inválida");
    return d;
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { error } = await context.supabase.from("prospeccao_anuncios").upsert({
      equipment_id: data.equipmentId,
      vendedora: data.vendedora,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listAnuncioVendedoras = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirAdmin(context);
    const { data, error } = await context.supabase
      .from("prospeccao_anuncios")
      .select("equipment_id, vendedora")
      .not("vendedora", "is", null);
    if (error) throw new Error(error.message);
    return Object.fromEntries(
      (data ?? []).map((r) => [r.equipment_id, r.vendedora as string]),
    ) as Record<string, string>;
  });

export interface Orientacao {
  sobre: string;
  local: string;
  condicoes: string;
  dicas: string;
}

const limpo = (t: unknown) => (typeof t === "string" ? t.trim().slice(0, 4000) : "");

export const saveVendedoraOrientacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { slug: string; projetoId: string; valores: Orientacao }) => {
    if (!ehVendedora(d?.slug) || !d?.projetoId || d.projetoId.length > 64)
      throw new Error("Dados inválidos");
    return d;
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const v = data.valores;
    const { error } = await context.supabase.from("vendedora_orientacoes").upsert({
      vendedora: data.slug,
      projeto_id: data.projetoId,
      sobre: limpo(v.sobre) || null,
      local: limpo(v.local) || null,
      condicoes: limpo(v.condicoes) || null,
      dicas: limpo(v.dicas) || null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export interface DadosPainel {
  vendedora: VendedoraInfo;
  /** equipment_id → repasse (% da comissão líquida que vai para a vendedora). */
  repasses: Record<string, number | null>;
  /** equipment_id → preço só para a vendedora (fora do site) e observação da administradora. */
  extras: Record<string, { preco: number | null; obs: string | null }>;
  /** equipment_id → projeto em que o anúncio está (o primeiro, se estiver em mais de um). */
  projetos: Record<string, { id: string; nome: string }>;
  /** equipment_id → empresas na Prospecção e quantas já foram contatadas. */
  prospeccao: Record<string, { empresas: number; contatadas: number }>;
  orientacoes: Record<string, Orientacao>;
  vendas: {
    id: string;
    equipamento: string;
    data_venda: string;
    valor_venda: number;
    comissao_vendedora: number | null;
    recebido: boolean;
    /** "venda" = ela vendeu; "captacao" = cliente que ela trouxe, vendido por outra pessoa (7%). */
    tipo: "venda" | "captacao";
    /** Captação: quem vendeu (slug) ou null = Marina. */
    outra: string | null;
  }[];
}

/** Tudo o que o painel de uma vendedora precisa, além da lista de anúncios. */
export const getPainelVendedora = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { slug: string }) => {
    if (!ehVendedora(d?.slug)) throw new Error("Vendedora inválida");
    return d as { slug: VendedoraSlug };
  })
  .handler(async ({ data, context }): Promise<DadosPainel> => {
    const { sb, admin } = await acessoPainel(context, data.slug);
    const [vend, atrib, ori, vendas] = await Promise.all([
      sb.from("vendedoras").select("slug, nome, cor").eq("slug", data.slug).maybeSingle(),
      sb
        .from("prospeccao_anuncios")
        .select("equipment_id, repasse_pct, preco_vendedora, obs_vendedora")
        .eq("vendedora", data.slug),
      sb
        .from("vendedora_orientacoes")
        .select("projeto_id, sobre, local, condicoes, dicas")
        .eq("vendedora", data.slug),
      // Vendas dela e captações (cliente que ela trouxe, vendido por outra pessoa). Só as confirmadas.
      sb
        .from("vendas")
        .select("id, equipamento, data_venda, valor_venda, comissao_vendedora, recebido, vendedora, trazido_por, comissao_captacao")
        .or(`vendedora.eq.${data.slug},trazido_por.eq.${data.slug}`)
        .eq("status", "confirmada")
        .order("data_venda", { ascending: false }),
    ]);
    for (const r of [vend, atrib, ori, vendas]) if (r.error) throw new Error(r.error.message);

    const ids = (atrib.data ?? []).map((a) => a.equipment_id as string);
    const projetos: DadosPainel["projetos"] = {};
    const prospeccao: DadosPainel["prospeccao"] = {};
    if (ids.length) {
      const [rel, pros] = await Promise.all([
        sb
          .from("colecao_equipments")
          .select("equipment_id, colecoes(id, nome)")
          .in("equipment_id", ids),
        sb.from("prospeccao").select("equipment_id, contatado").in("equipment_id", ids),
      ]);
      if (rel.error) throw new Error(rel.error.message);
      if (pros.error) throw new Error(pros.error.message);
      for (const r of rel.data ?? []) {
        const c = r.colecoes as unknown as { id: string; nome: string } | null;
        if (c && !projetos[r.equipment_id as string])
          projetos[r.equipment_id as string] = { id: c.id, nome: c.nome };
      }
      for (const p of pros.data ?? []) {
        const k = p.equipment_id as string;
        const atual = prospeccao[k] ?? { empresas: 0, contatadas: 0 };
        atual.empresas++;
        if (p.contatado) atual.contatadas++;
        prospeccao[k] = atual;
      }
    }

    // Repasse que vale para cada anúncio: regra 38/45/7 (teto 45%) ou o ajuste manual.
    const trazidoPor = new Map<string, string | null>();
    if (ids.length) {
      const { data: donos } = await sb
        .from("cliente_equipamentos")
        .select("equipment_id, clientes(trazido_por)")
        .in("equipment_id", ids);
      for (const d of donos ?? [])
        trazidoPor.set(
          d.equipment_id as string,
          ((d.clientes as unknown as { trazido_por: string | null } | null)?.trazido_por) ?? null,
        );
    }
    const { pctVendedora } = await import("@/lib/comissao-regra");

    const p = VENDEDORAS_PADRAO[data.slug];
    return {
      vendedora: {
        slug: data.slug,
        nome: vend.data?.nome ?? p.nome,
        cor: corValida(vend.data?.cor) ? vend.data.cor : p.cor,
      },
      repasses: Object.fromEntries(
        (atrib.data ?? []).map((a) => [
          a.equipment_id,
          !admin
            ? null
            : pctVendedora(
                data.slug,
                trazidoPor.get(a.equipment_id as string) ?? null,
                a.repasse_pct == null ? null : Number(a.repasse_pct),
              ),
        ]),
      ),
      extras: Object.fromEntries(
        (atrib.data ?? []).map((a) => [
          a.equipment_id,
          {
            preco: a.preco_vendedora == null ? null : Number(a.preco_vendedora),
            obs: a.obs_vendedora ?? null,
          },
        ]),
      ),
      projetos,
      prospeccao,
      orientacoes: Object.fromEntries(
        (ori.data ?? []).map((o) => [
          o.projeto_id,
          {
            sobre: o.sobre ?? "",
            local: o.local ?? "",
            condicoes: o.condicoes ?? "",
            dicas: o.dicas ?? "",
          },
        ]),
      ),
      // A vendedora vê o valor da venda e a parte dela (nunca o ganho total da Conecta).
      vendas: (vendas.data ?? []).flatMap((v) => {
        const r = v as unknown as {
          id: string; equipamento: string; data_venda: string; valor_venda: unknown; comissao_vendedora: unknown;
          recebido: boolean; vendedora: string | null; trazido_por: string | null; comissao_captacao: unknown;
        };
        const linhas: DadosPainel["vendas"] = [];
        if (r.vendedora === data.slug)
          linhas.push({
            id: r.id,
            equipamento: r.equipamento,
            data_venda: r.data_venda,
            valor_venda: Number(r.valor_venda),
            comissao_vendedora: r.comissao_vendedora == null ? null : Number(r.comissao_vendedora),
            recebido: r.recebido,
            tipo: "venda",
            outra: null,
          });
        if (r.trazido_por === data.slug && r.vendedora !== data.slug)
          linhas.push({
            id: r.id + "-captacao",
            equipamento: r.equipamento,
            data_venda: r.data_venda,
            valor_venda: Number(r.valor_venda),
            comissao_vendedora: r.comissao_captacao == null ? null : Number(r.comissao_captacao),
            recebido: r.recebido,
            tipo: "captacao",
            outra: r.vendedora,
          });
        return linhas;
      }),
    };
  });

export interface ProjetoProspeccao {
  id: string;
  destaque: string;
  /** Comissão do projeto como % do preço de venda (ex.: 10). Sem ela, vale a conta do anúncio. */
  comissaoPrecoPct: number | null;
  soLink: boolean;
  nomePublico: string;
  slugPublico: string;
}

/** Projetos com Prospecção única (todos os anúncios oferecidos de uma vez). */
export const listProjetosProspeccaoUnica = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ProjetoProspeccao[]> => {
    await exigirAdmin(context);
    const { data, error } = await context.supabase
      .from("prospeccao_projetos")
      .select("colecao_id, destaque, comissao_preco_pct, so_link, nome_publico, slug_publico")
      .eq("unica", true);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: r.colecao_id as string,
      destaque: r.destaque ?? "",
      comissaoPrecoPct: r.comissao_preco_pct == null ? null : Number(r.comissao_preco_pct),
      soLink: !!r.so_link,
      nomePublico: r.nome_publico ?? "",
      slugPublico: r.slug_publico ?? "",
    }));
  });

export const saveProjetoDestaque = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projetoId: string; destaque: string }) => {
    if (!d?.projetoId || !/^[0-9a-f-]{36}$/i.test(d.projetoId)) throw new Error("Dados inválidos");
    return {
      projetoId: d.projetoId,
      destaque: String(d.destaque ?? "")
        .trim()
        .slice(0, 600),
    };
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { error } = await context.supabase
      .from("prospeccao_projetos")
      .update({ destaque: data.destaque || null, updated_at: new Date().toISOString() })
      .eq("colecao_id", data.projetoId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveProjetoProspeccaoUnica = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projetoId: string; unica: boolean }) => {
    if (!d?.projetoId || !/^[0-9a-f-]{36}$/i.test(d.projetoId)) throw new Error("Dados inválidos");
    return { projetoId: d.projetoId, unica: !!d.unica };
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { error } = await context.supabase.from("prospeccao_projetos").upsert({
      colecao_id: data.projetoId,
      unica: data.unica,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Preço só para a vendedora (não aparece no site) e observação de um anúncio. */
export const saveAnuncioInfoVendedora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string; preco: number | null; obs: string }) => {
    if (!d?.equipmentId || !/^[0-9a-f-]{36}$/i.test(d.equipmentId))
      throw new Error("Dados inválidos");
    const preco =
      d.preco == null || !Number.isFinite(d.preco) || d.preco <= 0 || d.preco > 1e10
        ? null
        : d.preco;
    return {
      equipmentId: d.equipmentId,
      preco,
      obs: String(d.obs ?? "")
        .trim()
        .slice(0, 1000),
    };
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { error } = await context.supabase
      .from("prospeccao_anuncios")
      .update({
        preco_vendedora: data.preco,
        obs_vendedora: data.obs || null,
        updated_at: new Date().toISOString(),
      })
      .eq("equipment_id", data.equipmentId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Anúncios da vendedora já com o ganho dela calculado no servidor (sem valor do cliente nem comissão). */
export interface AnuncioPainelVendedora {
  id: string;
  titulo: string;
  fabricante: string | null;
  modelo: string | null;
  linkCode?: string;
  foto: string | null;
  preco: number | null;
  precoInterno: boolean;
  obs: string | null;
  ganho: number | null;
}

export const listAnunciosVendedora = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { slug: string }) => {
    if (!ehVendedora(d?.slug)) throw new Error("Vendedora inválida");
    return d as { slug: VendedoraSlug };
  })
  .handler(async ({ data, context }): Promise<AnuncioPainelVendedora[]> => {
    const { admin } = await acessoPainel(context, data.slug);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    const { data: atrib, error } = await sb
      .from("prospeccao_anuncios")
      .select("equipment_id, repasse_pct, preco_vendedora, obs_vendedora")
      .eq("vendedora", data.slug);
    if (error) throw new Error(error.message);
    const ids = (atrib ?? []).map((a) => a.equipment_id as string);
    if (ids.length === 0) return [];
    const [eqs, precs, rel, uni] = await Promise.all([
      sb
        .from("equipments")
        .select("id, titulo, fabricante, modelo, status, preco_min, preco_promocional, imagem, fotos")
        .in("id", ids),
      sb.from("equipment_precificacao").select("equipment_id, valor_cliente, comissao_pct").in("equipment_id", ids),
      sb.from("colecao_equipments").select("equipment_id, colecao_id").in("equipment_id", ids),
      sb.from("prospeccao_projetos").select("colecao_id, comissao_preco_pct").eq("unica", true),
    ]);
    for (const r of [eqs, precs, rel, uni]) if (r.error) throw new Error(r.error.message);
    // Quem trouxe o cliente de cada anúncio (regra 38/45/7, teto 45%).
    const { data: donos } = await sb
      .from("cliente_equipamentos")
      .select("equipment_id, clientes(trazido_por)")
      .in("equipment_id", ids);
    const trazidoPor = new Map(
      (donos ?? []).map((d) => [
        d.equipment_id as string,
        ((d.clientes as unknown as { trazido_por: string | null } | null)?.trazido_por) ?? null,
      ]),
    );
    const { pctVendedora } = await import("@/lib/comissao-regra");
    const { IMPOSTO_PCT } = await import("@/lib/prospeccao.functions");
    const { getEquipmentLinkCodes } = await import("@/lib/equipment-links.server");
    const linkCodes = await getEquipmentLinkCodes();
    const preco = new Map((precs.data ?? []).map((p) => [p.equipment_id as string, p]));
    const projeto = new Map<string, string>();
    for (const r of rel.data ?? []) if (!projeto.has(r.equipment_id as string)) projeto.set(r.equipment_id as string, r.colecao_id as string);
    const pctProjeto = new Map(
      (uni.data ?? []).map((u) => [u.colecao_id as string, u.comissao_preco_pct == null ? null : Number(u.comissao_preco_pct)]),
    );
    const extra = new Map((atrib ?? []).map((a) => [a.equipment_id as string, a]));
    const rows = (eqs.data ?? []).filter((e) => e.status !== "vendido");
    const capas = rows.map((r) => (r.imagem as string | null) || ((r.fotos as string[] | null) ?? [])[0] || null);
    const paths = [...new Set(capas.filter((p): p is string => !!p && !p.startsWith("http")))];
    let mapa = new Map<string, string>();
    let mapaMini = new Map<string, string>();
    if (paths.length) {
      const { assinarComCache } = await import("@/lib/equipments-map");
      const { caminhoMiniatura } = await import("@/lib/miniatura");
      const bucket = supabaseAdmin.storage.from("equipamentos");
      [mapa, mapaMini] = await Promise.all([
        assinarComCache(bucket, paths, false),
        assinarComCache(bucket, paths.map(caminhoMiniatura), true),
      ]);
    }
    const num = (x: unknown) => (x == null || x === "" ? null : Number(x));
    return rows.map((e, i) => {
      const a = extra.get(e.id as string);
      const precoSite = num(e.preco_promocional) ?? num(e.preco_min);
      const precoExtra = num(a?.preco_vendedora);
      const valorFinal = precoSite ?? precoExtra;
      const p = preco.get(e.id as string);
      const vc = num(p?.valor_cliente);
      const cp = num(p?.comissao_pct);
      const pctPreco = pctProjeto.get(projeto.get(e.id as string) ?? "") ?? null;
      let comissao: number | null = null;
      if (pctPreco != null) comissao = valorFinal != null ? (valorFinal * pctPreco) / 100 : null;
      else if (valorFinal != null && vc != null && vc > 0) comissao = valorFinal - vc;
      else if (vc != null && cp != null) comissao = (vc * cp) / 100;
      const repasse = pctVendedora(data.slug, trazidoPor.get(e.id as string) ?? null, num(a?.repasse_pct));
      const ganho =
        comissao != null && comissao > 0 && repasse != null
          ? Math.round(comissao * (1 - IMPOSTO_PCT / 100) * (repasse / 100))
          : null;
      const c = capas[i];
      return {
        id: e.id as string,
        titulo: (e.titulo as string | null) ?? "Equipamento",
        fabricante: (e.fabricante as string | null) ?? null,
        modelo: (e.modelo as string | null) ?? null,
        linkCode: linkCodes.get(e.id as string),
        // Capa pelo endereço do site (R2 + cache), não pelo link do Supabase (tráfego do plano).
        foto: c
          ? c.startsWith("http")
            ? c
            : mapaMini.has(c + ".thumb.webp") && podeSerPublica(c + ".thumb.webp")
              ? fotoPublica(c + ".thumb.webp")
              : podeSerPublica(c)
                ? fotoPublica(c)
                : (mapaMini.get(c + ".thumb.webp") ?? mapa.get(c) ?? null)
          : null,
        preco: valorFinal,
        precoInterno: precoSite == null && precoExtra != null,
        obs: (a?.obs_vendedora as string | null) ?? null,
        // A vendedora vê a própria comissão (regra 38/45%); nunca o valor do cliente.
        ganho,
      };
    });
  });

export interface ClienteTrazido {
  id: string;
  nome: string;
  contato: string | null;
  anuncios: number;
}

/** Início da vendedora: clientes que ela trouxe (clientes.trazido_por). */
export const getInicioVendedora = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { slug: string }) => {
    if (!ehVendedora(d?.slug)) throw new Error("Vendedora inválida");
    return d as { slug: VendedoraSlug };
  })
  .handler(async ({ data, context }): Promise<{ trazidos: ClienteTrazido[] }> => {
    const { sb } = await acessoPainel(context, data.slug);
    const { data: cli, error } = await sb
      .from("clientes")
      .select("id, nome, contato_nome, cliente_equipamentos(count)")
      .eq("trazido_por", data.slug)
      .order("nome");
    if (error) throw new Error(error.message);
    return {
      trazidos: (cli ?? []).map((c) => ({
        id: c.id as string,
        nome: (c.nome as string) ?? "Cliente",
        contato: (c.contato_nome as string | null) ?? null,
        anuncios: Number(((c.cliente_equipamentos as unknown as { count: number }[] | null)?.[0]?.count) ?? 0),
      })),
    };
  });
