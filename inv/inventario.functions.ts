import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/**
 * Inventário de fábrica: quem coleta (administradora e vendedoras) fotografa e fala;
 * a IA preenche a ficha; na mesa, precifica e exporta. Tudo pelo servidor (tabelas só do servidor).
 */

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };
const BUCKET = "inventario";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOMES: Record<string, string> = { marina: "Marina", gabi: "Gabrieli", fabia: "Fabia" };

async function acesso(context: Ctx) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
  if (await isAdminUser(context.supabase, context.userId)) return { sb, admin: true, quem: "Marina" };
  const { data } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (!slug || !NOMES[slug]) throw new Error("Acesso negado");
  return { sb, admin: false, quem: NOMES[slug] };
}

const txt = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const uuid = (v: unknown) => {
  const s = String(v ?? "");
  if (!UUID.test(s)) throw new Error("Identificador inválido.");
  return s;
};
export const codigoItem = (n: number) => `INV-${String(n).padStart(3, "0")}`;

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
  .handler(async ({ context }): Promise<{ inventarios: InventarioResumo[]; iaConfigurada: boolean; admin: boolean }> => {
    const a = await acesso(context);
    const [{ data: invs, error }, { data: itens }, { data: chave }] = await Promise.all([
      a.sb.from("inventarios").select("id, nome, empresa, cidade, estado, data_visita, status").order("created_at", { ascending: false }),
      a.sb.from("inventario_itens").select("inventario_id, status, valor_venda"),
      a.sb.from("config_segredos").select("chave").eq("chave", "anthropic_api_key").maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    const its = (itens ?? []) as { inventario_id: string; status: string; valor_venda: number | null }[];
    return {
      admin: a.admin,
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
}

export const getInventario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    const [inv, areas, itens] = await Promise.all([
      a.sb.from("inventarios").select("*").eq("id", data.id).single(),
      a.sb.from("inventario_areas").select("id, nome").eq("inventario_id", data.id).order("created_at"),
      a.sb
        .from("inventario_itens")
        .select("id, numero, status, titulo, tipo, area_id, quantidade, estado, fotos, valor_compra, valor_venda, ia_erro")
        .eq("inventario_id", data.id)
        .order("numero", { ascending: false }),
    ]);
    if (inv.error) throw new Error("Inventário não encontrado.");
    const rows = (itens.data ?? []) as (Omit<ItemLista, "codigo" | "capa"> & { fotos: string[] })[];
    const capas = rows.map((r) => r.fotos?.[0]).filter(Boolean) as string[];
    const assinadas = new Map<string, string>();
    if (capas.length) {
      const { data: urls } = await a.sb.storage.from(BUCKET).createSignedUrls(capas, 60 * 60);
      for (const u of urls ?? []) if (u.path && u.signedUrl) assinadas.set(u.path, u.signedUrl);
    }
    return {
      inventario: inv.data as Record<string, unknown> & { id: string; nome: string },
      areas: (areas.data ?? []) as { id: string; nome: string }[],
      itens: rows.map(({ fotos, ...r }) => ({ ...r, codigo: codigoItem(r.numero), capa: fotos?.[0] ? assinadas.get(fotos[0]) ?? null : null })) as ItemLista[],
    };
  });

/** Cria o item (reserva o número INV-xxx) e devolve onde enviar as fotos e o áudio. */
export const novoItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { inventario_id: string; area_id?: string | null; fotos: number; audio?: string | null }) => ({
    inventario_id: uuid(d?.inventario_id),
    area_id: d?.area_id ? uuid(d.area_id) : null,
    fotos: Math.max(0, Math.min(Number(d?.fotos) || 0, 6)),
    audio: ["webm", "mp4", "m4a", "ogg"].includes(String(d?.audio)) ? String(d?.audio) : null,
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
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
    const base = `${data.inventario_id}/${item.id}`;
    const caminhos = [
      ...Array.from({ length: data.fotos }, (_, i) => `${base}/foto-${i + 1}.jpg`),
      ...(data.audio ? [`${base}/fala.${data.audio}`] : []),
    ];
    const uploads: { path: string; token: string }[] = [];
    for (const p of caminhos) {
      const { data: u, error } = await a.sb.storage.from(BUCKET).createSignedUploadUrl(p);
      if (error || !u) throw new Error(error?.message ?? "Falha ao preparar o envio.");
      uploads.push({ path: p, token: u.token });
    }
    return { id: item.id, codigo: codigoItem(item.numero), uploads };
  });

/** Depois do envio: grava fotos/fala e chama a IA (a tela não espera). */
export const salvarColeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; fotos: string[]; audio_path?: string | null; fala?: string }) => ({
    id: uuid(d?.id),
    fotos: (Array.isArray(d?.fotos) ? d.fotos : []).filter((p) => typeof p === "string" && /^[\w/-]+\.(jpg|jpeg|png|webp)$/i.test(p)).slice(0, 6),
    audio_path: typeof d?.audio_path === "string" && /^[\w/-]+\.(webm|mp4|m4a|ogg)$/.test(d.audio_path) ? d.audio_path : null,
    fala: txt(d?.fala, 4000),
  }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    const dono = (p: string) => p.split("/")[1] === data.id;
    const { error } = await a.sb
      .from("inventario_itens")
      .update({
        fotos: data.fotos.filter(dono),
        audio_path: data.audio_path && dono(data.audio_path) ? data.audio_path : null,
        fala: data.fala,
        status: "processando",
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const processarItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }) => {
    const a = await acesso(context);
    const { data: it, error } = await a.sb.from("inventario_itens").select("fotos, fala").eq("id", data.id).single();
    if (error || !it) throw new Error("Item não encontrado.");
    const ia = await import("@/lib/inventario-ia.server");
    try {
      const r = await ia.lerItemComIA(a.sb, (it as { fotos: string[] }).fotos ?? [], (it as { fala: string | null }).fala);
      const { conferir, ...campos } = r;
      const limpo = Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, v === "" ? null : v]));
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
    const { data: it, error } = await a.sb.from("inventario_itens").select("*").eq("id", data.id).single();
    if (error || !it) throw new Error("Item não encontrado.");
    const row = it as Record<string, unknown> & { fotos: string[]; audio_path: string | null; numero: number; inventario_id: string };
    const paths = [...(row.fotos ?? []), ...(row.audio_path ? [row.audio_path] : [])];
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data: s } = await a.sb.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
      for (const u of s ?? []) if (u.path && u.signedUrl) urls.set(u.path, u.signedUrl);
    }
    const { data: areas } = await a.sb.from("inventario_areas").select("id, nome").eq("inventario_id", row.inventario_id).order("created_at");
    return {
      item: { ...row, codigo: codigoItem(row.numero) },
      fotos: (row.fotos ?? []).map((p) => urls.get(p)).filter(Boolean) as string[],
      audio: row.audio_path ? urls.get(row.audio_path) ?? null : null,
      areas: (areas ?? []) as { id: string; nome: string }[],
    };
  });

const EDITAVEIS = [
  "titulo", "tipo", "fabricante", "modelo", "numero_serie", "ano", "capacidade", "potencia", "tensao",
  "material", "estado", "condicao", "observacoes", "fonte_preco",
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
    const up: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const k of EDITAVEIS) if (k in data.campos) up[k] = txt(data.campos[k], k === "observacoes" ? 4000 : 300);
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
