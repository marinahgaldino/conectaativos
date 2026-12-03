/**
 * E-mail no painel (só no servidor): guarda as mensagens do Gmail ligadas aos contatos da Base
 * e conversa com o script do Gmail de cada pessoa.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { NOME_CARTEIRA, ehCarteira, type Carteira } from "@/lib/base";

export interface MensagemGmail {
  id: string;
  threadId: string;
  assunto: string;
  de: string;
  para: string;
  data: string;
  enviada: boolean;
  texto: string;
}

export interface ContaEmail {
  dono: Carteira;
  email: string | null;
  token: string;
  script_url: string | null;
}

export async function admin(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

const ENDERECO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
export const enderecos = (v: string | null | undefined) => [...new Set((String(v ?? "").match(ENDERECO) ?? []).map((e) => e.toLowerCase()))];

const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Confere o formato do que veio do script (nunca confia no tamanho nem nos tipos). */
export function normalizarMensagens(v: unknown): MensagemGmail[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 300).flatMap((m) => {
    const o = (m ?? {}) as Record<string, unknown>;
    const id = s(o.id, 64);
    const threadId = s(o.threadId, 64);
    const data = new Date(s(o.data, 40));
    if (!/^[\w-]+$/.test(id) || !/^[\w-]+$/.test(threadId) || Number.isNaN(data.getTime())) return [];
    return [
      {
        id,
        threadId,
        assunto: s(o.assunto, 300),
        de: s(o.de, 500),
        para: s(o.para, 2000),
        data: data.toISOString(),
        enviada: o.enviada === true,
        texto: s(o.texto, 4000),
      },
    ];
  });
}

export async function contaPorDono(sb: SupabaseClient, dono: Carteira): Promise<ContaEmail | null> {
  const { data } = await sb.from("email_contas").select("dono, email, token, script_url").eq("dono", dono).maybeSingle();
  return (data as ContaEmail | null) ?? null;
}

export async function contaPorToken(sb: SupabaseClient, token: string): Promise<ContaEmail | null> {
  if (!/^[\w-]{40,100}$/.test(token)) return null;
  const { data } = await sb.from("email_contas").select("dono, email, token, script_url").eq("token", token).maybeSingle();
  const c = data as ContaEmail | null;
  return c && ehCarteira(c.dono) ? c : null;
}

/** Chama o script do Gmail da pessoa (app da Web do Google). */
export async function chamarScript<T>(conta: ContaEmail, corpo: Record<string, unknown>): Promise<T> {
  if (!conta.script_url) throw new Error(`O Gmail de ${NOME_CARTEIRA[conta.dono]} ainda não está ligado ao painel.`);
  const r = await fetch(conta.script_url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...corpo, token: conta.token }),
    redirect: "follow",
  });
  const texto = await r.text();
  let j: { erro?: string } & Record<string, unknown>;
  try {
    j = JSON.parse(texto);
  } catch {
    throw new Error("O Gmail não respondeu como esperado. Confira se o script está implantado como app da Web.");
  }
  if (j.erro) throw new Error(String(j.erro));
  return j as T;
}

/**
 * Guarda as mensagens novas trocadas com contatos da Base (as demais são ignoradas).
 * Cada mensagem nova também entra no histórico do contato, na data em que foi trocada.
 */
export async function guardarMensagens(sb: SupabaseClient, conta: ContaEmail, mensagens: MensagemGmail[]): Promise<number> {
  if (!mensagens.length) return 0;
  const { data: cts } = await sb.from("contatos").select("id, email").not("email", "is", null);
  const porEmail = new Map<string, string>();
  for (const c of (cts ?? []) as { id: string; email: string | null }[]) for (const e of enderecos(c.email)) porEmail.set(e, c.id);
  const minhas = new Set(enderecos(conta.email));

  const linhas = mensagens.map((m) => {
    const outros = (m.enviada ? enderecos(m.para) : enderecos(m.de)).filter((e) => !minhas.has(e));
    const contato = outros.map((e) => porEmail.get(e)).find(Boolean) ?? null;
    return {
      gmail_id: m.id,
      conta: conta.dono,
      thread_id: m.threadId,
      contato_id: contato,
      enviada: m.enviada,
      de: m.de,
      para: m.para,
      assunto: m.assunto,
      texto: m.texto,
      data: m.data,
    };
  }).filter((l) => l.contato_id); // só guarda e-mail trocado com contato da Base
  if (!linhas.length) return 0;
  const { data: novas, error } = await sb
    .from("email_mensagens")
    .upsert(linhas, { onConflict: "gmail_id", ignoreDuplicates: true })
    .select("contato_id, enviada, assunto, data");
  if (error) throw new Error(error.message);
  const eventos = ((novas ?? []) as { contato_id: string | null; enviada: boolean; assunto: string | null; data: string }[])
    .filter((n) => n.contato_id)
    .map((n) => ({
      contato_id: n.contato_id,
      tipo: "email",
      texto: `${n.enviada ? "E-mail enviado" : "E-mail recebido"}: ${n.assunto || "(sem assunto)"}`,
      autor: n.enviada ? NOME_CARTEIRA[conta.dono] : null,
      created_at: n.data,
    }));
  if (eventos.length) await sb.from("contato_eventos").insert(eventos);
  return eventos.length;
}
