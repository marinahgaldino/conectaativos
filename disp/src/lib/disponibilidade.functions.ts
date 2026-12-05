import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";
import { limparCacheCatalogo } from "@/lib/catalogo-cache";
import { fotoPublica, podeSerPublica } from "@/lib/foto-publica";

/**
 * Confirmação de disponibilidade pelos donos dos equipamentos.
 * O dono recebe (WhatsApp) um link /confirmar/<token>, sem login. Ele marca só os vendidos;
 * os demais ficam confirmados como disponíveis. Vendido sai do site na hora e guarda como
 * o anúncio estava, para o painel poder Desfazer.
 * Tabelas: disponibilidade_pedidos, disponibilidade_respostas (RLS só admin; aqui o servidor usa a chave de serviço).
 */

const VALIDADE_DIAS = 30;
const tokenOk = (t: unknown) => (typeof t === "string" && /^[0-9a-f]{32}$/.test(t) ? t : null);
const uuid = (v: unknown) => {
  const s = String(v ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new Error("Identificador inválido");
  return s;
};

type Admin = SupabaseClient;
// Tabelas novas ainda não estão no types.ts gerado: usa o cliente sem tipos (como em email.server.ts).
async function admin(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin;
}

function capaDe(imagem: string | null, fotos: unknown): string | null {
  const p = imagem || (Array.isArray(fotos) ? (fotos[0] as string | undefined) : undefined) || null;
  if (!p) return null;
  if (p.startsWith("http")) return p;
  return podeSerPublica(p) ? fotoPublica(p) : null;
}

interface EquipRow {
  id: string; titulo: string | null; fabricante: string | null; modelo: string | null;
  imagem: string | null; fotos: unknown; created_at: string;
}

/** Equipamentos do cliente que estão no site agora. */
async function itensNoSite(sb: Admin, clienteId: string) {
  const { data, error } = await sb
    .from("cliente_equipamentos")
    .select("equipments!inner(id, titulo, fabricante, modelo, imagem, fotos, created_at, publicado, rascunho, status)")
    .eq("cliente_id", clienteId)
    .eq("equipments.publicado", true)
    .eq("equipments.rascunho", false)
    .neq("equipments.status", "vendido");
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((l: { equipments: unknown }) => l.equipments as EquipRow | null)
    .filter((e: EquipRow | null): e is EquipRow => !!e)
    .map((e: EquipRow) => ({
      id: e.id,
      titulo: e.titulo?.trim() || `${e.fabricante ?? ""} ${e.modelo ?? ""}`.trim() || "Equipamento",
      capa: capaDe(e.imagem, e.fotos),
      desde: e.created_at,
    }))
    .sort((a: { titulo: string }, b: { titulo: string }) => a.titulo.localeCompare(b.titulo, "pt-BR"));
}

async function pedidoPorToken(sb: Admin, token: string) {
  const { data } = await sb
    .from("disponibilidade_pedidos")
    .select("id, cliente_id, enviado_em, respondido_em, clientes(nome, contato_nome)")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  const vencido = Date.now() - new Date(data.enviado_em).getTime() > VALIDADE_DIAS * 86400_000;
  return { ...data, vencido };
}

/* ---------------- Página pública do dono (sem login) ---------------- */

export const abrirConfirmacao = createServerFn({ method: "GET" })
  .inputValidator((d: { token: string }) => ({ token: tokenOk(d?.token) }))
  .handler(async ({ data }) => {
    if (!data.token) return { estado: "invalido" as const };
    const supabaseAdmin = await admin();
    const p = await pedidoPorToken(supabaseAdmin, data.token);
    if (!p) return { estado: "invalido" as const };
    if (p.vencido) return { estado: "vencido" as const };
    const c = p.clientes as { nome: string; contato_nome: string | null } | null;
    const nome = (c?.contato_nome || c?.nome || "").trim().split(/\s+/)[0] || "";
    const itens = await itensNoSite(supabaseAdmin, p.cliente_id);
    return { estado: "ok" as const, nome, respondidoEm: p.respondido_em, itens };
  });

export const responderConfirmacao = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; vendidos: string[] }) => ({
    token: tokenOk(d?.token),
    vendidos: Array.isArray(d?.vendidos) ? [...new Set(d.vendidos.map(uuid))].slice(0, 500) : [],
  }))
  .handler(async ({ data }) => {
    if (!data.token) throw new Error("Link inválido.");
    const sb = await admin();
    const p = await pedidoPorToken(sb, data.token);
    if (!p) throw new Error("Link inválido.");
    if (p.vencido) throw new Error("Este link venceu. Peça um novo para a Conecta Ativos.");
    const itens = await itensNoSite(sb, p.cliente_id);
    const doDono = new Set(itens.map((i: { id: string }) => i.id));
    const vendidos = data.vendidos.filter((id) => doDono.has(id));
    const agora = new Date().toISOString();

    if (vendidos.length) {
      const { data: antes, error } = await sb
        .from("equipments")
        .select("id, status, publicado, destaque, destaque_ordem")
        .in("id", vendidos);
      if (error) throw new Error(error.message);
      const { error: e2 } = await sb
        .from("equipments")
        .update({ status: "vendido", publicado: false, destaque: false, destaque_ordem: null, updated_at: agora })
        .in("id", vendidos);
      if (e2) throw new Error(e2.message);
      await sb.from("disponibilidade_respostas").insert(
        ((antes ?? []) as { id: string; status: string; publicado: boolean; destaque: boolean; destaque_ordem: number | null }[]).map((a) => ({
          pedido_id: p.id,
          cliente_id: p.cliente_id,
          equipment_id: a.id,
          resposta: "vendido",
          anterior: { status: a.status, publicado: a.publicado, destaque: a.destaque, destaque_ordem: a.destaque_ordem },
        })),
      );
      limparCacheCatalogo();
    }
    const disponiveis = itens.filter((i: { id: string }) => !vendidos.includes(i.id));
    if (disponiveis.length) {
      await sb.from("disponibilidade_respostas").insert(
        disponiveis.map((i: { id: string }) => ({ pedido_id: p.id, cliente_id: p.cliente_id, equipment_id: i.id, resposta: "disponivel" })),
      );
    }
    await sb.from("disponibilidade_pedidos").update({ respondido_em: agora }).eq("id", p.id);
    return { vendidos: vendidos.length, disponiveis: disponiveis.length };
  });

/* ---------------- Painel (ficha do cliente) ---------------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function exigirAdmin(context: { supabase: any; userId: string }) {
  if (!(await isAdminUser(context.supabase, context.userId))) throw new Error("Acesso negado");
}

export const statusDisponibilidade = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string }) => ({ clienteId: uuid(d?.clienteId) }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const sb = await admin();
    const [{ data: cli }, { data: pedidos }, { data: resp }] = await Promise.all([
      sb.from("clientes").select("lembrete_disponibilidade, lembrete_desde, telefone").eq("id", data.clienteId).maybeSingle(),
      sb
        .from("disponibilidade_pedidos")
        .select("id, enviado_em, envio_status, envio_erro, respondido_em, origem")
        .eq("cliente_id", data.clienteId)
        .order("enviado_em", { ascending: false })
        .limit(1),
      sb
        .from("disponibilidade_respostas")
        .select("id, equipment_id, resposta, created_at, desfeito_em, equipments(titulo, fabricante, modelo)")
        .eq("cliente_id", data.clienteId)
        .order("created_at", { ascending: false })
        .limit(300),
    ]);
    const ultimo = (pedidos?.[0] ?? null) as { id: string; enviado_em: string; envio_status: string; envio_erro: string | null; respondido_em: string | null; origem: string } | null;
    const base = ultimo ? new Date(ultimo.enviado_em) : new Date(cli?.lembrete_desde ?? Date.now());
    const proximo = new Date(base.getTime() + 15 * 86400_000).toISOString();
    // Última resposta válida por equipamento.
    const porEquip: Record<string, { resposta: string; em: string }> = {};
    type Resp = { id: string; equipment_id: string; resposta: string; created_at: string; desfeito_em: string | null; equipments: unknown };
    const lista = (resp ?? []) as Resp[];
    for (const r of lista) {
      if (r.desfeito_em || porEquip[r.equipment_id]) continue;
      porEquip[r.equipment_id] = { resposta: r.resposta, em: r.created_at };
    }
    // Vendidos marcados pelo dono nos últimos 30 dias (com Desfazer).
    const limite = Date.now() - 30 * 86400_000;
    const vendidosRecentes = lista
      .filter((r) => r.resposta === "vendido" && !r.desfeito_em && new Date(r.created_at).getTime() > limite)
      .map((r) => {
        const e = r.equipments as { titulo: string | null; fabricante: string | null; modelo: string | null } | null;
        return {
          id: r.id,
          em: r.created_at,
          titulo: e?.titulo?.trim() || `${e?.fabricante ?? ""} ${e?.modelo ?? ""}`.trim() || "Equipamento",
        };
      });
    return {
      lembrete: cli?.lembrete_disponibilidade ?? true,
      temTelefone: !!cli?.telefone?.replace(/\D/g, ""),
      ultimo,
      proximo: cli?.lembrete_disponibilidade === false ? null : proximo,
      porEquip,
      vendidosRecentes,
    };
  });

export const setLembreteDisponibilidade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { clienteId: string; ativo: boolean }) => ({ clienteId: uuid(d?.clienteId), ativo: d?.ativo === true }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const sb = await admin();
    const { error } = await sb
      .from("clientes")
      .update(data.ativo ? { lembrete_disponibilidade: true, lembrete_desde: new Date().toISOString() } : { lembrete_disponibilidade: false })
      .eq("id", data.clienteId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Volta o anúncio exatamente como estava antes do "vendido" do dono. */
export const desfazerVendidoDono = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { respostaId: string }) => ({ respostaId: uuid(d?.respostaId) }))
  .handler(async ({ data, context }) => {
    await exigirAdmin(context);
    const sb = await admin();
    const { data: r, error } = await sb
      .from("disponibilidade_respostas")
      .select("id, equipment_id, resposta, anterior, desfeito_em")
      .eq("id", data.respostaId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!r || r.resposta !== "vendido" || r.desfeito_em) throw new Error("Nada para desfazer.");
    const a = ((r as { anterior: unknown }).anterior ?? {}) as { status?: string; publicado?: boolean; destaque?: boolean; destaque_ordem?: number | null };
    const { error: e2 } = await sb
      .from("equipments")
      .update({
        status: a.status && a.status !== "vendido" ? a.status : "disponivel",
        publicado: a.publicado ?? true,
        destaque: a.destaque ?? false,
        destaque_ordem: a.destaque_ordem ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", r.equipment_id);
    if (e2) throw new Error(e2.message);
    await sb.from("disponibilidade_respostas").update({ desfeito_em: new Date().toISOString() }).eq("id", r.id);
    limparCacheCatalogo();
    return { ok: true };
  });
