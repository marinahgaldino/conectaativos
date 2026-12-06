import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/**
 * Negociações (CRM): cada empresa da Prospecção é uma negociação.
 * Dona da negociação = vendedora do anúncio (prospeccao_anuncios.vendedora); sem vendedora = Marina.
 * Etapa vazia no banco = vem do "contatado". A data de retorno vira tarefa (tarefas.prospeccao_id).
 */
export type DonoNegociacao = "marina" | "fabia" | "gabi";
export type Etapa = "a_contatar" | "contatado" | "interessado" | "proposta" | "vendido" | "perdido";
export const ETAPAS: Etapa[] = ["a_contatar", "contatado", "interessado", "proposta", "vendido", "perdido"];

export interface Negociacao {
  id: string;
  empresa: string;
  contato: string | null;
  telefone: string | null;
  obs: string | null;
  etapa: Etapa;
  contatadoEm: string | null;
  retorno: string | null;
  equipamento: string;
  projeto: string | null;
}

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };
const DONOS: DonoNegociacao[] = ["marina", "fabia", "gabi"];

async function quemSou(context: Ctx): Promise<{ sb: SupabaseClient; admin: boolean; eu: DonoNegociacao }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as unknown as SupabaseClient;
  if (await isAdminUser(context.supabase, context.userId)) return { sb, admin: true, eu: "marina" };
  const { data } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (slug === "fabia" || slug === "gabi") return { sb, admin: false, eu: slug };
  throw new Error("Acesso negado");
}

const uuid = (v: unknown) => {
  if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new Error("id inválido");
  return v;
};

function etapaDe(r: { etapa: string | null; contatado: boolean | null }): Etapa {
  if (r.etapa && ETAPAS.includes(r.etapa as Etapa)) return r.etapa as Etapa;
  return r.contatado ? "contatado" : "a_contatar";
}

/** Dona de uma linha da prospecção (e a linha), conferindo o acesso. */
async function linhaComAcesso(q: { sb: SupabaseClient; admin: boolean; eu: DonoNegociacao }, id: string) {
  const { data: p, error } = await q.sb
    .from("prospeccao")
    .select("id, equipment_id, empresa, contatado, contatado_em, etapa")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!p) throw new Error("Negociação não encontrada.");
  const { data: pa } = await q.sb
    .from("prospeccao_anuncios")
    .select("vendedora")
    .eq("equipment_id", (p as { equipment_id: string }).equipment_id)
    .maybeSingle();
  const dono = ((pa as { vendedora?: string | null } | null)?.vendedora ?? "marina") as DonoNegociacao;
  if (!q.admin && dono !== q.eu) throw new Error("Acesso negado");
  return {
    linha: p as { id: string; equipment_id: string; empresa: string; contatado: boolean | null; contatado_em: string | null; etapa: string | null },
    dono,
  };
}

export const listNegociacoes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { dono?: string }) => ({
    dono: DONOS.includes(d?.dono as DonoNegociacao) ? (d!.dono as DonoNegociacao) : null,
  }))
  .handler(async ({ data, context }): Promise<{ dono: DonoNegociacao; admin: boolean; itens: Negociacao[] }> => {
    const q = await quemSou(context);
    const dono = q.admin ? (data.dono ?? "marina") : q.eu;
    const { data: atrib, error: e1 } = await q.sb.from("prospeccao_anuncios").select("equipment_id, vendedora");
    if (e1) throw new Error(e1.message);
    const vendedoraDe = new Map<string, string | null>();
    for (const a of atrib ?? []) vendedoraDe.set(a.equipment_id as string, (a.vendedora as string | null) ?? null);
    const { data: rows, error } = await q.sb
      .from("prospeccao")
      .select("id, equipment_id, empresa, contato_nome, telefone, observacoes, contatado, contatado_em, etapa, retorno_em")
      .order("empresa")
      .limit(3000);
    if (error) throw new Error(error.message);
    const minhas = (rows ?? []).filter((r) => (vendedoraDe.get(r.equipment_id as string) ?? "marina") === dono);
    const ids = [...new Set(minhas.map((r) => r.equipment_id as string))];
    const titulos = new Map<string, string>();
    const projetos = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const parte = ids.slice(i, i + 100);
      const [eqs, rel] = await Promise.all([
        q.sb.from("equipments").select("id, titulo, fabricante, modelo").in("id", parte),
        q.sb.from("colecao_equipments").select("equipment_id, colecoes(nome)").in("equipment_id", parte),
      ]);
      for (const e of eqs.data ?? [])
        titulos.set(e.id as string, (e.titulo as string)?.trim() || `${e.fabricante ?? ""} ${e.modelo ?? ""}`.trim() || "Equipamento");
      for (const r of rel.data ?? []) {
        const c = r.colecoes as unknown as { nome: string } | null;
        if (c && !projetos.has(r.equipment_id as string)) projetos.set(r.equipment_id as string, c.nome);
      }
    }
    return {
      dono,
      admin: q.admin,
      itens: minhas.map((r) => ({
        id: r.id as string,
        empresa: ((r.empresa as string) || "Empresa").trim(),
        contato: (r.contato_nome as string | null) || null,
        telefone: (r.telefone as string | null) || null,
        obs: ((r.observacoes as string | null) || "").trim().slice(0, 140) || null,
        etapa: etapaDe(r as { etapa: string | null; contatado: boolean | null }),
        contatadoEm: (r.contatado_em as string | null) ?? null,
        retorno: (r.retorno_em as string | null) ?? null,
        equipamento: titulos.get(r.equipment_id as string) ?? "Equipamento",
        projeto: projetos.get(r.equipment_id as string) ?? null,
      })),
    };
  });

/** Arrastou o cartão para outra etapa. Mantém o "contatado" da Prospecção em dia. */
export const moverNegociacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; etapa: string }) => {
    if (!ETAPAS.includes(d?.etapa as Etapa)) throw new Error("Etapa inválida");
    return { id: uuid(d?.id), etapa: d.etapa as Etapa };
  })
  .handler(async ({ data, context }) => {
    const q = await quemSou(context);
    const { linha } = await linhaComAcesso(q, data.id);
    const agora = new Date().toISOString();
    const valores: Record<string, unknown> = { etapa: data.etapa, etapa_em: agora, updated_at: agora };
    // Nunca apaga nem troca a data de contato que já existe.
    if (data.etapa === "a_contatar") valores.contatado = false;
    else if (!linha.contatado) {
      valores.contatado = true;
      if (!linha.contatado_em) valores.contatado_em = agora;
    }
    const { error } = await q.sb.from("prospeccao").update(valores).eq("id", data.id);
    if (error) throw new Error(error.message);
    // Vendido: cria a venda "a confirmar" para a administradora conferir o valor.
    let vendaCriada = false;
    if (data.etapa === "vendido") {
      const { criarVendaAConfirmar } = await import("@/lib/venda-automatica.server");
      vendaCriada = (await criarVendaAConfirmar(q.sb, linha.equipment_id, data.id)).criada;
    }
    return { ok: true, vendaCriada };
  });

/** Data de retorno: cria, muda ou tira a tarefa ligada a esta negociação. */
export const marcarRetorno = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; data: string | null }) => ({
    id: uuid(d?.id),
    data: d?.data && /^\d{4}-\d{2}-\d{2}$/.test(d.data) ? d.data : null,
  }))
  .handler(async ({ data, context }) => {
    const q = await quemSou(context);
    const { linha, dono } = await linhaComAcesso(q, data.id);
    const { error } = await q.sb.from("prospeccao").update({ retorno_em: data.data }).eq("id", data.id);
    if (error) throw new Error(error.message);
    const { data: aberta } = await q.sb
      .from("tarefas")
      .select("id")
      .eq("prospeccao_id", data.id)
      .is("feito_em", null)
      .maybeSingle();
    const idTarefa = (aberta as { id?: string } | null)?.id;
    if (!data.data) {
      if (idTarefa) await q.sb.from("tarefas").delete().eq("id", idTarefa);
      return { ok: true };
    }
    if (idTarefa) {
      const { error: e2 } = await q.sb.from("tarefas").update({ data: data.data, dono }).eq("id", idTarefa);
      if (e2) throw new Error(e2.message);
      return { ok: true };
    }
    const { data: eq } = await q.sb.from("equipments").select("titulo").eq("id", linha.equipment_id).maybeSingle();
    const { error: e3 } = await q.sb.from("tarefas").insert({
      dono,
      titulo: `Retorno: ${linha.empresa}`.slice(0, 300),
      data: data.data,
      tipo: "ligar",
      relacionado: ((eq as { titulo?: string } | null)?.titulo ?? "").slice(0, 200) || null,
      prospeccao_id: data.id,
      criado_por: context.userId,
    });
    if (e3) throw new Error(e3.message);
    return { ok: true };
  });
