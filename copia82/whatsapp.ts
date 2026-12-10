/**
 * WhatsApp da empresa no site: leitura das conversas (Supabase) e envio (função whatsapp-enviar).
 * Ajuste o import do cliente Supabase para o caminho que o site já usa.
 */
import { supabase } from "@/integrations/supabase/client";
import { registrarEnvioWhats } from "@/lib/base.functions";

export interface WhatsMensagem {
  id: string;
  telefone: string;
  direcao: "entrada" | "saida";
  texto: string;
  em: string;
  status?: "enviando" | "enviada" | "entregue" | "lida" | "falhou" | undefined;
  nomePerfil?: string | undefined;
  /** text, image, video, audio, document… (mídia aparece na conversa). */
  tipo?: string | undefined;
}
export interface WhatsConversa { telefone: string; nomePerfil?: string | undefined; ultima: WhatsMensagem; naoLidas: number }

const txt = (v: unknown) => (typeof v === "string" ? v : "");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const msg = (r: any): WhatsMensagem => ({
  id: txt(r.id), telefone: txt(r.telefone), direcao: r.direcao === "saida" ? "saida" : "entrada",
  texto: txt(r.texto), em: txt(r.em), status: (txt(r.status) || undefined) as WhatsMensagem["status"], nomePerfil: txt(r.nome_perfil) || undefined, tipo: txt(r.tipo) || undefined,
});

/** Só dígitos, com 55 na frente quando for número brasileiro sem DDI. */
export function telefoneWhats(t: string): string {
  const d = t.replace(/\D/g, "");
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}
/** "5519974033160" → "(19) 97403-3160". */
export function telefoneLegivel(d: string): string {
  const n = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : n;
}
/** Regra da Meta: texto livre (grátis) só até 24 h depois da última mensagem RECEBIDA do cliente. */
export function janelaAberta(msgs: WhatsMensagem[], agora: Date = new Date()): boolean {
  const ult = msgs.filter((m) => m.direcao === "entrada").map((m) => m.em).sort().pop();
  return !!ult && agora.getTime() - new Date(ult).getTime() < 24 * 3600 * 1000;
}
let assinaturaAtual = "";
/** Nome de quem está escrevendo (ex.: "Gabrieli"); sai em negrito no início de cada mensagem enviada pelo painel. */
export function definirAssinatura(nome: string) {
  assinaturaAtual = nome.trim();
}
export function linhaAssinatura(nome: string = assinaturaAtual): string {
  return nome ? `*${nome} | Conecta Ativos:*` : "";
}
/** Texto do modelo aprovado pela Meta para iniciar conversa pelo app (igual ao da função whatsapp-enviar). */
export function textoModelo(texto: string, nome: string = assinaturaAtual || "equipe"): string {
  const meio = texto.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return `Oii, aqui é a ${nome}, da Conecta Ativos.\n\n${meio}\n\nPode me responder por aqui?`;
}
/** Coloca o nome de quem está escrevendo na primeira linha (sem repetir se já estiver lá). */
export function comAssinatura(texto: string): string {
  const linha = linhaAssinatura();
  if (!linha || texto.trimStart().startsWith(linha)) return texto;
  return `${linha}\n${texto}`;
}
/** Envio grátis pelo WhatsApp do próprio aparelho (celular/tablet/computador), com o texto pronto. */
export function abrirNoAparelho(telefone: string, texto: string) {
  const final = comAssinatura(texto);
  window.open(`https://wa.me/${telefoneWhats(telefone)}?text=${encodeURIComponent(final)}`, "_blank", "noopener");
  // Registro de quem enviou, para quem e quando (aparece no histórico da ficha na Base).
  void registrarEnvioWhats({ data: { telefone, texto: final } }).catch(() => undefined);
}

async function erroDaFuncao(e: unknown): Promise<{ erro: string; codigo?: string | undefined }> {
  const ctx = (e as { context?: Response } | null)?.context;
  const corpo = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
  return { erro: (corpo as { erro?: string } | null)?.erro ?? "Não foi possível enviar agora.", codigo: (corpo as { codigo?: string } | null)?.codigo };
}

export const whatsappApi = {
  async status(): Promise<{ conectado: boolean; numero?: string | undefined }> {
    const { data, error } = await supabase.functions.invoke("whatsapp-status", { body: {} });
    if (error || !data) return { conectado: false };
    return { conectado: !!data.conectado, numero: txt(data.numero) || undefined };
  },
  async conversas(): Promise<WhatsConversa[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).from("whatsapp_conversas").select("*").order("em", { ascending: false }).limit(300);
    if (error) { console.error("[whatsapp] conversas:", error.message); return []; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((r: any) => ({ telefone: txt(r.telefone), nomePerfil: txt(r.nome_perfil) || undefined, ultima: msg(r), naoLidas: Number(r.nao_lidas) || 0 }));
  },
  async mensagens(telefone: string): Promise<WhatsMensagem[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).from("whatsapp_mensagens").select("id,telefone,direcao,texto,em,status,nome_perfil,tipo")
      .eq("telefone", telefone).order("em", { ascending: false }).limit(200);
    if (error) { console.error("[whatsapp] mensagens:", error.message); return []; }
    return (data ?? []).map(msg).reverse();
  },
  /** Envia pela API. Se a janela de 24 h estiver fechada, lança erro com codigo "janela_fechada". */
  async enviar(telefone: string, texto: string): Promise<WhatsMensagem> {
    const { data, error } = await supabase.functions.invoke("whatsapp-enviar", { body: { telefone, texto: comAssinatura(texto) } });
    if (error) { const e = await erroDaFuncao(error); throw Object.assign(new Error(e.erro), { codigo: e.codigo }); }
    // Fica na linha do tempo da ficha (Base geral), como o envio pelo aparelho.
    void registrarEnvioWhats({ data: { telefone, texto: comAssinatura(texto) } }).catch(() => undefined);
    return msg((data as { mensagem: unknown }).mensagem);
  },
  /** Envia uma imagem (já guardada no R2) com legenda opcional. */
  async enviarImagem(telefone: string, imagem: { chave: string; link: string; mime: string }, legenda: string): Promise<WhatsMensagem> {
    const texto = legenda.trim() ? comAssinatura(legenda) : "";
    const { data, error } = await supabase.functions.invoke("whatsapp-enviar", { body: { telefone, texto, imagem } });
    if (error) { const e = await erroDaFuncao(error); throw Object.assign(new Error(e.erro), { codigo: e.codigo }); }
    void registrarEnvioWhats({ data: { telefone, texto: texto || "[imagem]" } }).catch(() => undefined);
    return msg((data as { mensagem: unknown }).mensagem);
  },
  /** Situação do modelo de início de conversa na Meta (APPROVED, PENDING, REJECTED…). */
  async statusModelo(): Promise<{ existe: boolean; status: string | null; motivo: string | null }> {
    const { data, error } = await supabase.functions.invoke("whatsapp-enviar", { body: { acao: "status_modelo" } });
    if (error || !data) return { existe: false, status: null, motivo: null };
    return { existe: !!data.existe, status: txt(data.status) || null, motivo: txt(data.motivo) || null };
  },
  /** Manda o modelo para a Meta aprovar (uma vez). */
  async criarModelo(): Promise<unknown> {
    const { data, error } = await supabase.functions.invoke("whatsapp-enviar", { body: { acao: "criar_modelo" } });
    if (error) throw new Error((await erroDaFuncao(error)).erro);
    return data;
  },
  /** Inicia a conversa pelo app com o modelo aprovado (pago pela Meta; vale fora da janela de 24 h). */
  async enviarModelo(telefone: string, texto: string): Promise<WhatsMensagem> {
    const { data, error } = await supabase.functions.invoke("whatsapp-enviar", { body: { telefone, modelo: { vendedora: assinaturaAtual || "equipe", texto } } });
    if (error) throw new Error((await erroDaFuncao(error)).erro);
    void registrarEnvioWhats({ data: { telefone, texto: textoModelo(texto) } }).catch(() => undefined);
    return msg((data as { mensagem: unknown }).mensagem);
  },
  /** Liga a conta do WhatsApp (WABA) ao app: sem isso os webhooks reais não chegam. */
  async assinar(waba: string): Promise<unknown> {
    const { data, error } = await supabase.functions.invoke("whatsapp-status", { body: { assinar: true, waba } });
    if (error) throw new Error((await erroDaFuncao(error)).erro);
    return data;
  },
  /** Pede contatos + histórico (coexistência; só nas 24 h após conectar o número). */
  async sincronizar(): Promise<unknown> {
    const { data, error } = await supabase.functions.invoke("whatsapp-status", { body: { sincronizar: true } });
    if (error) throw new Error((await erroDaFuncao(error)).erro);
    return data;
  },
  async marcarLida(telefone: string) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any).from("whatsapp_lidas").upsert({ telefone, lida_em: new Date().toISOString() });
  },
};
