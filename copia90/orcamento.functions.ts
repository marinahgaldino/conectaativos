import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { fotoPublica } from "@/lib/foto-publica";

/**
 * Lista de um comprador (ex.: "lista de máquinas para orçamento"): cada linha vira uma procura na
 * ficha da Base, cruzada com os anúncios publicados e com os itens dos inventários. A administradora
 * marca o que entra no orçamento, ajusta o valor só para o envio e gera o PDF.
 * Só a administradora: os inventários e os valores não aparecem para as vendedoras.
 */

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };
type Sb = import("@supabase/supabase-js").SupabaseClient;

async function soAdmin(context: Ctx): Promise<Sb> {
  if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Sb;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(v: unknown): string {
  const s = String(v ?? "");
  if (!UUID.test(s)) throw new Error("Identificador inválido.");
  return s;
}

export type TipoItem = "anuncio" | "inventario";
export interface ItemOrcamento {
  tipo: TipoItem;
  id: string;
  /** Valor só para o envio (não muda o anúncio nem o inventário). null = usa o valor de origem. */
  preco: number | null;
}

// ---------- cruzamento ----------

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Famílias de equipamento: só compara dentro da mesma família. */
const FAMILIAS: { nome: string; re: RegExp }[] = [
  { nome: "vaso", re: /\b(reator(es)?|misturador(es)?|tanque(s)?|tacho(s)?|agitador|homogeneizador|batedeira|blender|ribbon|concentrador)\b/ },
  { nome: "envase", re: /\b(envasadora|enchedora|dosadora|envase)\b/ },
  { nome: "tampa", re: /\b(tampadora|rosqueadora|capsuladora|recravadora|tampador)\b/ },
  { nome: "rotulo", re: /\b(rotuladora|sleeve)\b/ },
  { nome: "data", re: /\b(datadora|inkjet|codificadora?)\b/ },
  { nome: "esteira", re: /\b(esteira|transportadora?)\b/ },
  { nome: "mesa", re: /\bmesa\b/ },
  { nome: "bomba", re: /\bbombas?\b/ },
  { nome: "compressor", re: /\bcompressor\b/ },
  { nome: "agua", re: /\b(osmose|osmoze|purificada|deionizador|desmineralizador)\b/ },
];

function familia(texto: string): { nome: string; palavra: string } | null {
  const t = semAcento(texto);
  let melhor: { nome: string; palavra: string; pos: number } | null = null;
  for (const f of FAMILIAS) {
    const m = f.re.exec(t);
    if (m && (!melhor || m.index < melhor.pos)) melhor = { nome: f.nome, palavra: m[1] ?? m[0], pos: m.index };
  }
  return melhor ? { nome: melhor.nome, palavra: melhor.palavra.replace(/(es|s)$/, "") } : null;
}

/** Litros citados no texto ("5.000 litros", "2500L", "1.000 L"). */
function litros(texto: string): number | null {
  return todosLitros(texto)[0] ?? null;
}
function todosLitros(texto: string): number[] {
  const out: number[] = [];
  // "316L"/"304L" é o tipo do inox, não capacidade.
  for (const m of semAcento(texto).matchAll(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?(\s*)(l\b|lt\b|ltr|litros?)/g)) {
    const n = Number(m[1]!.replace(/\./g, ""));
    if ((n === 304 || n === 316) && !m[2] && m[3] === "l") continue;
    if (n > 0) out.push(n);
  }
  return out;
}

function pontos(procura: string, texto: string): number | null {
  const fp = familia(procura);
  if (!fp) return null;
  // O equipamento pode ser de mais de uma família (ex.: "enchedora e tampadora").
  const m = FAMILIAS.find((f) => f.nome === fp.nome)!.re.exec(semAcento(texto));
  if (!m) return null;
  let p = (m[1] ?? m[0]).replace(/(es|s)$/, "") === fp.palavra ? 3 : 1;
  const lp = litros(procura);
  const lcs = todosLitros(texto);
  if (lp && lcs.length) {
    const dist = Math.min(...lcs.map((lc) => Math.abs(Math.log(lc / lp))));
    p += Math.max(-3, 3 - dist * 3);
  }
  if (/316/.test(procura) && /316/.test(texto)) p += 1;
  return p;
}

/** Quantidade no fim da linha ("2 unidades", "1 un"), e a linha sem ela. */
function lerLinha(linha: string): { descricao: string; quantidade: number } | null {
  let s = linha.replace(/\s+/g, " ").trim();
  s = s.replace(/^\d{1,2}[\s.)-]+(?=[A-Za-zÀ-ú])/, ""); // numeração do item ("7 Envasadora…")
  if (s.length < 4) return null;
  let quantidade = 1;
  const q = s.match(/\s(\d{1,3})\s*(unidades?|und?\.?|pe[cç]as?|p[cç]s?)\.?$/i);
  if (q) {
    quantidade = Number(q[1]);
    s = s.slice(0, q.index).trim();
  }
  // Títulos de seção (MANIPULAÇÃO, TANQUES…) e frases do pedido não viram item.
  if (s === s.toUpperCase() && !/\d/.test(s)) return null;
  if (!familia(s) && !/\d/.test(s)) return null;
  return { descricao: s.slice(0, 500), quantidade };
}

// ---------- dados de origem ----------

type Eq = Record<string, unknown> & { id: string; titulo: string | null };
type It = { id: string; titulo: string | null; capacidade: string | null; material: string | null; fabricante: string | null; modelo: string | null; medidas: string | null; valor_venda: number | null; fotos: string[] | null; quantidade: number | null };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

function precoAnuncio(e: Eq): number | null {
  return num(e.preco_promocional) ?? num(e.preco_min);
}

function textoAnuncio(e: Eq): string {
  return [e.titulo, e.capacidade, e.material, e.fabricante, e.modelo].filter(Boolean).join(" ");
}
function textoItem(i: It): string {
  return [i.titulo, i.capacidade, i.material, i.fabricante, i.modelo].filter(Boolean).join(" ");
}

async function carregarOrigens(sb: Sb) {
  const [eqs, its] = await Promise.all([
    sb.from("equipments").select("*").eq("publicado", true).neq("status", "vendido").limit(1000),
    sb
      .from("inventario_itens")
      .select("id, titulo, capacidade, material, fabricante, modelo, medidas, valor_venda, fotos, quantidade")
      .not("titulo", "is", null)
      .limit(2000),
  ]);
  if (eqs.error) throw new Error(eqs.error.message);
  if (its.error) throw new Error(its.error.message);
  return { anuncios: (eqs.data ?? []) as Eq[], itens: ((its.data ?? []) as It[]).filter((i) => (i.titulo ?? "").trim()) };
}

function detalhe(partes: (string | null | undefined)[]): string {
  return partes
    .map((x) => (typeof x === "string" ? x : "").trim())
    .filter((x) => x && !/^(n[aã]o informad[oa]|-|—|n\/?a)$/i.test(x))
    .join(" · ");
}

// ---------- funções ----------

export interface Candidato {
  tipo: TipoItem;
  id: string;
  titulo: string;
  detalhe: string;
  /** Valor de origem (anúncio ou valor de venda do inventário). */
  preco: number | null;
  marcado: boolean;
  /** Valor só para o envio, se ajustado. */
  precoEnvio: number | null;
}
export interface ProcuraLista {
  id: string;
  descricao: string;
  quantidade: number;
  lista: string;
  status: string;
  candidatos: Candidato[];
}

/** Itens das listas do contato, cada um com o que serve (anúncios e inventários). */
export const listasDoContato = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }): Promise<ProcuraLista[]> => {
    const sb = await soAdmin(context);
    const { data: prs, error } = await sb
      .from("contato_procuras")
      .select("id, descricao, quantidade, lista, status, descartados, orcamento, created_at")
      .eq("contato_id", data.id)
      .not("lista", "is", null)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    const procuras = (prs ?? []) as { id: string; descricao: string; quantidade: number | null; lista: string; status: string; descartados: string[] | null; orcamento: ItemOrcamento[] | null }[];
    if (!procuras.length) return [];
    const { anuncios, itens } = await carregarOrigens(sb);
    return procuras.map((p) => {
      const marcados = new Map((p.orcamento ?? []).map((o) => [`${o.tipo}:${o.id}`, o]));
      const fora = new Set(p.descartados ?? []);
      const lista: (Candidato & { pts: number })[] = [];
      for (const e of anuncios) {
        const k = `anuncio:${e.id}`;
        const pts = pontos(p.descricao, textoAnuncio(e));
        if ((pts == null || fora.has(e.id)) && !marcados.has(k)) continue;
        lista.push({
          tipo: "anuncio",
          id: e.id,
          titulo: e.titulo ?? "Anúncio",
          detalhe: detalhe([e.capacidade as string, e.material as string, e.status === "reservado" ? "reservado" : null]),
          preco: precoAnuncio(e),
          marcado: marcados.has(k),
          precoEnvio: marcados.get(k)?.preco ?? null,
          pts: (pts ?? 0) + (marcados.has(k) ? 100 : 0),
        });
      }
      for (const i of itens) {
        const k = `inventario:${i.id}`;
        const pts = pontos(p.descricao, textoItem(i));
        if ((pts == null || fora.has(i.id)) && !marcados.has(k)) continue;
        lista.push({
          tipo: "inventario",
          id: i.id,
          titulo: i.titulo ?? "Item",
          detalhe: detalhe([i.capacidade, i.material, i.quantidade && i.quantidade > 1 ? `${i.quantidade} unidades` : null]),
          preco: num(i.valor_venda),
          marcado: marcados.has(k),
          precoEnvio: marcados.get(k)?.preco ?? null,
          pts: (pts ?? 0) + (marcados.has(k) ? 100 : 0),
        });
      }
      lista.sort((a, b) => b.pts - a.pts);
      const candidatos = lista.slice(0, Math.max(4, lista.filter((x) => x.marcado).length)).map(({ pts: _p, ...c }) => c);
      return { id: p.id, descricao: p.descricao, quantidade: p.quantidade ?? 1, lista: p.lista, status: p.status, candidatos };
    });
  });

/** Cola a lista do comprador: cada linha com equipamento vira um item (com a quantidade). */
export const colarLista = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; nome: string; texto: string }) => ({
    id: uuid(d?.id),
    nome: String(d?.nome ?? "").trim().slice(0, 120),
    texto: String(d?.texto ?? "").slice(0, 30000),
  }))
  .handler(async ({ data, context }) => {
    const sb = await soAdmin(context);
    if (!data.nome) throw new Error("Dê um nome para a lista.");
    const linhas = data.texto.split(/\r?\n/).map(lerLinha).filter(Boolean) as { descricao: string; quantidade: number }[];
    if (!linhas.length) throw new Error("Não encontrei itens na lista. Cole um equipamento por linha.");
    const { error } = await sb
      .from("contato_procuras")
      // Um milissegundo de diferença entre as linhas: a lista fica na ordem em que veio.
      .insert(linhas.map((l, i) => ({ contato_id: data.id, descricao: l.descricao, quantidade: l.quantidade, lista: data.nome, autor: "Marina", created_at: new Date(Date.now() + i).toISOString() })));
    if (error) throw new Error(error.message);
    await sb.from("contato_eventos").insert({ contato_id: data.id, tipo: "procura", texto: `Recebeu a lista "${data.nome}" (${linhas.length} itens)`, autor: "Marina" });
    return { itens: linhas.length };
  });

/** Marca ou desmarca um equipamento no orçamento, ou ajusta o valor só para o envio. */
export const marcarOrcamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { procuraId: string; tipo: TipoItem; itemId: string; marcado: boolean; preco?: number | null }) => {
    if (d?.tipo !== "anuncio" && d?.tipo !== "inventario") throw new Error("Tipo inválido.");
    const preco = d?.preco == null || d.preco === ("" as unknown) ? null : Number(d.preco);
    if (preco != null && (!Number.isFinite(preco) || preco < 0)) throw new Error("Valor inválido.");
    return { procuraId: uuid(d?.procuraId), tipo: d.tipo, itemId: uuid(d?.itemId), marcado: Boolean(d?.marcado), preco };
  })
  .handler(async ({ data, context }) => {
    const sb = await soAdmin(context);
    const { data: p, error } = await sb.from("contato_procuras").select("orcamento").eq("id", data.procuraId).single();
    if (error) throw new Error(error.message);
    const atual = ((p as { orcamento: ItemOrcamento[] | null }).orcamento ?? []).filter((o) => !(o.tipo === data.tipo && o.id === data.itemId));
    const novo = data.marcado ? [...atual, { tipo: data.tipo, id: data.itemId, preco: data.preco }] : atual;
    const { error: e2 } = await sb.from("contato_procuras").update({ orcamento: novo, atualizado_em: new Date().toISOString() }).eq("id", data.procuraId);
    if (e2) throw new Error(e2.message);
    return { ok: true };
  });

export interface LinhaPdf {
  pedido: string;
  quantidade: number;
  titulo: string;
  especificacoes: string;
  preco: number | null;
  foto: string | null;
  primeiraMao: boolean;
}
export interface OrcamentoPdf {
  numero: string;
  data: string;
  para: string;
  empresa: string | null;
  linhas: LinhaPdf[];
}

/** Dados do PDF: só o que foi marcado, com foto, especificações e o valor para envio. */
export const dadosOrcamento = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }): Promise<OrcamentoPdf> => {
    const sb = await soAdmin(context);
    const [c, prs] = await Promise.all([
      sb.from("contatos").select("nome, empresa").eq("id", data.id).single(),
      sb.from("contato_procuras").select("descricao, quantidade, orcamento, lista, created_at").eq("contato_id", data.id).not("lista", "is", null).order("created_at", { ascending: true }),
    ]);
    if (c.error) throw new Error(c.error.message);
    if (prs.error) throw new Error(prs.error.message);
    const procuras = (prs.data ?? []) as { descricao: string; quantidade: number | null; orcamento: ItemOrcamento[] | null; lista: string | null }[];
    const idsEq = procuras.flatMap((p) => (p.orcamento ?? []).filter((o) => o.tipo === "anuncio").map((o) => o.id));
    const idsIt = procuras.flatMap((p) => (p.orcamento ?? []).filter((o) => o.tipo === "inventario").map((o) => o.id));
    const [eqs, its] = await Promise.all([
      idsEq.length ? sb.from("equipments").select("*").in("id", idsEq) : Promise.resolve({ data: [], error: null }),
      idsIt.length
        ? sb.from("inventario_itens").select("id, titulo, capacidade, material, fabricante, modelo, medidas, valor_venda, fotos, quantidade").in("id", idsIt)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (eqs.error) throw new Error(eqs.error.message);
    if (its.error) throw new Error(its.error.message);
    const eqDe = new Map(((eqs.data ?? []) as Eq[]).map((e) => [e.id, e]));
    const itDe = new Map(((its.data ?? []) as It[]).map((i) => [i.id, i]));

    // Fotos do inventário: link temporário (R2 para os novos, Supabase para os antigos).
    const chaves = [...itDe.values()].map((i) => i.fotos?.[0]).filter(Boolean) as string[];
    const link = new Map<string, string>();
    if (chaves.length) {
      const r2 = chaves.filter((k) => k.startsWith("r2/"));
      const antigos = chaves.filter((k) => !k.startsWith("r2/"));
      if (r2.length) {
        const { r2LinkAssinado } = await import("@/lib/r2.server");
        for (const k of r2) link.set(k, await r2LinkAssinado("GET", "inventario/" + k, 60 * 60 * 6));
      }
      if (antigos.length) {
        const { data: u } = await sb.storage.from("inventario").createSignedUrls(antigos, 60 * 60 * 6);
        for (const x of u ?? []) if (x.path && x.signedUrl) link.set(x.path, x.signedUrl);
      }
    }

    const linhas: LinhaPdf[] = [];
    for (const p of procuras)
      for (const o of p.orcamento ?? []) {
        if (o.tipo === "anuncio") {
          const e = eqDe.get(o.id);
          if (!e) continue;
          const fotos = Array.isArray(e.fotos) ? (e.fotos as unknown[]).filter((x) => typeof x === "string") as string[] : [];
          linhas.push({
            pedido: p.descricao,
            quantidade: p.quantidade ?? 1,
            titulo: e.titulo ?? "Equipamento",
            especificacoes: detalhe([e.fabricante as string, e.modelo as string, e.capacidade as string, e.material as string, e.medidas as string]),
            preco: o.preco ?? precoAnuncio(e),
            foto: ((f) => (f ? (/^https?:/.test(f) ? f : fotoPublica(f)) : null))((typeof e.imagem === "string" && e.imagem) || fotos[0] || null),
            primeiraMao: false,
          });
        } else {
          const i = itDe.get(o.id);
          if (!i) continue;
          linhas.push({
            pedido: p.descricao,
            quantidade: p.quantidade ?? 1,
            titulo: i.titulo ?? "Equipamento",
            especificacoes: detalhe([i.fabricante, i.modelo, i.capacidade, i.material, i.medidas ? `Medidas: ${i.medidas}` : null]),
            preco: o.preco ?? num(i.valor_venda),
            foto: i.fotos?.[0] ? link.get(i.fotos[0]) ?? null : null,
            primeiraMao: true,
          });
        }
      }
    const hoje = new Date();
    const contato = c.data as { nome: string | null; empresa: string | null };
    return {
      numero: `${hoje.getFullYear()}${String(hoje.getMonth() + 1).padStart(2, "0")}${String(hoje.getDate()).padStart(2, "0")}-${data.id.slice(0, 4).toUpperCase()}`,
      data: hoje.toISOString(),
      para: contato.nome ?? contato.empresa ?? "",
      empresa: (contato.nome ? contato.empresa : null) || procuras.find((p) => p.lista)?.lista || null,
      linhas,
    };
  });
