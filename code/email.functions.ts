import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { CARTEIRAS, NOME_CARTEIRA, ehCarteira, type Carteira } from "@/lib/base";
import { assinaturaHtml, PESSOAS } from "@/lib/assinatura";
import { codigoGmailScript, MANIFESTO_GMAIL_SCRIPT } from "@/lib/gmail-script";

/**
 * E-mail no painel: cada pessoa liga o próprio Gmail (script do Google) e conversa com os
 * contatos da Base pela ficha. A administradora vê os e-mails de todas; a vendedora, só os dela.
 */

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };

async function quemSou(context: Ctx) {
  const srv = await import("@/lib/email.server");
  const sb = await srv.admin();
  if (await isAdminUser(context.supabase, context.userId)) return { srv, sb, admin: true, dono: "marina" as Carteira };
  const { data } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (!ehCarteira(slug)) throw new Error("Acesso negado");
  return { srv, sb, admin: false, dono: slug };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StatusEmail {
  dono: Carteira;
  nome: string;
  email: string | null;
  ligado: boolean;
  ultimaSync: string | null;
}

/** Situação do Gmail de quem está logada (e, para a administradora, das três contas). */
export const statusEmail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ eu: StatusEmail; todas: StatusEmail[] }> => {
    const q = await quemSou(context);
    const { data } = await q.sb.from("email_contas").select("dono, email, script_url, ultima_sync");
    const linhas = (data ?? []) as { dono: Carteira; email: string | null; script_url: string | null; ultima_sync: string | null }[];
    const st = (d: Carteira): StatusEmail => {
      const l = linhas.find((x) => x.dono === d);
      return { dono: d, nome: PESSOAS[d].nome, email: l?.email ?? null, ligado: !!l?.script_url, ultimaSync: l?.ultima_sync ?? null };
    };
    return { eu: st(q.dono), todas: q.admin ? CARTEIRAS.map(st) : [] };
  });

/** Gera (uma vez) a chave da conta e devolve o código para colar no Google Apps Script. */
export const codigoGmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const q = await quemSou(context);
    let conta = await q.srv.contaPorDono(q.sb, q.dono);
    if (!conta) {
      const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
      const { error } = await q.sb.from("email_contas").insert({ dono: q.dono, token });
      if (error) throw new Error(error.message);
      conta = await q.srv.contaPorDono(q.sb, q.dono);
    }
    if (!conta) throw new Error("Não foi possível preparar a conta.");
    return {
      codigo: codigoGmailScript(conta.token, PESSOAS[q.dono].nome, assinaturaHtml(q.dono), PESSOAS[q.dono].email),
      manifesto: MANIFESTO_GMAIL_SCRIPT,
      emailEsperado: PESSOAS[q.dono].email,
    };
  });

/** Salva o endereço do app da Web do script e testa a ligação. */
export const ligarGmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { url: string }) => ({ url: String(d?.url ?? "").trim() }))
  .handler(async ({ data, context }) => {
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,200}\/exec$/.test(data.url))
      throw new Error("Cole o endereço do app da Web (começa com https://script.google.com/macros/s/ e termina com /exec).");
    const q = await quemSou(context);
    const conta = await q.srv.contaPorDono(q.sb, q.dono);
    if (!conta) throw new Error("Gere o código primeiro.");
    const r = await q.srv.chamarScript<{ email?: string }>({ ...conta, script_url: data.url }, { acao: "ping" });
    const email = String(r.email ?? "").toLowerCase() || null;
    const { error } = await q.sb
      .from("email_contas")
      .update({ script_url: data.url, email, conectado_em: new Date().toISOString() })
      .eq("dono", q.dono);
    if (error) throw new Error(error.message);
    return { email };
  });

export interface MensagemFicha {
  id: string;
  conta: Carteira;
  quem: string;
  enviada: boolean;
  de: string;
  data: string;
  texto: string;
}
export interface ConversaFicha {
  threadId: string;
  conta: Carteira;
  assunto: string;
  mensagens: MensagemFicha[];
}

async function contatoDaFicha(q: Awaited<ReturnType<typeof quemSou>>, id: string) {
  if (!UUID.test(id)) throw new Error("Identificador inválido.");
  const { data } = await q.sb.from("contatos").select("id, nome, email, carteira").eq("id", id).maybeSingle();
  const c = data as { id: string; nome: string | null; email: string | null; carteira: Carteira } | null;
  if (!c) throw new Error("Contato não encontrado.");
  if (!q.admin && c.carteira !== q.dono) throw new Error("Acesso negado");
  return c;
}

/** Conversas por e-mail com o contato. Com atualizar=true, busca as novas no Gmail antes. */
export const emailsContato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; atualizar?: boolean }) => ({ id: String(d?.id ?? ""), atualizar: d?.atualizar === true }))
  .handler(async ({ data, context }): Promise<{ conversas: ConversaFicha[]; ligado: boolean; eu: Carteira; avisos: string[] }> => {
    const q = await quemSou(context);
    const c = await contatoDaFicha(q, data.id);
    const contas = (q.admin ? CARTEIRAS : [q.dono]) as Carteira[];
    const avisos: string[] = [];
    const minha = await q.srv.contaPorDono(q.sb, q.dono);

    if (data.atualizar && c.email) {
      const email = q.srv.enderecos(c.email)[0];
      for (const d of contas) {
        const conta = await q.srv.contaPorDono(q.sb, d);
        if (!conta?.script_url || !email) continue;
        try {
          const r = await q.srv.chamarScript<{ mensagens: unknown }>(conta, { acao: "conversas", email });
          await q.srv.guardarMensagens(q.sb, conta, q.srv.normalizarMensagens(r.mensagens));
        } catch (e) {
          avisos.push(`${NOME_CARTEIRA[d]}: ${e instanceof Error ? e.message : "não foi possível ler o Gmail"}`);
        }
      }
    }

    const { data: rows } = await q.sb
      .from("email_mensagens")
      .select("gmail_id, conta, thread_id, enviada, de, assunto, texto, data")
      .eq("contato_id", c.id)
      .in("conta", contas)
      .order("data", { ascending: true })
      .limit(300);
    const porThread = new Map<string, ConversaFicha>();
    for (const m of (rows ?? []) as { gmail_id: string; conta: Carteira; thread_id: string; enviada: boolean; de: string | null; assunto: string | null; texto: string | null; data: string }[]) {
      const chave = `${m.conta}:${m.thread_id}`;
      if (!porThread.has(chave)) porThread.set(chave, { threadId: m.thread_id, conta: m.conta, assunto: m.assunto || "(sem assunto)", mensagens: [] });
      porThread.get(chave)!.mensagens.push({
        id: m.gmail_id,
        conta: m.conta,
        quem: m.enviada ? NOME_CARTEIRA[m.conta] : (m.de ?? "").replace(/\s*<.*$/, "").replace(/"/g, "") || (c.nome ?? "Contato"),
        enviada: m.enviada,
        de: (m.de ?? "").match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? "",
        data: m.data,
        texto: m.texto ?? "",
      });
    }
    const conversas = [...porThread.values()].sort((a, b) =>
      (b.mensagens.at(-1)?.data ?? "").localeCompare(a.mensagens.at(-1)?.data ?? ""),
    );
    return { conversas, ligado: !!minha?.script_url, eu: q.dono, avisos };
  });

/** Envia (ou responde) pelo Gmail de quem está logada, com a assinatura dela. */
export const enviarEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; texto: string; assunto?: string; threadId?: string | null }) => ({
    id: String(d?.id ?? ""),
    texto: String(d?.texto ?? "").slice(0, 20000),
    assunto: String(d?.assunto ?? "").trim().slice(0, 200),
    threadId: /^[\w-]{6,64}$/.test(String(d?.threadId ?? "")) ? String(d.threadId) : null,
  }))
  .handler(async ({ data, context }) => {
    const q = await quemSou(context);
    const c = await contatoDaFicha(q, data.id);
    const email = q.srv.enderecos(c.email)[0];
    if (!email) throw new Error("Este contato não tem e-mail.");
    if (!data.texto.trim()) throw new Error("Escreva a mensagem.");
    if (!data.threadId && !data.assunto) throw new Error("Escreva o assunto.");
    const conta = await q.srv.contaPorDono(q.sb, q.dono);
    if (!conta?.script_url) throw new Error("Ligue seu Gmail ao painel primeiro (Meu e-mail).");
    await q.srv.chamarScript(conta, { acao: "enviar", para: email, assunto: data.assunto, texto: data.texto, threadId: data.threadId });
    // Busca de volta no Gmail: a mensagem enviada entra na conversa e no histórico.
    try {
      const r = await q.srv.chamarScript<{ mensagens: unknown }>(conta, { acao: "conversas", email });
      await q.srv.guardarMensagens(q.sb, conta, q.srv.normalizarMensagens(r.mensagens));
    } catch {
      /* a sincronização de 15 em 15 minutos completa depois */
    }
    return { ok: true };
  });
