import { createFileRoute } from "@tanstack/react-router";

/**
 * Link do cliente (sem marca): o dono dos equipamentos informa o valor pretendido e observações
 * de cada item do inventário. Acesso só pelo token aleatório do inventário (link ativo).
 * GET  lev/<token>                 → itens (sem preços internos, sem dados da Conecta)
 * GET  lev/<token>/foto/<itemId>   → foto de capa do item (servida por aqui, sem endereço interno)
 * POST lev/<token>                 → { item_id, valor?, obs?, dados? } ou { obs_geral }
 */
const TOKEN = /^[A-Za-z0-9]{16,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEM_CACHE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...SEM_CACHE } });
const txt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** "85.000,00" / "85000" / 85000 → 85000 (ou null). */
function valor(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
  if (typeof v !== "string" || !v.trim()) return null;
  let s = v.replace(/[^\d.,]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

type Sb = import("@supabase/supabase-js").SupabaseClient;
async function admin(): Promise<Sb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Sb;
}
async function inventario(sb: Sb, token: string) {
  if (!TOKEN.test(token)) return null;
  const { data } = await sb.from("inventarios").select("id, nome, link_obs, link_ativo").eq("link_token", token).maybeSingle();
  const inv = data as { id: string; nome: string; link_obs: string | null; link_ativo: boolean } | null;
  return inv?.link_ativo ? inv : null;
}

export const Route = createFileRoute("/api/public/lev/$")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const partes = ((params as { _splat?: string })._splat ?? "").split("/").filter(Boolean);
        const sb = await admin();
        const inv = await inventario(sb, partes[0] ?? "");
        if (!inv) return json({ erro: "Link indisponível." }, 404);

        if (partes[1] === "foto" && UUID.test(partes[2] ?? "")) {
          const { data } = await sb.from("inventario_itens").select("fotos").eq("id", partes[2]).eq("inventario_id", inv.id).maybeSingle();
          const p = ((data as { fotos?: string[] | null } | null)?.fotos ?? [])[0];
          if (!p) return new Response("Não encontrado", { status: 404, headers: SEM_CACHE });
          const cab = { "Cache-Control": "private, max-age=3600", "X-Robots-Tag": "noindex" };
          if (p.startsWith("r2/")) {
            const { r2Ler } = await import("@/lib/r2.server");
            const r = await r2Ler("inventario/" + p).catch(() => null);
            if (!r) return new Response("Não encontrado", { status: 404, headers: SEM_CACHE });
            return new Response(r.body, { headers: { "Content-Type": r.headers.get("content-type") || "image/jpeg", ...cab } });
          }
          const { data: arq } = await sb.storage.from("inventario").download(p);
          if (!arq) return new Response("Não encontrado", { status: 404, headers: SEM_CACHE });
          return new Response(await arq.arrayBuffer(), { headers: { "Content-Type": arq.type || "image/jpeg", ...cab } });
        }

        const { data: rows } = await sb
          .from("inventario_itens")
          .select("id, numero, titulo, fabricante, capacidade, material, quantidade, fotos, valor_cliente, obs_cliente, dados_cliente, pedir_dados")
          .eq("inventario_id", inv.id)
          .order("numero", { ascending: true });
        const itens = ((rows ?? []) as Array<{ id: string; numero: number; titulo: string | null; fabricante: string | null; capacidade: string | null; material: string | null; quantidade: number | null; fotos: string[] | null; valor_cliente: number | null; obs_cliente: string | null; dados_cliente: string | null; pedir_dados: boolean | null }>).map((r) => ({
          id: r.id,
          numero: String(r.numero).padStart(3, "0"),
          titulo: r.titulo?.trim() || null,
          detalhes: [r.capacidade, r.material, (r.quantidade ?? 1) > 1 ? `${r.quantidade} unidades` : null].filter(Boolean).join(" · "),
          foto: Boolean(r.fotos?.length),
          pede_dados: !r.titulo?.trim() || Boolean(r.pedir_dados),
          valor: r.valor_cliente,
          obs: r.obs_cliente,
          dados: r.dados_cliente,
        }));
        return json({ nome: inv.nome, obs_geral: inv.link_obs, itens });
      },

      POST: async ({ params, request }) => {
        const partes = ((params as { _splat?: string })._splat ?? "").split("/").filter(Boolean);
        const sb = await admin();
        const inv = await inventario(sb, partes[0] ?? "");
        if (!inv) return json({ erro: "Link indisponível." }, 404);
        const corpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!corpo) return json({ erro: "Dados inválidos." }, 400);

        if ("obs_geral" in corpo) {
          const { error } = await sb.from("inventarios").update({ link_obs: txt(corpo.obs_geral, 3000) }).eq("id", inv.id);
          return error ? json({ erro: "Não foi possível salvar." }, 500) : json({ ok: true });
        }
        const id = String(corpo.item_id ?? "");
        if (!UUID.test(id)) return json({ erro: "Item inválido." }, 400);
        const campos: Record<string, unknown> = { cliente_em: new Date().toISOString() };
        if ("valor" in corpo) campos.valor_cliente = valor(corpo.valor);
        if ("obs" in corpo) campos.obs_cliente = txt(corpo.obs, 2000);
        if ("dados" in corpo) campos.dados_cliente = txt(corpo.dados, 3000);
        const { data, error } = await sb.from("inventario_itens").update(campos).eq("id", id).eq("inventario_id", inv.id).select("id");
        if (error) return json({ erro: "Não foi possível salvar." }, 500);
        if (!data?.length) return json({ erro: "Item não encontrado." }, 404);
        return json({ ok: true, valor: campos.valor_cliente ?? null });
      },
    },
  },
});
