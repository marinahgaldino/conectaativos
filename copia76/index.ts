// Webhook do WhatsApp da empresa, modo coexistência (o número continua no app WhatsApp Business do celular).
// Dois caminhos: YCloud (parceira oficial da Meta; usado enquanto o app próprio está em análise) ou Meta direta.
// Escolha: WHATSAPP_PROVEDOR = "ycloud" | "meta" (sem esse segredo: YCloud se houver YCLOUD_API_KEY).
// Segredos YCloud: YCLOUD_API_KEY, YCLOUD_WEBHOOK_SECRET (começa com whsec_), WHATSAPP_NUMERO (ex.: +5519992245656).
// Recebe: mensagens dos clientes, status de entrega, o que a equipe manda pelo celular (smb_message_echoes)
// e o histórico inicial (history). Responde número novo com o menu de botões (grátis: é resposta dentro de 24 h).
// Publicar com verify_jwt = false (a Meta não manda login; a segurança é a assinatura HMAC abaixo).
// Segredos: WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// ======================= CONFIGURAÇÃO DO MENU (editar aqui) =======================
const SITE = "https://conectaativos.ind.br";
const BOAS_VINDAS =
  "Olá! Aqui é a Conecta Ativos.\nConectamos você a oportunidades em equipamentos industriais em todo o Brasil.\n\nComo podemos te ajudar?";
/** Até 3 botões no menu inicial (título com no máximo 20 caracteres). */
const MENU = [
  { id: "m_comprar", title: "Busco equipamento" },
  { id: "m_vender", title: "Vender equipamento" },
  { id: "m_outro", title: "Falar com a equipe" },
];
/** Listas abertas por um botão (até 10 itens; título até 24 caracteres; descrição até 72). */
const LISTAS: Record<string, { texto: string; botao: string; linhas: { id: string; title: string; description?: string }[] }> = {
  m_comprar: {
    texto: "Ótimo! Vamos te conectar ao equipamento certo.", botao: "Ver opções",
    linhas: [
      { id: "c_catalogo", title: "Ver oportunidades", description: "Equipamentos disponíveis no site" },
      { id: "c_procuro", title: "Busco um específico", description: "Conte o que precisa que a gente encontra" },
      { id: "c_equipe", title: "Falar com a equipe" },
    ],
  },
  m_vender: {
    texto: "Ótimo! Conectamos o seu equipamento a quem procura.", botao: "Ver opções",
    linhas: [
      { id: "v_anunciar", title: "Anunciar equipamento", description: "A Conecta Ativos leva até os compradores" },
      { id: "v_avaliar", title: "Saber quanto vale", description: "Avaliação de valor de mercado" },
      { id: "v_equipe", title: "Falar com a equipe" },
    ],
  },
};
/** Resposta de cada opção. Conferir os links antes de publicar. */
const RESPOSTAS: Record<string, string> = {
  m_outro: "Pode escrever sua mensagem por aqui. A equipe responde em breve.",
  c_catalogo: `Veja as oportunidades disponíveis:\n${SITE}`,
  c_procuro: "Conte aqui qual equipamento você procura (tipo, capacidade, marca, se aceita usado) que a equipe busca a oportunidade certa para você.",
  c_equipe: "Pode escrever sua mensagem por aqui. A equipe responde em breve.",
  v_anunciar: "Envie aqui fotos do equipamento, marca, modelo, ano e a cidade onde ele está. A equipe retorna com a proposta para conectar o seu equipamento a compradores.",
  v_avaliar: "Envie aqui fotos, marca, modelo, ano e o estado do equipamento. A equipe retorna com a avaliação de valor de mercado.",
  v_equipe: "Pode escrever sua mensagem por aqui. A equipe responde em breve.",
};
/** Quem chega por um anúncio recebe o link dele na hora, com esta mensagem ({titulo} e {link} são trocados). */
const RESPOSTA_ANUNCIO =
  "Olá! Obrigado pelo interesse no {titulo}.\n\nNo link abaixo estão as fotos, os vídeos e todos os detalhes do equipamento:\n{link}\n\n{final}";
/** Fim da mensagem: contato já salvo com empresa / contato sem empresa na base. */
const FINAL_CONHECIDO = "Em instantes alguém da equipe continua o atendimento por aqui.";
const FINAL_PERGUNTA_EMPRESA = "Para salvarmos seu contato, de qual empresa você fala?";
// ================================================================================

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const digitos = (t: unknown) => String(t ?? "").replace(/\D/g, "");
const quando = (ts: unknown) => new Date(Number(ts) * 1000 || Date.now()).toISOString();
const versao = () => Deno.env.get("WHATSAPP_GRAPH_VERSION") ?? "v23.0";

function textoDe(m: Record<string, any>): string {
  switch (m.type) {
    case "text": return m.text?.body ?? "";
    case "image": return m.image?.caption ? `[foto] ${m.image.caption}` : "[foto]";
    case "video": return m.video?.caption ? `[vídeo] ${m.video.caption}` : "[vídeo]";
    case "audio": return "[áudio]";
    case "document": return `[documento] ${m.document?.filename ?? ""}`.trim();
    case "sticker": return "[figurinha]";
    case "location": return "[localização]";
    case "contacts": return "[contato]";
    case "reaction": return `[reação ${m.reaction?.emoji ?? ""}]`.trim();
    case "button": return m.button?.text ?? "[botão]";
    case "interactive": return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "[resposta]";
    case "media_placeholder": return "[mídia]";
    case "errors": case "unsupported": return "[mensagem que o WhatsApp não mostra aqui · veja no celular]";
    default: return `[${m.type ?? "mensagem"}]`;
  }
}

async function assinaturaOk(corpo: string, cabecalho: string | null): Promise<boolean> {
  const segredo = Deno.env.get("WHATSAPP_APP_SECRET");
  if (!segredo || !cabecalho?.startsWith("sha256=")) return false;
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  const recebido = cabecalho.slice(7);
  if (hex.length !== recebido.length) return false;
  let dif = 0;
  for (let i = 0; i < hex.length; i++) dif |= hex.charCodeAt(i) ^ recebido.charCodeAt(i);
  return dif === 0;
}

const STATUS: Record<string, string> = { accepted: "enviando", sent: "enviada", delivered: "entregue", read: "lida", failed: "falhou" };
const PROVEDOR = (Deno.env.get("WHATSAPP_PROVEDOR") ?? (Deno.env.get("YCLOUD_API_KEY") ? "ycloud" : "meta")).toLowerCase();
const ORDEM = ["enviando", "enviada", "entregue", "lida"];

type Linha = { telefone: string; direcao: "entrada" | "saida"; texto: string; tipo: string; em: string; wa_id: string; nome_perfil?: string | null; origem: string; status?: string | null; raw: unknown };

async function guardar(linhas: Linha[]) {
  if (!linhas.length) return;
  const { error } = await db.from("whatsapp_mensagens").upsert(linhas, { onConflict: "wa_id", ignoreDuplicates: true });
  if (error) console.error("guardar", error.message);
}

async function enviarWhats(para: string, payload: Record<string, unknown>, textoRegistro: string) {
  if (PROVEDOR === "ycloud") {
    const chave = Deno.env.get("YCLOUD_API_KEY"), numero = digitos(Deno.env.get("WHATSAPP_NUMERO"));
    if (!chave || !numero) return;
    const r = await fetch("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly", {
      method: "POST", headers: { "X-API-Key": chave, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `+${numero}`, to: `+${para}`, ...payload }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d?.status === "failed") { console.error("enviar menu (ycloud)", d?.whatsappApiError?.message ?? d?.error?.message ?? r.status); return; }
    await guardar([{ telefone: para, direcao: "saida", texto: textoRegistro, tipo: String(payload.type ?? "text"), em: new Date().toISOString(),
      wa_id: d?.wamid ?? d?.id ?? crypto.randomUUID(), origem: "app", status: "enviada", raw: d }]);
    return;
  }
  const token = Deno.env.get("WHATSAPP_TOKEN"), phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return;
  const r = await fetch(`https://graph.facebook.com/${versao()}/${phoneId}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, ...payload }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("enviar menu", d?.error?.message); return; }
  await guardar([{ telefone: para, direcao: "saida", texto: textoRegistro, tipo: String(payload.type ?? "text"), em: new Date().toISOString(),
    wa_id: d?.messages?.[0]?.id ?? crypto.randomUUID(), origem: "app", status: "enviada", raw: d }]);
}

const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** Quem DIGITA o nome de uma opção (ex.: "quero vender") é tratado como se tivesse tocado nela. */
function opcaoDigitada(texto: string): string | null {
  const t = normalizar(texto);
  if (t.length < 5 || t.length > 40) return null;
  const todas = [...MENU, ...Object.values(LISTAS).flatMap((l) => l.linhas)];
  const achou = todas.filter((o) => { const n = normalizar(o.title); return n === t || n.startsWith(t); });
  return new Set(achou.map((o) => normalizar(o.title))).size === 1 ? achou[0]!.id : null;
}

const enviarMenu = (tel: string) => enviarWhats(tel, {
  type: "interactive",
  interactive: { type: "button", body: { text: BOAS_VINDAS }, action: { buttons: MENU.map((b) => ({ type: "reply", reply: b })) } },
}, `${BOAS_VINDAS}\n${MENU.map((b) => `[${b.title}]`).join(" ")}`);

/** Link de anúncio na mensagem do cliente (botão do site) ou no anúncio de onde ele veio (Meta/Instagram). */
function linkDoAnuncio(m: any): { url: string; codigo: string } | null {
  const fontes = [String(m.text?.body ?? ""), String(m.referral?.source_url ?? ""), String(m.referral?.body ?? "")];
  for (const f of fontes) {
    const r = /https?:\/\/(?:www\.)?conectaativos\.ind\.br\/equipamento\/([a-z0-9-]+)/i.exec(f);
    if (!r) continue;
    const codigo = r[1]!.slice(r[1]!.lastIndexOf("-") + 1).toLowerCase();
    if (/^[a-f0-9]{6,32}$/.test(codigo)) return { url: `${SITE}/equipamento/${r[1]!.toLowerCase()}`, codigo };
  }
  return null;
}

/** Responde com o link do anúncio (uma vez por anúncio a cada 24 h para o mesmo número). Devolve true se tratou. */
async function respostaAnuncio(m: any, tel: string): Promise<boolean> {
  if (m.type !== "text" && !m.referral) return false;
  const achado = linkDoAnuncio(m);
  if (!achado) return false;
  const desde = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await db.from("whatsapp_mensagens").select("id", { count: "exact", head: true })
    .eq("telefone", tel).eq("direcao", "saida").gte("em", desde).ilike("texto", `%${achado.url}%`);
  if ((count ?? 0) > 0) return true; // já mandamos este link hoje: não repete e não manda o menu
  let titulo = "equipamento";
  const { data } = await db.from("equipments").select("id, titulo, fabricante, modelo");
  const e = (data ?? []).find((x: any) => String(x.id).replace(/-/g, "").toLowerCase().startsWith(achado.codigo));
  if (e) titulo = (e.titulo?.trim() || [e.fabricante, e.modelo].filter(Boolean).join(" ") || "equipamento");
  // Já está na base com empresa? Se não, pergunta a empresa para salvar o cadastro.
  let conhecido = false;
  try {
    const fim = tel.slice(-8);
    const { data: cs } = await db.from("contatos").select("telefone, empresa").ilike("telefone", `%${fim.slice(-4)}%`);
    conhecido = (cs ?? []).some((c: any) => digitos(c.telefone).endsWith(fim) && String(c.empresa ?? "").trim() !== "");
  } catch { /* sem a base: pergunta */ }
  const texto = RESPOSTA_ANUNCIO.replace("{titulo}", titulo).replace("{link}", achado.url)
    .replace("{final}", conhecido ? FINAL_CONHECIDO : FINAL_PERGUNTA_EMPRESA);
  await enviarWhats(tel, { type: "text", text: { body: texto, preview_url: true } }, texto);
  return true;
}

/** Menu para número novo; respostas de botão/lista; "menu" reenvia as opções. */
async function atendimentoAutomatico(m: any) {
  const tel = digitos(m.from);
  if (!tel) return;
  // Veio de um anúncio: manda o link dele (no lugar do menu de boas-vindas).
  if (await respostaAnuncio(m, tel)) return;
  const opcao = m.type === "interactive" ? (m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id)
    : m.type === "text" ? opcaoDigitada(String(m.text?.body ?? "")) : null;

  if (opcao && LISTAS[opcao]) {
    const l = LISTAS[opcao];
    await enviarWhats(tel, {
      type: "interactive",
      interactive: { type: "list", body: { text: l.texto }, action: { button: l.botao, sections: [{ title: "Opções", rows: l.linhas }] } },
    }, `${l.texto}\n${l.linhas.map((x) => `• ${x.title}`).join("\n")}`);
    return;
  }
  if (opcao && RESPOSTAS[opcao]) {
    // Volta para a lista de onde veio, ou para o menu inicial (a pessoa nunca fica sem opções).
    const origem = Object.entries(LISTAS).find(([, l]) => l.linhas.some((x) => x.id === opcao))?.[0];
    const botoes = [...(origem ? [{ id: origem, title: "Ver opções" }] : []), { id: "m_menu", title: "Menu inicial" }];
    await enviarWhats(tel, {
      type: "interactive",
      interactive: { type: "button", body: { text: RESPOSTAS[opcao] }, action: { buttons: botoes.map((b) => ({ type: "reply", reply: b })) } },
    }, `${RESPOSTAS[opcao]}\n${botoes.map((b) => `[${b.title}]`).join(" ")}`);
    return;
  }
  const pediuMenu = opcao === "m_menu" || (m.type === "text" && normalizar(String(m.text?.body ?? "")) === "menu");
  if (!pediuMenu) {
    // Só número que nunca conversou recebe o menu sozinho.
    const { count } = await db.from("whatsapp_mensagens").select("id", { count: "exact", head: true }).eq("telefone", tel).neq("wa_id", m.id);
    if ((count ?? 0) > 0) return;
  }
  await enviarMenu(tel);
}

async function processar(corpo: any) {
  for (const entry of corpo?.entry ?? []) {
    for (const ch of entry?.changes ?? []) {
      const v = ch?.value ?? {};
      if (ch.field === "messages") {
        const nomes = new Map<string, string>((v.contacts ?? []).map((c: any) => [digitos(c.wa_id), c.profile?.name ?? ""]));
        await guardar((v.messages ?? []).map((m: any) => ({
          telefone: digitos(m.from), direcao: "entrada", texto: textoDe(m), tipo: m.type ?? "text", em: quando(m.timestamp),
          wa_id: m.id, nome_perfil: nomes.get(digitos(m.from)) || null, origem: "webhook", raw: m,
        })));
        for (const m of v.messages ?? []) {
          try { await atendimentoAutomatico(m); } catch (e) { console.error("menu", e instanceof Error ? e.message : e); }
        }
        for (const s of v.statuses ?? []) {
          const novo = STATUS[s.status];
          if (!novo) continue;
          const { data: atual } = await db.from("whatsapp_mensagens").select("id,status").eq("wa_id", s.id).maybeSingle();
          if (!atual) continue;
          if (novo !== "falhou" && ORDEM.indexOf(atual.status ?? "") >= ORDEM.indexOf(novo)) continue; // não volta status
          await db.from("whatsapp_mensagens").update({ status: novo, erro: s.errors?.[0]?.title ?? null }).eq("id", atual.id);
        }
      } else if (ch.field === "smb_message_echoes") {
        // O que a equipe mandou pelo app WhatsApp Business (celular/tablet).
        await guardar((v.message_echoes ?? []).map((m: any) => ({
          telefone: digitos(m.to), direcao: "saida", texto: textoDe(m), tipo: m.type ?? "text", em: quando(m.timestamp),
          wa_id: m.id, origem: "celular", status: "enviada", raw: m,
        })));
      } else if (ch.field === "history") {
        // Histórico de até 6 meses, enviado UMA vez logo após conectar o QR.
        const meu = digitos(v.metadata?.display_phone_number);
        for (const h of v.history ?? []) {
          for (const th of h.threads ?? []) {
            const tel = digitos(th.id);
            await guardar((th.messages ?? []).map((m: any) => {
              const saida = digitos(m.from) === meu || (!!meu && digitos(m.from) !== tel);
              return { telefone: tel, direcao: saida ? "saida" : "entrada", texto: textoDe(m), tipo: m.type ?? "text", em: quando(m.timestamp),
                wa_id: m.id, origem: "historico", status: saida ? "enviada" : null, raw: m };
            }));
          }
        }
      }
    }
  }
}

// ---------- YCloud ----------
async function assinaturaYCloudOk(corpo: string, cabecalho: string | null): Promise<boolean> {
  const segredo = (Deno.env.get("YCLOUD_WEBHOOK_SECRET") ?? "").trim();
  if (!segredo) { console.log("ycloud-assinatura: segredo vazio"); return false; }
  if (!cabecalho) { console.log("ycloud-assinatura: sem cabecalho"); return false; }
  const partes = Object.fromEntries(cabecalho.split(",").map((p) => { const k = p.trim(); const n = k.indexOf("="); return [k.slice(0, n), k.slice(n + 1)]; }));
  const t = partes["t"], s = (partes["s"] ?? "").toLowerCase();
  if (!t || !s) { console.log("ycloud-assinatura: cabecalho sem t/s"); return false; }
  const idade = Math.round(Math.abs(Date.now() / 1000 - Number(t)));
  if (idade > 600) { console.log("ycloud-assinatura: horario antigo, idade s", idade); return false; }
  // Chave: o segredo inteiro (como no manual da YCloud); por garantia tenta também sem o prefixo whsec_.
  const chaves: Uint8Array[] = [new TextEncoder().encode(segredo)];
  if (segredo.startsWith("whsec_")) {
    const resto = segredo.slice(6);
    chaves.push(new TextEncoder().encode(resto));
    try { chaves.push(Uint8Array.from(atob(resto), (c) => c.charCodeAt(0))); } catch { /* não é base64 */ }
  }
  for (const [n, k] of chaves.entries()) {
    const chave = await crypto.subtle.importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(`${t}.${corpo}`)));
    const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (hex.length !== s.length) continue;
    let dif = 0;
    for (let i = 0; i < hex.length; i++) dif |= hex.charCodeAt(i) ^ s.charCodeAt(i);
    if (dif === 0) { if (n > 0) console.log("ycloud-assinatura: ok com variante", n); return true; }
  }
  console.log("ycloud-assinatura: hmac nao confere (variantes testadas)", chaves.length);
  return false;
}

const iso = (t: unknown) => (typeof t === "string" && t ? new Date(t).toISOString() : new Date().toISOString());
const entradaYCloud = (m: any, origem: string): Linha => ({
  telefone: digitos(m.from), direcao: "entrada", texto: textoDe(m), tipo: m.type ?? "text", em: iso(m.sendTime ?? m.createTime),
  wa_id: m.wamid ?? m.id, nome_perfil: m.customerProfile?.name ?? null, origem, raw: m,
});
const saidaYCloud = (m: any, origem: string): Linha => ({
  telefone: digitos(m.to), direcao: "saida", texto: textoDe(m), tipo: m.type ?? "text", em: iso(m.sendTime ?? m.createTime),
  wa_id: m.wamid ?? m.id, origem, status: STATUS[m.status] ?? "enviada", raw: m,
});

async function processarYCloud(ev: any) {
  const tipo = String(ev?.type ?? "");
  if (tipo === "whatsapp.inbound_message.received") {
    const m = ev.whatsappInboundMessage ?? {};
    await guardar([entradaYCloud(m, "webhook")]);
    // Menu automático: mesmo formato da Meta (from, type, text, interactive); o id é o da mensagem no WhatsApp.
    try { await atendimentoAutomatico({ ...m, id: m.wamid ?? m.id }); } catch (e) { console.error("menu", e instanceof Error ? e.message : e); }
  } else if (tipo === "whatsapp.smb.message.echoes" || tipo === "whatsapp.smb.message.created") {
    // O que a equipe mandou pelo app WhatsApp Business (celular/tablet).
    await guardar([saidaYCloud(ev.whatsappMessage ?? {}, "celular")]);
  } else if (tipo === "whatsapp.smb.history") {
    // Histórico de até 6 meses, enviado uma vez logo após conectar o número.
    if (ev.whatsappInboundMessage) await guardar([entradaYCloud(ev.whatsappInboundMessage, "historico")]);
    if (ev.whatsappMessage) await guardar([saidaYCloud(ev.whatsappMessage, "historico")]);
  } else if (tipo === "whatsapp.message.updated") {
    const m = ev.whatsappMessage ?? {};
    const novo = STATUS[m.status];
    if (!novo) return;
    let atual: { id: string; status: string | null } | null = null;
    if (m.wamid) atual = (await db.from("whatsapp_mensagens").select("id,status").eq("wa_id", m.wamid).maybeSingle()).data;
    if (!atual && m.id) atual = (await db.from("whatsapp_mensagens").select("id,status").eq("wa_id", m.id).maybeSingle()).data;
    if (!atual) return;
    if (novo !== "falhou" && ORDEM.indexOf(atual.status ?? "") >= ORDEM.indexOf(novo)) return;
    await db.from("whatsapp_mensagens").update({ status: novo, ...(m.wamid ? { wa_id: m.wamid } : {}), erro: m.errorMessage ?? null }).eq("id", atual.id);
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (PROVEDOR === "ycloud") {
    if (req.method !== "POST") return new Response("ok", { status: 200 });
    const corpo = await req.text();
    if (!req.headers.get("ycloud-signature") && req.headers.get("x-hub-signature-256")) { let campos = "-"; try { campos = (JSON.parse(corpo).entry ?? []).flatMap((e) => (e.changes ?? []).map((c) => c.field + "@" + String((c.value?.messages ?? c.value?.message_echoes ?? [])[0]?.timestamp ?? "-"))).join(","); } catch { /* corpo nao e JSON */ } console.log("meta-direto ignorado: campos=" + campos); return new Response("ok", { status: 200 }); }
    if (!(await assinaturaYCloudOk(corpo, req.headers.get("ycloud-signature")))) return new Response("assinatura inválida", { status: 401 });
    try { await processarYCloud(JSON.parse(corpo)); } catch (e) { console.error("webhook ycloud", e instanceof Error ? e.message : e); }
    return new Response("ok", { status: 200 });
  }
  if (req.method === "GET") {
    // Verificação do webhook (botão "Verificar e salvar" na Meta).
    const ok = url.searchParams.get("hub.mode") === "subscribe" && !!Deno.env.get("WHATSAPP_VERIFY_TOKEN") &&
      url.searchParams.get("hub.verify_token") === Deno.env.get("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("proibido", { status: 403 });
  }
  if (req.method !== "POST") return new Response("método não aceito", { status: 405 });
  const corpo = await req.text();
  if (!(await assinaturaOk(corpo, req.headers.get("x-hub-signature-256")))) return new Response("assinatura inválida", { status: 401 });
  try { await processar(JSON.parse(corpo)); } catch (e) { console.error("webhook", e instanceof Error ? e.message : e); }
  return new Response("ok", { status: 200 }); // sempre 200: a Meta reenvia se não receber
});
