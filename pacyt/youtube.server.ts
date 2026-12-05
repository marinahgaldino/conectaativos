/**
 * Vídeos do inventário no canal do YouTube da Conecta Ativos.
 * O celular envia o vídeo ao R2; daqui o servidor manda do R2 para o YouTube (upload retomável),
 * sem passar de novo pelo celular. Cota grátis do YouTube: ~6 vídeos por dia; o que passar
 * fica "na fila" e vai no dia seguinte. Só roda no servidor.
 *
 * Segredos (tabela config_segredos, só o servidor lê):
 *   google_client_secret   colado pela administradora no painel
 *   youtube_refresh_token  gravado quando ela conecta o canal
 *   youtube_oauth_state    proteção do retorno do Google (vale 15 min)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const GOOGLE_CLIENT_ID = "926042517797-cvq4ig8lp10d7eedd56gmo579es45cbu.apps.googleusercontent.com";
export const YOUTUBE_RETORNO = "https://conectaativos.ind.br/api/youtube/retorno";
// youtube.upload: enviar; youtube: mudar a visibilidade (botão "Ativar vídeo" no painel).
const ESCOPO = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube";

export async function lerSegredo(sb: SupabaseClient, chave: string): Promise<string | null> {
  const { data } = await sb.from("config_segredos").select("valor").eq("chave", chave).maybeSingle();
  return (data as { valor?: string } | null)?.valor ?? null;
}
export async function gravarSegredo(sb: SupabaseClient, chave: string, valor: string) {
  const { error } = await sb.from("config_segredos").upsert({ chave, valor, atualizado_em: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export function urlAutorizacao(state: string): string {
  const q = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: YOUTUBE_RETORNO,
    response_type: "code",
    scope: ESCOPO,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return "https://accounts.google.com/o/oauth2/v2/auth?" + q.toString();
}

/** Troca o código do retorno do Google pelo refresh token e guarda. */
export async function trocarCodigo(sb: SupabaseClient, code: string): Promise<void> {
  const segredo = await lerSegredo(sb, "google_client_secret");
  if (!segredo) throw new Error("Falta a chave secreta do Google (painel › Inventários › YouTube).");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: GOOGLE_CLIENT_ID, client_secret: segredo, redirect_uri: YOUTUBE_RETORNO, grant_type: "authorization_code" }),
  });
  const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; error?: string; error_description?: string };
  if (!r.ok || !j.refresh_token) throw new Error(j.error_description || j.error || `Google recusou (${r.status}).`);
  await gravarSegredo(sb, "youtube_refresh_token", j.refresh_token);
}

async function tokenDeAcesso(sb: SupabaseClient): Promise<string> {
  const [segredo, refresh] = await Promise.all([lerSegredo(sb, "google_client_secret"), lerSegredo(sb, "youtube_refresh_token")]);
  if (!segredo || !refresh) throw new Error("Canal do YouTube não conectado (painel › Inventários › YouTube).");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: segredo, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!r.ok || !j.access_token) {
    if (j.error === "invalid_grant") throw new Error("A conexão com o YouTube expirou. Conecte o canal de novo no painel.");
    throw new Error(`Google: ${j.error ?? r.status}`);
  }
  return j.access_token;
}

const tipoVideo = (p: string) => (/\.mov$/i.test(p) ? "video/quicktime" : /\.webm$/i.test(p) ? "video/webm" : "video/mp4");

interface ItemVideo {
  id: string;
  numero: number;
  titulo: string | null;
  video_path: string | null;
  video_sessao: string | null;
  inventario_id: string;
}

/** Próximo horário em que a cota do YouTube volta (meia-noite no horário do Pacífico ≈ 05:00 ou 04:00 BRT). */
function amanhaCota(): string {
  const d = new Date();
  d.setUTCHours(8, 5, 0, 0); // 00:05 PST (no horário de verão americano a cota já voltou 1 h antes)
  if (d.getTime() <= Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

/**
 * Envia (ou continua enviando) o vídeo de um item para o YouTube.
 * Devolve o status final gravado: "youtube", "fila" (tenta depois) ou "erro".
 */
export async function enviarVideoItem(sb: SupabaseClient, itemId: string): Promise<{ status: string; erro?: string }> {
  // Trava simples: só um envio por item ao mesmo tempo (enviando há menos de 20 min = ocupado).
  const limite = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  const { data: travado } = await sb
    .from("inventario_itens")
    .update({ video_status: "enviando", video_inicio: new Date().toISOString() })
    .eq("id", itemId)
    .not("video_path", "is", null)
    .or(`video_status.in.(fila,erro),and(video_status.eq.enviando,video_inicio.lt.${limite})`)
    .select("id, numero, titulo, video_path, video_sessao, inventario_id")
    .maybeSingle();
  const it = travado as ItemVideo | null;
  if (!it?.video_path) return { status: "ocupado" };

  const marcar = (campos: Record<string, unknown>) => sb.from("inventario_itens").update(campos).eq("id", itemId);
  try {
    const { r2Ler } = await import("@/lib/r2.server");
    const chaveR2 = "inventario/" + it.video_path; // mesmo padrão das fotos: "inventario/r2/..."
    const amostra = await r2Ler(chaveR2, "bytes=0-0");
    if (!amostra) throw new Error("Vídeo não encontrado no armazenamento.");
    const total = Number(amostra.headers.get("content-range")?.split("/")[1] ?? amostra.headers.get("content-length"));
    await amostra.body?.cancel();
    if (!Number.isFinite(total) || total <= 0) throw new Error("Tamanho do vídeo desconhecido.");

    const token = await tokenDeAcesso(sb);
    const tipo = tipoVideo(it.video_path);
    let sessao = it.video_sessao;
    let inicio = 0;

    // Sessão já aberta? Pergunta ao YouTube quanto já chegou.
    if (sessao) {
      const s = await fetch(sessao, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Range": `bytes */${total}` } });
      if (s.status === 200 || s.status === 201) return await concluir(sb, itemId, (await s.json()) as { id?: string });
      if (s.status === 308) {
        const faixa = s.headers.get("range"); // "bytes=0-12345"
        inicio = faixa ? Number(faixa.split("-")[1]) + 1 : 0;
      } else sessao = null; // sessão expirou: começa outra
    }

    if (!sessao) {
      const { data: inv } = await sb.from("inventarios").select("nome").eq("id", it.inventario_id).maybeSingle();
      const codigo = `INV-${String(it.numero).padStart(3, "0")}`;
      // O YouTube recusa título com "<" ou ">" (ex.: "<UNKNOWN>" quando a IA não leu nada).
      const nome = (it.titulo ?? "").replace(/[<>]/g, "").trim();
      const titulo = [/^(unknown)?$/i.test(nome) ? "Equipamento industrial" : nome, codigo].join(" · ").slice(0, 100);
      const abrir = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(total),
          "X-Upload-Content-Type": tipo,
        },
        body: JSON.stringify({
          snippet: {
            title: titulo,
            description: `${codigo}${(inv as { nome?: string } | null)?.nome ? ` · ${(inv as { nome: string }).nome}` : ""}\nConecta Ativos · conectaativos.ind.br`.replace(/[<>]/g, ""),
            categoryId: "28",
          },
          // Sempre privado: só fica visível quando a Marina ativar (depois do ok do cliente).
          status: { privacyStatus: "private", selfDeclaredMadeForKids: false },
        }),
      });
      if (!abrir.ok) return await falhaGoogle(sb, itemId, abrir);
      sessao = abrir.headers.get("location");
      if (!sessao) throw new Error("YouTube não abriu o envio.");
      await marcar({ video_sessao: sessao });
    }

    // Manda do R2 direto para o YouTube (sem guardar o vídeo inteiro na memória).
    const r2 = await r2Ler(chaveR2, inicio > 0 ? `bytes=${inicio}-` : null);
    if (!r2?.body) throw new Error("Falha ao ler o vídeo.");
    const tamanho = total - inicio;
    const FLS = (globalThis as unknown as { FixedLengthStream?: new (n: number) => TransformStream }).FixedLengthStream;
    let corpo: BodyInit;
    if (FLS) {
      const fixo = new FLS(tamanho);
      void r2.body.pipeTo(fixo.writable).catch(() => {});
      corpo = fixo.readable;
    } else corpo = await r2.arrayBuffer();
    const envio = await fetch(sessao, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": tipo,
        ...(inicio > 0 ? { "Content-Range": `bytes ${inicio}-${total - 1}/${total}` } : {}),
      },
      body: corpo,
    });
    if (envio.status === 200 || envio.status === 201) return await concluir(sb, itemId, (await envio.json()) as { id?: string });
    if (envio.status === 308) {
      await marcar({ video_status: "fila", video_erro: "Envio interrompido; continua sozinho." });
      return { status: "fila" };
    }
    return await falhaGoogle(sb, itemId, envio);
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "Falha no envio.").slice(0, 300);
    await marcar({ video_status: "fila", video_erro: msg, video_tentar_em: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
    return { status: "fila", erro: msg };
  }
}

async function concluir(sb: SupabaseClient, itemId: string, v: { id?: string }) {
  await sb
    .from("inventario_itens")
    .update({ video_status: "youtube", video_youtube_id: v.id ?? null, video_sessao: null, video_erro: null, video_tentar_em: null })
    .eq("id", itemId);
  return { status: "youtube" };
}

async function falhaGoogle(sb: SupabaseClient, itemId: string, r: Response) {
  const j = (await r.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  const motivo = j?.error?.errors?.[0]?.reason ?? "";
  const cota = /quota|uploadLimitExceeded|rateLimit/i.test(motivo) || r.status === 429;
  const msg = cota ? "Limite diário do YouTube atingido; vai amanhã cedo." : `YouTube: ${j?.error?.message ?? r.status}`.slice(0, 300);
  const definitivo = !cota && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 404;
  await sb
    .from("inventario_itens")
    .update({
      video_status: definitivo ? "erro" : "fila",
      video_erro: msg,
      video_tentar_em: cota ? amanhaCota() : new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      ...(r.status === 404 ? { video_sessao: null } : {}),
    })
    .eq("id", itemId);
  return { status: definitivo ? "erro" : "fila", erro: msg };
}

/** Próximo vídeo da fila que já pode tentar de novo (ou null). */
export async function proximoDaFila(sb: SupabaseClient): Promise<string | null> {
  const agora = new Date().toISOString();
  const limite = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  const { data } = await sb
    .from("inventario_itens")
    .select("id")
    .not("video_path", "is", null)
    .or(`and(video_status.eq.fila,or(video_tentar_em.is.null,video_tentar_em.lt.${agora})),and(video_status.eq.enviando,video_inicio.lt.${limite})`)
    .order("updated_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

/** Título e descrição do vídeo a partir do que a Marina preencheu no item (sem preços). */
function textosDoItem(it: Record<string, unknown>) {
  const v = (k: string) => (typeof it[k] === "string" ? String(it[k]).replace(/[<>]/g, "").trim() : it[k] != null ? String(it[k]) : "");
  const codigo = `INV-${String(it.numero).padStart(3, "0")}`;
  const nome = v("titulo") || "Equipamento industrial";
  const linhas = (
    [
      ["Fabricante", "fabricante"],
      ["Modelo", "modelo"],
      ["Ano", "ano"],
      ["Capacidade", "capacidade"],
      ["Potência", "potencia"],
      ["Tensão", "tensao"],
      ["Material", "material"],
    ] as const
  )
    .filter(([, k]) => v(k))
    .map(([r, k]) => `${r}: ${v(k)}`);
  const partes = [nome, linhas.join("\n"), v("observacoes"), `Código: ${codigo}\nConecta Ativos · conectaativos.ind.br`].filter(Boolean);
  return { title: nome.slice(0, 100), description: partes.join("\n\n").slice(0, 4900) };
}

/**
 * Ativar: o vídeo recebe o nome e os dados do item e fica público.
 * Desativar: volta para privado. Só a administradora chama.
 */
export async function mudarVisibilidade(sb: SupabaseClient, itemId: string, publico: boolean): Promise<void> {
  const { data } = await sb.from("inventario_itens").select("*").eq("id", itemId).maybeSingle();
  const it = data as Record<string, unknown> | null;
  const videoId = it?.video_youtube_id ? String(it.video_youtube_id) : null;
  if (!it || !videoId) throw new Error("Este item ainda não tem vídeo no YouTube.");
  const token = await tokenDeAcesso(sb);
  const r = await fetch("https://www.googleapis.com/youtube/v3/videos?part=snippet,status", {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      id: videoId,
      snippet: { ...textosDoItem(it), categoryId: "28" },
      status: { privacyStatus: publico ? "public" : "private", selfDeclaredMadeForKids: false },
    }),
  });
  const j = (await r.json().catch(() => null)) as { status?: { privacyStatus?: string }; error?: { message?: string } } | null;
  if (!r.ok) {
    if (r.status === 403 && /insufficient|scope/i.test(j?.error?.message ?? ""))
      throw new Error("Falta permissão: no painel › Inventários › YouTube, clique em \"Conectar de novo\".");
    throw new Error(`YouTube: ${j?.error?.message ?? r.status}`);
  }
  if (publico && j?.status?.privacyStatus !== "public")
    throw new Error("O nome e os dados foram para o vídeo, mas o YouTube manteve privado. Isso acontece enquanto o Google não aprovar o projeto (auditoria da API).");
  await sb.from("inventario_itens").update({ video_publico: publico }).eq("id", itemId);
}
