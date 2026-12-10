// Envia texto ou imagem (colada no painel) pelo número da empresa (API oficial). Só a equipe (whatsapp_pode) pode chamar.
// Trava de custo: só envia se o cliente escreveu nas últimas 24 h (janela grátis da Meta).
// Fora da janela devolve 409 {codigo:"janela_fechada"} e o site abre o WhatsApp do aparelho com o texto pronto (grátis).
// Publicar com verify_jwt = true. Segredos Meta: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID.
// YCloud (parceira oficial; WHATSAPP_PROVEDOR=ycloud ou só ter YCLOUD_API_KEY): YCLOUD_API_KEY, WHATSAPP_NUMERO.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "método não aceito" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const usuario = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: pode } = await usuario.rpc("whatsapp_pode");
  if (pode !== true) return json({ erro: "Só a equipe pode enviar." }, 403);

  const token = Deno.env.get("WHATSAPP_TOKEN"), phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const ycKey = Deno.env.get("YCLOUD_API_KEY"), meuNumero = (Deno.env.get("WHATSAPP_NUMERO") ?? "").replace(/\D/g, "");
  const provedor = (Deno.env.get("WHATSAPP_PROVEDOR") ?? (ycKey ? "ycloud" : "meta")).toLowerCase();
  if (provedor === "ycloud" ? !ycKey || !meuNumero : !token || !phoneId) return json({ erro: "WhatsApp ainda não conectado." }, 409);

  const { telefone, texto, imagem } = await req.json().catch(() => ({}));
  const tel = String(telefone ?? "").replace(/\D/g, "");
  const msg = String(texto ?? "").trim();
  // Imagem colada no painel: já guardada no R2; o WhatsApp busca pelo link assinado.
  const img = imagem && typeof imagem.link === "string" && /^https:\/\/[a-z0-9]+\.r2\.cloudflarestorage\.com\//.test(imagem.link)
    && typeof imagem.chave === "string" && /^whatsapp\/envio-[0-9a-f-]+\.(jpg|png)$/.test(imagem.chave)
    ? { link: imagem.link as string, chave: imagem.chave as string, mime: imagem.mime === "image/png" ? "image/png" : "image/jpeg" } : null;
  if (tel.length < 10 || (!msg && !img)) return json({ erro: "Telefone ou texto vazio." }, 400);

  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Janela de 24 h: conta a partir da última mensagem RECEBIDA do cliente.
  const { data: ult } = await db.from("whatsapp_mensagens").select("em").eq("telefone", tel).eq("direcao", "entrada").order("em", { ascending: false }).limit(1).maybeSingle();
  if (!ult || Date.now() - new Date(ult.em).getTime() >= 24 * 3600 * 1000) {
    return json({ erro: "Sem mensagem do cliente nas últimas 24 h: envie pelo WhatsApp do aparelho (grátis).", codigo: "janela_fechada" }, 409);
  }

  // Toque duplo: a mesma mensagem para o mesmo número nos últimos 30 s não sai de novo.
  const { data: repetida } = img ? { data: null } : await db.from("whatsapp_mensagens").select("*").eq("telefone", tel).eq("direcao", "saida").eq("texto", msg).neq("status", "falhou")
    .gte("em", new Date(Date.now() - 30_000).toISOString()).order("em", { ascending: false }).limit(1).maybeSingle();
  if (repetida) return json({ mensagem: repetida, repetida: true });

  let ok = false, waId: string | null = null, erro: string | null = null, status = "enviada";
  if (provedor === "ycloud") {
    // Prévia do link (foto + título do anúncio): manda o campo nos dois formatos (Meta usa preview_url).
    // Se a YCloud recusar o formato, tenta de novo só com o campo antigo.
    const enviarYc = (text: Record<string, unknown>) => fetch("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly", {
      method: "POST",
      headers: { "X-API-Key": ycKey!, "Content-Type": "application/json" },
      body: JSON.stringify(img
        ? { from: `+${meuNumero}`, to: `+${tel}`, type: "image", image: { link: img.link, ...(msg ? { caption: msg } : {}) } }
        : { from: `+${meuNumero}`, to: `+${tel}`, type: "text", text }),
    });
    let r = await enviarYc({ body: msg, preview_url: true, previewUrl: true });
    if (r.status === 400 && !img) r = await enviarYc({ body: msg, previewUrl: true });
    const resp = await r.json().catch(() => ({}));
    ok = r.ok && resp?.status !== "failed";
    waId = resp?.wamid ?? resp?.id ?? null;
    status = resp?.status === "accepted" ? "enviando" : "enviada";
    erro = ok ? null : (resp?.whatsappApiError?.message ?? resp?.errorMessage ?? resp?.error?.message ?? `Erro ${r.status}`);
  } else {
    const versao = Deno.env.get("WHATSAPP_GRAPH_VERSION") ?? "v23.0";
    const r = await fetch(`https://graph.facebook.com/${versao}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(img
        ? { messaging_product: "whatsapp", recipient_type: "individual", to: tel, type: "image", image: { link: img.link, ...(msg ? { caption: msg } : {}) } }
        : { messaging_product: "whatsapp", recipient_type: "individual", to: tel, type: "text", text: { body: msg, preview_url: true } }),
    });
    const resp = await r.json().catch(() => ({}));
    ok = r.ok;
    waId = resp?.messages?.[0]?.id ?? null;
    erro = r.ok ? null : (resp?.error?.error_data?.details ?? resp?.error?.message ?? `Erro ${r.status}`);
  }
  const { data, error } = await db.from("whatsapp_mensagens").insert({
    telefone: tel, direcao: "saida", texto: msg || "[imagem]", tipo: img ? "image" : "text", origem: "app",
    status: ok ? status : "falhou", wa_id: waId, erro,
    ...(img ? { raw: { image: { link: img.link, mime_type: img.mime, ...(msg ? { caption: msg } : {}) }, r2: img.chave } } : {}),
  }).select().single();
  if (error) return json({ erro: error.message }, 500);
  if (!ok) return json({ erro, mensagem: data }, 502);
  // Respondeu pelo painel: marca como lida a última mensagem do cliente (some o "não lido" no celular e o cliente vê o azul).
  if (provedor === "ycloud") {
    try {
      const { data: rec } = await db.from("whatsapp_mensagens").select("wa_id, raw").eq("telefone", tel).eq("direcao", "entrada")
        .order("em", { ascending: false }).limit(1).maybeSingle();
      const raw = (rec?.raw ?? {}) as { id?: string; wamid?: string };
      for (const id of [raw.wamid, rec?.wa_id, raw.id].filter((x, i, a): x is string => !!x && a.indexOf(x) === i)) {
        const lida = await fetch(`https://api.ycloud.com/v2/whatsapp/inboundMessages/${encodeURIComponent(id)}/markAsRead`, {
          method: "POST", headers: { "X-API-Key": ycKey!, "Content-Type": "application/json" },
        });
        if (lida.ok) break;
        console.log("marcar lida:", lida.status, await lida.text().catch(() => ""));
      }
    } catch (e) { console.log("marcar lida falhou", String(e)); }
  }
  return json({ mensagem: data });
});
