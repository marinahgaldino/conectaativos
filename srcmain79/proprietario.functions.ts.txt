import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { limparCacheCatalogo } from "@/lib/catalogo-cache";

/**
 * Link do proprietário: o dono dos equipamentos abre a visão do projeto por um link secreto,
 * responde às perguntas da administradora e sugere informações.
 * Nada do que ele escreve muda o anúncio sozinho: tudo fica em "respondida" até o OK dela.
 * O link mostra só o valor do cliente (sem preço no site, comissão ou ganho).
 */

export interface PerguntaProprietario {
  id: string;
  equipment_id: string;
  tipo: "pergunta" | "sugestao" | "valor";
  pergunta: string | null;
  resposta: string | null;
  respondido_em: string | null;
  status: "aberta" | "respondida" | "aprovada" | "descartada";
  created_at: string;
  /** Caminhos no storage das fotos anexadas pelo proprietário. */
  fotos: string[];
  /** Valor que o proprietário pediu (tipo "valor"), aguardando o OK da administradora. */
  valor_pedido: number | null;
  /** Links temporários dessas fotos (1 hora). */
  fotosUrls?: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Link do proprietário: aleatório (64 hex) ou personalizado (ex.: acessolucasagronutrition).
const TOKEN = /^[a-z0-9-]{8,80}$/;
const COLUNAS = "id, equipment_id, tipo, pergunta, resposta, respondido_em, status, created_at, fotos, valor_pedido";

function uuid(valor: unknown): string {
  const s = String(valor ?? "");
  if (!UUID.test(s)) throw new Error("Identificador inválido.");
  return s;
}

function texto(valor: unknown, max: number): string {
  const s = String(valor ?? "").trim().slice(0, max);
  if (!s) throw new Error("Escreva o texto antes de enviar.");
  return s;
}

function token(valor: unknown): string {
  const s = String(valor ?? "").trim().toLowerCase();
  if (!TOKEN.test(s)) throw new Error("Link inválido.");
  return s;
}

function novoToken(): string {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };

async function admin(context: Ctx): Promise<SupabaseClient> {
  if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
  return context.supabase as unknown as SupabaseClient;
}

async function clienteDoLink(sb: SupabaseClient, t: string): Promise<string> {
  const { data, error } = await sb
    .from("cliente_links")
    .select("cliente_id")
    .eq("token", t)
    .eq("ativo", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Este link não está mais ativo. Fale com a Conecta Ativos.");
  return (data as { cliente_id: string }).cliente_id;
}

async function supabaseServidor(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

// ---------- Fotos anexadas pelo proprietário ----------

const BUCKET_FOTOS = "equipamentos";
const MAX_FOTOS_ENVIO = 5;
const MAX_FOTOS_TOTAL = 10;
const MAX_BYTES_FOTO = 4 * 1024 * 1024;

/** Fotos chegam como data URL (já reduzidas no navegador). Ficam só para a administradora revisar. */
function fotosValidas(valor: unknown): string[] {
  if (valor == null) return [];
  if (!Array.isArray(valor)) throw new Error("Fotos inválidas.");
  if (valor.length > MAX_FOTOS_ENVIO) throw new Error("Envie no máximo " + MAX_FOTOS_ENVIO + " fotos por vez.");
  return valor.map((v) => {
    const s = String(v ?? "");
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error("Formato de foto inválido.");
    if (Math.floor((s.length - s.indexOf(",") - 1) * 0.75) > MAX_BYTES_FOTO) throw new Error("Foto muito grande.");
    return s;
  });
}

async function salvarFotos(sb: SupabaseClient, clienteId: string, fotos: string[]): Promise<string[]> {
  const caminhos: string[] = [];
  for (const f of fotos) {
    const tipo = f.slice(5, f.indexOf(";"));
    const ext = tipo === "image/png" ? "png" : tipo === "image/webp" ? "webp" : "jpg";
    const bin = atob(f.slice(f.indexOf(",") + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const caminho = "proprietario/" + clienteId + "/" + crypto.randomUUID() + "." + ext;
    const { error } = await sb.storage.from(BUCKET_FOTOS).upload(caminho, bytes, { contentType: tipo, upsert: false });
    if (error) throw new Error("Não foi possível salvar a foto: " + error.message);
    caminhos.push(caminho);
  }
  return caminhos;
}

/** Acrescenta links temporários (1 hora) às fotos de cada pergunta. */
async function comFotos(sb: SupabaseClient, rows: PerguntaProprietario[]): Promise<PerguntaProprietario[]> {
  const caminhos = rows.flatMap((r) => r.fotos ?? []);
  if (caminhos.length === 0) return rows.map((r) => ({ ...r, fotos: r.fotos ?? [], fotosUrls: [] }));
  const { data, error } = await sb.storage.from(BUCKET_FOTOS).createSignedUrls(caminhos, 3600);
  if (error) throw new Error(error.message);
  const mapa = new Map<string, string>();
  for (const d of data ?? []) if (d.path && d.signedUrl) mapa.set(d.path, d.signedUrl);
  return rows.map((r) => ({
    ...r,
    fotos: r.fotos ?? [],
    fotosUrls: (r.fotos ?? []).map((c) => mapa.get(c)).filter((u): u is string => !!u),
  }));
}

// ---------- Administradora ----------

export const getLinkProprietario = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string }) => ({ clienteId: uuid(d?.clienteId) }))
  .handler(async ({ data, context }) => {
    const sb = await admin(context);
    const { data: link, error } = await sb
      .from("cliente_links")
      .select("token, ativo")
      .eq("cliente_id", data.clienteId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (link as { token: string; ativo: boolean } | null) ?? null;
  });

export const setLinkProprietario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; ativo: boolean }) => ({
    clienteId: uuid(d?.clienteId),
    ativo: !!d?.ativo,
  }))
  .handler(async ({ data, context }) => {
    const sb = await admin(context);
    const { data: atual, error } = await sb
      .from("cliente_links")
      .select("token")
      .eq("cliente_id", data.clienteId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!atual) {
      if (!data.ativo) return null;
      const { data: novo, error: e2 } = await sb
        .from("cliente_links")
        .insert({ cliente_id: data.clienteId, token: novoToken(), ativo: true })
        .select("token, ativo")
        .single();
      if (e2) throw new Error(e2.message);
      return novo as { token: string; ativo: boolean };
    }
    const { data: link, error: e3 } = await sb
      .from("cliente_links")
      .update({ ativo: data.ativo })
      .eq("cliente_id", data.clienteId)
      .select("token, ativo")
      .single();
    if (e3) throw new Error(e3.message);
    return link as { token: string; ativo: boolean };
  });

export const listPerguntasCliente = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string }) => ({ clienteId: uuid(d?.clienteId) }))
  .handler(async ({ data, context }) => {
    const sb = await admin(context);
    const { data: rows, error } = await sb
      .from("cliente_perguntas")
      .select(COLUNAS)
      .eq("cliente_id", data.clienteId)
      .neq("status", "descartada")
      .order("created_at");
    if (error) throw new Error(error.message);
    return comFotos(sb, (rows ?? []) as PerguntaProprietario[]);
  });

export const addPerguntaProprietario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; equipmentId: string; pergunta: string }) => ({
    clienteId: uuid(d?.clienteId),
    equipmentId: uuid(d?.equipmentId),
    pergunta: texto(d?.pergunta, 500),
  }))
  .handler(async ({ data, context }) => {
    const sb = await admin(context);
    const { error } = await sb.from("cliente_perguntas").insert({
      cliente_id: data.clienteId,
      equipment_id: data.equipmentId,
      tipo: "pergunta",
      pergunta: data.pergunta,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** OK da administradora: aprovar, incluir o texto na descrição do anúncio ou descartar. */
export const decidirPerguntaProprietario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; acao: "aprovar" | "incluir" | "descartar" }) => {
    if (!["aprovar", "incluir", "descartar"].includes(d?.acao)) throw new Error("Ação inválida.");
    return { id: uuid(d?.id), acao: d.acao };
  })
  .handler(async ({ data, context }) => {
    const sb = await admin(context);
    const { data: row, error } = await sb
      .from("cliente_perguntas")
      .select("id, equipment_id, resposta, tipo, valor_pedido")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Pergunta não encontrada.");
    const p = row as { id: string; equipment_id: string; resposta: string | null; tipo: string; valor_pedido: number | null };
    // Valor pedido pelo proprietário: o OK atualiza o "valor do cliente" do anúncio.
    if (p.tipo === "valor" && data.acao === "aprovar") {
      if (p.valor_pedido == null || !(Number(p.valor_pedido) > 0)) throw new Error("Valor inválido.");
      const { error: ev } = await sb
        .from("equipment_precificacao")
        .upsert(
          { equipment_id: p.equipment_id, valor_cliente: Number(p.valor_pedido), updated_at: new Date().toISOString() },
          { onConflict: "equipment_id" },
        );
      if (ev) throw new Error(ev.message);
    }
    if (data.acao === "incluir") {
      const acrescimo = p.resposta?.trim();
      if (!acrescimo) throw new Error("Não há texto do proprietário para incluir.");
      const { data: eq, error: e1 } = await sb
        .from("equipments")
        .select("descricao")
        .eq("id", p.equipment_id)
        .maybeSingle();
      if (e1) throw new Error(e1.message);
      const atual = ((eq as { descricao: string | null } | null)?.descricao ?? "").trimEnd();
      const { error: e2 } = await sb
        .from("equipments")
        .update({
          descricao: atual ? `${atual}\n\n${acrescimo}` : acrescimo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", p.equipment_id);
      if (e2) throw new Error(e2.message);
      limparCacheCatalogo();
    }
    const { error: e3 } = await sb
      .from("cliente_perguntas")
      .update({ status: data.acao === "descartar" ? "descartada" : "aprovada" })
      .eq("id", data.id);
    if (e3) throw new Error(e3.message);
    return { ok: true };
  });

// ---------- Proprietário (link público) ----------

export const getVisaoProprietario = createServerFn({ method: "GET" })
  .inputValidator((d: { token: string }) => ({ token: token(d?.token) }))
  .handler(async ({ data }) => {
    const sb = await supabaseServidor();
    const clienteId = await clienteDoLink(sb, data.token);
    const { montarPlanilha } = await import("@/lib/cliente-planilha.server");
    const planilha = await montarPlanilha(sb, clienteId);
    if (!planilha) throw new Error("Projeto não encontrado.");
    const { data: perguntas, error } = await sb
      .from("cliente_perguntas")
      .select(COLUNAS)
      .eq("cliente_id", clienteId)
      .neq("status", "descartada")
      .order("created_at");
    if (error) throw new Error(error.message);
    // Margem da administradora nunca sai do servidor neste link.
    const itens = planilha.itens.map((item) => ({
      ...item,
      preco_min: null,
      preco_max: null,
      preco_promocional: null,
      modo_preco: null,
      sob_consulta: false,
      comissaoPct: null,
    }));
    return {
      cliente: { nome: planilha.cliente.nome as string },
      itens,
      perguntas: await comFotos(sb, (perguntas ?? []) as PerguntaProprietario[]),
    };
  });

export const responderProprietario = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; id: string; resposta?: string; fotos?: string[] }) => {
    const fotos = fotosValidas(d?.fotos);
    const resposta = String(d?.resposta ?? "").trim().slice(0, 2000);
    if (!resposta && fotos.length === 0) throw new Error("Escreva a resposta ou anexe uma foto.");
    return { token: token(d?.token), id: uuid(d?.id), resposta, fotos };
  })
  .handler(async ({ data }) => {
    const sb = await supabaseServidor();
    const clienteId = await clienteDoLink(sb, data.token);
    const { data: atual, error } = await sb
      .from("cliente_perguntas")
      .select("status, resposta, fotos")
      .eq("id", data.id)
      .eq("cliente_id", clienteId)
      .eq("tipo", "pergunta")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!atual) throw new Error("Pergunta não encontrada.");
    const a = atual as { status: string; resposta: string | null; fotos: string[] | null };
    if (a.status !== "aberta" && a.status !== "respondida") throw new Error("Esta pergunta já foi revisada.");
    const anteriores = a.fotos ?? [];
    if (anteriores.length + data.fotos.length > MAX_FOTOS_TOTAL)
      throw new Error("Limite de " + MAX_FOTOS_TOTAL + " fotos por pergunta.");
    const novas = await salvarFotos(sb, clienteId, data.fotos);
    const { error: e2 } = await sb
      .from("cliente_perguntas")
      .update({
        resposta: data.resposta || a.resposta || null,
        fotos: [...anteriores, ...novas],
        respondido_em: new Date().toISOString(),
        status: "respondida",
      })
      .eq("id", data.id)
      .eq("cliente_id", clienteId);
    if (e2) throw new Error(e2.message);
    return { ok: true };
  });

export const sugerirProprietario = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; equipmentId: string; texto?: string; fotos?: string[] }) => {
    const fotos = fotosValidas(d?.fotos);
    const t = String(d?.texto ?? "").trim().slice(0, 2000);
    if (!t && fotos.length === 0) throw new Error("Escreva o texto ou anexe uma foto.");
    return { token: token(d?.token), equipmentId: uuid(d?.equipmentId), texto: t, fotos };
  })
  .handler(async ({ data }) => {
    const sb = await supabaseServidor();
    const clienteId = await clienteDoLink(sb, data.token);
    const { data: vinculo, error } = await sb
      .from("cliente_equipamentos")
      .select("equipment_id")
      .eq("cliente_id", clienteId)
      .eq("equipment_id", data.equipmentId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!vinculo) throw new Error("Equipamento não encontrado neste projeto.");
    const caminhos = await salvarFotos(sb, clienteId, data.fotos);
    const { error: e2 } = await sb.from("cliente_perguntas").insert({
      cliente_id: clienteId,
      equipment_id: data.equipmentId,
      tipo: "sugestao",
      resposta: data.texto || null,
      fotos: caminhos,
      respondido_em: new Date().toISOString(),
      status: "respondida",
    });
    if (e2) throw new Error(e2.message);
    return { ok: true };
  });

/** Proprietário pede outro valor para um equipamento. Fica aguardando o OK da administradora. */
export const pedirValorProprietario = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; equipmentId: string; valor: number }) => {
    const valor = Math.round(Number(d?.valor) * 100) / 100;
    if (!Number.isFinite(valor) || valor <= 0 || valor > 1_000_000_000) throw new Error("Informe um valor válido.");
    return { token: token(d?.token), equipmentId: uuid(d?.equipmentId), valor };
  })
  .handler(async ({ data }) => {
    const sb = await supabaseServidor();
    const clienteId = await clienteDoLink(sb, data.token);
    const { data: vinculo, error } = await sb
      .from("cliente_equipamentos")
      .select("equipment_id")
      .eq("cliente_id", clienteId)
      .eq("equipment_id", data.equipmentId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!vinculo) throw new Error("Equipamento não encontrado neste projeto.");
    // Só um pedido de valor em aberto por equipamento: o novo substitui o anterior.
    await sb
      .from("cliente_perguntas")
      .update({ status: "descartada" })
      .eq("cliente_id", clienteId)
      .eq("equipment_id", data.equipmentId)
      .eq("tipo", "valor")
      .eq("status", "respondida");
    const rotulo = data.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const { error: e2 } = await sb.from("cliente_perguntas").insert({
      cliente_id: clienteId,
      equipment_id: data.equipmentId,
      tipo: "valor",
      valor_pedido: data.valor,
      resposta: `Valor pedido: ${rotulo}`,
      fotos: [],
      respondido_em: new Date().toISOString(),
      status: "respondida",
    });
    if (e2) throw new Error(e2.message);
    return { ok: true };
  });
