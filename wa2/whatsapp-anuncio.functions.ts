import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/**
 * Conversa que começou num anúncio turbinado (Instagram/Facebook → WhatsApp): a Meta manda junto
 * o post (texto, link e foto) em raw.referral. Aqui o painel descobre o post e o anúncio do site
 * que mais combina com ele. A foto do post vence em poucos dias, então guardamos uma cópia
 * no bucket público "whatsapp-anuncios" na primeira vez que a conversa é aberta.
 */
export interface AnuncioDoWhats {
  titulo: string;
  resumo: string;
  postUrl: string | null;
  foto: string | null;
  rede: "Instagram" | "Facebook" | "anúncio";
  site: { titulo: string; link: string } | null;
}

const BUCKET = "whatsapp-anuncios";

function semAcento(t: string) {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
const PARADAS = new Set(["para", "com", "sem", "venda", "disponivel", "usado", "usada", "equipamento", "equipamentos", "industria", "industrial", "industriais", "linha", "the", "and"]);
function palavras(t: string): Set<string> {
  return new Set(
    semAcento(t)
      .replace(/(\d)\.(\d{3})/g, "$1$2")
      .split(/[^a-z0-9]+/)
      .filter((p) => (p.length >= 3 || /\d/.test(p)) && !PARADAS.has(p)),
  );
}

export const anuncioDoWhats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telefone: string }) => ({ telefone: String(d?.telefone ?? "").replace(/\D/g, "").slice(0, 20) }))
  .handler(async ({ data, context }): Promise<AnuncioDoWhats | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    if (!(await isAdminUser(context.supabase, context.userId))) {
      const { data: v } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
      if (!v) throw new Error("Acesso negado");
    }
    if (data.telefone.length < 10) return null;
    const { data: m } = await sb
      .from("whatsapp_mensagens")
      .select("raw")
      .eq("telefone", data.telefone)
      .eq("direcao", "entrada")
      .not("raw->referral", "is", null)
      .order("em", { ascending: false })
      .limit(1)
      .maybeSingle();
    const ref = ((m as { raw?: { referral?: Record<string, string> } } | null)?.raw?.referral ?? null) as Record<string, string> | null;
    if (!ref) return null;

    // Texto do post: 1ª linha costuma ser "Disponível para venda | <equipamento>".
    const corpo = (ref.body ?? "").trim();
    const linhas = corpo.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const primeira = (linhas[0] ?? "").split("|").map((p) => p.trim()).filter(Boolean);
    const titulo = primeira.length > 1 ? primeira.slice(1).join(" | ") : primeira[0] || (ref.headline && !/whatsapp/i.test(ref.headline) ? ref.headline : "Anúncio turbinado");
    const resumo = linhas
      .slice(1)
      .filter((l) => !l.startsWith("#") && !/link da bio|conectaativos\.ind\.br/i.test(l))
      .map((l) => l.replace(/^[•\-–]\s*/, ""))
      .slice(0, 4)
      .join(" · ")
      .slice(0, 220);
    const postUrl = ref.source_url || null;
    const rede = postUrl?.includes("instagram.com") ? "Instagram" : postUrl?.includes("facebook.com") || postUrl?.includes("fb.me") ? "Facebook" : "anúncio";

    // Foto: cópia guardada (o link do Instagram vence em poucos dias).
    let foto: string | null = null;
    const chave = `${String(ref.source_id || ref.ctwa_clid || "post").replace(/[^\w-]/g, "").slice(0, 80)}.jpg`;
    const publica = sb.storage.from(BUCKET).getPublicUrl(chave).data.publicUrl;
    const { data: existe } = await sb.storage.from(BUCKET).list("", { search: chave, limit: 1 });
    if (existe?.some((o) => o.name === chave)) foto = publica;
    else if (ref.image_url) {
      try {
        const r = await fetch(ref.image_url);
        if (r.ok) {
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (bytes.length > 0 && bytes.length < 2_000_000) {
            const { error } = await sb.storage.from(BUCKET).upload(chave, bytes, { contentType: "image/jpeg", upsert: true });
            if (!error) foto = publica;
          }
        }
      } catch {
        /* sem foto: o quadro aparece sem a imagem */
      }
    }

    // Anúncio do site que mais combina com o post (palavras do título em comum).
    let site: AnuncioDoWhats["site"] = null;
    const alvo = palavras(`${titulo} ${linhas.slice(1, 4).join(" ")}`);
    if (alvo.size) {
      const { data: eqs } = await sb
        .from("equipments")
        .select("id, titulo, fabricante, modelo, status")
        .eq("publicado", true)
        .neq("status", "vendido")
        .limit(1000);
      let melhor: { id: string; titulo: string; fabricante: string | null; modelo: string | null; nota: number } | null = null;
      for (const e of (eqs ?? []) as { id: string; titulo: string | null; fabricante: string | null; modelo: string | null }[]) {
        const t = e.titulo?.trim() || `${e.fabricante ?? ""} ${e.modelo ?? ""}`.trim();
        if (!t) continue;
        let nota = 0;
        for (const p of palavras(t)) if (alvo.has(p)) nota += /\d/.test(p) ? 2 : 1;
        if (nota >= 2 && (!melhor || nota > melhor.nota)) melhor = { id: e.id, titulo: t, fabricante: e.fabricante, modelo: e.modelo, nota };
      }
      if (melhor) {
        const { getEquipmentLinkCodes } = await import("@/lib/equipment-links.server");
        const { equipmentLink } = await import("@/lib/equipment-link");
        const codigos = await getEquipmentLinkCodes();
        site = {
          titulo: melhor.titulo,
          link: equipmentLink({ id: melhor.id, titulo: melhor.titulo, fabricante: melhor.fabricante, modelo: melhor.modelo, linkCode: codigos.get(melhor.id) }),
        };
      }
    }
    return { titulo, resumo, postUrl, foto, rede, site };
  });
