import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import {
  combina,
  digitosTelefone,
  ehCarteira,
  ehPerfil,
  ehSetor,
  NOME_CARTEIRA,
  type Carteira,
  type Perfil,
  type Setor,
} from "@/lib/base";

/**
 * Base Conecta: todos os contatos da Conecta (clientes e prospecção) com carteira,
 * tipo de produção, perfil, procuras, leads e histórico.
 * Todas veem a Base geral inteira (para pesquisar e não ligar duas vezes para a mesma empresa);
 * cada vendedora só edita, anota e manda mensagem nos contatos da carteira dela
 * (tudo pelo servidor, porque as tabelas são só da administradora no RLS).
 */

type Ctx = { supabase: Parameters<typeof isAdminUser>[0]; userId: string };
interface Acesso {
  sb: SupabaseClient;
  admin: boolean;
  carteira: Carteira | null;
  autor: string;
}

async function acessoBase(context: Ctx): Promise<Acesso> {
  if (await isAdminUser(context.supabase, context.userId))
    return { sb: context.supabase as unknown as SupabaseClient, admin: true, carteira: null, autor: "Marina" };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as unknown as SupabaseClient;
  const { data } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (!ehCarteira(slug)) throw new Error("Acesso negado");
  return { sb, admin: false, carteira: slug, autor: NOME_CARTEIRA[slug] };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(v: unknown): string {
  const s = String(v ?? "");
  if (!UUID.test(s)) throw new Error("Identificador inválido.");
  return s;
}
const txt = (v: unknown, max = 500) => {
  const s = typeof v === "string" ? v.trim().slice(0, max) : "";
  return s || null;
};

/** Garante que a vendedora só mexe em contato da carteira dela. */
async function contatoPermitido(a: Acesso, id: string) {
  const { data, error } = await a.sb.from("contatos").select("id, carteira").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Contato não encontrado.");
  if (!a.admin && (data as { carteira: string }).carteira !== a.carteira) throw new Error("Acesso negado");
}

async function registrar(sb: SupabaseClient, contatoId: string, tipo: string, texto: string, autor: string) {
  await sb.from("contato_eventos").insert({ contato_id: contatoId, tipo, texto, autor });
}

/** Lê todas as linhas (o banco devolve no máximo 1.000 por vez). */
async function todas<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const saida: T[] = [];
  for (let de = 0; de < 50000; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as T[];
    saida.push(...linhas);
    if (linhas.length < 1000) break;
  }
  return saida;
}

export interface ContatoLista {
  id: string;
  nome: string | null;
  empresa: string | null;
  telefone: string | null;
  email: string | null;
  cargo: string | null;
  linkedin: boolean;
  contatoChave: boolean;
  cidade: string | null;
  estado: string | null;
  setor: Setor | null;
  perfil: Perfil | null;
  carteira: Carteira;
  vendeNoSite: boolean;
  leadsAbertos: number;
  procuras: string[];
  ultimo: { em: string; autor: string | null; texto: string } | null;
}

export const listContatos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ contatos: ContatoLista[]; admin: boolean; carteira: Carteira | null }> => {
    const a = await acessoBase(context);
    const contatos = await todas<Record<string, unknown>>((de, ate) => {
      let q = a.sb
        .from("contatos")
        .select("id, nome, empresa, telefone, email, cargo, linkedin_url, contato_chave, cidade, estado, setor, perfil, carteira")
        .order("id")
        .range(de, ate);
      return q;
    });
    const [eventos, procuras, leads, clientes] = await Promise.all([
      todas<{ contato_id: string; texto: string | null; autor: string | null; created_at: string; tipo: string }>((de, ate) =>
        a.sb
          .from("contato_eventos")
          .select("contato_id, tipo, texto, autor, created_at")
          .order("created_at", { ascending: false })
          .range(de, ate),
      ),
      todas<{ contato_id: string; descricao: string }>((de, ate) =>
        a.sb.from("contato_procuras").select("contato_id, descricao").eq("status", "aberta").range(de, ate),
      ),
      todas<{ contato_id: string }>((de, ate) =>
        a.sb.from("contato_leads").select("contato_id").eq("status", "aberto").range(de, ate),
      ),
      todas<{ contato_id: string | null; cliente_equipamentos: { equipments: { publicado: boolean | null; status: string | null } | null }[] | null }>(
        (de, ate) =>
          a.sb
            .from("clientes")
            .select("contato_id, cliente_equipamentos(equipments(publicado, status))")
            .not("contato_id", "is", null)
            .range(de, ate),
      ),
    ]);
    const ultimo = new Map<string, ContatoLista["ultimo"]>();
    for (const e of eventos)
      if (!ultimo.has(e.contato_id)) ultimo.set(e.contato_id, { em: e.created_at, autor: e.autor, texto: e.texto ?? "" });
    const proc = new Map<string, string[]>();
    for (const p of procuras) proc.set(p.contato_id, [...(proc.get(p.contato_id) ?? []), p.descricao]);
    const nLeads = new Map<string, number>();
    for (const l of leads) nLeads.set(l.contato_id, (nLeads.get(l.contato_id) ?? 0) + 1);
    const vende = new Set<string>();
    for (const c of clientes)
      if (
        c.contato_id &&
        (c.cliente_equipamentos ?? []).some((ce) => ce.equipments?.publicado && ce.equipments.status !== "vendido")
      )
        vende.add(c.contato_id);

    return {
      admin: a.admin,
      carteira: a.carteira,
      contatos: contatos.map((c) => {
        const id = c.id as string;
        return {
          id,
          nome: (c.nome as string | null) ?? null,
          empresa: (c.empresa as string | null) ?? null,
          telefone: (c.telefone as string | null) ?? null,
          email: (c.email as string | null) ?? null,
          cargo: (c.cargo as string | null) ?? null,
          linkedin: !!c.linkedin_url,
          contatoChave: c.contato_chave === true,
          cidade: (c.cidade as string | null) ?? null,
          estado: (c.estado as string | null) ?? null,
          setor: ehSetor(c.setor) ? c.setor : null,
          perfil: ehPerfil(c.perfil) ? c.perfil : null,
          carteira: ehCarteira(c.carteira) ? c.carteira : "marina",
          vendeNoSite: vende.has(id),
          leadsAbertos: nLeads.get(id) ?? 0,
          procuras: proc.get(id) ?? [],
          ultimo: ultimo.get(id) ?? null,
        };
      }),
    };
  });

export interface ContatoFicha {
  id: string;
  nome: string | null;
  empresa: string | null;
  cargo: string | null;
  telefone: string | null;
  email: string | null;
  site_url: string | null;
  linkedin_url: string | null;
  cidade: string | null;
  estado: string | null;
  setor: Setor | null;
  segmento: string | null;
  perfil: Perfil | null;
  carteira: Carteira;
  contato_chave: boolean;
  observacoes: string | null;
  created_at: string;
}

export interface FichaCompleta {
  contato: ContatoFicha;
  admin: boolean;
  /** Administradora ou dona da carteira: edita, anota e manda mensagem. As demais só veem. */
  podeEditar: boolean;
  vendeNoSite: { id: string; titulo: string }[];
  ligadoA: { tipo: "Prospecção" | "Cliente"; titulo: string; clienteId?: string }[];
  procuras: {
    id: string;
    descricao: string;
    status: "aberta" | "avisado" | "atendida" | "cancelada";
    autor: string | null;
    created_at: string;
    compativeis: { id: string; titulo: string }[];
    /** Item de uma lista de orçamento (fica no quadro da lista, não na lista simples). */
    lista: string | null;
  }[];
  leads: {
    id: string;
    equipment: { id: string; titulo: string } | null;
    observacao: string | null;
    status: "aberto" | "venda" | "nao_avancou";
    autor: string | null;
    created_at: string;
  }[];
  eventos: { id: string; tipo: string; texto: string | null; autor: string | null; created_at: string }[];
  anuncios: { id: string; titulo: string }[];
  /** Outras fichas da mesma empresa (pessoas e a ficha da empresa). */
  daEmpresa: { id: string; nome: string | null; cargo: string | null; contato_chave: boolean; carteira: Carteira }[];
}

export const getContato = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: uuid(d?.id) }))
  .handler(async ({ data, context }): Promise<FichaCompleta> => {
    const a = await acessoBase(context);
    const [c, pr, ld, ev, pros, cl, eqs] = await Promise.all([
      a.sb.from("contatos").select("*").eq("id", data.id).single(),
      a.sb
        .from("contato_procuras")
        .select("id, descricao, status, autor, created_at, descartados, lista")
        .eq("contato_id", data.id)
        .order("created_at", { ascending: false }),
      a.sb
        .from("contato_leads")
        .select("id, equipment_id, observacao, status, autor, created_at")
        .eq("contato_id", data.id)
        .order("created_at", { ascending: false }),
      a.sb
        .from("contato_eventos")
        .select("id, tipo, texto, autor, created_at")
        .eq("contato_id", data.id)
        .order("created_at", { ascending: false })
        .limit(200),
      a.sb.from("prospeccao").select("equipment_id").eq("contato_id", data.id),
      a.sb.from("clientes").select("id, nome, cliente_equipamentos(equipments(id, titulo, publicado, status))").eq("contato_id", data.id),
      a.sb
        .from("equipments")
        .select("id, titulo, publicado, status, created_at")
        .eq("publicado", true)
        .neq("status", "vendido")
        .order("created_at", { ascending: false })
        .limit(1000),
    ]);
    for (const r of [c, pr, ld, ev, pros, cl, eqs]) if (r.error) throw new Error(r.error.message);
    const empresaNome = String((c.data as { empresa?: string | null }).empresa ?? "").trim();
    const { data: mesmas } = empresaNome
      ? await a.sb
          .from("contatos")
          .select("id, nome, cargo, contato_chave, carteira")
          .ilike("empresa", empresaNome.replace(/[%_]/g, ""))
          .neq("id", data.id)
          .limit(30)
      : { data: [] };
    const anuncios = ((eqs.data ?? []) as { id: string; titulo: string | null; created_at: string }[]).map((e) => ({
      id: e.id,
      titulo: e.titulo ?? "Equipamento",
      created_at: e.created_at,
    }));
    const tituloDe = new Map(anuncios.map((e) => [e.id, e.titulo]));

    const ligadoA: FichaCompleta["ligadoA"] = [];
    const vendeNoSite: FichaCompleta["vendeNoSite"] = [];
    const vistos = new Set<string>();
    for (const p of (pros.data ?? []) as { equipment_id: string | null }[]) {
      if (!p.equipment_id || vistos.has(p.equipment_id)) continue;
      vistos.add(p.equipment_id);
      ligadoA.push({ tipo: "Prospecção", titulo: tituloDe.get(p.equipment_id) ?? "Anúncio" });
    }
    type Cl = { id: string; nome: string; cliente_equipamentos: { equipments: { id: string; titulo: string | null; publicado: boolean | null; status: string | null } | null }[] | null };
    for (const k of (cl.data ?? []) as Cl[]) {
      ligadoA.push({ tipo: "Cliente", titulo: k.nome, clienteId: k.id });
      for (const ce of k.cliente_equipamentos ?? [])
        if (ce.equipments?.publicado && ce.equipments.status !== "vendido")
          vendeNoSite.push({ id: ce.equipments.id, titulo: ce.equipments.titulo ?? "Equipamento" });
    }

    type Pr = { id: string; descricao: string; status: FichaCompleta["procuras"][number]["status"]; autor: string | null; created_at: string; descartados: string[] | null; lista: string | null };
    const procuras = ((pr.data ?? []) as Pr[]).map((p) => ({
      id: p.id,
      descricao: p.descricao,
      status: p.status,
      autor: p.autor,
      created_at: p.created_at,
      lista: p.lista ?? null,
      compativeis:
        p.status === "aberta" && !p.lista
          ? anuncios
              .filter((e) => !(p.descartados ?? []).includes(e.id) && combina(p.descricao, e.titulo))
              .slice(0, 5)
              .map((e) => ({ id: e.id, titulo: e.titulo }))
          : [],
    }));
    type Ld = { id: string; equipment_id: string | null; observacao: string | null; status: FichaCompleta["leads"][number]["status"]; autor: string | null; created_at: string };
    const leads = ((ld.data ?? []) as Ld[]).map((l) => ({
      id: l.id,
      equipment: l.equipment_id ? { id: l.equipment_id, titulo: tituloDe.get(l.equipment_id) ?? "Anúncio" } : null,
      observacao: l.observacao,
      status: l.status,
      autor: l.autor,
      created_at: l.created_at,
    }));
    const row = c.data as Record<string, unknown>;
    return {
      admin: a.admin,
      podeEditar: a.admin || row.carteira === a.carteira,
      contato: {
        id: row.id as string,
        nome: (row.nome as string | null) ?? null,
        empresa: (row.empresa as string | null) ?? null,
        cargo: (row.cargo as string | null) ?? null,
        telefone: (row.telefone as string | null) ?? null,
        email: (row.email as string | null) ?? null,
        site_url: (row.site_url as string | null) ?? null,
        linkedin_url: (row.linkedin_url as string | null) ?? null,
        cidade: (row.cidade as string | null) ?? null,
        estado: (row.estado as string | null) ?? null,
        setor: ehSetor(row.setor) ? row.setor : null,
        segmento: (row.segmento as string | null) ?? null,
        perfil: ehPerfil(row.perfil) ? row.perfil : null,
        carteira: ehCarteira(row.carteira) ? row.carteira : "marina",
        contato_chave: row.contato_chave === true,
        observacoes: (row.observacoes as string | null) ?? null,
        created_at: row.created_at as string,
      },
      vendeNoSite,
      ligadoA,
      procuras,
      leads,
      eventos: (ev.data ?? []) as FichaCompleta["eventos"],
      anuncios: anuncios.map(({ id, titulo }) => ({ id, titulo })),
      daEmpresa: ((mesmas ?? []) as { id: string; nome: string | null; cargo: string | null; contato_chave: boolean | null; carteira: string }[]).map((m) => ({
        id: m.id,
        nome: m.nome,
        cargo: m.cargo,
        contato_chave: m.contato_chave === true,
        carteira: ehCarteira(m.carteira) ? m.carteira : "marina",
      })),
    };
  });

export interface DadosContato {
  nome?: string;
  empresa?: string;
  cargo?: string;
  telefone?: string;
  email?: string;
  site_url?: string;
  linkedin_url?: string;
  cidade?: string;
  estado?: string;
  setor?: string | null;
  segmento?: string;
  perfil?: string | null;
  carteira?: string;
  contato_chave?: boolean;
  observacoes?: string;
}

function limparDados(d: DadosContato) {
  return {
    nome: txt(d.nome, 120),
    empresa: txt(d.empresa, 160),
    cargo: txt(d.cargo, 120),
    telefone: txt(d.telefone, 40),
    email: txt(d.email, 160),
    site_url: txt(d.site_url, 300),
    linkedin_url: txt(d.linkedin_url, 300),
    cidade: txt(d.cidade, 80),
    estado: txt(d.estado, 2)?.toUpperCase() ?? null,
    setor: ehSetor(d.setor) ? d.setor : null,
    segmento: txt(d.segmento, 200),
    perfil: ehPerfil(d.perfil) ? d.perfil : null,
    observacoes: txt(d.observacoes, 4000),
    ...(typeof d.contato_chave === "boolean" ? { contato_chave: d.contato_chave } : {}),
  };
}

/** Procura um contato com o mesmo telefone ou e-mail (para não duplicar). */
export const acharDuplicado = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telefone?: string; email?: string; empresa?: string }) => ({
    telefone: digitosTelefone(d?.telefone).slice(-11),
    email: String(d?.email ?? "").trim().toLowerCase().slice(0, 160),
    empresa: String(d?.empresa ?? "").trim().slice(0, 160),
  }))
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    const achados: { id: string; nome: string | null; empresa: string | null; carteira: Carteira; motivo: string }[] = [];
    const ver = (rows: unknown, motivo: string) => {
      for (const r of (rows ?? []) as { id: string; nome: string | null; empresa: string | null; carteira: string }[])
        if (!achados.some((x) => x.id === r.id))
          achados.push({ id: r.id, nome: r.nome, empresa: r.empresa, carteira: ehCarteira(r.carteira) ? r.carteira : "marina", motivo });
    };
    if (data.telefone.length >= 10) {
      const fim = data.telefone.slice(-8);
      const { data: rows } = await sb.from("contatos").select("id, nome, empresa, carteira, telefone").ilike("telefone", `%${fim.slice(0, 4)}%${fim.slice(4)}%`).limit(5);
      ver(rows, "mesmo telefone");
    }
    if (data.email) {
      const { data: rows } = await sb.from("contatos").select("id, nome, empresa, carteira").ilike("email", data.email).limit(5);
      ver(rows, "mesmo e-mail");
    }
    if (data.empresa.length >= 4) {
      const { data: rows } = await sb.from("contatos").select("id, nome, empresa, carteira").ilike("empresa", data.empresa).limit(5);
      ver(rows, "mesma empresa");
    }
    // Todas abrem a ficha (só a dona da carteira edita).
    void a;
    return achados.map((x) => ({ ...x, podeAbrir: true }));
  });

export const criarContato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { dados: DadosContato; procura?: string; origem?: string }) => ({
    dados: d?.dados ?? {},
    procura: txt(d?.procura, 500),
    origem: txt(d?.origem, 200),
  }))
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    const campos = limparDados(data.dados);
    if (!campos.nome && !campos.empresa && !campos.telefone) throw new Error("Informe pelo menos nome, empresa ou telefone.");
    const carteira: Carteira = a.carteira ?? (ehCarteira(data.dados.carteira) ? data.dados.carteira : "marina");
    const { data: novo, error } = await a.sb
      .from("contatos")
      .insert({ ...campos, carteira })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    const id = (novo as { id: string }).id;
    await registrar(a.sb, id, "origem", data.origem ? `Cadastrado por ${a.autor}: ${data.origem}` : `Cadastrado por ${a.autor}`, a.autor);
    if (data.procura) {
      await a.sb.from("contato_procuras").insert({ contato_id: id, descricao: data.procura, autor: a.autor });
      await registrar(a.sb, id, "procura", `Registrou procura: ${data.procura}`, a.autor);
    }
    return { id };
  });

const ROTULO: Record<string, string> = {
  nome: "nome",
  empresa: "empresa",
  cargo: "cargo",
  telefone: "telefone",
  email: "e-mail",
  site_url: "site",
  linkedin_url: "LinkedIn",
  cidade: "cidade",
  estado: "UF",
  setor: "tipo de produção",
  segmento: "segmento",
  perfil: "perfil",
  observacoes: "observações",
  contato_chave: "contato-chave",
};

export const saveContato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; dados: DadosContato }) => ({ id: uuid(d?.id), dados: d?.dados ?? {} }))
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    await contatoPermitido(a, data.id);
    const { data: antes } = await a.sb.from("contatos").select("*").eq("id", data.id).single();
    const campos = limparDados(data.dados);
    const mudou = Object.keys(campos).filter(
      (k) => k in data.dados && ((antes as Record<string, unknown>)?.[k] ?? null) !== (campos as Record<string, unknown>)[k],
    );
    const update: Record<string, unknown> = {};
    for (const k of mudou) update[k] = (campos as Record<string, unknown>)[k];
    // Só a administradora troca a carteira.
    let novaCarteira: Carteira | null = null;
    if (a.admin && ehCarteira(data.dados.carteira) && data.dados.carteira !== (antes as { carteira: string }).carteira) {
      novaCarteira = data.dados.carteira;
      update.carteira = novaCarteira;
    }
    if (!Object.keys(update).length) return { ok: true };
    const { error } = await a.sb.from("contatos").update(update).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (novaCarteira)
      await registrar(
        a.sb,
        data.id,
        "carteira",
        `Carteira passou de ${NOME_CARTEIRA[(antes as { carteira: Carteira }).carteira] ?? "?"} para ${NOME_CARTEIRA[novaCarteira]}`,
        a.autor,
      );
    const outros = mudou.map((k) => ROTULO[k] ?? k);
    if (outros.length) await registrar(a.sb, data.id, "edicao", `Atualizou ${outros.join(", ")}`, a.autor);
    return { ok: true };
  });

export const anotarContato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; texto: string }) => {
    const texto = txt(d?.texto, 2000);
    if (!texto) throw new Error("Escreva a anotação.");
    return { id: uuid(d?.id), texto };
  })
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    await contatoPermitido(a, data.id);
    await registrar(a.sb, data.id, "nota", data.texto, a.autor);
    return { ok: true };
  });

export const addProcura = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; descricao: string }) => {
    const descricao = txt(d?.descricao, 500);
    if (!descricao) throw new Error("Escreva o que o cliente procura.");
    return { id: uuid(d?.id), descricao };
  })
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    await contatoPermitido(a, data.id);
    const { error } = await a.sb.from("contato_procuras").insert({ contato_id: data.id, descricao: data.descricao, autor: a.autor });
    if (error) throw new Error(error.message);
    await registrar(a.sb, data.id, "procura", `Registrou procura: ${data.descricao}`, a.autor);
    return { ok: true };
  });

export const atualizarProcura = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { id: string; acao: "avisado" | "atendida" | "cancelada" | "reabrir" | "nao_serve"; equipmentId?: string }) => {
      if (!["avisado", "atendida", "cancelada", "reabrir", "nao_serve"].includes(d?.acao)) throw new Error("Ação inválida.");
      return { id: uuid(d?.id), acao: d.acao, equipmentId: d.equipmentId ? uuid(d.equipmentId) : null };
    },
  )
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    const { data: p, error } = await a.sb
      .from("contato_procuras")
      .select("id, contato_id, descricao, descartados")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!p) throw new Error("Procura não encontrada.");
    const proc = p as { id: string; contato_id: string; descricao: string; descartados: string[] | null };
    await contatoPermitido(a, proc.contato_id);
    const agora = new Date().toISOString();
    if (data.acao === "nao_serve") {
      if (!data.equipmentId) throw new Error("Anúncio não informado.");
      await a.sb
        .from("contato_procuras")
        .update({ descartados: [...new Set([...(proc.descartados ?? []), data.equipmentId])], atualizado_em: agora })
        .eq("id", proc.id);
      return { ok: true };
    }
    const status = data.acao === "reabrir" ? "aberta" : data.acao;
    const { error: e2 } = await a.sb
      .from("contato_procuras")
      .update({ status, equipment_id: data.equipmentId, atualizado_em: agora })
      .eq("id", proc.id);
    if (e2) throw new Error(e2.message);
    const frase = { avisado: "Avisou sobre", atendida: "Procura atendida", cancelada: "Procura cancelada", reabrir: "Procura reaberta" }[data.acao];
    await registrar(a.sb, proc.contato_id, "procura", `${frase}: ${proc.descricao}`, a.autor);
    return { ok: true };
  });

export const addLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; equipmentId?: string | null; observacao?: string }) => ({
    id: uuid(d?.id),
    equipmentId: d?.equipmentId ? uuid(d.equipmentId) : null,
    observacao: txt(d?.observacao, 1000),
  }))
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    await contatoPermitido(a, data.id);
    const { error } = await a.sb
      .from("contato_leads")
      .insert({ contato_id: data.id, equipment_id: data.equipmentId, observacao: data.observacao, autor: a.autor });
    if (error) throw new Error(error.message);
    let titulo = "";
    if (data.equipmentId) {
      const { data: e } = await a.sb.from("equipments").select("titulo").eq("id", data.equipmentId).maybeSingle();
      titulo = (e as { titulo?: string } | null)?.titulo ?? "";
    }
    await registrar(a.sb, data.id, "lead", `Marcou como Lead${titulo ? ` (${titulo})` : ""}`, a.autor);
    return { ok: true };
  });

export const fecharLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: "venda" | "nao_avancou" | "aberto" }) => {
    if (!["venda", "nao_avancou", "aberto"].includes(d?.status)) throw new Error("Situação inválida.");
    return { id: uuid(d?.id), status: d.status };
  })
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    const { data: l, error } = await a.sb.from("contato_leads").select("contato_id").eq("id", data.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!l) throw new Error("Lead não encontrado.");
    const contatoId = (l as { contato_id: string }).contato_id;
    await contatoPermitido(a, contatoId);
    const { error: e2 } = await a.sb
      .from("contato_leads")
      .update({ status: data.status, fechado_em: data.status === "aberto" ? null : new Date().toISOString() })
      .eq("id", data.id);
    if (e2) throw new Error(e2.message);
    const frase = { venda: "Lead virou venda", nao_avancou: "Lead não avançou", aberto: "Lead reaberto" }[data.status];
    await registrar(a.sb, contatoId, "lead", frase, a.autor);
    return { ok: true };
  });

/** Registro do WhatsApp aberto pelo painel (quem, para quem, quando). Liga à ficha pelo telefone. */
export const registrarEnvioWhats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telefone: string; texto: string; contatoId?: string | null }) => ({
    telefone: digitosTelefone(d?.telefone).slice(0, 20),
    texto: String(d?.texto ?? "").slice(0, 4000),
    contatoId: d?.contatoId && UUID.test(d.contatoId) ? d.contatoId : null,
  }))
  .handler(async ({ data, context }) => {
    const a = await acessoBase(context);
    if (data.telefone.length < 10) return { ok: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    let contatoId = data.contatoId;
    if (!contatoId) {
      const fim = data.telefone.slice(-8);
      const { data: rows } = await sb
        .from("contatos")
        .select("id, carteira")
        .ilike("telefone", `%${fim.slice(0, 4)}%${fim.slice(4)}%`)
        .limit(1);
      contatoId = ((rows ?? []) as { id: string }[])[0]?.id ?? null;
    }
    await sb.from("whatsapp_envios").insert({ contato_id: contatoId, telefone: data.telefone, texto: data.texto, autor: a.autor });
    if (contatoId) {
      const resumo = data.texto.replace(/^\*[^*]+\*\s*/, "").replace(/\s+/g, " ").slice(0, 140);
      await registrar(sb, contatoId, "whatsapp", `Enviou WhatsApp: ${resumo}`, a.autor);
    }
    return { ok: true };
  });

export interface EnvioWhats {
  id: string;
  telefone: string;
  texto: string | null;
  autor: string | null;
  created_at: string;
  contato: { id: string; nome: string | null; empresa: string | null } | null;
}

export const listEnviosWhats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<EnvioWhats[]> => {
    const a = await acessoBase(context);
    let q = a.sb
      .from("whatsapp_envios")
      .select("id, telefone, texto, autor, created_at, contatos(id, nome, empresa)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (!a.admin) q = q.eq("autor", a.autor);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as (Omit<EnvioWhats, "contato"> & { contatos: EnvioWhats["contato"] })[]).map((r) => ({
      id: r.id,
      telefone: r.telefone,
      texto: r.texto,
      autor: r.autor,
      created_at: r.created_at,
      contato: r.contatos ?? null,
    }));
  });

export interface QuemWhats {
  tipo: "Contato" | "Cliente";
  id: string;
  nome: string | null;
  empresa: string | null;
  carteira: Carteira | null;
}

/**
 * Quem é quem no WhatsApp: liga cada telefone das conversas a um contato da Base geral
 * ou a um cliente (compara os 8 últimos dígitos, para não depender de DDI/9º dígito).
 */
export const nomesWhats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telefones: string[] }) => ({
    telefones: (Array.isArray(d?.telefones) ? d.telefones : []).map((t) => digitosTelefone(t)).filter((t) => t.length >= 8).slice(0, 500),
  }))
  .handler(async ({ data, context }): Promise<Record<string, QuemWhats>> => {
    await acessoBase(context);
    if (!data.telefones.length) return {};
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    const [contatos, clientes] = await Promise.all([
      todas<{ id: string; nome: string | null; empresa: string | null; telefone: string | null; carteira: string | null }>((de, ate) =>
        sb.from("contatos").select("id, nome, empresa, telefone, carteira").not("telefone", "is", null).range(de, ate),
      ),
      todas<{ id: string; nome: string | null; telefone: string | null; contato_nome: string | null }>((de, ate) =>
        sb.from("clientes").select("id, nome, telefone, contato_nome").not("telefone", "is", null).range(de, ate),
      ),
    ]);
    const fim = (t: string | null) => digitosTelefone(t).slice(-8);
    const porFim = new Map<string, QuemWhats>();
    // Cliente primeiro; contato da Base sobrescreve (tem nome da pessoa e carteira).
    for (const c of clientes) {
      const f = fim(c.telefone);
      if (f.length === 8) porFim.set(f, { tipo: "Cliente", id: c.id, nome: c.contato_nome || c.nome, empresa: c.contato_nome ? c.nome : null, carteira: null });
    }
    for (const c of contatos) {
      const f = fim(c.telefone);
      if (f.length !== 8) continue;
      const cliente = porFim.get(f);
      porFim.set(f, {
        tipo: cliente?.tipo === "Cliente" ? "Cliente" : "Contato",
        id: c.id,
        nome: c.nome,
        empresa: c.empresa ?? cliente?.empresa ?? null,
        carteira: ehCarteira(c.carteira) ? c.carteira : null,
      });
    }
    const saida: Record<string, QuemWhats> = {};
    for (const t of data.telefones) {
      const q = porFim.get(t.slice(-8));
      if (q) saida[t] = q;
    }
    return saida;
  });
