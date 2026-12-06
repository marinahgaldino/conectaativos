import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/**
 * Tarefas e follow-ups. Donos: "marina" (administradora), "fabia", "gabi".
 * A administradora vê e mexe em todas; a vendedora logada só nas dela. Tudo passa pelo servidor.
 */
export type DonoTarefa = "marina" | "fabia" | "gabi";
export type TipoTarefa = "tarefa" | "ligar" | "whatsapp" | "email" | "visita";
export interface Tarefa {
  id: string;
  dono: DonoTarefa;
  titulo: string;
  data: string | null;
  tipo: TipoTarefa;
  relacionado: string | null;
  feito_em: string | null;
  created_at: string;
}

const DONOS: DonoTarefa[] = ["marina", "fabia", "gabi"];
const TIPOS: TipoTarefa[] = ["tarefa", "ligar", "whatsapp", "email", "visita"];
type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };

async function admin(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

/** Quem é a pessoa logada: administradora (pode tudo) ou a vendedora dona. */
async function quemSou(context: Ctx): Promise<{ sb: SupabaseClient; admin: boolean; eu: DonoTarefa | null }> {
  const sb = await admin();
  if (await isAdminUser(context.supabase, context.userId)) return { sb, admin: true, eu: "marina" };
  const { data } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (slug === "fabia" || slug === "gabi") return { sb, admin: false, eu: slug };
  throw new Error("Acesso negado");
}

function podeVer(q: { admin: boolean; eu: DonoTarefa | null }, dono: DonoTarefa) {
  if (!q.admin && q.eu !== dono) throw new Error("Acesso negado");
}

const donoOk = (v: unknown): DonoTarefa => {
  if (!DONOS.includes(v as DonoTarefa)) throw new Error("Dono inválido");
  return v as DonoTarefa;
};
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new Error("id inválido");
  return v;
};

export const listTarefas = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { dono?: string }) => ({ dono: d?.dono ? donoOk(d.dono) : null }))
  .handler(async ({ data, context }): Promise<{ dono: DonoTarefa; admin: boolean; tarefas: Tarefa[] }> => {
    const q = await quemSou(context);
    const dono = data.dono ?? q.eu ?? "marina";
    podeVer(q, dono);
    // Abertas + feitas nos últimos 30 dias.
    const desde = new Date(Date.now() - 30 * 86400_000).toISOString();
    const { data: rows, error } = await q.sb
      .from("tarefas")
      .select("id, dono, titulo, data, tipo, relacionado, feito_em, created_at")
      .eq("dono", dono)
      .or(`feito_em.is.null,feito_em.gte.${desde}`)
      .order("data", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    return { dono, admin: q.admin, tarefas: (rows ?? []) as Tarefa[] };
  });

export const salvarTarefa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { id?: string; dono: string; titulo: string; data?: string | null; tipo?: string; relacionado?: string | null }) => {
      const titulo = String(d?.titulo ?? "").trim().slice(0, 300);
      if (!titulo) throw new Error("Escreva a tarefa.");
      const data = d?.data && /^\d{4}-\d{2}-\d{2}$/.test(d.data) ? d.data : null;
      return {
        id: d?.id ? uuid(d.id) : null,
        dono: donoOk(d?.dono),
        titulo,
        data,
        tipo: TIPOS.includes(d?.tipo as TipoTarefa) ? (d!.tipo as TipoTarefa) : "tarefa",
        relacionado: String(d?.relacionado ?? "").trim().slice(0, 200) || null,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const q = await quemSou(context);
    podeVer(q, data.dono);
    const valores = { dono: data.dono, titulo: data.titulo, data: data.data, tipo: data.tipo, relacionado: data.relacionado };
    if (data.id) {
      const { data: atual } = await q.sb.from("tarefas").select("dono").eq("id", data.id).maybeSingle();
      if (!atual) throw new Error("Tarefa não encontrada.");
      podeVer(q, (atual as { dono: DonoTarefa }).dono);
      const { error } = await q.sb.from("tarefas").update(valores).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: row, error } = await q.sb
      .from("tarefas")
      .insert({ ...valores, criado_por: context.userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: (row as { id: string }).id };
  });

export const marcarTarefa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; feita: boolean }) => ({ id: uuid(d?.id), feita: d?.feita === true }))
  .handler(async ({ data, context }) => {
    const q = await quemSou(context);
    const { data: atual } = await q.sb.from("tarefas").select("dono").eq("id", data.id).maybeSingle();
    if (!atual) throw new Error("Tarefa não encontrada.");
    podeVer(q, (atual as { dono: DonoTarefa }).dono);
    const { error } = await q.sb
      .from("tarefas")
      .update({ feito_em: data.feita ? new Date().toISOString() : null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const excluirTarefa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const q = await quemSou(context);
    const { data: atual } = await q.sb.from("tarefas").select("dono").eq("id", data.id).maybeSingle();
    if (!atual) return { ok: true };
    podeVer(q, (atual as { dono: DonoTarefa }).dono);
    const { error } = await q.sb.from("tarefas").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
