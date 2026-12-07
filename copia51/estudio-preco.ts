// Modelo "Preço reduzido" do Estúdio de Posts — padrão visual fixo da Conecta Ativos:
// fundo azul-marinho/grafite, nome e modelo no topo, foto principal grande, 2 números técnicos,
// painel azul com borda prata e o preço em branco, disponibilidade e local no rodapé.
// Desenhado em 1080×1920 (Stories); nos formatos de feed as posições se ajustam à altura.

export interface FotoAjuste {
  zoom: number; // 1 = cobre a área exata
  x: number; // deslocamento em fração da largura da área (-0,5 a 0,5)
  y: number; // deslocamento em fração da altura da área
}

export interface Destaque {
  valor: string; // ex.: "150"
  legenda: string; // ex.: "unidades/minuto" (quebra de linha com "\n" ou automática)
}

export interface PrecoReduzidoState {
  titulo: string;
  modelo: string;
  chamada: string;
  preco: string;
  precoAnterior: string;
  mostrarAnterior: boolean;
  destaques: Destaque[]; // até 2
  disponibilidade: string;
  local: string;
  mostrarLogo: boolean;
  mostrarSite: boolean;
  fotoCima: FotoAjuste;
  fotoBaixo: FotoAjuste;
}

export function precoPadrao(): PrecoReduzidoState {
  return {
    titulo: "",
    modelo: "",
    chamada: "PREÇO REDUZIDO",
    preco: "",
    precoAnterior: "",
    mostrarAnterior: false,
    destaques: [],
    disponibilidade: "Disponível",
    local: "",
    mostrarLogo: false,
    mostrarSite: false,
    fotoCima: { zoom: 1, x: 0, y: 0 },
    fotoBaixo: { zoom: 1, x: 0, y: 0 },
  };
}

export const SITE = "conectaativos.ind.br";

/**
 * Posições de tudo, de cima para baixo. Em Stories (1080×1920) bate com a referência;
 * nos formatos de feed o topo encolhe menos que o resto para nada se sobrepor.
 */
export function layoutPreco(W: number, H: number, linhasTitulo = 2) {
  const kx = W / 1080;
  const sy = H / 1920;
  const sv = Math.sqrt(sy);
  const sz = Math.min(1, sv * 1.02);
  const tamTitulo = 62 * sz * kx;
  const tituloY = 62 * sv;
  const faixaY = tituloY + linhasTitulo * tamTitulo * 1.08 + 20 * sv;
  const faixaH = 96 * sz * kx;
  const cimaY = faixaY + faixaH - 6 * sv;
  const precoH = 196 * sz * kx;
  const precoY = Math.round(H * 0.53);
  const baixoY = precoY + precoH * 0.21;
  return {
    kx, sy, sv, sz, tamTitulo, tituloY, faixaY, faixaH, precoY, precoH,
    cima: { x: 0, y: cimaY, w: 860 * kx, h: precoY + precoH * 0.06 - cimaY },
    baixo: { x: 0, y: baixoY, w: W, h: H - 100 * sy - baixoY },
    destaquesY: cimaY + 148 * sv,
    destaquesPasso: 212 * sv,
  };
}

/** Áreas para arrastar/zoom e para abrir a ferramenta certa ao tocar na prévia. */
export function areasPreco(W: number, H: number) {
  const L = layoutPreco(W, H);
  return {
    cima: L.cima,
    baixo: L.baixo,
    texto: { y0: 0, y1: L.faixaY + L.faixaH },
    destaques: { x0: 790 * L.kx, y0: L.destaquesY - 20, y1: L.destaquesY + L.destaquesPasso * 2 },
    preco: { y0: L.precoY, y1: L.precoY + L.precoH },
    rodape: { y0: H - 120 * L.sy, y1: H },
  };
}

export function formatarReais(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return "";
  return "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fonte(peso: number, tamanho: number) {
  return `${peso} ${tamanho}px Montserrat, Arial, sans-serif`;
}

function espacamento(ctx: CanvasRenderingContext2D, px: number) {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in c) c.letterSpacing = `${px}px`;
}

/** Desenha a foto cobrindo a área, com zoom/posição e bordas que somem no fundo. */
function fotoComDegrade(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number },
  area: { x: number; y: number; w: number; h: number },
  aj: FotoAjuste,
  degrades: { direita?: number; topo?: number; base?: number },
) {
  const iw = img.naturalWidth || img.videoWidth || 1;
  const ih = img.naturalHeight || img.videoHeight || 1;
  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.round(area.w));
  off.height = Math.max(1, Math.round(area.h));
  const o = off.getContext("2d");
  if (!o) return;
  const esc = Math.max(area.w / iw, area.h / ih) * Math.max(1, aj.zoom);
  const dw = iw * esc;
  const dh = ih * esc;
  o.imageSmoothingQuality = "high";
  o.drawImage(img, (area.w - dw) / 2 + aj.x * area.w, (area.h - dh) / 2 + aj.y * area.h, dw, dh);
  o.globalCompositeOperation = "destination-in";
  const passo = (g: CanvasGradient) => {
    o.fillStyle = g;
    o.fillRect(0, 0, area.w, area.h);
  };
  if (degrades.direita) {
    const g = o.createLinearGradient(0, 0, area.w, 0);
    g.addColorStop(0, "#000");
    g.addColorStop(1 - degrades.direita, "#000");
    g.addColorStop(1, "rgba(0,0,0,0)");
    passo(g);
  }
  if (degrades.topo || degrades.base) {
    const g = o.createLinearGradient(0, 0, 0, area.h);
    g.addColorStop(0, degrades.topo ? "rgba(0,0,0,0)" : "#000");
    if (degrades.topo) g.addColorStop(degrades.topo, "#000");
    if (degrades.base) g.addColorStop(1 - degrades.base, "#000");
    g.addColorStop(1, degrades.base ? "rgba(0,0,0,0)" : "#000");
    passo(g);
  }
  ctx.drawImage(off, area.x, area.y);
}

/** Título em 2 linhas equilibradas (como "EMPACOTADORA E / DOSADORA AUTOMÁTICA"). */
function equilibrar(ctx: CanvasRenderingContext2D, texto: string): string[] {
  const p = texto.split(/\s+/).filter(Boolean);
  if (p.length < 2) return [texto];
  let melhor: string[] = [texto];
  let pior = Infinity;
  for (let i = 1; i < p.length; i++) {
    const a = p.slice(0, i).join(" "), b = p.slice(i).join(" ");
    const m = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
    if (m < pior) { pior = m; melhor = [a, b]; }
  }
  return melhor;
}

function quebrarLinhas(ctx: CanvasRenderingContext2D, texto: string, largura: number, maxLinhas: number): string[] {
  const saida: string[] = [];
  for (const bloco of texto.split("\n")) {
    const palavras = bloco.split(/\s+/).filter(Boolean);
    let linha = "";
    for (const p of palavras) {
      const teste = linha ? `${linha} ${p}` : p;
      if (ctx.measureText(teste).width > largura && linha) {
        saida.push(linha);
        linha = p;
      } else linha = teste;
    }
    if (linha) saida.push(linha);
  }
  return saida.slice(0, maxLinhas);
}

/** Polígono inclinado (paralelogramo) — usado na faixa do modelo e no painel do preço. */
function paralelogramo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, inclinacao: number, raio = 0) {
  const d = w * inclinacao;
  const p = [
    [x + d, y],
    [x + w, y],
    [x + w - d, y + h],
    [x, y + h],
  ] as const;
  ctx.beginPath();
  if (!raio) {
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(p[i]![0], p[i]![1]);
    ctx.closePath();
    return;
  }
  // cantos levemente arredondados
  const pts = [...p, p[0], p[1]];
  ctx.moveTo((p[0][0] + p[1][0]) / 2, p[0][1]);
  for (let i = 1; i <= 4; i++) ctx.arcTo(pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], raio);
  ctx.closePath();
}

export function desenharPrecoReduzido(
  ctx: CanvasRenderingContext2D,
  s: PrecoReduzidoState,
  imagens: { foto: HTMLImageElement | null; foto2?: HTMLImageElement | null; logo?: HTMLImageElement | null },
  W: number,
  H: number,
  azul: string,
): { blocoTopo: number } {
  // Título primeiro: o número de linhas define onde começam a faixa e a foto.
  ctx.save();
  let tam = layoutPreco(W, H).tamTitulo;
  const largTitulo = 900 * (W / 1080);
  let linhas: string[] = [];
  const titulo = s.titulo.toUpperCase().trim();
  for (let i = 0; i < 8; i++) {
    ctx.font = fonte(600, tam);
    espacamento(ctx, 0.5 * (W / 1080));
    linhas = ctx.measureText(titulo).width <= largTitulo * 0.62 ? [titulo] : equilibrar(ctx, titulo);
    if (linhas.every((l) => ctx.measureText(l).width <= largTitulo)) break;
    tam *= 0.93;
  }
  ctx.restore();
  const L = layoutPreco(W, H, titulo ? linhas.length : 0);
  const { kx, sy, sv, sz } = L;
  const A = { cima: L.cima, baixo: L.baixo };

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#11161F";
  ctx.fillRect(0, 0, W, H);

  // Fundo: a foto de baixo, bem apagada e em cinza, no alto (textura de galpão).
  const fundo = imagens.foto2 ?? imagens.foto;
  if (fundo) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.filter = "grayscale(1)";
    const iw = fundo.naturalWidth, ih = fundo.naturalHeight;
    const esc = Math.max(W / iw, (H * 0.5) / ih);
    ctx.drawImage(fundo, (W - iw * esc) / 2, 0, iw * esc, ih * esc);
    ctx.restore();
  }
  const v = ctx.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, "rgba(17,22,31,0.55)");
  v.addColorStop(0.3, "rgba(17,22,31,0.2)");
  v.addColorStop(0.55, "rgba(17,22,31,0.85)");
  v.addColorStop(1, "rgba(17,22,31,0.92)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);

  // Fotos
  if (imagens.foto2) fotoComDegrade(ctx, imagens.foto2, A.baixo, s.fotoBaixo, { topo: 0.14, base: 0.12 });
  if (imagens.foto) fotoComDegrade(ctx, imagens.foto, A.cima, s.fotoCima, { direita: 0.28, topo: 0.06, base: 0.12 });

  // Linha azul diagonal no canto
  ctx.save();
  ctx.translate(1045 * kx, 40 * sv);
  ctx.rotate((28 * Math.PI) / 180);
  ctx.shadowColor = azul;
  ctx.shadowBlur = 14 * kx;
  ctx.fillStyle = "#2D548D";
  ctx.fillRect(-2.5 * kx, 0, 5 * kx, 300 * sv);
  ctx.restore();

  // Título
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.font = fonte(600, tam);
  espacamento(ctx, 0.5 * kx);
  if (titulo) linhas.forEach((l, i) => ctx.fillText(l, 66 * kx, L.tituloY + i * L.tamTitulo * 1.08));
  ctx.restore();

  // Faixa prata com o modelo
  if (s.modelo.trim()) {
    const fx = 28 * kx, fy = L.faixaY, fw = 735 * kx, fh = L.faixaH;
    ctx.save();
    paralelogramo(ctx, fx, fy, fw, fh, 0.04);
    const g = ctx.createLinearGradient(0, fy, 0, fy + fh);
    g.addColorStop(0, "#FFFFFF");
    g.addColorStop(0.45, "#D9DDE3");
    g.addColorStop(1, "#AEB5BF");
    ctx.fillStyle = g;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 20 * kx;
    ctx.fill();
    ctx.shadowColor = "transparent";
    // brilho azul na borda de cima
    ctx.strokeStyle = "#6F92C4";
    ctx.lineWidth = 4 * kx;
    ctx.beginPath();
    ctx.moveTo(fx + fw * 0.04, fy + 1);
    ctx.lineTo(fx + fw, fy + 1);
    ctx.stroke();
    let tm = 56 * sz * kx;
    ctx.font = fonte(800, tm);
    espacamento(ctx, 0.5 * kx);
    const txt = s.modelo.toUpperCase();
    while (ctx.measureText(txt).width > fw * 0.86 && tm > 20) {
      tm -= 2;
      ctx.font = fonte(800, tm);
    }
    ctx.fillStyle = "#0E1F45";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(txt, fx + fw / 2, fy + fh / 2 + 2);
    ctx.restore();
  }

  // Dois números técnicos na lateral
  const destaques = s.destaques.filter((d) => d.valor.trim() || d.legenda.trim()).slice(0, 2);
  const passoD = L.destaquesPasso;
  destaques.forEach((d, i) => {
    const y = L.destaquesY + i * passoD;
    ctx.save();
    ctx.fillStyle = azul;
    ctx.fillRect(812 * kx, y + 10 * sv, 6 * kx, 132 * sv);
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    let tv = 66 * sz * kx;
    ctx.font = fonte(700, tv);
    espacamento(ctx, 0);
    while (ctx.measureText(d.valor).width > 210 * kx && tv > 24) {
      tv -= 2;
      ctx.font = fonte(700, tv);
    }
    ctx.fillText(d.valor, 852 * kx, y);
    ctx.font = fonte(600, 30 * sz * kx);
    quebrarLinhas(ctx, d.legenda, 200 * kx, 2).forEach((l, j) => ctx.fillText(l, 852 * kx, y + tv + 6 * sv + j * 30 * sz * kx * 1.3));
    if (i === 0 && destaques.length > 1) {
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.fillRect(852 * kx, y + 180 * sv, 188 * kx, 2 * kx);
    }
    ctx.restore();
  });

  // Painel do preço
  const px = 14 * kx, py = L.precoY, pw = 906 * kx, ph = L.precoH;
  ctx.save();
  paralelogramo(ctx, px, py, pw, ph, 0.065, 18 * kx);
  const borda = ctx.createLinearGradient(0, py, 0, py + ph);
  borda.addColorStop(0, "#F1F5F9");
  borda.addColorStop(1, "#94A3B8");
  ctx.fillStyle = borda;
  ctx.shadowColor = "#2D548D";
  ctx.shadowBlur = 22 * kx;
  ctx.fill();
  ctx.shadowColor = "transparent";
  const b = 6 * kx;
  paralelogramo(ctx, px + b, py + b, pw - 2 * b, ph - 2 * b, 0.065, 14 * kx);
  const fundoPreco = ctx.createLinearGradient(0, py, 0, py + ph);
  fundoPreco.addColorStop(0, "#17356B");
  fundoPreco.addColorStop(0.55, "#0C2350");
  fundoPreco.addColorStop(1, "#0A1C40");
  ctx.fillStyle = fundoPreco;
  ctx.fill();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const cx = px + pw / 2;
  ctx.fillStyle = "#D6DCE4";
  ctx.font = fonte(600, 40 * sz * kx);
  espacamento(ctx, 5 * kx);
  ctx.fillText(s.chamada.toUpperCase(), cx, py + 20 * sz * kx);
  espacamento(ctx, 0);
  let tp = 102 * sz * kx;
  ctx.font = fonte(700, tp);
  while (ctx.measureText(s.preco).width > pw * 0.8 && tp > 30) {
    tp -= 2;
    ctx.font = fonte(700, tp);
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(s.preco, cx, py + 66 * sz * kx);
  ctx.restore();
  if (s.mostrarAnterior && s.precoAnterior.trim()) {
    ctx.save();
    ctx.font = fonte(600, 30 * sz * kx);
    ctx.fillStyle = "#CBD2DC";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const t = `de ${s.precoAnterior}`;
    const y = py + ph + 14 * sy;
    ctx.fillText(t, px + pw / 2, y);
    const lw = ctx.measureText(t).width;
    ctx.fillRect(px + pw / 2 - lw / 2, y + 30 * sz * kx * 0.55, lw, 2.5 * kx);
    ctx.restore();
  }

  // Rodapé
  const fim = ctx.createLinearGradient(0, H - 150 * sy, 0, H);
  fim.addColorStop(0, "rgba(17,22,31,0)");
  fim.addColorStop(0.55, "rgba(17,22,31,0.95)");
  ctx.fillStyle = fim;
  ctx.fillRect(0, H - 150 * sy, W, 150 * sy);
  ctx.save();
  ctx.font = fonte(600, 42 * sz * kx);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const yr = H - 70 * sy;
  let xr = 58 * kx;
  for (const t of [s.disponibilidade, s.local].filter((t) => t.trim())) {
    ctx.fillStyle = azul;
    ctx.fillRect(xr, yr - 24 * sz * kx, 6 * kx, 48 * sz * kx);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(t, xr + 30 * kx, yr);
    xr += 30 * kx + ctx.measureText(t).width + 30 * kx;
  }
  let xd = W - 58 * kx;
  ctx.textAlign = "right";
  if (s.mostrarSite) {
    ctx.font = fonte(500, 30 * sz * kx);
    ctx.fillStyle = "#CBD2DC";
    ctx.fillText(SITE, xd, yr);
    xd -= ctx.measureText(SITE).width + 18 * kx;
  }
  if (s.mostrarLogo && imagens.logo) {
    const h = 54 * sz * kx;
    const w = (h * imagens.logo.naturalWidth) / imagens.logo.naturalHeight;
    ctx.drawImage(imagens.logo, xd - w, yr - h / 2, w, h);
  }
  ctx.restore();
  ctx.restore();
  return { blocoTopo: 0.5 };
}

/** Remove fabricante e modelo do título do anúncio ("Empacotadora ... Masipack MXCP-16" → "Empacotadora ..."). */
export function tituloSemMarca(titulo: string, fabricante: string, modelo: string): string {
  const tirar = new Set([...fabricante.split(/\s+/), ...modelo.split(/\s+/)].map((p) => p.toLowerCase()).filter(Boolean));
  const r = titulo.split(/\s+/).filter((p) => !tirar.has(p.toLowerCase())).join(" ").trim();
  return r || titulo;
}

/** Até 2 números técnicos do anúncio: só valores que começam com número (nada é inventado). */
export function destaquesDoAnuncio(tecnicos: Record<string, string>): Destaque[] {
  const out: Destaque[] = [];
  for (const [k, v] of Object.entries(tecnicos)) {
    const m = String(v ?? "").trim().match(/^([\d.,]+)\s*(.*)$/);
    if (!m) continue;
    const resto = m[2]!.replace(/^\//, "por ").trim();
    out.push({ valor: m[1]!, legenda: resto || k.toLowerCase() });
    if (out.length === 2) break;
  }
  return out;
}
