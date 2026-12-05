import {
  tituloAnuncio,
  type CategorySlug,
  type Equipment,
  type EquipmentStatus,
  type MediaItem,
} from "@/data/equipment";
import { toEmbedUrl } from "@/lib/video-embed";
import { caminhoMiniatura } from "@/lib/miniatura";
import { fotoPublica, podeSerPublica, podeSerVideoPublico, videoPublico } from "@/lib/foto-publica";

export const BUCKET = "equipamentos";
export const SIGNED_TTL = 60 * 60 * 24 * 7; // 7 dias

export interface EquipmentRow {
  id: string;
  linkCode?: string | undefined;
  titulo: string | null;
  fabricante: string;
  modelo: string;
  categoria: string;
  cidade: string | null;
  estado: string;
  ano: number | null;
  preco_promocional?: number | null;
  preco_anterior?: number | null;
  preco_reduzido_em?: string | null;
  modo_preco?: string | null;
  preco_min: number | null;
  preco_max: number | null;
  sob_consulta: boolean;
  status: string;
  verificado: boolean;
  destaque: boolean;
  destaque_ordem: number | null;
  novo: boolean;
  imagem: string | null;
  fotos: string[] | null;
  videos: string[] | null;
  video_url: string | null;
  tecnicos: Record<string, string> | null;
  setores: string[] | null;
  watermark_opacity: number;
  watermark_size: number;
  legacy_watermark_photos: string[] | null;
  itens_inclusos: string | null;
}

export const SELECT_COLUMNS =
  "id, titulo, fabricante, modelo, categoria, cidade, estado, ano, preco_min, preco_max, preco_promocional, preco_anterior, preco_reduzido_em, modo_preco, sob_consulta, status, verificado, destaque, destaque_ordem, novo, imagem, fotos, videos, video_url, tecnicos, setores, watermark_opacity, watermark_size, legacy_watermark_photos, itens_inclusos";

/**
 * Caminhos de mídia do anúncio, com a capa sempre em primeiro lugar.
 * Retorna pares [tipo, caminho] para o chamador assinar as URLs.
 */
export function mediaPaths(row: EquipmentRow): Array<{ tipo: "foto" | "video"; path: string }> {
  const fotos = (row.fotos ?? []).filter(Boolean);
  const ordenadas = row.imagem ? [row.imagem, ...fotos.filter((p) => p !== row.imagem)] : fotos;
  return [
    ...ordenadas.map((path) => ({ tipo: "foto" as const, path })),
    ...(row.videos ?? []).filter(Boolean).map((path) => ({ tipo: "video" as const, path })),
  ];
}

export function toEquipment(
  row: EquipmentRow,
  imagem: string,
  galeria: MediaItem[] = [],
): Equipment {
  const embed = row.video_url ? toEmbedUrl(row.video_url) : null;
  const items: MediaItem[] = [
    ...galeria,
    ...(embed ? [{ tipo: "embed" as const, url: embed }] : []),
  ];

  return {
    id: row.id,
    ...(row.linkCode ? { linkCode: row.linkCode } : {}),
    titulo: row.titulo?.trim() || tituloAnuncio(row.fabricante, row.modelo),
    fabricante: row.fabricante,
    modelo: row.modelo,
    categoria: row.categoria as CategorySlug,
    cidade: row.cidade ?? "",
    estado: row.estado,
    ano: row.ano ?? null,
    precoPromocional: row.preco_promocional ?? null,
    precoAnterior: row.preco_anterior ?? null,
    precoReduzidoEm: row.preco_reduzido_em ?? null,
    modoPreco:
      row.modo_preco === "oferta"
        ? "oferta"
        : row.sob_consulta || row.modo_preco === "consulta"
          ? "consulta"
          : "preco",
    preco:
      row.sob_consulta || (row.preco_min == null && row.preco_max == null)
        ? null
        : {
            min: Number(row.preco_min ?? row.preco_max),
            max: Number(row.preco_max ?? row.preco_min),
          },
    status: row.status as EquipmentStatus,
    verificado: row.verificado,
    destaque: row.destaque,
    novo: row.novo,
    imagem,
    watermarkOpacity: row.watermark_opacity ?? 15,
    watermarkSize: row.watermark_size ?? 30,
    legacyWatermark: Boolean(
      row.imagem && (row.legacy_watermark_photos ?? []).includes(row.imagem),
    ),
    ...(items.length > 0 ? { galeria: items } : {}),
    ...(row.tecnicos && Object.keys(row.tecnicos).length > 0
      ? { especificacoes: row.tecnicos }
      : {}),
    ...(row.setores && row.setores.length > 0 ? { setores: row.setores } : {}),
    ...(row.itens_inclusos?.trim() ? { itensInclusos: row.itens_inclusos.trim() } : {}),
  };
}

interface SignerClient {
  storage: {
    from: (bucket: string) => {
      createSignedUrl: (
        path: string,
        ttl: number,
      ) => Promise<{ data: { signedUrl: string } | null }>;
      createSignedUrls: (
        paths: string[],
        ttl: number,
      ) => Promise<{ data: Array<{ path?: string | null; signedUrl?: string | null }> | null }>;
    };
  };
}

/**
 * URLs assinadas reaproveitadas entre requisições (mesma URL = o navegador e a CDN
 * conseguem guardar a foto em cache). Renovadas quando faltam menos de 2 dias.
 * `null` = arquivo inexistente (só para miniaturas), lembrado por 10 minutos.
 */
const cacheAssinadas = new Map<string, { url: string | null; ate: number }>();
const MARGEM_MS = 2 * 24 * 60 * 60 * 1000;
const FALTANTE_MS = 10 * 60 * 1000;

export async function assinarComCache(
  bucket: ReturnType<SignerClient["storage"]["from"]>,
  paths: string[],
  lembrarFaltantes: boolean,
): Promise<Map<string, string>> {
  const agora = Date.now();
  const mapa = new Map<string, string>();
  const faltam: string[] = [];
  for (const p of paths) {
    const c = cacheAssinadas.get(p);
    if (c && c.ate > agora) {
      if (c.url) mapa.set(p, c.url);
    } else faltam.push(p);
  }
  if (faltam.length) {
    try {
      const { data } = await bucket.createSignedUrls(faltam, SIGNED_TTL);
      const ok = new Set<string>();
      for (const item of data ?? []) {
        if (item?.path && item.signedUrl) {
          mapa.set(item.path, item.signedUrl);
          ok.add(item.path);
          cacheAssinadas.set(item.path, {
            url: item.signedUrl,
            ate: agora + SIGNED_TTL * 1000 - MARGEM_MS,
          });
        }
      }
      if (lembrarFaltantes)
        for (const p of faltam)
          if (!ok.has(p)) cacheAssinadas.set(p, { url: null, ate: agora + FALTANTE_MS });
    } catch {
      /* miniaturas são opcionais; originais seguem no fluxo normal */
      if (!lembrarFaltantes) throw new Error("Falha ao assinar fotos");
    }
    if (cacheAssinadas.size > 5000) cacheAssinadas.clear();
  }
  return mapa;
}

/**
 * Assina as mídias de várias linhas em UMA única chamada em lote.
 * Antes cada arquivo era assinado em fila (dezenas de idas e voltas, ~2,5 s).
 */
export async function signRowsMedia(
  client: SignerClient,
  rows: EquipmentRow[],
): Promise<Equipment[]> {
  const bucket = client.storage.from(BUCKET);
  const porLinha = rows.map((row) => mediaPaths(row));
  const todos = [...new Set(porLinha.flat().map((item) => item.path))];

  const mapa =
    todos.length > 0 ? await assinarComCache(bucket, todos, false) : new Map<string, string>();
  // Miniaturas de todas as fotos (capa nos cards; as demais na tira de fotos).
  const capas = porLinha.map((itens) => itens.find((i) => i.tipo === "foto")?.path ?? null);
  const thumbs = [
    ...new Set(
      porLinha
        .flat()
        .filter((i) => i.tipo === "foto")
        .map((i) => caminhoMiniatura(i.path)),
    ),
  ];
  const mapaThumbs = thumbs.length
    ? await assinarComCache(bucket, thumbs, true)
    : new Map<string, string>();

  return rows.map((row, index) => {
    const galeria: MediaItem[] = [];
    for (const item of porLinha[index] ?? []) {
      const url = mapa.get(item.path);
      const mini = item.tipo === "foto" ? mapaThumbs.get(caminhoMiniatura(item.path)) : undefined;
      if (url)
        galeria.push({
          tipo: item.tipo,
          url:
            item.tipo === "foto" && podeSerPublica(item.path)
              ? fotoPublica(item.path)
              : item.tipo === "video" && podeSerVideoPublico(item.path)
                ? videoPublico(item.path)
                : url,
          ...(mini
            ? { thumb: podeSerPublica(caminhoMiniatura(item.path)) ? fotoPublica(caminhoMiniatura(item.path)) : mini }
            : {}),
          ...(item.tipo === "foto"
            ? { legacyWatermark: (row.legacy_watermark_photos ?? []).includes(item.path) }
            : {}),
        });
    }
    const capa = galeria.find((m) => m.tipo === "foto")?.url ?? "";
    const capaPath = capas[index];
    const thumb = capaPath ? mapaThumbs.get(caminhoMiniatura(capaPath)) : undefined;
    const eq = toEquipment(row, capa, galeria);
    return thumb
      ? {
          ...eq,
          imagemThumb:
            capaPath && podeSerPublica(caminhoMiniatura(capaPath)) ? fotoPublica(caminhoMiniatura(capaPath)) : thumb,
        }
      : eq;
  });
}

/** Assina a capa e todos os itens da galeria de um anúncio. */
export async function signRowMedia(client: SignerClient, row: EquipmentRow): Promise<Equipment> {
  const [equipment] = await signRowsMedia(client, [row]);
  return equipment!;
}
