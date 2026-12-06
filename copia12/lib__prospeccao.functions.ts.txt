import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/** Empresa/contato a quem oferecer um anúncio (lista de prospecção, só a administradora vê). */
export interface Prospect {
  id: string;
  equipment_id: string | null;
  empresa: string;
  segmento: string | null;
  contato_nome: string | null;
  cargo: string | null;
  linkedin_url: string | null;
  site_url: string | null;
  telefone: string | null;
  email: string | null;
  contatado: boolean;
  contatado_em: string | null;
  observacoes: string | null;
  created_at: string;
}

export type ProspectInput = Partial<
  Pick<
    Prospect,
    | "equipment_id"
    | "empresa"
    | "segmento"
    | "contato_nome"
    | "cargo"
    | "linkedin_url"
    | "site_url"
    | "telefone"
    | "email"
    | "contatado"
    | "observacoes"
  >
>;

const CAMPOS_TEXTO = [
  "empresa",
  "segmento",
  "contato_nome",
  "cargo",
  "linkedin_url",
  "site_url",
  "telefone",
  "email",
  "observacoes",
] as const;

function limpar(v: ProspectInput): ProspectInput {
  const out: ProspectInput = {};
  for (const c of CAMPOS_TEXTO) {
    if (v[c] === undefined) continue;
    const t = typeof v[c] === "string" ? (v[c] as string).trim().slice(0, 2000) : null;
    (out as Record<string, unknown>)[c] = t ? t : null;
  }
  if (v.equipment_id !== undefined) out.equipment_id = v.equipment_id || null;
  if (v.contatado !== undefined) out.contatado = !!v.contatado;
  if (
    out.linkedin_url &&
    !/^(https?:\/\/)?([a-z]{2,3}\.)?(www\.)?linkedin\.com\/\S+$/i.test(out.linkedin_url)
  )
    throw new Error("Link do LinkedIn inválido. Cole o link do perfil (linkedin.com/in/...).");
  if (out.linkedin_url && !/^https?:\/\//i.test(out.linkedin_url))
    out.linkedin_url = `https://${out.linkedin_url}`;
  if (out.site_url && !/^https?:\/\//i.test(out.site_url)) out.site_url = `https://${out.site_url}`;
  return out;
}

export const listProspects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { data, error } = await context.supabase
      .from("prospeccao")
      .select(
        "id, equipment_id, empresa, segmento, contato_nome, cargo, linkedin_url, site_url, telefone, email, contatado, contatado_em, observacoes, created_at",
      )
      .order("contatado", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Prospect[];
  });

export const saveProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string | undefined; values: ProspectInput }) => {
    if (!d || typeof d.values !== "object") throw new Error("Dados inválidos");
    return d;
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const v = limpar(data.values);
    const agora = new Date().toISOString();
    const extra = v.contatado === undefined ? {} : { contatado_em: v.contatado ? agora : null };
    if (data.id) {
      const { error } = await context.supabase
        .from("prospeccao")
        .update({ ...v, ...extra, updated_at: agora })
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    if (!v.empresa) throw new Error("Informe a empresa");
    const { data: row, error } = await context.supabase
      .from("prospeccao")
      .insert({ ...v, empresa: v.empresa, ...extra })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id as string };
  });

export const deleteProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { error } = await context.supabase.from("prospeccao").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Destaque de cada anúncio usado nas mensagens (ex.: "um misturador de 5.000 L em inox 316..."). */
export const listProspectHighlights = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { data, error } = await context.supabase
      .from("prospeccao_anuncios")
      .select("equipment_id, destaque");
    if (error) throw new Error(error.message);
    return Object.fromEntries(
      (data ?? []).map((r) => [r.equipment_id, r.destaque ?? ""]),
    ) as Record<string, string>;
  });

export const saveProspectHighlight = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string; destaque: string }) => {
    if (!d?.equipmentId || typeof d.destaque !== "string") throw new Error("Dados inválidos");
    return d;
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { error } = await context.supabase.from("prospeccao_anuncios").upsert({
      equipment_id: data.equipmentId,
      destaque: data.destaque.trim().slice(0, 600) || null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** % da comissão líquida (depois do imposto) que vai para a vendedora. */
export const IMPOSTO_PCT = 6;

export interface ItemGanho {
  id: string;
  titulo: string;
  preco: number | null;
  cliente: number | null;
  comissao: number | null;
}

/** Itens do anúncio (e dos projetos em que ele está) com a comissão bruta de cada um. */
export const listGanhoVendedora = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string }) => {
    if (!d?.equipmentId) throw new Error("Dados inválidos");
    return d;
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const sb = context.supabase;
    const { data: cols, error: e1 } = await sb
      .from("colecao_equipments")
      .select("colecao_id")
      .eq("equipment_id", data.equipmentId);
    if (e1) throw new Error(e1.message);
    const colecaoIds = (cols ?? []).map((c) => c.colecao_id);
    let ids = [data.equipmentId];
    if (colecaoIds.length) {
      const { data: rel, error: e2 } = await sb
        .from("colecao_equipments")
        .select("equipment_id")
        .in("colecao_id", colecaoIds);
      if (e2) throw new Error(e2.message);
      ids = [...new Set([...ids, ...(rel ?? []).map((r) => r.equipment_id)])];
    }
    const [{ data: eqs, error: e3 }, { data: precs, error: e4 }, { data: dest, error: e5 }] =
      await Promise.all([
        sb
          .from("equipments")
          .select("id, titulo, preco_min, preco_promocional, status")
          .in("id", ids)
          .neq("status", "vendido"),
        sb.from("equipment_precificacao").select("equipment_id, valor_cliente, comissao_pct").in("equipment_id", ids),
        sb.from("prospeccao_anuncios").select("repasse_pct, vendedora").eq("equipment_id", data.equipmentId).maybeSingle(),
      ]);
    if (e3) throw new Error(e3.message);
    if (e4) throw new Error(e4.message);
    if (e5) throw new Error(e5.message);
    const prec = new Map((precs ?? []).map((p) => [p.equipment_id, p]));
    const itens: ItemGanho[] = (eqs ?? []).map((e) => {
      const preco = e.preco_promocional ?? e.preco_min ?? null;
      const p = prec.get(e.id);
      const cliente = p?.valor_cliente ?? null;
      let comissao: number | null = null;
      if (preco != null && cliente != null && cliente > 0) comissao = preco - cliente;
      else if (cliente != null && p?.comissao_pct != null) comissao = (cliente * p.comissao_pct) / 100;
      return { id: e.id, titulo: e.titulo ?? "Equipamento", preco, cliente, comissao: comissao != null && comissao > 0 ? comissao : null };
    });
    itens.sort((a, b) => (b.comissao ?? -1) - (a.comissao ?? -1));
    // Regra 38/45/7 (teto 45%): depende de quem trouxe o cliente dono do anúncio.
    const { data: cli } = await sb
      .from("cliente_equipamentos")
      .select("clientes(trazido_por)")
      .eq("equipment_id", data.equipmentId)
      .limit(1)
      .maybeSingle();
    const trazidoPor = ((cli?.clientes as unknown as { trazido_por: string | null } | null)?.trazido_por) ?? null;
    const vendedora = (dest as { vendedora?: string | null } | null)?.vendedora ?? null;
    const manual = dest?.repasse_pct == null ? null : Number(dest.repasse_pct);
    const { pctVendedora, pctCaptacao } = await import("@/lib/comissao-regra");
    return {
      itens,
      repassePct: pctVendedora(vendedora, trazidoPor, manual),
      manual,
      vendedora,
      trazidoPor,
      captacaoPct: pctCaptacao(vendedora, trazidoPor),
    };
  });

export const saveProspectRepasse = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string; repassePct: number | null }) => {
    if (!d?.equipmentId) throw new Error("Dados inválidos");
    if (d.repassePct != null && (!Number.isFinite(d.repassePct) || d.repassePct < 0 || d.repassePct > 45))
      throw new Error("O repasse vai de 0 a 45% (teto das vendedoras).");
    return d;
  })
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { error } = await context.supabase.from("prospeccao_anuncios").upsert({
      equipment_id: data.equipmentId,
      repasse_pct: data.repassePct,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
