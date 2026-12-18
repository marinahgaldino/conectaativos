import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/**
 * Inventário de fábrica: quem coleta (administradora e vendedoras) fotografa e fala;
 * a IA preenche a ficha; na mesa, precifica e exporta. Tudo pelo servidor (tabelas só do servidor).
 */

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };
const BUCKET = "inventario";
/** Arquivos novos do inventário ficam no R2 (sem custo de tráfego) com caminho "r2/...". */
const NO_R2 = (p: string) => p.startsWith("r2/");

/** Links para abrir fotos/áudios: R2 para os novos, Supabase para os antigos. */
async function linksArquivos(sb: SupabaseLike, paths: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const doR2 = paths.filter(NO_R2);
  const antigos = paths.filter((p) => !NO_R2(p));
  if (doR2.length) {
    const { r2LinkAssinado } = await import("@/lib/r2.server");
    for (const p of doR2) mapa.set(p, await r2LinkAssinado("GET", "inventario/" + p, 60 * 60));
  }
  if (antigos.length) {
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(antigos, 60 * 60);
    for (const u of data ?? []) if (u.path && u.signedUrl) mapa.set(u.path, u.signedUrl);
  }
  return mapa;
}
type SupabaseLike = { storage: { from: (b: string) => { createSignedUrls: (p: string[], t: number) => Promise<{ data: Array<{ path: string | null; signedUrl: string }> | null }> } } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOMES: Record<string, string> = { marina: "Marina", gabi: "Gabrieli", fabia: "Fabia" };
const SITE = "https://conectaativos.ind.br";

type Sb = import("@supabase/supabase-js").SupabaseClient;
export type Papel = "admin" | "vendedora" | "equipe";
interface Acesso {
  sb: Sb;
  admin: boolean;
  /** Equipe de inventário: só coleta nos inventários em que foi colocada, sem ver preços. */
  equipe: boolean;
  papel: Papel;
  quem: string;
  userId: string;
}

async function acesso(context: Ctx): Promise<Acesso> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as unknown as Sb;
  const base = { sb, userId: context.userId };
  if (await isAdminUser(context.supabase, context.userId)) return { ...base, admin: true, equipe: false, papel: "admin", quem: "Marina" };
  const { data } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (slug && NOMES[slug]) return { ...base, admin: false, equipe: false, papel: "vendedora", quem: NOMES[slug] };
  const { data: m } = await sb.from("inventario_equipe").select("nome, ativo").eq("user_id", context.userId).maybeSingle();
  const membro = m as { nome: string; ativo: boolean } | null;
  if (membro?.ativo) return { ...base, admin: false, equipe: true, papel: "equipe", quem: membro.nome };
  throw new Error("Acesso negado");
}

/**
 * Quem vê cada inventário: a administradora vê todos; a equipe só os inventários em que foi
 * colocada; a vendedora só os que ela criou ou em que foi colocada.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function soDoUsuario<Q extends { contains: (...x: any[]) => Q; or: (f: string) => Q }>(consulta: Q, a: Acesso): Q {
  if (a.admin) return consulta;
  if (a.equipe) return consulta.contains("equipe", [a.userId]);
  return consulta.or(`criado_por.eq."${a.quem.replace(/"/g, "")}",equipe.cs.{${a.userId}}`);
}

async function exigirInventario(a: Acesso, inventarioId: string) {
  if (a.admin) return;
  const { data } = await soDoUsuario(a.sb.from("inventarios").select("id").eq("id", inventarioId), a).maybeSingle();
  if (!data) throw new Error(a.equipe ? "Você não está na equipe deste inventário." : "Este inventário não é seu.");
}
async function exigirItem(a: Acesso, itemId: string) {
  if (a.admin) return;
  const { data } = await a.sb.from("inventario_itens").select("inventario_id").eq("id", itemId).maybeSingle();
  const inv = (data as { inventario_id?: string } | null)?.inventario_id;
  if (!inv) throw new Error("Item não encontrado.");
  await exigirInventario(a, inv);
}
function soMesa(a: Acesso) {
  if (a.equipe) throw new Error("Só a administradora e as vendedoras fazem isso.");
}
function soAdmin(a: Acesso) {
  if (!a.admin) throw new Error("Só a administradora faz isso.");
}
const PRECOS = ["valor_compra", "valor_venda", "fonte_preco", "valor_cliente", "obs_cliente", "dados_cliente"];
/** `ver`: a pessoa da equipe foi liberada para precificar este inventário (coluna `precificam`). */
const semPrecos = <T extends Record<string, unknown>>(r: T, a: Acesso, ver = false): T =>
  a.equipe && !ver ? (Object.fromEntries(Object.entries(r).filter(([k]) => !PRECOS.includes(k))) as T) : r;

/** Administradora e vendedoras sempre veem valores; a equipe só nos inventários em que foi liberada. */
async function veValores(a: Acesso, inventarioId: string | null | undefined): Promise<boolean> {
  if (!a.equipe) return true;
  if (!inventarioId) return false;
  const { data } = await a.sb.from("inventarios").select("precificam").eq("id", inventarioId).maybeSingle();
  const lista = (data as { precificam?: string[] | null } | null)?.precificam ?? [];
  return lista.includes(a.userId);
}

const txt = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const uuid = (v: unknown) => {
  const s = String(v ?? "");
  if (!UUID.test(s)) throw new Error("Identificador inválido.");
  return s;
};
export const codigoItem = (n: number) => `CA-${String(n).padStart(3, "0")}`;

export interface InventarioResumo {
  id: string;
  nome: string;
  empresa: string | null;
  cidade: string | null;
  estado: string | null;
  data_visita: string | null;
  status: string;
  itens: number;
  conferir: number;
  semPreco: number;
}

export const listInventarios = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ inventarios: InventarioResumo[]; iaConfigurada: boolean; admin: boolean; papel: Papel }> => {
    const a = await acesso(context);
    let consulta = a.sb.from("inventarios").select("id, nome, empresa, cidade, estado, data_visita, status").order("created_at", { ascending: false });
    consulta = soDoUsuario(consulta, a);
    const [{ data: invs, error }, { data: itens }, { data: chave }] = await Promise.all([
      consulta,
      a.sb.from("inventario_itens").select("inventario_id, status, valor_venda"),
      a.sb.from("config_segredos").select("chave").eq("chave", "anthropic_api_key").maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    const its = (itens ?? []) as { inventario_id: string; status: string; valor_venda: number | null }[];
    return {
      admin: a.admin,
      papel: a.papel,
      iaConfigurada: !!chave,
      inventarios: ((invs ?? []) as Omit<InventarioResumo, "itens" | "conferir" | "semPreco">[]).map((i) => {
        const meus = its.filter((x) => x.inventario_id === i.id);
        return {
          ...i,
          itens: meus.length,
          conferir: meus.filter((x) => x.status === "conferir").length,
          semPreco: meus.filter((x) => x.valor_venda == null).length,
        };
      }),
    };
  });

export const criarInventario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { nome: string; empresa?: string; endereco?: string; cidade?: string; estado?: string; data_visita?: string; areas?: string }) => d)
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soMesa(a);
    const nome = txt(data.nome, 120);
    if (!nome) throw new Error("Dê um nome ao inventário.");
    const dataVisita = /^\d{4}-\d{2}-\d{2}$/.test(String(data.data_visita ?? "")) ? data.data_visita : null;
    const { data: inv, error } = await a.sb
      .from("inventarios")
      .insert({
        nome,
        empresa: txt(data.empresa, 160),
        endereco: txt(data.endereco, 300),
        cidade: txt(data.cidade, 80),
        estado: txt(data.estado, 2)?.toUpperCase() ?? null,
        data_visita: dataVisita,
        criado_por: a.quem,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    const areas = String(data.areas ?? "")
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);
    if (areas.length) await a.sb.from("inventario_areas").insert(areas.map((n) => ({ inventario_id: inv.id, nome: n.slice(0, 60) })));
    return { id: inv.id as string };
  });

export const addArea = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { inventario_id: string; nome: string }) => ({ inventario_id: uuid(d?.inventario_id), nome: txt(d?.nome, 60) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirInventario(a, data.inventario_id);
    if (!data.nome) throw new Error("Nome da área vazio.");
    const { data: area, error } = await a.sb.from("inventario_areas").insert({ inventario_id: data.inventario_id, nome: data.nome }).select("id, nome").single();
    if (error) throw new Error(error.message);
    return area as { id: string; nome: string };
  });

export interface ItemLista {
  id: string;
  numero: number;
  codigo: string;
  status: string;
  titulo: string | null;
  tipo: string | null;
  area_id: string | null;
  quantidade: number;
  estado: string | null;
  capa: string | null;
  valor_compra: number | null;
  valor_venda: number | null;
  ia_erro: string | null;
  fabricante?: string | null;
  capacidade?: string | null;
  material?: string | null;
  /** Respostas do dono pelo link do cliente (só administradora/vendedoras veem). */
  valor_cliente?: number | null;
  obs_cliente?: string | null;
  dados_cliente?: string | null;
  /** Tem descrição falada (a IA pode ler mesmo sem foto). */
  tem_fala?: boolean;
  /** A IA já leu este item. */
  lido?: boolean;
}

export const getInventario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirInventario(a, data.id);
    const [inv, areas, itens] = await Promise.all([
      a.sb.from("inventarios").select("*").eq("id", data.id).single(),
      a.sb.from("inventario_areas").select("id, nome").eq("inventario_id", data.id).order("created_at"),
      a.sb
        .from("inventario_itens")
        .select("id, numero, status, titulo, tipo, area_id, quantidade, estado, fotos, fala, valor_compra, valor_venda, ia_erro, ia, fabricante, capacidade, material, valor_cliente, obs_cliente, dados_cliente")
        .eq("inventario_id", data.id)
        .order("numero", { ascending: false }),
    ]);
    if (inv.error) throw new Error("Inventário não encontrado.");
    const ver = await veValores(a, data.id);
    const rows = (itens.data ?? []) as (Omit<ItemLista, "codigo" | "capa" | "tem_fala" | "lido"> & { fotos: string[]; fala: string | null; ia: unknown })[];
    const capas = rows.map((r) => r.fotos?.[0]).filter(Boolean) as string[];
    const assinadas = capas.length ? await linksArquivos(a.sb as unknown as SupabaseLike, capas) : new Map<string, string>();
    return {
      inventario: inv.data as Record<string, unknown> & { id: string; nome: string },
      areas: (areas.data ?? []) as { id: string; nome: string }[],
      papel: a.papel,
      itens: rows.map(({ fotos, fala, ia, ...r }) =>
        semPrecos({ ...r, codigo: codigoItem(r.numero), lido: ia != null, tem_fala: Boolean(fala?.trim()), capa: fotos?.[0] ? assinadas.get(fotos[0]) ?? null : null }, a, ver),
      ) as ItemLista[],
    };
  });

/** Cria o item (reserva o número CA-xxx) e devolve onde enviar as fotos e o áudio. */
export const novoItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { inventario_id: string; area_id?: string | null; fotos: number; audio?: string | null; originais?: number[] }) => {
    const fotos = Math.max(0, Math.min(Number(d?.fotos) || 0, 10));
    return {
      inventario_id: uuid(d?.inventario_id),
      area_id: d?.area_id ? uuid(d.area_id) : null,
      fotos,
      audio: ["webm", "mp4", "m4a", "ogg"].includes(String(d?.audio)) ? String(d?.audio) : null,
      // Posições das fotos que têm também a foto inteira (story/feed).
      originais: [...new Set((Array.isArray(d?.originais) ? d.originais : []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < fotos),
    };
  })
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirInventario(a, data.inventario_id);
    let item: { id: string; numero: number } | null = null;
    for (let t = 0; t < 5 && !item; t++) {
      const { data: ult } = await a.sb
        .from("inventario_itens")
        .select("numero")
        .eq("inventario_id", data.inventario_id)
        .order("numero", { ascending: false })
        .limit(1)
        .maybeSingle();
      const numero = ((ult as { numero?: number } | null)?.numero ?? 0) + 1;
      const { data: novo, error } = await a.sb
        .from("inventario_itens")
        .insert({ inventario_id: data.inventario_id, area_id: data.area_id, numero, criado_por: a.quem })
        .select("id, numero")
        .single();
      if (!error) item = novo as { id: string; numero: number };
      else if (!/duplicate|unique/i.test(error.message)) throw new Error(error.message);
    }
    if (!item) throw new Error("Não foi possível criar o item. Tente de novo.");
    const { r2Ativo, r2LinkAssinado } = await import("@/lib/r2.server");
    const usarR2 = r2Ativo();
    const base = `${usarR2 ? "r2/" : ""}${data.inventario_id}/${item.id}`;
    const caminhos = [
      ...Array.from({ length: data.fotos }, (_, i) => `${base}/foto-${i + 1}.jpg`),
      ...(data.audio ? [`${base}/fala.${data.audio}`] : []),
    ];
    const uploads: { path: string; token?: string; url?: string }[] = [];
    for (const p of caminhos) {
      if (usarR2) {
        uploads.push({ path: p, url: await r2LinkAssinado("PUT", "inventario/" + p, 60 * 60) });
        continue;
      }
      const { data: u, error } = await a.sb.storage.from(BUCKET).createSignedUploadUrl(p);
      if (error || !u) throw new Error(error?.message ?? "Falha ao preparar o envio.");
      uploads.push({ path: p, token: u.token });
    }
    const originais: { i: number; path: string; token?: string; url?: string }[] = [];
    for (const i of data.originais) {
      const p = `${base}/foto-${i + 1}-inteira.jpg`;
      if (usarR2) {
        originais.push({ i, path: p, url: await r2LinkAssinado("PUT", "inventario/" + p, 60 * 60) });
        continue;
      }
      const { data: u, error } = await a.sb.storage.from(BUCKET).createSignedUploadUrl(p);
      if (error || !u) throw new Error(error?.message ?? "Falha ao preparar o envio.");
      originais.push({ i, path: p, token: u.token });
    }
    return { id: item.id, codigo: codigoItem(item.numero), uploads, originais };
  });

/** Depois do envio: grava fotos/fala e chama a IA (a tela não espera). */
export const salvarColeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; fotos: string[]; fotos_originais?: (string | null)[]; audio_path?: string | null; fala?: string; extra?: { estado?: string | null; quantidade?: number | null; campos?: Record<string, string> } }) => ({
    id: uuid(d?.id),
    fotos: (Array.isArray(d?.fotos) ? d.fotos : []).filter((p) => typeof p === "string" && /^[\w/-]+\.(jpg|jpeg|png|webp)$/i.test(p)).slice(0, 10),
    fotos_originais: (Array.isArray(d?.fotos_originais) ? d.fotos_originais : [])
      .slice(0, 10)
      .map((p) => (typeof p === "string" && /^[\w/-]+\.(jpg|jpeg|png|webp)$/i.test(p) ? p : null)),
    audio_path: typeof d?.audio_path === "string" && /^[\w/-]+\.(webm|mp4|m4a|ogg)$/.test(d.audio_path) ? d.audio_path : null,
    fala: txt(d?.fala, 4000),
    extra: dadosColeta(d?.extra),
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const dono = (p: string) => p.replace(/^r2\//, "").split("/")[1] === data.id;
    const base = {
      fotos: data.fotos.filter(dono),
      audio_path: data.audio_path && dono(data.audio_path) ? data.audio_path : null,
      fala: data.fala,
      // A IA só lê quando a administradora mandar (botão "Ler com IA" no painel).
      status: "conferir",
      updated_at: new Date().toISOString(),
    };
    let { error } = await a.sb.from("inventario_itens").update({ ...base, ...data.extra }).eq("id", data.id);
    // Banco antigo sem o valor "manutencao" em estado: salva o resto e anota a situação nas observações.
    if (error && data.extra.estado === "manutencao") {
      const { estado: _e, ...resto } = data.extra;
      ({ error } = await a.sb.from("inventario_itens").update({ ...base, ...resto, observacoes: "Precisa de manutenção." }).eq("id", data.id));
    }
    if (error) throw new Error(error.message);
    // Fotos inteiras (story/feed): gravadas à parte, para nunca atrapalhar o salvamento do item.
    const originais = data.fotos_originais.slice(0, data.fotos.length).map((p) => (p && dono(p) ? p : null));
    if (originais.some(Boolean)) await a.sb.from("inventario_itens").update({ fotos_originais: originais }).eq("id", data.id);
    return { ok: true };
  });

/** Fotos a mais num item já criado (botão "Adicionar foto"): devolve onde enviar cada uma. */
export const prepararFotosExtras = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; qtd: number }) => ({ id: uuid(d?.id), qtd: Math.max(1, Math.min(Number(d?.qtd) || 1, 10)) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const { data: it, error } = await a.sb.from("inventario_itens").select("inventario_id").eq("id", data.id).single();
    if (error || !it) throw new Error(error?.message ?? "Item não encontrado.");
    const { r2Ativo, r2LinkAssinado } = await import("@/lib/r2.server");
    const usarR2 = r2Ativo();
    const base = `${usarR2 ? "r2/" : ""}${(it as { inventario_id: string }).inventario_id}/${data.id}`;
    const marca = Date.now().toString(36);
    const uploads: { path: string; token?: string; url?: string }[] = [];
    for (let i = 0; i < data.qtd; i++) {
      const p = `${base}/extra-${marca}-${i + 1}.jpg`;
      if (usarR2) {
        uploads.push({ path: p, url: await r2LinkAssinado("PUT", "inventario/" + p, 60 * 60) });
        continue;
      }
      const { data: u, error: e } = await a.sb.storage.from(BUCKET).createSignedUploadUrl(p);
      if (e || !u) throw new Error(e?.message ?? "Falha ao preparar o envio.");
      uploads.push({ path: p, token: u.token });
    }
    return { uploads };
  });

/** Depois de enviar as fotos a mais: junta no fim da lista de fotos do item. */
export const anexarFotos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; fotos: string[] }) => ({
    id: uuid(d?.id),
    fotos: (Array.isArray(d?.fotos) ? d.fotos : []).filter((p) => typeof p === "string" && /^[\w/-]+\.(jpg|jpeg|png|webp)$/i.test(p)).slice(0, 10),
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const dono = (p: string) => p.replace(/^r2\//, "").split("/")[1] === data.id;
    const { data: it, error } = await a.sb.from("inventario_itens").select("fotos").eq("id", data.id).single();
    if (error || !it) throw new Error(error?.message ?? "Item não encontrado.");
    const atuais = ((it as { fotos: string[] | null }).fotos ?? []) as string[];
    const fotos = [...atuais, ...data.fotos.filter((p) => dono(p) && !atuais.includes(p))].slice(0, 30);
    const { error: e2 } = await a.sb.from("inventario_itens").update({ fotos, updated_at: new Date().toISOString() }).eq("id", data.id);
    if (e2) throw new Error(e2.message);
    return { ok: true, total: fotos.length };
  });

/** Link do cliente (página sem marca): ativa/desativa e devolve o código aleatório do inventário. Só a administradora. */
export const linkCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { inventario_id: string; ativo: boolean }) => ({ inventario_id: uuid(d?.inventario_id), ativo: d?.ativo === true }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soAdmin(a);
    const { data: inv, error } = await a.sb.from("inventarios").select("link_token").eq("id", data.inventario_id).single();
    if (error || !inv) throw new Error("Inventário não encontrado.");
    let token = (inv as { link_token: string | null }).link_token;
    if (!token) {
      const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
      const r = crypto.getRandomValues(new Uint8Array(20));
      token = Array.from(r, (x) => abc[x % abc.length]).join("");
    }
    const { error: e2 } = await a.sb.from("inventarios").update({ link_token: token, link_ativo: data.ativo }).eq("id", data.inventario_id);
    if (e2) throw new Error(e2.message);
    return { token, ativo: data.ativo };
  });

/** Define a foto de capa do item: move a foto escolhida para a primeira posição (mantém a foto inteira correspondente). */
export const definirCapa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; indice: number }) => ({ id: uuid(d?.id), indice: Math.max(0, Math.floor(Number(d?.indice) || 0)) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const { data: it, error } = await a.sb.from("inventario_itens").select("fotos, fotos_originais").eq("id", data.id).single();
    if (error || !it) throw new Error(error?.message ?? "Item não encontrado.");
    const x = it as { fotos: string[] | null; fotos_originais: (string | null)[] | null };
    const fotos = [...(x.fotos ?? [])];
    if (data.indice <= 0 || data.indice >= fotos.length) return { ok: true };
    const mover = <T,>(arr: T[]) => {
      const [f] = arr.splice(data.indice, 1);
      arr.unshift(f);
      return arr;
    };
    const campos: Record<string, unknown> = { fotos: mover(fotos), updated_at: new Date().toISOString() };
    if (x.fotos_originais && x.fotos_originais.length) {
      const orig = Array.from({ length: (x.fotos ?? []).length }, (_, i) => x.fotos_originais?.[i] ?? null);
      campos.fotos_originais = mover(orig);
    }
    const { error: e2 } = await a.sb.from("inventario_itens").update(campos).eq("id", data.id);
    if (e2) throw new Error(e2.message);
    return { ok: true };
  });

/** Tira uma foto do item (administradora e equipe; com confirmação na tela). */
export const apagarFoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; indice: number }) => ({ id: uuid(d?.id), indice: Math.max(0, Math.floor(Number(d?.indice) || 0)) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    if (!a.admin && !a.equipe) throw new Error("Só a administradora e a equipe do inventário apagam fotos.");
    await exigirItem(a, data.id);
    const { data: it, error } = await a.sb.from("inventario_itens").select("fotos, fotos_originais").eq("id", data.id).single();
    if (error || !it) throw new Error(error?.message ?? "Item não encontrado.");
    const x = it as { fotos: string[] | null; fotos_originais: (string | null)[] | null };
    const fotos = [...(x.fotos ?? [])];
    if (data.indice >= fotos.length) throw new Error("Foto não encontrada.");
    fotos.splice(data.indice, 1);
    const campos: Record<string, unknown> = { fotos, updated_at: new Date().toISOString() };
    if (x.fotos_originais && x.fotos_originais.length) {
      const orig = Array.from({ length: (x.fotos ?? []).length }, (_, i) => x.fotos_originais?.[i] ?? null);
      orig.splice(data.indice, 1);
      campos.fotos_originais = orig;
    }
    const { error: e2 } = await a.sb.from("inventario_itens").update(campos).eq("id", data.id);
    if (e2) throw new Error(e2.message);
    return { ok: true, total: fotos.length };
  });

/** Apaga um item do inventário (administradora e equipe do inventário; com confirmação na tela). */
export const apagarItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    if (!a.admin && !a.equipe) throw new Error("Só a administradora e a equipe do inventário apagam itens.");
    await exigirItem(a, data.id);
    const { error } = await a.sb.from("inventario_itens").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Situação, quantidade e dados técnicos tocados/digitados na coleta (só o que veio preenchido). */
function dadosColeta(e: unknown): Record<string, unknown> {
  const x = (e ?? {}) as { estado?: unknown; quantidade?: unknown; campos?: Record<string, unknown> };
  const out: Record<string, unknown> = {};
  if (typeof x.estado === "string" && ["funcionando", "parado", "manutencao"].includes(x.estado)) out.estado = x.estado;
  const q = Number(x.quantidade);
  if (Number.isFinite(q) && q >= 1) out.quantidade = Math.min(Math.round(q), 9999);
  for (const k of ["fabricante", "modelo", "ano", "capacidade", "potencia", "tensao"]) {
    const v = txt(x.campos?.[k], 120);
    if (v) out[k] = v;
  }
  return out;
}

export const processarItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    // A IA tem custo: só a administradora manda ler.
    soAdmin(a);
    const { data: it, error } = await a.sb.from("inventario_itens").select("fotos, fala, estado, quantidade").eq("id", data.id).single();
    if (error || !it) throw new Error("Item não encontrado.");
    const ia = await import("@/lib/inventario-ia.server");
    try {
      const r = await ia.lerItemComIA(a.sb, (it as { fotos: string[] }).fotos ?? [], (it as { fala: string | null }).fala);
      const { conferir, ...campos } = r;
      // O que a IA não achou não apaga o que já foi preenchido na coleta.
      const limpo: Record<string, unknown> = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== ""));
      // Situação e quantidade marcadas na coleta valem mais que a leitura da IA.
      const atual = it as { estado?: string | null; quantidade?: number | null };
      if (atual.estado) delete limpo.estado;
      if ((atual.quantidade ?? 1) > 1) delete limpo.quantidade;
      await a.sb
        .from("inventario_itens")
        .update({ ...limpo, conferir, ia: r, ia_erro: null, status: conferir.length || !r.titulo ? "conferir" : "pronto", updated_at: new Date().toISOString() })
        .eq("id", data.id);
      return { ok: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha na IA.";
      await a.sb.from("inventario_itens").update({ status: "conferir", ia_erro: msg.slice(0, 500) }).eq("id", data.id);
      return { ok: false, erro: msg };
    }
  });

export const getItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const { data: it, error } = await a.sb.from("inventario_itens").select("*").eq("id", data.id).single();
    if (error || !it) throw new Error("Item não encontrado.");
    const row = it as Record<string, unknown> & { fotos: string[]; audio_path: string | null; numero: number; inventario_id: string };
    const paths = [...(row.fotos ?? []), ...(row.audio_path ? [row.audio_path] : [])];
    const urls = paths.length ? await linksArquivos(a.sb as unknown as SupabaseLike, paths) : new Map<string, string>();
    const { data: areas } = await a.sb.from("inventario_areas").select("id, nome").eq("inventario_id", row.inventario_id).order("created_at");
    return {
      item: semPrecos({ ...row, codigo: codigoItem(row.numero) }, a, await veValores(a, row.inventario_id)),
      papel: a.papel,
      fotos: (row.fotos ?? []).map((p) => urls.get(p)).filter(Boolean) as string[],
      audio: row.audio_path ? urls.get(row.audio_path) ?? null : null,
      areas: (areas ?? []) as { id: string; nome: string }[],
    };
  });

const EDITAVEIS = [
  "titulo", "tipo", "fabricante", "modelo", "numero_serie", "ano", "capacidade", "potencia", "tensao",
  "material", "medidas", "estado", "condicao", "observacoes", "fonte_preco",
] as const;

export const salvarItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; campos: Record<string, unknown>; confirmar?: boolean }) => ({
    id: uuid(d?.id),
    campos: d?.campos ?? {},
    confirmar: d?.confirmar === true,
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    if (a.equipe) {
      const { data: it0 } = await a.sb.from("inventario_itens").select("inventario_id").eq("id", data.id).maybeSingle();
      if (!(await veValores(a, (it0 as { inventario_id?: string } | null)?.inventario_id))) for (const k of PRECOS) delete data.campos[k];
    }
    const up: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const k of EDITAVEIS) if (k in data.campos) up[k] = txt(data.campos[k], k === "observacoes" ? 4000 : k === "medidas" ? 2000 : 300);
    if ("quantidade" in data.campos) {
      const q = Number(data.campos.quantidade);
      up.quantidade = Number.isFinite(q) && q >= 1 ? Math.min(Math.round(q), 9999) : 1;
    }
    for (const k of ["valor_compra", "valor_venda"] as const)
      if (k in data.campos) {
        const v = data.campos[k];
        const n = v === "" || v == null ? null : Number(String(v).replace(/\./g, "").replace(",", "."));
        up[k] = n == null || !Number.isFinite(n) || n < 0 ? null : n;
      }
    if ("area_id" in data.campos) up.area_id = data.campos.area_id ? uuid(data.campos.area_id) : null;
    if (data.confirmar) {
      up.status = "pronto";
      up.conferir = [];
    }
    const { error } = await a.sb.from("inventario_itens").update(up).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Planilha (CSV que abre no Excel) com todos os itens do inventário. */
export const exportarInventario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soMesa(a);
    const [{ data: inv }, { data: areas }, { data: itens }] = await Promise.all([
      a.sb.from("inventarios").select("nome").eq("id", data.id).single(),
      a.sb.from("inventario_areas").select("id, nome").eq("inventario_id", data.id),
      a.sb.from("inventario_itens").select("*").eq("inventario_id", data.id).order("numero"),
    ]);
    const nomeArea = new Map(((areas ?? []) as { id: string; nome: string }[]).map((x) => [x.id, x.nome]));
    const cols: [string, (r: Record<string, unknown>) => unknown][] = [
      ["Código", (r) => codigoItem(Number(r.numero))],
      ["Área", (r) => nomeArea.get(String(r.area_id)) ?? ""],
      ["Equipamento", (r) => r.titulo],
      ["Tipo", (r) => r.tipo],
      ["Fabricante", (r) => r.fabricante],
      ["Modelo", (r) => r.modelo],
      ["Nº de série", (r) => r.numero_serie],
      ["Ano", (r) => r.ano],
      ["Capacidade", (r) => r.capacidade],
      ["Potência", (r) => r.potencia],
      ["Tensão", (r) => r.tensao],
      ["Material", (r) => r.material],
      ["Medidas", (r) => r.medidas],
      ["Estado", (r) => r.estado],
      ["Novo/usado", (r) => r.condicao],
      ["Quantidade", (r) => r.quantidade],
      ["Valor de compra (R$)", (r) => r.valor_compra],
      ["Valor de venda (R$)", (r) => r.valor_venda],
      ["Fonte do preço", (r) => r.fonte_preco],
      ["Observações", (r) => r.observacoes],
      ["Conferir", (r) => ((r.conferir as string[]) ?? []).join(", ")],
      ["Situação", (r) => r.status],
    ];
    const cel = (v: unknown) => {
      const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v);
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const linhas = [cols.map((c) => c[0]).join(";"), ...((itens ?? []) as Record<string, unknown>[]).map((r) => cols.map(([, f]) => cel(f(r))).join(";"))];
    return { nome: String((inv as { nome?: string } | null)?.nome ?? "inventario"), csv: "﻿" + linhas.join("\r\n") };
  });

/** Só a administradora: grava a chave da IA (nunca é devolvida ao navegador). */
export const salvarChaveIA = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { chave: string }) => ({ chave: String(d?.chave ?? "").trim() }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    if (!a.admin) throw new Error("Só a administradora configura a IA.");
    if (!/^sk-ant-[\w-]{20,300}$/.test(data.chave)) throw new Error("Essa não parece uma chave da Anthropic (começa com sk-ant-).");
    const { error } = await a.sb
      .from("config_segredos")
      .upsert({ chave: "anthropic_api_key", valor: data.chave, atualizado_em: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ───────────── App de inventário (celular, funciona sem internet) ───────────── */

export interface InventarioApp {
  id: string;
  nome: string;
  empresa: string | null;
  cep?: string | null;
  endereco?: string | null;
  cidade: string | null;
  estado: string | null;
  responsavel?: string | null;
  telefone?: string | null;
  data_visita: string | null;
  itens: number;
  areas: { id: string; nome: string }[];
}

/** Tudo o que o celular precisa guardar para coletar sem sinal: quem é a pessoa e os inventários dela, com as áreas. */
export const appInventarios = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ nome: string; papel: Papel; inventarios: InventarioApp[] }> => {
    const a = await acesso(context);
    let consulta = a.sb
      .from("inventarios")
      .select("id, nome, empresa, cep, endereco, cidade, estado, responsavel, telefone, data_visita, status")
      .neq("status", "arquivado")
      .order("created_at", { ascending: false })
      .limit(40);
    consulta = soDoUsuario(consulta, a);
    const { data: invs, error } = await consulta;
    if (error) throw new Error(error.message);
    const lista = (invs ?? []) as Omit<InventarioApp, "itens" | "areas">[];
    const ids = lista.map((i) => i.id);
    const [{ data: areas }, { data: itens }] = ids.length
      ? await Promise.all([
          a.sb.from("inventario_areas").select("id, nome, inventario_id").in("inventario_id", ids).order("created_at"),
          a.sb.from("inventario_itens").select("inventario_id").in("inventario_id", ids),
        ])
      : [{ data: [] }, { data: [] }];
    const ar = (areas ?? []) as { id: string; nome: string; inventario_id: string }[];
    const it = (itens ?? []) as { inventario_id: string }[];
    return {
      nome: a.quem,
      papel: a.papel,
      inventarios: lista.map((i) => ({
        id: i.id,
        nome: i.nome,
        empresa: i.empresa,
        cep: i.cep ?? null,
        endereco: i.endereco ?? null,
        cidade: i.cidade,
        estado: i.estado,
        responsavel: i.responsavel ?? null,
        telefone: i.telefone ?? null,
        data_visita: i.data_visita,
        itens: it.filter((x) => x.inventario_id === i.id).length,
        areas: ar.filter((x) => x.inventario_id === i.id).map(({ id, nome }) => ({ id, nome })),
      })),
    };
  });

/* ───────────── Equipe de inventário (só a administradora) ───────────── */

export interface MembroEquipe {
  user_id: string;
  nome: string;
  email: string;
  telefone: string | null;
  ativo: boolean;
}

export const listEquipe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MembroEquipe[]> => {
    const a = await acesso(context);
    soMesa(a);
    const { data, error } = await a.sb.from("inventario_equipe").select("user_id, nome, email, telefone, ativo").order("nome");
    if (error) throw new Error(error.message);
    return (data ?? []) as MembroEquipe[];
  });

/**
 * Cadastra (ou reativa) alguém da equipe e devolve um link que já entra no app, sem senha.
 * O link vai pelo WhatsApp/e-mail por quem convidou; a senha nunca passa pela administradora.
 */
export const convidarEquipe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { nome: string; email: string; telefone?: string }) => ({
    nome: txt(d?.nome, 80),
    email: String(d?.email ?? "").trim().toLowerCase(),
    telefone: txt(d?.telefone, 30),
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soAdmin(a);
    if (!data.nome) throw new Error("Informe o nome.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) throw new Error("E-mail inválido.");
    const { error: errCriar } = await a.sb.auth.admin.createUser({ email: data.email, email_confirm: true, user_metadata: { nome: data.nome } });
    if (errCriar && !/already|registered|exists/i.test(errCriar.message)) throw new Error(errCriar.message);
    const { data: link, error } = await a.sb.auth.admin.generateLink({
      // Link de acesso direto (sem senha): entra logado no app. Vale por pouco tempo; depois o celular fica conectado.
      type: "magiclink",
      email: data.email,
      options: { redirectTo: `${SITE}/app` },
    });
    if (error || !link?.user) throw new Error(error?.message ?? "Não foi possível gerar o link.");
    const { error: errEq } = await a.sb
      .from("inventario_equipe")
      .upsert({ user_id: link.user.id, nome: data.nome, email: data.email, telefone: data.telefone, ativo: true });
    if (errEq) throw new Error(errEq.message);
    return { link: link.properties.action_link };
  });

export const desativarEquipe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { user_id: string; ativo: boolean }) => ({ user_id: uuid(d?.user_id), ativo: d?.ativo === true }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soAdmin(a);
    const { error } = await a.sb.from("inventario_equipe").update({ ativo: data.ativo }).eq("user_id", data.user_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Quem da equipe coleta neste inventário. */
export const definirEquipeInventario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { inventario_id: string; user_ids: string[] }) => ({
    inventario_id: uuid(d?.inventario_id),
    user_ids: (Array.isArray(d?.user_ids) ? d.user_ids : []).slice(0, 50).map(uuid),
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soMesa(a);
    const { error } = await a.sb.from("inventarios").update({ equipe: data.user_ids }).eq("id", data.inventario_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Dados da empresa do inventário (primeira tela do app). Nada é obrigatório. */
export const salvarDadosEmpresa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      inventario_id: string;
      empresa?: string;
      cep?: string;
      endereco?: string;
      cidade?: string;
      estado?: string;
      responsavel?: string;
      telefone?: string;
      data_visita?: string;
    }) => ({
      inventario_id: uuid(d?.inventario_id),
      empresa: txt(d?.empresa, 160),
      cep: txt(String(d?.cep ?? "").replace(/\D/g, ""), 8),
      endereco: txt(d?.endereco, 300),
      cidade: txt(d?.cidade, 80),
      estado: txt(d?.estado, 2)?.toUpperCase() ?? null,
      responsavel: txt(d?.responsavel, 120),
      telefone: txt(d?.telefone, 30),
      data_visita: /^\d{4}-\d{2}-\d{2}$/.test(String(d?.data_visita ?? "")) ? (d.data_visita as string) : null,
    }),
  )
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirInventario(a, data.inventario_id);
    const { inventario_id, ...campos } = data;
    const { error } = await a.sb.from("inventarios").update(campos).eq("id", inventario_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ───────────── Vídeos no YouTube da Conecta Ativos ───────────── */

export const salvarSegredoGoogle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { segredo: string }) => ({ segredo: String(d?.segredo ?? "").trim() }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soAdmin(a);
    if (!/^GOCSPX-[\w-]{10,200}$/.test(data.segredo)) throw new Error("Essa não parece a chave secreta do Google (começa com GOCSPX-).");
    const yt = await import("@/lib/youtube.server");
    await yt.gravarSegredo(a.sb, "google_client_secret", data.segredo);
    return { ok: true };
  });

export const youtubeStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await acesso(context);
    soAdmin(a);
    const yt = await import("@/lib/youtube.server");
    const [segredo, token, fila, enviados] = await Promise.all([
      yt.lerSegredo(a.sb, "google_client_secret"),
      yt.lerSegredo(a.sb, "youtube_refresh_token"),
      a.sb.from("inventario_itens").select("id", { count: "exact", head: true }).in("video_status", ["fila", "enviando"]),
      a.sb.from("inventario_itens").select("id", { count: "exact", head: true }).eq("video_status", "youtube"),
    ]);
    return { segredo: Boolean(segredo), conectado: Boolean(token), fila: fila.count ?? 0, enviados: enviados.count ?? 0 };
  });

/** Link para a administradora autorizar o canal (abre a tela do Google). */
export const urlConectarYoutube = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await acesso(context);
    soAdmin(a);
    const yt = await import("@/lib/youtube.server");
    if (!(await yt.lerSegredo(a.sb, "google_client_secret"))) throw new Error("Salve primeiro a chave secreta do Google.");
    const state = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await yt.gravarSegredo(a.sb, "youtube_oauth_state", JSON.stringify({ s: state, t: Date.now() }));
    return { url: yt.urlAutorizacao(state) };
  });

const EXT_VIDEO = ["mp4", "mov", "webm"];

/** Onde o celular envia o vídeo do item (R2). */
export const prepararVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; ext: string }) => ({ id: uuid(d?.id), ext: EXT_VIDEO.includes(String(d?.ext)) ? String(d.ext) : "mp4" }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const { r2Ativo, r2LinkAssinado } = await import("@/lib/r2.server");
    if (!r2Ativo()) throw new Error("Armazenamento de vídeo indisponível.");
    const { data: it } = await a.sb.from("inventario_itens").select("inventario_id").eq("id", data.id).single();
    const path = `r2/${(it as { inventario_id: string }).inventario_id}/${data.id}/video.${data.ext}`;
    return { path, url: await r2LinkAssinado("PUT", "inventario/" + path, 6 * 60 * 60) };
  });

/** Vídeo chegou ao R2: entra na fila do YouTube. */
export const videoRecebido = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; path: string }) => ({ id: uuid(d?.id), path: String(d?.path ?? "") }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    if (!/^r2\/[\w-]+\/[\w-]+\/video\.(mp4|mov|webm)$/.test(data.path) || data.path.split("/")[2] !== data.id) throw new Error("Caminho de vídeo inválido.");
    const { error } = await a.sb
      .from("inventario_itens")
      .update({ video_path: data.path, video_status: "fila", video_erro: null, video_sessao: null, video_youtube_id: null, video_tentar_em: null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Manda o vídeo de um item para o YouTube (pode demorar; quem chama não precisa esperar). */
export const enviarVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    await exigirItem(a, data.id);
    const yt = await import("@/lib/youtube.server");
    return yt.enviarVideoItem(a.sb, data.id);
  });

/** Continua a fila do YouTube (um vídeo por vez). Chamado pelo app e pelo painel de tempos em tempos. */
export const continuarVideos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await acesso(context);
    const yt = await import("@/lib/youtube.server");
    if (!(await yt.lerSegredo(a.sb, "youtube_refresh_token"))) return { status: "sem_canal" };
    const id = await yt.proximoDaFila(a.sb);
    if (!id) return { status: "vazia" };
    return yt.enviarVideoItem(a.sb, id);
  });

/** Ativar (público) ou desativar (privado) o vídeo do item no YouTube — só com o ok da administradora. */
export const ativarVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; publico: boolean }) => ({ id: uuid(d?.id), publico: d?.publico === true }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    soAdmin(a);
    const yt = await import("@/lib/youtube.server");
    await yt.mudarVisibilidade(a.sb, data.id, data.publico);
    return { ok: true, publico: data.publico };
  });
