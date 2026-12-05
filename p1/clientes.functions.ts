import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { limparCacheCatalogo } from "@/lib/catalogo-cache";
import {
  ORIGEM_CLIENTE,
  STATUS_CLIENTE,
  TIPO_CLIENTE,
  type ItemLote,
  type StatusCliente,
  type TipoCliente,
} from "@/lib/clientes";
import { faltasParaPublicar } from "@/lib/publicacao";
import { fotoPublica, podeSerPublica } from "@/lib/foto-publica";

/**
 * Clientes (donos dos equipamentos) — somente administradora.
 * Os dados ficam em tabelas próprias com RLS só admin; nada vai para equipments.
 */

export interface ClienteInput {
  nome: string;
  cnpj: string | null;
  contato_nome: string | null;
  telefone: string | null;
  email: string | null;
  endereco: string | null;
  cidade: string | null;
  estado: string | null;
  observacoes: string | null;
  status: StatusCliente;
  tipo: TipoCliente;
  origem: string | null;
  /** Vendedora que trouxe o cliente (comissão 45% se ela vender, 7% se outra vender). null = Conecta/Marina. */
  trazido_por?: "fabia" | "gabi" | null;
}

type Ctx = { supabase: any; userId: string };

async function exigirAdmin(context: Ctx) {
  if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
}

const texto = (v: unknown, max = 2000) => {
  if (v == null) return null;
  if (typeof v !== "string") throw new Error("Dados inválidos");
  const t = v.trim().slice(0, max);
  return t === "" ? null : t;
};

function validarCliente(v: ClienteInput): ClienteInput {
  const nome = texto(v?.nome, 200);
  if (!nome) throw new Error("Informe o nome da empresa.");
  if (!STATUS_CLIENTE.includes(v.status)) throw new Error("Status inválido");
  return {
    nome,
    cnpj: texto(v.cnpj, 30),
    contato_nome: texto(v.contato_nome, 200),
    telefone: texto(v.telefone, 40),
    email: texto(v.email, 255),
    endereco: texto(v.endereco, 500),
    cidade: texto(v.cidade, 120),
    estado: texto(v.estado, 40),
    observacoes: texto(v.observacoes, 10000),
    status: v.status,
    tipo: TIPO_CLIENTE.includes(v.tipo) ? v.tipo : "Vendedor",
    origem: ORIGEM_CLIENTE.includes(v.origem as (typeof ORIGEM_CLIENTE)[number]) ? v.origem : null,
    trazido_por: v.trazido_por === "fabia" || v.trazido_por === "gabi" ? v.trazido_por : null,
  };
}

const id = (v: unknown) => {
  if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new Error("id inválido");
  return v;
};

export const listClientes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirAdmin(context);
    const { data, error } = await context.supabase
      .from("clientes")
      .select(
        "id, nome, cidade, estado, contato_nome, status, tipo, origem, updated_at, cliente_equipamentos(count)",
      )
      .order("nome");
    if (error) throw new Error(error.message);
    return (data ?? []).map(({ cliente_equipamentos: c, ...r }) => ({
      ...r,
      numEquipamentos: c?.[0]?.count ?? 0,
    }));
  });

export const getCliente = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: id(d?.id) }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { data: cliente, error } = await context.supabase
      .from("clientes")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!cliente) return null;
    const { data: links, error: e2 } = await context.supabase
      .from("cliente_equipamentos")
      .select(
        "created_at, equipments(id, titulo, setores, estado, cidade, rascunho, publicado, preco_min, preco_max, modo_preco, sob_consulta, preco_promocional, imagem, fotos)",
      )
      .eq("cliente_id", data.id)
      .order("created_at");
    if (e2) throw new Error(e2.message);
    const rows = (links ?? [])
      .map((l) => l.equipments)
      .filter((e): e is NonNullable<typeof e> => !!e);
    const capas = rows.map((r) => r.imagem || (r.fotos as string[] | null)?.[0] || null);
    const paths = [...new Set(capas.filter((p): p is string => !!p && !p.startsWith("http")))];
    const mapa = new Map<string, string>();
    // Fotos de anúncio pelo endereço fixo do site (cache da Cloudflare); só o resto é assinado.
    for (const p of paths) if (podeSerPublica(p)) mapa.set(p, fotoPublica(p));
    const privados = paths.filter((p) => !mapa.has(p));
    if (privados.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: signed } = await supabaseAdmin.storage
        .from("equipamentos")
        .createSignedUrls(privados, 60 * 60);
      for (const s of signed ?? []) if (s?.path && s.signedUrl) mapa.set(s.path, s.signedUrl);
    }
    // Quantidade de links de referência de preço por equipamento (só admin).
    // Falha aqui não derruba a página do cliente.
    const refsPorEquip = new Map<string, number>();
    if (rows.length) {
      const { data: refs } = await context.supabase
        .from("equipment_referencias_preco")
        .select("equipment_id")
        .in(
          "equipment_id",
          rows.map((r) => r.id),
        );
      for (const r of refs ?? [])
        refsPorEquip.set(r.equipment_id, (refsPorEquip.get(r.equipment_id) ?? 0) + 1);
    }
    const equipamentos = rows.map(({ imagem: _i, fotos: _f, ...r }, i) => {
      const c = capas[i];
      return {
        ...r,
        refsPreco: refsPorEquip.get(r.id) ?? 0,
        setores: (r.setores as string[] | null) ?? [],
        capaUrl: c ? (c.startsWith("http") ? c : (mapa.get(c) ?? null)) : null,
        // Sem local próprio, vale o local do cliente (é preenchido ao salvar o cliente).
        faltas: faltasParaPublicar({ ...r, estado: r.estado || cliente.estado }).map(
          (f) => f.label,
        ),
      };
    });
    // Projetos vinculados (falha aqui não derruba a página).
    const { data: projs } = await context.supabase
      .from("cliente_colecoes")
      .select("created_at, colecoes(id, nome, slug, ativa, colecao_equipments(equipment_id))")
      .eq("cliente_id", data.id)
      .order("created_at");
    const projetos = (projs ?? [])
      .map((p) => p.colecoes)
      .filter((c): c is NonNullable<typeof c> => !!c)
      .map((c) => ({
        id: c.id,
        nome: c.nome,
        slug: c.slug,
        ativa: c.ativa,
        numEquipamentos: (c.colecao_equipments ?? []).length,
      }));
    // Histórico de contato (mais recentes primeiro).
    const { data: hist, count: totalHistorico } = await context.supabase
      .from("cliente_historico")
      .select("id, data, autor, texto, origem", { count: "exact" })
      .eq("cliente_id", data.id)
      .order("data", { ascending: false })
      .limit(500);
    return {
      cliente,
      equipamentos,
      projetos,
      historico: hist ?? [],
      totalHistorico: totalHistorico ?? 0,
    };
  });

/** Vincula/desvincula um projeto ao cliente. Ao vincular, os anúncios do projeto entram no cliente. */
export const setClienteProjeto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; colecaoId: string; vincular: boolean }) => ({
    clienteId: id(d?.clienteId),
    colecaoId: id(d?.colecaoId),
    vincular: d?.vincular === true,
  }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    if (!data.vincular) {
      // Só desfaz o vínculo do projeto; os anúncios continuam no cliente.
      const { error } = await context.supabase
        .from("cliente_colecoes")
        .delete()
        .eq("cliente_id", data.clienteId)
        .eq("colecao_id", data.colecaoId);
      if (error) throw new Error(error.message);
      return { adicionados: 0 };
    }
    const { error } = await context.supabase
      .from("cliente_colecoes")
      .upsert(
        { cliente_id: data.clienteId, colecao_id: data.colecaoId },
        { onConflict: "cliente_id,colecao_id", ignoreDuplicates: true },
      );
    if (error) throw new Error(error.message);
    const { data: itens, error: e2 } = await context.supabase
      .from("colecao_equipments")
      .select("equipment_id")
      .eq("colecao_id", data.colecaoId);
    if (e2) throw new Error(e2.message);
    const linhas = (itens ?? []).map((i) => ({
      cliente_id: data.clienteId,
      equipment_id: i.equipment_id as string,
    }));
    if (linhas.length) {
      const { error: e3 } = await context.supabase
        .from("cliente_equipamentos")
        .upsert(linhas, { onConflict: "cliente_id,equipment_id", ignoreDuplicates: true });
      if (e3) throw new Error(e3.message);
      await herdarLocalDoCliente(context.supabase, data.clienteId);
    }
    return { adicionados: linhas.length };
  });

type Supa = import("@supabase/supabase-js").SupabaseClient<
  import("@/integrations/supabase/types").Database
>;

/**
 * Equipamento do cliente sem estado/cidade herda o local do cliente.
 * Quem já tem local próprio não é alterado (dá para escrever outro local no anúncio).
 */
async function herdarLocalDoCliente(supabase: Supa, clienteId: string) {
  const { data: local } = await supabase
    .from("clientes")
    .select("cidade, estado")
    .eq("id", clienteId)
    .maybeSingle();
  if (!local?.estado) return;
  const { data: links } = await supabase
    .from("cliente_equipamentos")
    .select("equipments(id, cidade, estado)")
    .eq("cliente_id", clienteId);
  for (const l of links ?? []) {
    const e = l.equipments;
    if (!e) continue;
    const semEstado = !String(e.estado ?? "").trim();
    const semCidade = !String(e.cidade ?? "").trim();
    // Só completa cidade junto com o estado, para não misturar cidade de um lugar com UF de outro.
    if (!semEstado || !local.estado) continue;
    await supabase
      .from("equipments")
      .update({
        estado: local.estado,
        ...(semCidade && local.cidade ? { cidade: local.cidade } : {}),
      })
      .eq("id", e.id);
  }
}

export const saveCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string | undefined; values: ClienteInput }) => ({
    id: d?.id ? id(d.id) : undefined,
    values: validarCliente(d?.values),
  }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    if (data.id) {
      const { error } = await context.supabase
        .from("clientes")
        .update(data.values)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      await herdarLocalDoCliente(context.supabase, data.id);
      return { id: data.id };
    }
    const { data: row, error } = await context.supabase
      .from("clientes")
      .insert(data.values)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id as string };
  });

/** Cria um rascunho por item, já vinculado ao cliente e com a cidade/UF dele. */
export const createClienteDrafts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; itens: ItemLote[] }) => {
    if (!Array.isArray(d?.itens) || d.itens.length < 1 || d.itens.length > 200)
      throw new Error("Lista inválida (até 200 linhas).");
    return {
      clienteId: id(d.clienteId),
      itens: d.itens.map((i) => ({
        titulo: texto(i?.titulo, 200),
        descricao: texto(i?.descricao, 10000),
      })),
    };
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { data: cliente, error: e1 } = await context.supabase
      .from("clientes")
      .select("cidade, estado")
      .eq("id", data.clienteId)
      .single();
    if (e1) throw new Error(e1.message);
    const agora = new Date().toISOString();
    const { data: rows, error } = await context.supabase
      .from("equipments")
      .insert(
        data.itens.map((i) => ({
          titulo: i.titulo,
          descricao: i.descricao,
          fabricante: "Não informado",
          modelo: "Não informado",
          categoria: "outro",
          cidade: cliente.cidade,
          estado: cliente.estado ?? "",
          rascunho: true,
          publicado: false,
          aprovacao: "pendente",
          verificado: false,
          destaque: false,
          created_by: context.userId,
          updated_at: agora,
        })),
      )
      .select("id");
    if (error) throw new Error(error.message);
    const ids = (rows ?? []).map((r) => r.id as string);
    const { error: e2 } = await context.supabase
      .from("cliente_equipamentos")
      .insert(ids.map((equipment_id) => ({ cliente_id: data.clienteId, equipment_id })));
    if (e2) throw new Error(e2.message);
    return { ids };
  });

export const setClienteEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; equipmentId: string; vincular: boolean }) => ({
    clienteId: id(d?.clienteId),
    equipmentId: id(d?.equipmentId),
    vincular: Boolean(d?.vincular),
  }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const q = context.supabase.from("cliente_equipamentos");
    const { error } = data.vincular
      ? await q.upsert(
          { cliente_id: data.clienteId, equipment_id: data.equipmentId },
          { onConflict: "cliente_id,equipment_id", ignoreDuplicates: true },
        )
      : await q.delete().eq("cliente_id", data.clienteId).eq("equipment_id", data.equipmentId);
    if (error) throw new Error(error.message);
    if (data.vincular) await herdarLocalDoCliente(context.supabase, data.clienteId);
    return { ok: true };
  });

/** Publica em lote só os que passam na validação do botão Publicar. */
export const publishClienteEquipments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[] }) => {
    if (!Array.isArray(d?.ids) || d.ids.length < 1 || d.ids.length > 500)
      throw new Error("Seleção inválida");
    return { ids: [...new Set(d.ids.map(id))] };
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { data: rows, error } = await context.supabase
      .from("equipments")
      .select("id, titulo, setores, estado, cidade")
      .in("id", data.ids);
    if (error) throw new Error(error.message);
    const publicados: string[] = [];
    const pendentes: { id: string; titulo: string; faltas: string[] }[] = [];
    try {
      for (const r of rows ?? []) {
        // Sem local próprio: herda o do cliente antes de conferir.
        if (!String(r.estado ?? "").trim()) {
          const { data: l } = await context.supabase
            .from("cliente_equipamentos")
            .select("clientes(cidade, estado)")
            .eq("equipment_id", r.id)
            .limit(1)
            .maybeSingle();
          const c = l?.clientes;
          if (c?.estado) {
            const semCidade = !String(r.cidade ?? "").trim();
            await context.supabase
              .from("equipments")
              .update({ estado: c.estado, ...(semCidade && c.cidade ? { cidade: c.cidade } : {}) })
              .eq("id", r.id);
            r.estado = c.estado;
          }
        }
        const faltas = faltasParaPublicar(r).map((f) => f.label);
        if (faltas.length) {
          pendentes.push({ id: r.id, titulo: r.titulo || "Sem título", faltas });
          continue;
        }
        const { error: e } = await context.supabase
          .from("equipments")
          .update({
            rascunho: false,
            publicado: true,
            aprovacao: "aprovado",
            motivo_recusa: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", r.id);
        if (e) pendentes.push({ id: r.id, titulo: r.titulo || "Sem título", faltas: [e.message] });
        else publicados.push(r.id);
      }
    } finally {
      if (publicados.length) limparCacheCatalogo();
    }
    return { publicados, pendentes };
  });

/** Tira do ar em lote: volta a ser rascunho (nada é apagado). */
export const unpublishClienteEquipments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; ids: string[] }) => {
    if (!Array.isArray(d?.ids) || d.ids.length < 1 || d.ids.length > 500)
      throw new Error("Seleção inválida");
    return { clienteId: id(d?.clienteId), ids: [...new Set(d.ids.map(id))] };
  })
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    // Só mexe em anúncios vinculados a este cliente.
    const { data: links, error: e1 } = await context.supabase
      .from("cliente_equipamentos")
      .select("equipment_id")
      .eq("cliente_id", data.clienteId)
      .in("equipment_id", data.ids);
    if (e1) throw new Error(e1.message);
    const alvo = (links ?? []).map((l) => l.equipment_id as string);
    if (!alvo.length) return { despublicados: [] as string[] };
    const { error } = await context.supabase
      .from("equipments")
      .update({ publicado: false, rascunho: true, updated_at: new Date().toISOString() })
      .in("id", alvo);
    if (error) throw new Error(error.message);
    limparCacheCatalogo();
    return { despublicados: alvo };
  });

/** Cliente vinculado a um anúncio (para o aviso no editor). */
export const getEquipmentCliente = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { equipmentId: string }) => ({ equipmentId: id(d?.equipmentId) }))
  .handler(async ({ data, context }) => {
    if (!(await isAdminUser(context.supabase, context.userId))) return null;
    const { data: row } = await context.supabase
      .from("cliente_equipamentos")
      .select("clientes(id, nome)")
      .eq("equipment_id", data.equipmentId)
      .limit(1)
      .maybeSingle();
    return row?.clientes
      ? { id: row.clientes.id as string, nome: row.clientes.nome as string }
      : null;
  });

export interface ItemHistorico {
  data: string;
  autor: string | null;
  texto: string;
}

/** Grava notas ou mensagens importadas; repetidas (mesma data/autor/texto) são ignoradas. */
export const addClienteHistorico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { clienteId: string; origem: "manual" | "whatsapp"; itens: ItemHistorico[] }) => {
      if (!Array.isArray(d?.itens) || d.itens.length < 1 || d.itens.length > 20000)
        throw new Error("Nada para salvar.");
      const itens = d.itens
        .map((i) => ({
          data: new Date(String(i?.data ?? "")).toISOString(),
          autor: i?.autor ? String(i.autor).slice(0, 120) : null,
          texto: String(i?.texto ?? "")
            .slice(0, 20000)
            .trim(),
        }))
        .filter((i) => i.texto);
      return {
        clienteId: id(d?.clienteId),
        origem: d?.origem === "whatsapp" ? ("whatsapp" as const) : ("manual" as const),
        itens,
      };
    },
  )
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const linhas = data.itens.map((i) => ({
      cliente_id: data.clienteId,
      data: i.data,
      autor: i.autor,
      texto: i.texto,
      origem: data.origem,
      chave: `${i.data}|${i.autor ?? ""}|${i.texto.slice(0, 300)}`,
    }));
    let inseridos = 0;
    for (let k = 0; k < linhas.length; k += 500) {
      const { data: ok, error } = await context.supabase
        .from("cliente_historico")
        .upsert(linhas.slice(k, k + 500), {
          onConflict: "cliente_id,chave",
          ignoreDuplicates: true,
        })
        .select("id");
      if (error) throw new Error(error.message);
      inseridos += ok?.length ?? 0;
    }
    return { inseridos, repetidos: linhas.length - inseridos };
  });

export const deleteClienteHistorico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: id(d?.id) }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const { error } = await context.supabase.from("cliente_historico").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
