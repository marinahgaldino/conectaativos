import type { SupabaseClient } from "@supabase/supabase-js";

import { partesVenda } from "@/lib/comissao-regra";

/**
 * Negociação arrastada para "Vendido": cria a venda "a confirmar" com tudo calculado
 * (preço do anúncio, comissão do anúncio, quem vendeu, quem trouxe, 38/45/7%).
 * A administradora confere o valor real na aba Vendas e confirma.
 * Não cria se o anúncio já tiver uma venda (a confirmar ou confirmada).
 */
export async function criarVendaAConfirmar(
  sb: SupabaseClient,
  equipmentId: string,
  prospeccaoId: string,
): Promise<{ criada: boolean }> {
  const { data: ja } = await sb.from("vendas").select("id").eq("equipment_id", equipmentId).limit(1);
  if (ja && ja.length) return { criada: false };

  const num = (x: unknown) => (x == null || x === "" ? null : Number(x));
  const [eq, pa, prec, rel, dono] = await Promise.all([
    sb.from("equipments").select("titulo, fabricante, modelo, preco_min, preco_promocional").eq("id", equipmentId).maybeSingle(),
    sb.from("prospeccao_anuncios").select("vendedora, preco_vendedora").eq("equipment_id", equipmentId).maybeSingle(),
    sb.from("equipment_precificacao").select("valor_cliente, comissao_pct").eq("equipment_id", equipmentId).maybeSingle(),
    sb.from("colecao_equipments").select("colecao_id").eq("equipment_id", equipmentId).limit(1),
    sb.from("cliente_equipamentos").select("clientes(trazido_por)").eq("equipment_id", equipmentId).limit(1),
  ]);
  const e = eq.data as { titulo: string | null; fabricante: string | null; modelo: string | null; preco_min: unknown; preco_promocional: unknown } | null;
  if (!e) return { criada: false };
  const vendedora = ((pa.data as { vendedora?: string | null } | null)?.vendedora ?? null) as string | null;
  const valor = num(e.preco_promocional) ?? num(e.preco_min) ?? num((pa.data as { preco_vendedora?: unknown } | null)?.preco_vendedora);

  // Comissão da Conecta: % do projeto (Prospecção única) > diferença para o valor do cliente > % do anúncio.
  let pctProjeto: number | null = null;
  const colecaoId = (rel.data?.[0] as { colecao_id?: string } | undefined)?.colecao_id;
  if (colecaoId) {
    const { data: pp } = await sb
      .from("prospeccao_projetos")
      .select("comissao_preco_pct")
      .eq("colecao_id", colecaoId)
      .eq("unica", true)
      .maybeSingle();
    pctProjeto = num((pp as { comissao_preco_pct?: unknown } | null)?.comissao_preco_pct);
  }
  const vc = num((prec.data as { valor_cliente?: unknown } | null)?.valor_cliente);
  const cp = num((prec.data as { comissao_pct?: unknown } | null)?.comissao_pct);
  let ganho: number | null = null;
  if (pctProjeto != null) ganho = valor != null ? (valor * pctProjeto) / 100 : null;
  else if (valor != null && vc != null && vc > 0) ganho = valor - vc;
  else if (vc != null && cp != null) ganho = (vc * cp) / 100;
  if (ganho != null) ganho = Math.round(ganho * 100) / 100;

  let trazidoPor =
    ((dono.data?.[0] as { clientes?: { trazido_por?: string | null } | null } | undefined)?.clientes?.trazido_por ?? null) as
      | string
      | null;
  // Anúncio "lote" do projeto sem cliente ligado: usa o cliente dos outros itens do mesmo projeto.
  if (!dono.data?.length && colecaoId) {
    const { data: itens } = await sb.from("colecao_equipments").select("equipment_id").eq("colecao_id", colecaoId).limit(200);
    const ids = (itens ?? []).map((i) => i.equipment_id as string).filter((id) => id !== equipmentId);
    if (ids.length) {
      const { data: outros } = await sb.from("cliente_equipamentos").select("clientes(trazido_por)").in("equipment_id", ids).limit(50);
      const achado = (outros ?? [])
        .map((o) => (o as unknown as { clientes?: { trazido_por?: string | null } | null }).clientes?.trazido_por ?? null)
        .find((t) => !!t);
      if (achado) trazidoPor = achado;
    }
  }
  const { IMPOSTO_PCT } = await import("@/lib/prospeccao.functions");
  const p = partesVenda(ganho, vendedora, trazidoPor, IMPOSTO_PCT);

  const { error } = await sb.from("vendas").insert({
    equipment_id: equipmentId,
    equipamento: (e.titulo?.trim() || `${e.fabricante ?? ""} ${e.modelo ?? ""}`.trim() || "Equipamento").slice(0, 300),
    data_venda: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }),
    valor_venda: valor ?? 0,
    comissao_pct: valor && ganho != null ? Math.round((ganho / valor) * 10000) / 100 : null,
    ganho,
    recebido: false,
    vendedora,
    comissao_vendedora: vendedora ? (p?.vend ?? null) : null,
    trazido_por: trazidoPor,
    comissao_captacao: p && p.capt > 0 ? p.capt : null,
    status: "a_confirmar",
    prospeccao_id: prospeccaoId,
    observacoes:
      valor == null
        ? "Criada pela Negociação (arrastada para Vendido). O anúncio não tem preço: informe o valor e a comissão e confirme."
        : "Criada pela Negociação (arrastada para Vendido). Confira o valor real e confirme.",
  });
  if (error) throw new Error(error.message);
  return { criada: true };
}
