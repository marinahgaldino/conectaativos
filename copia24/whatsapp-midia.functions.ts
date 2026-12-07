import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAdminUser } from "@/lib/roles.server";

/**
 * Foto, vídeo, áudio ou documento de uma mensagem do WhatsApp para mostrar na conversa do painel.
 * O link que a YCloud manda (raw.<tipo>.link) vence; na primeira vez a mídia é copiada para o R2
 * (sem custo de tráfego) e o painel recebe um link assinado de 1 h. Mídia de cliente não fica pública.
 */
export interface MidiaWhats {
  url: string;
  tipo: "image" | "video" | "audio" | "document" | "sticker";
  mime: string;
  legenda: string | null;
  nome: string | null;
}

const TIPOS = ["image", "video", "audio", "document", "sticker"] as const;
const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/3gpp": "3gp",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "application/pdf": "pdf",
};

export const midiaWhats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (typeof d?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(d.id)) throw new Error("id inválido");
    return d;
  })
  .handler(async ({ data, context }): Promise<MidiaWhats | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    if (!(await isAdminUser(context.supabase, context.userId))) {
      const { data: v } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
      if (!v) throw new Error("Acesso negado");
    }
    const { data: m } = await sb.from("whatsapp_mensagens").select("tipo, raw").eq("id", data.id).maybeSingle();
    const raw = ((m as { raw?: Record<string, unknown> } | null)?.raw ?? null) as Record<string, unknown> | null;
    const tipo = TIPOS.find((t) => t === (m as { tipo?: string } | null)?.tipo || (raw && raw[t]));
    if (!raw || !tipo) return null;
    const media = (raw[tipo] ?? {}) as { link?: string; mime_type?: string; mimeType?: string; caption?: string; filename?: string };
    const mime = (media.mime_type || media.mimeType || (tipo === "image" ? "image/jpeg" : tipo === "video" ? "video/mp4" : "application/octet-stream")).split(";")[0]!.trim();
    const legenda = media.caption?.trim() || null;
    const nome = media.filename?.trim() || null;
    // Imagem enviada pelo painel: já está no R2 (raw.r2).
    const chave = typeof raw["r2"] === "string" && /^whatsapp\/envio-[0-9a-f-]+\.(jpg|png)$/.test(raw["r2"] as string)
      ? (raw["r2"] as string)
      : `whatsapp/${data.id}.${EXT[mime] ?? "bin"}`;

    const { r2Ativo, r2Ler, r2Gravar, r2LinkAssinado } = await import("@/lib/r2.server");
    if (!r2Ativo()) return media.link ? { url: media.link, tipo, mime, legenda, nome } : null;
    const ja = await r2Ler(chave, "bytes=0-0").catch(() => null);
    if (!ja) {
      if (!media.link) return null;
      let r = await fetch(media.link);
      const chaveYc = process.env["YCLOUD_API_KEY"];
      if (!r.ok && chaveYc) r = await fetch(media.link, { headers: { "X-API-Key": chaveYc } });
      if (!r.ok) return null;
      const bytes = await r.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > 60_000_000) return null;
      await r2Gravar(chave, bytes, mime);
    } else {
      await ja.body?.cancel().catch(() => undefined);
    }
    return { url: await r2LinkAssinado("GET", chave, 3600), tipo, mime, legenda, nome };
  });

/**
 * Imagem colada (Ctrl+V) no WhatsApp do painel: o navegador envia direto para o R2 (link PUT)
 * e o WhatsApp busca a imagem pelo link GET assinado. A imagem não fica pública.
 */
export const linkEnvioImagemWhats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { mime: string }) => {
    if (d?.mime !== "image/jpeg" && d?.mime !== "image/png") throw new Error("Use imagem JPG ou PNG.");
    return d;
  })
  .handler(async ({ data, context }): Promise<{ chave: string; enviar: string; link: string }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as unknown as SupabaseClient;
    if (!(await isAdminUser(context.supabase, context.userId))) {
      const { data: v } = await sb.from("vendedoras").select("slug").eq("user_id", context.userId).maybeSingle();
      if (!v) throw new Error("Acesso negado");
    }
    const { r2Ativo, r2LinkAssinado } = await import("@/lib/r2.server");
    if (!r2Ativo()) throw new Error("Armazenamento de imagens indisponível.");
    const chave = `whatsapp/envio-${crypto.randomUUID()}.${data.mime === "image/png" ? "png" : "jpg"}`;
    return {
      chave,
      enviar: await r2LinkAssinado("PUT", chave, 10 * 60),
      link: await r2LinkAssinado("GET", chave, 24 * 3600),
    };
  });
