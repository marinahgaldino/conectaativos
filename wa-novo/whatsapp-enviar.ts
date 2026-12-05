// Envia texto pelo número da empresa (API oficial). Só a equipe (whatsapp_pode) pode chamar.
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

  const { telefone, texto } = await req.json().catch(() => ({}));
  const tel = String(telefone ?? "").replace(/\D/g, "");
  const msg = String(texto ?? "").trim();
  if (tel.length < 10 || !msg) return json({ erro: "Telefone ou texto vazio." }, 400);

  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Janela de 24 h: conta a partir da última mensagem RECEBIDA do cliente.
  const { data: ult } = await db.from("whatsapp_mensagens").select("em").eq("telefone", tel).eq("direcao", "entrada").order("em", { ascending: false }).limit(1).maybeSingle();
  if (!ult || Date.now() - new Date(ult.em).getTime() >= 24 * 3600 * 1000) {
    return json({ erro: "Sem mensagem do cliente nas últimas 24 h: envie pelo WhatsApp do aparelho (grátis).", codigo: "janela_fechada" }, 409);
  }

  let ok = false, waId: string | null = null, erro: string | null = null, status = "enviada";
  if (provedor === "ycloud") {
    const r = await fetch("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly", {
      method: "POST",
      headers: { "X-API-Key": ycKey!, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `+${meuNumero}`, to: `+${tel}`, type: "text", text: { body: msg, previewUrl: true } }),
    });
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
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: tel, type: "text", text: { body: msg, preview_url: true } }),
    });
    const resp = await r.json().catch(() => ({}));
    ok = r.ok;
    waId = resp?.messages?.[0]?.id ?? null;
    erro = r.ok ? null : (resp?.error?.error_data?.details ?? resp?.error?.message ?? `Erro ${r.status}`);
  }
  const { data, error } = await db.from("whatsapp_mensagens").insert({
    telefone: tel, direcao: "saida", texto: msg, tipo: "text", origem: "app",
    status: ok ? status : "falhou", wa_id: waId, erro,
  }).select().single();
  if (error) return json({ erro: error.message }, 500);
  if (!ok) return json({ erro, mensagem: data }, 502);
  return json({ mensagem: data });
});
