/**
 * Gera o PDF da proposta ao cliente direto no navegador (arquivo para baixar),
 * desenhando cada página A4 num canvas. Só roda no navegador.
 */
import { formatarPreco } from "./preco";
import { montarPdfJpeg, type LinkPdf, type PaginaJpeg } from "./pdf-simples";
import { TEXTOS_MODO, type ModoProjeto } from "./modo-projeto";

export interface ItemPdf {
  /** Dados técnicos completos, um por linha ("Chave: valor"). Usado na lista sem valores. */
  tecnicos?: string[];
  titulo: string;
  subtitulo: string;
  descricao: string;
  tecnica: string;
  inclui: string;
  valor: number | null;
  fotos: string[];
  /** Anúncios de referência (consulta de preço): viram links clicáveis no PDF. */
  referencias?: Array<{ url: string; titulo: string | null; preco: number | null }>;
}

export interface DadosPdf {
  cliente: string;
  data: string;
  total: number;
  semValor: number;
  itens: ItemPdf[];
  logoUrl: string;
  /** Venda (padrão) ou consulta de preço: muda só os textos. */
  modo?: ModoProjeto;
  /**
   * Lista para compartilhar com interessados: sem valores, sem o nome do cliente e
   * com todos os dados técnicos (cada item ocupa a altura que precisar).
   */
  semValores?: boolean;
}

export const TEXTOS_SEM_VALORES = {
  titulo: "Equipamentos disponíveis",
  rodape:
    "Conecta Ativos · conectaativos.ind.br · Conectamos você a oportunidades em equipamentos industriais. Valores sob consulta.",
};

// Página A4 em mm, desenhada a 150 dpi.
const MM = 150 / 25.4;
const PAG_W = 210;
const PAG_H = 297;
const MARGEM = 12;
const UTIL_W = PAG_W - MARGEM * 2;
const ITEM_H = 62;
const ITEM_GAP = 4;
const POR_PAGINA = 4;
const POR_PRIMEIRA = 3;

const COR = {
  texto: "#111827",
  metal: "#374151",
  claro: "#6b7280",
  borda: "#e2e6ee",
  azul: "#2563eb",
  azulEscuro: "#143b7e",
  azulClaro: "#eef3fe",
  semFoto: "#f1f3f6",
};

/** Ordena pelo valor que o cliente recebe (maior primeiro); sem valor vai para o fim. */
export function ordenarPorValor<T extends { valorCliente: number | null }>(itens: T[]): T[] {
  return itens
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const va = a.item.valorCliente;
      const vb = b.item.valorCliente;
      if (va == null && vb == null) return a.i - b.i;
      if (va == null) return 1;
      if (vb == null) return -1;
      return Number(vb) - Number(va) || a.i - b.i;
    })
    .map((x) => x.item);
}

async function carregarImagem(url: string): Promise<HTMLImageElement | null> {
  try {
    // Baixa como blob para o canvas não ficar "contaminado" e poder exportar.
    const r = await fetch(url, { mode: "cors" });
    if (!r.ok) return null;
    const obj = URL.createObjectURL(await r.blob());
    const img = new Image();
    img.decoding = "async";
    img.src = obj;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

function fonte(peso: number, pt: number, familia: string) {
  // pt -> mm (1 pt = 0,3528 mm) -> px
  return `${peso} ${pt * 0.3528 * MM}px ${familia}`;
}

/** Quebra o texto em até `max` linhas; a última termina em "…" se sobrar texto. */
function linhas(ctx: CanvasRenderingContext2D, texto: string, larguraMm: number, max: number) {
  if (max <= 0) return [];
  const larg = larguraMm * MM;
  const cabe = (s: string) => ctx.measureText(s).width <= larg;
  const todas: string[] = [];
  let atual = "";
  for (const palavra of texto.replace(/\s+/g, " ").trim().split(" ").filter(Boolean)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (cabe(tentativa) || !atual) atual = tentativa;
    else {
      todas.push(atual);
      atual = palavra;
    }
  }
  if (atual) todas.push(atual);
  const out = todas.slice(0, max);
  const sobrou = todas.length > max;
  return out.map((l, i) => {
    let s = l;
    const ultima = i === out.length - 1;
    if (ultima && sobrou) {
      while (s && !cabe(`${s}…`)) s = s.slice(0, -1);
      return `${s.trimEnd()}…`;
    }
    if (!cabe(s)) {
      while (s.length > 1 && !cabe(`${s}…`)) s = s.slice(0, -1);
      return `${s}…`;
    }
    return s;
  });
}

function retArred(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x * MM, y * MM, w * MM, h * MM, r * MM);
}

/** Desenha a imagem cobrindo a área (corta as sobras), com cantos arredondados. */
function imagemCobrindo(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.save();
  retArred(ctx, x, y, w, h, r);
  ctx.clip();
  if (img && img.naturalWidth) {
    const escala = Math.max((w * MM) / img.naturalWidth, (h * MM) / img.naturalHeight);
    const dw = img.naturalWidth * escala;
    const dh = img.naturalHeight * escala;
    ctx.drawImage(img, x * MM + (w * MM - dw) / 2, y * MM + (h * MM - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = COR.semFoto;
    ctx.fillRect(x * MM, y * MM, w * MM, h * MM);
  }
  ctx.restore();
}

function texto(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  cor: string,
  alinhar: CanvasTextAlign = "left",
) {
  ctx.fillStyle = cor;
  ctx.textAlign = alinhar;
  ctx.fillText(s, x * MM, y * MM);
}

function desenharItem(
  rotuloValor: string,
  ctx: CanvasRenderingContext2D,
  item: ItemPdf,
  n: number,
  y: number,
  fotos: (HTMLImageElement | null)[],
  familia: string,
): LinkPdf[] {
  const x = MARGEM;
  const links: LinkPdf[] = [];
  ctx.strokeStyle = COR.borda;
  ctx.lineWidth = 0.3 * MM;
  retArred(ctx, x, y, UTIL_W, ITEM_H, 3);
  ctx.stroke();

  const pad = 4;
  // Fotos: principal 4:3 e até 3 miniaturas embaixo.
  const fotoW = 44;
  const fotoH = 33;
  imagemCobrindo(ctx, fotos[0] ?? null, x + pad, y + pad, fotoW, fotoH, 2);
  if (!fotos[0]) {
    ctx.font = fonte(400, 8, familia);
    texto(ctx, "Sem foto", x + pad + fotoW / 2, y + pad + fotoH / 2 + 1, COR.claro, "center");
  }
  const mini = (fotoW - 3) / 3;
  fotos.slice(1, 4).forEach((img, i) => {
    imagemCobrindo(ctx, img, x + pad + i * (mini + 1.5), y + pad + fotoH + 1.5, mini, mini, 1.2);
  });

  // Valor à direita.
  const valW = 40;
  const valX = x + UTIL_W - pad - valW;
  ctx.fillStyle = COR.azulClaro;
  retArred(ctx, valX, y + pad, valW, 17, 2);
  ctx.fill();
  ctx.font = fonte(400, 7, familia);
  texto(ctx, rotuloValor, valX + valW - 3, y + pad + 6, COR.metal, "right");
  ctx.font = fonte(700, 11.5, familia);
  texto(
    ctx,
    item.valor != null ? formatarPreco(item.valor) : "A definir",
    valX + valW - 3,
    y + pad + 13,
    COR.azulEscuro,
    "right",
  );

  // Anúncios de referência embaixo do valor, cada um clicável.
  const refs = (item.referencias ?? []).filter((r) => r.url);
  if (refs.length) {
    let ry = y + pad + 22;
    ctx.font = fonte(500, 6.5, familia);
    texto(ctx, "Anúncios de referência", valX, ry, COR.metal);
    ry += 4;
    const cabem = Math.floor((y + ITEM_H - pad - ry + 3) / 4);
    refs.slice(0, Math.max(0, cabem)).forEach((r, i) => {
      let site = "";
      try {
        site = new URL(r.url).hostname.replace(/^www\./, "");
      } catch {
        /* sem domínio */
      }
      const rotulo = [
        `${i + 1}. ${site || "anúncio"}`,
        r.preco != null ? formatarPreco(r.preco) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      ctx.font = fonte(400, 6.5, familia);
      const l = linhas(ctx, rotulo, valW, 1)[0] ?? rotulo;
      texto(ctx, l, valX, ry, COR.azul);
      const larg = Math.min(valW, ctx.measureText(l).width / MM);
      ctx.fillStyle = COR.azul;
      ctx.fillRect(valX * MM, (ry + 0.6) * MM, larg * MM, 0.15 * MM);
      links.push({ x: valX, y: ry - 2.8, w: larg, h: 3.6, url: r.url });
      ry += 4;
    });
  }

  // Textos no meio.
  const tx = x + pad + fotoW + 5;
  const tw = valX - 4 - tx;
  let ty = y + pad + 3;
  ctx.font = fonte(500, 7, familia);
  texto(ctx, `Item ${n}`, tx, ty, COR.claro);
  ty += 5;
  ctx.font = fonte(700, 10.5, familia);
  for (const l of linhas(ctx, item.titulo, tw, 2)) {
    texto(ctx, l, tx, ty, COR.texto);
    ty += 4.6;
  }
  if (item.subtitulo) {
    ctx.font = fonte(400, 8, familia);
    for (const l of linhas(ctx, item.subtitulo, tw, 1)) texto(ctx, l, tx, ty, COR.claro);
    ty += 4.4;
  }
  ty += 0.6;
  const limite = y + ITEM_H - pad;
  const bloco = (s: string, max: number, cor: string) => {
    if (!s) return;
    ctx.font = fonte(400, 8, familia);
    const cabem = Math.max(0, Math.min(max, Math.floor((limite - ty + 1) / 3.7)));
    for (const l of linhas(ctx, s, tw, cabem)) {
      texto(ctx, l, tx, ty, cor);
      ty += 3.7;
    }
    ty += 0.8;
  };
  bloco(item.descricao, 4, COR.texto);
  bloco(item.tecnica, 3, COR.metal);
  bloco(item.inclui ? `Inclui: ${item.inclui}` : "", 1, COR.texto);
  return links;
}

/**
 * Item da lista sem valores: foto à esquerda e, à direita, título, descrição e
 * TODOS os dados técnicos (um por linha). Com `medir`, só calcula a altura.
 */
function itemSemValores(
  ctx: CanvasRenderingContext2D,
  item: ItemPdf,
  n: number,
  y: number,
  fotos: (HTMLImageElement | null)[],
  familia: string,
  medir: boolean,
): number {
  const x = MARGEM;
  const pad = 4;
  const fotoW = 44;
  const fotoH = 33;
  const mini = (fotoW - 3) / 3;
  const altFotos = pad + fotoH + (item.fotos.length > 1 ? 1.5 + mini : 0) + pad;
  const tx = x + pad + fotoW + 5;
  const tw = x + UTIL_W - pad - tx;
  let ty = y + pad + 3;
  const escrever = (s: string, cor: string) => {
    if (!medir) texto(ctx, s, tx, ty, cor);
  };
  ctx.font = fonte(500, 7, familia);
  escrever(`Item ${n}`, COR.claro);
  ty += 5;
  ctx.font = fonte(700, 10.5, familia);
  for (const l of linhas(ctx, item.titulo, tw, 3)) {
    escrever(l, COR.texto);
    ty += 4.6;
  }
  if (item.subtitulo) {
    ctx.font = fonte(400, 8, familia);
    for (const l of linhas(ctx, item.subtitulo, tw, 1)) escrever(l, COR.claro);
    ty += 4.4;
  }
  ty += 0.6;
  if (item.descricao) {
    ctx.font = fonte(400, 8, familia);
    for (const l of linhas(ctx, item.descricao, tw, 6)) {
      escrever(l, COR.texto);
      ty += 3.7;
    }
    ty += 1.2;
  }
  const tecnicos = item.tecnicos ?? [];
  if (tecnicos.length) {
    ctx.font = fonte(700, 7.5, familia);
    escrever("Dados técnicos", COR.metal);
    ty += 3.9;
    ctx.font = fonte(400, 7.5, familia);
    for (const t of tecnicos) {
      for (const l of linhas(ctx, `• ${t}`, tw, 3)) {
        escrever(l, COR.metal);
        ty += 3.5;
      }
    }
    ty += 0.6;
  }
  if (item.inclui) {
    ctx.font = fonte(400, 8, familia);
    for (const l of linhas(ctx, `Inclui: ${item.inclui}`, tw, 3)) {
      escrever(l, COR.texto);
      ty += 3.7;
    }
  }
  const altura = Math.max(altFotos, ty - y + pad - 2);
  if (!medir) {
    ctx.strokeStyle = COR.borda;
    ctx.lineWidth = 0.3 * MM;
    retArred(ctx, x, y, UTIL_W, altura, 3);
    ctx.stroke();
    imagemCobrindo(ctx, fotos[0] ?? null, x + pad, y + pad, fotoW, fotoH, 2);
    if (!fotos[0]) {
      ctx.font = fonte(400, 8, familia);
      texto(ctx, "Sem foto", x + pad + fotoW / 2, y + pad + fotoH / 2 + 1, COR.claro, "center");
    }
    fotos.slice(1, 4).forEach((img, i) => {
      imagemCobrindo(ctx, img, x + pad + i * (mini + 1.5), y + pad + fotoH + 1.5, mini, mini, 1.2);
    });
  }
  return altura;
}

function desenharCabecalho(
  ctx: CanvasRenderingContext2D,
  d: DadosPdf,
  logo: HTMLImageElement | null,
  familia: string,
): number {
  let y = MARGEM;
  if (logo && logo.naturalWidth) {
    const h = 9;
    const w = (logo.naturalWidth / logo.naturalHeight) * h;
    ctx.drawImage(logo, MARGEM * MM, y * MM, w * MM, h * MM);
    ctx.font = fonte(700, 12, familia);
    ctx.textAlign = "left";
    ctx.fillStyle = COR.texto;
    const xNome = MARGEM + w + 3;
    ctx.fillText("CONECTA", xNome * MM, (y + 6.4) * MM);
    const larg = ctx.measureText("CONECTA ").width / MM;
    ctx.fillStyle = COR.azul;
    ctx.fillText("ATIVOS", (xNome + larg) * MM, (y + 6.4) * MM);
  }
  ctx.font = fonte(400, 9, familia);
  texto(ctx, d.data, PAG_W - MARGEM, y + 6, COR.metal, "right");
  y += 13;
  ctx.fillStyle = COR.borda;
  ctx.fillRect(MARGEM * MM, y * MM, UTIL_W * MM, 0.3 * MM);
  y += 9;
  ctx.font = fonte(700, 15, familia);
  if (d.semValores) {
    texto(ctx, TEXTOS_SEM_VALORES.titulo, MARGEM, y, COR.texto);
    y += 6;
    ctx.font = fonte(400, 9.5, familia);
    texto(ctx, `${d.itens.length} equipamento(s) · Valores sob consulta`, MARGEM, y, COR.metal);
    return y + 7;
  }
  texto(ctx, TEXTOS_MODO[d.modo ?? "venda"].titulo, MARGEM, y, COR.texto);
  y += 6;
  ctx.font = fonte(400, 9.5, familia);
  texto(ctx, `Preparado para ${d.cliente}`, MARGEM, y, COR.metal);
  y += 5;

  const caixaW = (UTIL_W - 4) / 2;
  const caixas: Array<[string, string, string, boolean]> = [
    ["Equipamentos", String(d.itens.length), "", false],
    [
      TEXTOS_MODO[d.modo ?? "venda"].total,
      formatarPreco(d.total),
      d.semValor > 0 ? `${d.semValor} item(ns) com valor a definir` : "",
      true,
    ],
  ];
  caixas.forEach(([rotulo, valor, nota, destaque], i) => {
    const cx = MARGEM + i * (caixaW + 4);
    retArred(ctx, cx, y, caixaW, 17, 3);
    if (destaque) {
      ctx.fillStyle = COR.azulClaro;
      ctx.fill();
    }
    ctx.strokeStyle = destaque ? "#a9c1f5" : COR.borda;
    ctx.lineWidth = 0.3 * MM;
    ctx.stroke();
    ctx.font = fonte(400, 8, familia);
    texto(ctx, rotulo, cx + 4, y + 5.5, COR.metal);
    ctx.font = fonte(700, 13, familia);
    texto(ctx, valor, cx + 4, y + 11.5, destaque ? COR.azulEscuro : COR.texto);
    if (nota) {
      ctx.font = fonte(400, 7, familia);
      texto(ctx, nota, cx + 4, y + 15, COR.metal);
    }
  });
  return y + 17 + 6;
}

function rodape(
  ctx: CanvasRenderingContext2D,
  pag: number,
  total: number,
  familia: string,
  aviso: string,
) {
  ctx.font = fonte(400, 7, familia);
  // Aviso em até 2 linhas, sem invadir o número da página.
  const ls = linhas(ctx, aviso, UTIL_W - 24, 2);
  let y = PAG_H - 6 - (ls.length - 1) * 3.2;
  for (const l of ls) {
    texto(ctx, l, MARGEM, y, COR.claro);
    y += 3.2;
  }
  texto(ctx, `Página ${pag} de ${total}`, PAG_W - MARGEM, PAG_H - 6, COR.claro, "right");
}

/** Gera o PDF e devolve os bytes. `aoProgredir` recebe de 0 a 1. */
export async function gerarPdfProposta(
  d: DadosPdf,
  aoProgredir?: (p: number) => void,
): Promise<Uint8Array> {
  const familia =
    (typeof document !== "undefined" && getComputedStyle(document.body).fontFamily) ||
    "Helvetica, Arial, sans-serif";
  if (typeof document !== "undefined") await document.fonts?.ready;

  const textos = TEXTOS_MODO[d.modo ?? "venda"];
  const logo = await carregarImagem(d.logoUrl);
  if (d.semValores) return gerarSemValores(d, logo, familia, aoProgredir);
  const grupos: ItemPdf[][] = [d.itens.slice(0, POR_PRIMEIRA)];
  for (let i = POR_PRIMEIRA; i < d.itens.length; i += POR_PAGINA)
    grupos.push(d.itens.slice(i, i + POR_PAGINA));

  const paginas: PaginaJpeg[] = [];
  let feitos = 0;
  let numero = 1;
  for (let p = 0; p < grupos.length; p++) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(PAG_W * MM);
    canvas.height = Math.round(PAG_H * MM);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Seu navegador não conseguiu desenhar o PDF.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = "alphabetic";

    let y = p === 0 ? desenharCabecalho(ctx, d, logo, familia) : MARGEM;
    const links: LinkPdf[] = [];
    for (const item of grupos[p]!) {
      const fotos = await Promise.all(item.fotos.slice(0, 4).map(carregarImagem));
      links.push(...desenharItem(textos.valorItem, ctx, item, numero++, y, fotos, familia));
      y += ITEM_H + ITEM_GAP;
      feitos++;
      aoProgredir?.(feitos / Math.max(1, d.itens.length));
    }
    rodape(ctx, p + 1, grupos.length, familia, textos.rodape);

    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.86));
    if (!blob) throw new Error("Não foi possível gerar a página.");
    paginas.push({
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      larguraPx: canvas.width,
      alturaPx: canvas.height,
      links,
    });
  }
  return montarPdfJpeg(
    paginas,
    `${d.modo === "consulta" ? "Consulta de preço" : "Projeto de venda"} - ${d.cliente}`,
  );
}

function novaPagina(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAG_W * MM);
  canvas.height = Math.round(PAG_H * MM);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Seu navegador não conseguiu desenhar o PDF.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = "alphabetic";
  return [canvas, ctx];
}

async function gerarSemValores(
  d: DadosPdf,
  logo: HTMLImageElement | null,
  familia: string,
  aoProgredir?: (p: number) => void,
): Promise<Uint8Array> {
  const limite = PAG_H - 14;
  const canvases: HTMLCanvasElement[] = [];
  let [canvas, ctx] = novaPagina();
  canvases.push(canvas);
  let y = desenharCabecalho(ctx, d, logo, familia);
  let feitos = 0;
  for (const item of d.itens) {
    const fotos = await Promise.all(item.fotos.slice(0, 4).map(carregarImagem));
    const h = itemSemValores(ctx, item, feitos + 1, y, fotos, familia, true);
    if (y + h > limite && y > MARGEM + 1) {
      [canvas, ctx] = novaPagina();
      canvases.push(canvas);
      y = MARGEM;
    }
    itemSemValores(ctx, item, feitos + 1, y, fotos, familia, false);
    y += h + ITEM_GAP;
    feitos++;
    aoProgredir?.(feitos / Math.max(1, d.itens.length));
  }
  const paginas: PaginaJpeg[] = [];
  for (let p = 0; p < canvases.length; p++) {
    const c = canvases[p]!;
    rodape(c.getContext("2d")!, p + 1, canvases.length, familia, TEXTOS_SEM_VALORES.rodape);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.86));
    if (!blob) throw new Error("Não foi possível gerar a página.");
    paginas.push({
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      larguraPx: c.width,
      alturaPx: c.height,
      links: [],
    });
  }
  return montarPdfJpeg(paginas, "Equipamentos disponíveis - Conecta Ativos");
}

/** Baixa os bytes como arquivo .pdf. */
export function baixarArquivo(bytes: Uint8Array, nome: string) {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
