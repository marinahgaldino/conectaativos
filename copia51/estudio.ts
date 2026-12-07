// Motor de desenho do Estúdio de Posts — canvas 2D puro, sem dependências.
// A mesma função desenha a prévia e o PNG exportado, garantindo que fiquem idênticos.
import { desenharIndustrial, type PaletaIndustrial } from "./estudio-industrial";
import { desenharPrecoReduzido, precoPadrao, type PrecoReduzidoState } from "./estudio-preco";

export type FormatoId = "feed" | "retrato" | "alto" | "stories";

export const FORMATOS: Record<FormatoId, { w: number; h: number; rotulo: string; sufixo: string }> = {
  feed: { w: 1080, h: 1080, rotulo: "Feed quadrado", sufixo: "feed" },
  retrato: { w: 1080, h: 1350, rotulo: "Feed retrato 4:5", sufixo: "retrato" },
  // 3:4: a grade do perfil do Instagram mostra os posts nessa proporção.
  alto: { w: 1080, h: 1440, rotulo: "Feed 3:4", sufixo: "3x4" },
  stories: { w: 1080, h: 1920, rotulo: "Stories 9:16", sufixo: "stories" },
};

export const MARGEM = 56;
export const SAFE_STORIES = 250;

export interface FotoState {
  zoom: number; // 1 = cover exato
  x: number; // deslocamento em fração da largura (-0,5 a 0,5)
  y: number;
  brilho: number; // 100 = normal
  contraste: number;
  saturacao: number;
  /** Modo de enquadramento; ausente = "preencher". */
  enquadramento?: Enquadramento;
  /** Desfoque do fundo nos modos "foto inteira" (px). */
  desfoque?: number;
  /** Zoom/posição próprios dos modos "foto inteira" (1 = foto ocupa a largura). */
  inteira?: { zoom: number; y: number };
}

export type Enquadramento = "preencher" | "inteira-desfoque" | "inteira-solido";
export const FUNDO_PADRAO = "#1B2433";
export const MARGEM_TOPO_INTEIRA = 90;

export interface LogoState {
  deslocamentoY?: number; // ajuste vertical próprio do formato
  x: number; // fração da largura
  y: number; // fração da altura
  largura: number; // px no canvas
}

export interface MarcaState {
  ativa: boolean;
  opacidade: number; // 0 a 100
  /** Largura em porcentagem do post. Valores antigos em px são normalizados no editor. */
  largura: number;
  /** Campos antigos mantidos opcionais apenas para ler modelos salvos. */
  x?: number;
  y?: number;
  usarPrincipal?: boolean;
}

export interface FaixaState {
  intensidade: number; // 0 a 100
  altura: number; // fração da altura (0,2 a 0,9)
}

export interface TituloState {
  deslocamentoY?: number; // fração da altura; ausente = posição original
  visivel?: boolean; // ausente = visível (compatibilidade com modelos antigos)
  linhas: string[]; // até 3
  azuis: string[]; // chaves "linha:palavra" pintadas de azul
  divisor: boolean;
  tamanho: number; // px
}

export interface ItensState {
  deslocamentoY?: number; // fração da altura; ausente = posição original
  visivel?: boolean;
  lista: string[];
  tamanho: number;
}

export interface LocalState {
  deslocamentoY?: number; // fração da altura; ausente = posição original
  visivel?: boolean;
  rotulo: string;
  cidade: string;
  tamanhoRotulo: number;
  tamanhoCidade: number;
}

export interface FormatoState {
  textosDeslocamentoY?: number; // deslocamento conjunto; não é copiado entre formatos
  foto: FotoState;
  logo: LogoState;
  marca: MarcaState;
  faixa: FaixaState;
  titulo: TituloState;
  itens: ItensState;
  local: LocalState;
}

export interface EstudioState {
  estilo?: "atual" | "industrial" | "preco";
  /** Modelo "Preço reduzido" (padrão fixo da marca). */
  precoReduzido?: PrecoReduzidoState;
  composicaoIndustrial?: "auto" | "maquinas" | "individual";
  /** Dados técnicos no modelo Industrial: tópicos (padrão) ou texto corrido separado por "|". */
  dadosIndustrial?: "topicos" | "texto";
  anuncioIndustrial?: { fabricante: string; tema: string };
  recortarEquipamento?: boolean;
  cantoneiras?: boolean; // riscos em 90° nos cantos (ausente = ligado)
  formato: FormatoId;
  cores: { azul: string; texto: string; fundo?: string };
  formatos: Record<FormatoId, FormatoState>;
}

export function formatoPadrao(): FormatoState {
  return {
    foto: { zoom: 1, x: 0, y: 0, brilho: 100, contraste: 100, saturacao: 100 },
    logo: { x: MARGEM / 1080, y: MARGEM / 1350, largura: 300 },
    marca: { ativa: true, opacidade: 85, largura: 40 },
    faixa: { intensidade: 82, altura: 0.52 },
    // Começa em branco: o texto vem do anúncio escolhido ou é digitado.
    titulo: { linhas: [""], azuis: [], divisor: true, tamanho: 58 },
    itens: {
      lista: [],
      tamanho: 26,
    },
    local: { rotulo: "LOCALIZAÇÃO:", cidade: "", tamanhoRotulo: 22, tamanhoCidade: 25 },
  };
}

export function estadoPadrao(): EstudioState {
  return {
    formato: "retrato",
    // Azul tirado do logo da Conecta (tom claro do "A", que lê bem sobre o fundo escuro).
    cores: { azul: "#3F6CA7", texto: "#FFFFFF" },
    formatos: { feed: formatoPadrao(), retrato: formatoPadrao(), alto: formatoPadrao(), stories: { ...formatoPadrao(), logo: { x: MARGEM / 1080, y: SAFE_STORIES / 1920, largura: 300 } } },
  };
}

export interface EstudioImagens {
  logoOriginal?: HTMLImageElement | null;
  recorte?: HTMLImageElement | null;
  paletaIndustrial?: PaletaIndustrial;
  foto: HTMLImageElement | null;
  /** Segunda foto (modelo "Preço reduzido": a de baixo). */
  foto2?: HTMLImageElement | null;
  /** Vídeo de fundo (substitui a foto quando presente). */
  video?: HTMLVideoElement | null;
  fotoComMarca?: boolean;
  logo: HTMLImageElement | null;
  marca: HTMLImageElement | null;
}

function fonte(peso: number, tamanho: number): string {
  return `${peso} ${tamanho}px Montserrat, Arial, sans-serif`;
}

/** Retângulo ocupado por uma imagem desenhada com largura fixa. */
export function retanguloImagem(img: HTMLImageElement, largura: number, cx: number, cy: number) {
  const h = (largura * img.naturalHeight) / img.naturalWidth;
  return { x: cx - largura / 2, y: cy - h / 2, w: largura, h };
}

/** Desenha a arte completa no contexto informado (prévia ou exportação). */
/** Riscos em 90° no canto superior esquerdo e no inferior direito (como nos posts da marca). */
export function desenharCantoneiras(ctx: CanvasRenderingContext2D, W: number, H: number, cor: string) {
  const k = W / 1080;
  const ins = 30 * k, bracoH = 140 * k, bracoV = 135 * k;
  ctx.save();
  ctx.strokeStyle = cor;
  ctx.lineWidth = 4 * k;
  ctx.lineCap = "square";
  ctx.beginPath();
  ctx.moveTo(ins, ins + bracoV); ctx.lineTo(ins, ins); ctx.lineTo(ins + bracoH, ins);
  ctx.moveTo(W - ins - bracoH, H - ins); ctx.lineTo(W - ins, H - ins); ctx.lineTo(W - ins, H - ins - bracoV);
  ctx.stroke();
  ctx.restore();
}

export function desenharArte(
  ctx: CanvasRenderingContext2D,
  estado: EstudioState,
  formato: FormatoId,
  imagens: EstudioImagens,
): { blocoTopo: number } {
  const { w: W, h: H } = FORMATOS[formato];
  if (estado.estilo === "industrial") return desenharIndustrial(ctx, estado, formato, imagens, W, H);
  if (estado.estilo === "preco")
    return desenharPrecoReduzido(ctx, estado.precoReduzido ?? precoPadrao(), { foto: imagens.foto, foto2: imagens.foto2, logo: imagens.logoOriginal ?? imagens.logo }, W, H, estado.cores.azul);
  const f = estado.formatos[formato];
  const { azul, texto } = estado.cores;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#111827";
  ctx.fillRect(0, 0, W, H);

  // 1. Foto de fundo (cover + zoom + deslocamento + filtros)
  const modo = f.foto.enquadramento ?? "preencher";
  const filtros = `brightness(${f.foto.brilho}%) contrast(${f.foto.contraste}%) saturate(${f.foto.saturacao}%)`;
  const midia: CanvasImageSource | null = imagens.video ?? imagens.foto;
  const iw = imagens.video ? imagens.video.videoWidth : (imagens.foto?.naturalWidth ?? 1);
  const ih = imagens.video ? imagens.video.videoHeight : (imagens.foto?.naturalHeight ?? 1);
  if (midia && modo === "preencher") {
    const img = midia;
    const escala = Math.max(W / iw, H / ih) * f.foto.zoom;
    const dw = iw * escala;
    const dh = ih * escala;
    const dx = (W - dw) / 2 + f.foto.x * W;
    const dy = (H - dh) / 2 + f.foto.y * H;
    ctx.save();
    ctx.filter = filtros;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  } else if (midia) {
    const img = midia;
    // Camada de fundo
    if (modo === "inteira-desfoque") {
      const blur = f.foto.desfoque ?? 40;
      const sobra = blur * 2;
      const esc = Math.max((W + sobra * 2) / iw, (H + sobra * 2) / ih);
      const bw = iw * esc;
      const bh = ih * esc;
      ctx.save();
      ctx.filter = `blur(${blur}px) brightness(45%)`;
      ctx.drawImage(img, (W - bw) / 2, (H - bh) / 2, bw, bh);
      ctx.restore();
    } else {
      ctx.fillStyle = estado.cores.fundo ?? FUNDO_PADRAO;
      ctx.fillRect(0, 0, W, H);
    }
    // Camada da frente: foto inteira, sem corte
    const aj = f.foto.inteira ?? { zoom: 1, y: 0 };
    const esc = (W / iw) * aj.zoom;
    const fw = iw * esc;
    const fh = ih * esc;
    const fx = (W - fw) / 2;
    const fy = (H - fh) / 2 + aj.y * H; // centralizada por padrão
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = "#000";
    ctx.fillRect(fx, fy, fw, fh);
    ctx.restore();
    ctx.save();
    ctx.filter = filtros;
    ctx.drawImage(img, fx, fy, fw, fh);
    ctx.restore();
  }

  // 2. Faixa escura (degradê subindo da base)
  const alturaPx = H * f.faixa.altura;
  const y0 = H - alturaPx;
  const grad = ctx.createLinearGradient(0, y0, 0, H);
  const alpha = Math.min(1, Math.max(0, f.faixa.intensidade / 100));
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(0.55, `rgba(0,0,0,${alpha * 0.55})`);
  grad.addColorStop(1, `rgba(0,0,0,${alpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, y0, W, alturaPx);

  // 3. Marca d'água
  const marcaImg = imagens.marca;
  if (f.marca.ativa && marcaImg) {
    const largura = W * Math.min(80, Math.max(15, f.marca.largura)) / 100;
    const r = retanguloImagem(marcaImg, largura, W / 2, H / 2);
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, f.marca.opacidade / 100));
    ctx.filter = "none";
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(marcaImg, r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  // 4. Logo principal
  if (imagens.logo) {
    // Posição fixa: canto superior esquerdo, a MARGEM do topo e da esquerda, em todos os formatos.
    const r = retanguloImagem(imagens.logo, f.logo.largura, MARGEM + f.logo.largura / 2, MARGEM);
    const h = r.h;
    ctx.save();
    ctx.filter = "none";
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imagens.logo, MARGEM, MARGEM, f.logo.largura, h);
    ctx.restore();
  }

  // 5. Bloco de texto ancorado na base (de baixo para cima)
  const maxTexto = W - MARGEM * 2;
  // Stories: respeita as áreas cobertas pela barra do Instagram (topo e resposta).
  // Localização fixa a MARGEM da base; título + itens empilhados logo acima.
  let cursorY = H - MARGEM;

  // Localização
  const temLocal = f.local.visivel !== false && Boolean(f.local.cidade.trim());
  if (temLocal) {
    ctx.save();
    const lhCidade = f.local.tamanhoCidade * 1.3;
    const lhRotulo = f.local.tamanhoRotulo * 1.35;
    cursorY -= lhCidade;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.font = fonte(400, f.local.tamanhoCidade);
    ctx.fillStyle = texto;
    ctx.fillText(f.local.cidade, MARGEM, cursorY + f.local.tamanhoCidade);
    cursorY -= lhRotulo + 6;
    ctx.font = fonte(700, f.local.tamanhoRotulo);
    ctx.fillStyle = azul;
    const pinW = f.local.tamanhoRotulo * 0.95;
    desenharPin(ctx, MARGEM, cursorY + f.local.tamanhoRotulo * 0.15, pinW, azul);
    ctx.fillText(f.local.rotulo, MARGEM + pinW + 10, cursorY + f.local.tamanhoRotulo);
    cursorY -= 30;
    ctx.restore();
  }

  // Ajuste conjunto do bloco título + itens: só sobe a partir da posição acima da localização.
  cursorY += textosDeslocamentoValido(f.textosDeslocamentoY) * H;

  // Itens técnicos (encolhe a fonte se a linha mais longa passar da margem)
  const itens = f.itens.visivel === false ? [] : f.itens.lista.filter((i) => i.trim());
  if (itens.length) {
    ctx.save();
    let tamItens = f.itens.tamanho;
    ctx.font = fonte(400, tamItens);
    const maisLongo = Math.max(...itens.map((i) => ctx.measureText(`•  ${i}`).width));
    if (maisLongo > maxTexto) {
      tamItens = Math.max(14, Math.floor((tamItens * maxTexto) / maisLongo));
      ctx.font = fonte(400, tamItens);
    }
    const lh = tamItens * 1.55;
    ctx.fillStyle = texto;
    for (let i = itens.length - 1; i >= 0; i--) {
      cursorY -= lh;
      ctx.fillText(`•  ${itens[i] ?? ""}`, MARGEM, cursorY + tamItens);
    }
    cursorY -= 26;
    ctx.restore();
  }

  // Divisor e título se movem juntos, sem deslocar os outros textos.
  ctx.save();
  if (f.titulo.divisor && f.titulo.visivel !== false && f.titulo.linhas.some((l) => l.trim())) {
    cursorY -= 22;
    ctx.fillStyle = texto;
    ctx.fillRect(MARGEM, cursorY, 130, 3);
    cursorY -= 22;
  }

  // Título (palavras individuais para colorir; encolhe se passar da margem)
  const linhas = f.titulo.visivel === false ? [] : f.titulo.linhas.map((l) => l.toUpperCase()).filter((l) => l.trim());
  if (linhas.length) {
    let tamTitulo = f.titulo.tamanho;
    ctx.font = fonte(800, tamTitulo);
    const maisLarga = Math.max(...linhas.map((l) => ctx.measureText(l).width));
    if (maisLarga > maxTexto) {
      tamTitulo = Math.max(28, Math.floor((tamTitulo * maxTexto) / maisLarga));
      ctx.font = fonte(800, tamTitulo);
    }
    const lh = tamTitulo * 1.08;
    for (let i = linhas.length - 1; i >= 0; i--) {
      cursorY -= lh;
      const palavras = (linhas[i] ?? "").split(/\s+/).filter(Boolean);
      let x = MARGEM;
      palavras.forEach((p, pi) => {
        ctx.fillStyle = f.titulo.azuis.includes(`${i}:${pi}`) ? azul : texto;
        ctx.fillText(p, x, cursorY + tamTitulo);
        x += ctx.measureText(p + " ").width;
      });
    }
  }
  ctx.restore();
  if (estado.cantoneiras !== false) desenharCantoneiras(ctx, W, H, azul);
  return { blocoTopo: cursorY / H };
}

/** Ajuste do bloco de textos: entre -0,5 (sobe) e 0 (encostado acima da localização). */
/** `max` = quanto os textos podem descer (0 no estilo Atual, que já fica embaixo; 0,5 no Industrial). */
export function textosDeslocamentoValido(v: number | undefined, max = 0): number {
  return Math.min(max, Math.max(-0.5, v ?? 0));
}

/** Pin de localização estilo mapa. */
function desenharPin(ctx: CanvasRenderingContext2D, x: number, y: number, altura: number, cor: string) {
  const r = altura * 0.36;
  const cx = x + r;
  const cy = y + r;
  ctx.save();
  ctx.fillStyle = cor;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25);
  ctx.lineTo(cx, y + altura);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#111827";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Nome do arquivo exportado a partir do título. */
export function nomeArquivo(estado: EstudioState, formato: FormatoId): string {
  const pr = estado.estilo === "preco" ? estado.precoReduzido : undefined;
  const titulo = (pr ? `${pr.titulo} ${pr.modelo}` : estado.formatos[formato].titulo.linhas.join(" ")).trim() || "post-conecta-ativos";
  const slug = titulo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug}-${FORMATOS[formato].sufixo}.png`;
}

/** Divide um título em até 3 linhas equilibradas. */
export function dividirTitulo(titulo: string): string[] {
  const palavras = titulo.toUpperCase().split(/\s+/).filter(Boolean);
  if (palavras.length <= 2) return [palavras.join(" ")];
  const n = palavras.length >= 6 ? 3 : 2;
  const porLinha = Math.ceil(palavras.length / n);
  const linhas: string[] = [];
  for (let i = 0; i < palavras.length; i += porLinha) linhas.push(palavras.slice(i, i + porLinha).join(" "));
  return linhas.slice(0, 3);
}

/** Aplica uma transformação a todos os formatos (preenche formatos ausentes em modelos antigos). */
export function mapFormatos(
  formatos: Partial<Record<FormatoId, FormatoState>>,
  fn: (f: FormatoState, id: FormatoId) => FormatoState,
): Record<FormatoId, FormatoState> {
  const ids = Object.keys(FORMATOS) as FormatoId[];
  return Object.fromEntries(ids.map((id) => [id, fn(formatos[id] ?? formatos.retrato ?? formatoPadrao(), id)])) as Record<FormatoId, FormatoState>;
}
