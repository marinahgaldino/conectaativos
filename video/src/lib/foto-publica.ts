/**
 * Fotos públicas dos anúncios por um endereço fixo do próprio site (com cache longo no
 * navegador e na Cloudflare). Antes cada visita recebia um link assinado novo e baixava a foto
 * de novo do Supabase, o que estourou o limite de tráfego do plano gratuito.
 * Vídeos e arquivos privados (ex.: fotos enviadas pelo proprietário) não usam este caminho.
 */
export const SITE_ORIGEM = "https://conectaativos.ind.br";

export function podeSerPublica(path: string): boolean {
  if (!path || path.length > 500 || path.includes("..") || path.startsWith("/")) return false;
  if (/^proprietario\//i.test(path)) return false;
  return /\.(jpe?g|png|webp|gif|avif)$/i.test(path);
}

export function fotoPublica(path: string): string {
  return SITE_ORIGEM + "/api/public/foto/" + path.split("/").map(encodeURIComponent).join("/");
}

/** Vídeos de anúncio pelo site: saem do R2 (sem custo de tráfego); o Supabase só envia na primeira vez. */
export function podeSerVideoPublico(path: string): boolean {
  if (!path || path.length > 500 || path.includes("..") || path.startsWith("/")) return false;
  if (/^proprietario\//i.test(path)) return false;
  return /\.(mp4|mov|m4v|webm|3gp)$/i.test(path);
}

export function videoPublico(path: string): string {
  return SITE_ORIGEM + "/api/public/video/" + path.split("/").map(encodeURIComponent).join("/");
}
