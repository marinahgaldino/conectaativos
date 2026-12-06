import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { ehVendedora } from "@/lib/vendedoras";

/** Venda fechada (registro interno, só a administradora vê). */
export interface Venda {
  id: string;
  equipment_id: string | null;
  equipamento: string;
  data_venda: string;
  valor_venda: number;
  comissao_pct: number | null;
  ganho: number | null;
  recebido: boolean;
  recebido_em: string | null;
  observacoes: string | null;
  vendedora: string | null;
  comissao_vendedora: number | null;
  /** "a_confirmar": criada sozinha pela Negociação; só conta depois de confirmada. */
  status: "a_confirmar" | "confirmada";
  /** Quem trouxe o cliente (recebe a captação de 7% se outra pessoa vendeu). */
  trazido_por: string | null;
  comissao_captacao: number | null;
  created_at: string;
}

export interface VendaInput {
  equipment_id?: string | null;
  equipamento?: string;
  data_venda?: string;
  valor_venda?: number;
  comissao_pct?: number | null;
  ganho?: number | null;
  recebido?: boolean;
  recebido_em?: string | null;
  observacoes?: string | null;
  vendedora?: string | null;
  comissao_vendedora?: number | null;
  status?: "a_confirmar" | "confirmada";
  trazido_por?: string | null;
  comissao_captacao?: number | null;
}

const CAMPOS =
  "id, equipment_id, equipamento, data_venda, valor_venda, comissao_pct, ganho, recebido, recebido_em, observacoes, vendedora, comissao_vendedora, status, trazido_por, comissao_captacao, created_at";

/** Senha da aba Vendas: fica só no servidor (variável VENDAS_PIN na Cloudflare, tipo Secret). */
function conferirSenha(pin: unknown) {
  const certa = process.env["VENDAS_PIN"];
  if (!certa) throw new Error("A senha da aba Vendas ainda não foi configurada.");
  const dada = typeof pin === "string" ? pin.trim() : "";
  let diferente = dada.length !== certa.length ? 1 : 0;
  for (let i = 0; i < certa.length; i++) diferente |= certa.charCodeAt(i) ^ (dada.charCodeAt(i) || 0);
  if (diferente) throw new Error("Senha incorreta.");
}

const data = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const numero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function limpar(v: VendaInput): Partial<Record<keyof VendaInput, unknown>> {
  const out: Partial<Record<keyof VendaInput, unknown>> = {};
  if (v.equipment_id !== undefined) out.equipment_id = v.equipment_id || null;
  if (v.equipamento !== undefined) out.equipamento = v.equipamento.trim().slice(0, 300);
  if (v.data_venda !== undefined) out.data_venda = data(v.data_venda);
  if (v.valor_venda !== undefined) out.valor_venda = numero(v.valor_venda);
  if (v.comissao_pct !== undefined) out.comissao_pct = numero(v.comissao_pct);
  if (v.ganho !== undefined) out.ganho = numero(v.ganho);
  if (v.recebido !== undefined) out.recebido = !!v.recebido;
  if (v.recebido_em !== undefined) out.recebido_em = data(v.recebido_em);
  if (v.observacoes !== undefined) out.observacoes = v.observacoes?.trim().slice(0, 2000) || null;
  if (v.vendedora !== undefined) out.vendedora = ehVendedora(v.vendedora) ? v.vendedora : null;
  if (v.comissao_vendedora !== undefined) out.comissao_vendedora = numero(v.comissao_vendedora);
  if (v.status !== undefined) out.status = v.status === "a_confirmar" ? "a_confirmar" : "confirmada";
  if (v.trazido_por !== undefined) out.trazido_por = ehVendedora(v.trazido_por) ? v.trazido_por : null;
  if (v.comissao_captacao !== undefined) out.comissao_captacao = numero(v.comissao_captacao);
  return out;
}

export const listVendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { pin: string }) => d)
  .handler(async ({ data: d, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    conferirSenha(d?.pin);
    const { data: rows, error } = await context.supabase
      .from("vendas")
      .select(CAMPOS)
      .order("data_venda", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => ({
      ...r,
      valor_venda: Number(r.valor_venda),
      comissao_pct: r.comissao_pct == null ? null : Number(r.comissao_pct),
      ganho: r.ganho == null ? null : Number(r.ganho),
      comissao_vendedora: r.comissao_vendedora == null ? null : Number(r.comissao_vendedora),
      comissao_captacao: (r as unknown as { comissao_captacao?: unknown }).comissao_captacao == null ? null : Number((r as unknown as { comissao_captacao?: unknown }).comissao_captacao),
    })) as unknown as Venda[];
  });

export const saveVenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string | undefined; values: VendaInput; pin: string }) => {
    if (!d || typeof d.values !== "object") throw new Error("Dados inválidos");
    return d;
  })
  .handler(async ({ data: d, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    conferirSenha(d.pin);
    const v = limpar(d.values);
    const agora = new Date().toISOString();
    if (d.id) {
      const { error } = await context.supabase
        .from("vendas")
        .update({ ...v, updated_at: agora } as never)
        .eq("id", d.id);
      if (error) throw new Error(error.message);
      return { id: d.id };
    }
    if (!v.equipamento) throw new Error("Informe o equipamento");
    if (v.valor_venda == null) throw new Error("Informe o valor da venda");
    const { data: row, error } = await context.supabase
      .from("vendas")
      .insert(v as never)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id as string };
  });

export const deleteVenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; pin: string }) => d)
  .handler(async ({ data: d, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    conferirSenha(d.pin);
    const { error } = await context.supabase.from("vendas").delete().eq("id", d.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Quem trouxe o cliente dono do anúncio (ficha do cliente), para preencher a venda. */
export const trazidoPorAnuncio = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string }) => {
    if (typeof d?.equipmentId !== "string" || !/^[0-9a-f-]{36}$/i.test(d.equipmentId)) throw new Error("id inválido");
    return d;
  })
  .handler(async ({ data: d, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
    const { data: rows } = await context.supabase
      .from("cliente_equipamentos")
      .select("clientes(trazido_por)")
      .eq("equipment_id", d.equipmentId)
      .limit(1);
    const t = (rows?.[0] as unknown as { clientes?: { trazido_por?: string | null } | null } | undefined)?.clientes?.trazido_por ?? null;
    return { trazidoPor: ehVendedora(t) ? (t as string) : null };
  });
