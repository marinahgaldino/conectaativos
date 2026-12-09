/**
 * Cloudflare R2 (armazenamento sem custo de tráfego de saída) pela API compatível com S3.
 * As fotos continuam sendo enviadas ao Supabase; na primeira vez que alguém abre uma foto,
 * ela é copiada para o R2 e, dali em diante, sai sempre do R2 (o Supabase não envia de novo).
 *
 * Segredos no Worker (Cloudflare > Workers > conecta-ativos > Configurações > Variáveis e segredos):
 *   R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY  (token R2 com leitura e escrita no bucket conecta-midia)
 * Sem os segredos, tudo segue funcionando como antes (direto do Supabase).
 */
const CONTA = "7757cd7dc0df5050e37d594699a678b9";
const BUCKET = "conecta-midia";
const HOST = `${CONTA}.r2.cloudflarestorage.com`;

function credenciais(): { id: string; segredo: string } | null {
  const id = process.env["R2_ACCESS_KEY_ID"];
  const segredo = process.env["R2_SECRET_ACCESS_KEY"];
  return id && segredo ? { id, segredo } : null;
}

export function r2Ativo(): boolean {
  return credenciais() !== null;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256Hex(s: string) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}
async function hmac(chave: ArrayBuffer | Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", chave, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
const codificar = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** Requisição assinada (AWS SigV4) para o R2. */
async function r2Fetch(metodo: "GET" | "PUT" | "HEAD", chave: string, extra: Record<string, string> = {}, corpo?: BodyInit) {
  const cred = credenciais();
  if (!cred) throw new Error("R2 sem credenciais");
  const agora = new Date();
  const amzDate = agora.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dia = amzDate.slice(0, 8);
  const caminho = "/" + BUCKET + "/" + chave.split("/").map(codificar).join("/");
  const cab: Record<string, string> = {
    host: HOST,
    "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
    "x-amz-date": amzDate,
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k.toLowerCase(), v])),
  };
  const nomes = Object.keys(cab).sort();
  const canonico = [metodo, caminho, "", ...nomes.map((n) => `${n}:${cab[n].trim()}`), "", nomes.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const escopo = `${dia}/auto/s3/aws4_request`;
  const paraAssinar = ["AWS4-HMAC-SHA256", amzDate, escopo, await sha256Hex(canonico)].join("\n");
  let k: ArrayBuffer = await hmac(enc.encode("AWS4" + cred.segredo), dia);
  k = await hmac(k, "auto");
  k = await hmac(k, "s3");
  k = await hmac(k, "aws4_request");
  const assinatura = hex(await hmac(k, paraAssinar));
  const { host: _h, ...semHost } = cab;
  return fetch(`https://${HOST}${caminho}`, {
    method: metodo,
    headers: {
      ...semHost,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cred.id}/${escopo}, SignedHeaders=${nomes.join(";")}, Signature=${assinatura}`,
    },
    body: corpo,
  });
}

/** Lê do R2. `null` = não existe (ainda não foi copiado). */
export async function r2Ler(chave: string, intervalo?: string | null): Promise<Response | null> {
  const r = await r2Fetch("GET", chave, intervalo ? { range: intervalo } : {});
  if (r.status === 404) return null;
  if (!r.ok && r.status !== 206) throw new Error("R2 leitura " + r.status);
  return r;
}

/** Grava no R2. */
export async function r2Gravar(chave: string, dados: ArrayBuffer, tipo: string): Promise<void> {
  const r = await r2Fetch("PUT", chave, { "content-type": tipo }, dados);
  if (!r.ok) throw new Error("R2 gravação " + r.status);
}

/**
 * Link assinado (válido por `segundos`) para o navegador enviar (PUT) ou abrir (GET) um arquivo
 * direto no R2, sem passar pelo servidor nem pelo Supabase.
 */
export async function r2LinkAssinado(metodo: "GET" | "PUT", chave: string, segundos = 3600): Promise<string> {
  const cred = credenciais();
  if (!cred) throw new Error("R2 sem credenciais");
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dia = amzDate.slice(0, 8);
  const escopo = `${dia}/auto/s3/aws4_request`;
  const caminho = "/" + BUCKET + "/" + chave.split("/").map(codificar).join("/");
  const q: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cred.id}/${escopo}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(segundos),
    "X-Amz-SignedHeaders": "host",
  };
  const consulta = Object.keys(q)
    .sort()
    .map((k) => `${codificar(k)}=${codificar(q[k])}`)
    .join("&");
  const canonico = [metodo, caminho, consulta, `host:${HOST}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const paraAssinar = ["AWS4-HMAC-SHA256", amzDate, escopo, await sha256Hex(canonico)].join("\n");
  let k: ArrayBuffer = await hmac(enc.encode("AWS4" + cred.segredo), dia);
  k = await hmac(k, "auto");
  k = await hmac(k, "s3");
  k = await hmac(k, "aws4_request");
  const assinatura = hex(await hmac(k, paraAssinar));
  return `https://${HOST}${caminho}?${consulta}&X-Amz-Signature=${assinatura}`;
}
