import { desenharCantoneiras, type EstudioImagens, type EstudioState, type FormatoId } from "./estudio";

export const FORMATOS_INDUSTRIAL: FormatoId[] = ["feed", "retrato", "alto", "stories"];

export function linhasIndustrial(linhas: string[]): string[] {
  return linhas.map((l) => l.trim().toUpperCase()).filter(Boolean);
}

export function composicaoIndustrial(estado: EstudioState): "maquinas" | "individual" {
  if (estado.composicaoIndustrial && estado.composicaoIndustrial !== "auto") return estado.composicaoIndustrial;
  const tema = estado.anuncioIndustrial?.tema;
  const titulo = estado.formatos[estado.formato].titulo.linhas.join(" ");
  return tema === "Envase e Embalagem" || tema === "Fábricas e Complexos Industriais" || /\blinhas?\b/i.test(titulo) ? "maquinas" : "individual";
}

export function dadosIndustrial(itens: string[]): string[] {
  return itens.map((i) => i.trim()).filter((i) => {
    if (!i) return false;
    const separador = i.indexOf(":");
    return separador < 0 || Boolean(i.slice(separador + 1).trim());
  });
}

export interface PaletaIndustrial {
  azul: string;
  azulComplementar: string;
  cantoneira: string;
  texto: string;
  metal: string;
  escuro: string;
  fundoTopo: string;
  fundoBase: string;
  transparente: string;
  sombra: string;
}

/** Igual a quebrar(), mas guarda quais palavras do título vão em azul. */
function quebrarPalavras(ctx: CanvasRenderingContext2D, palavras: { t: string; azul: boolean }[], largura: number) {
  const linhas: { t: string; azul: boolean }[][] = [];
  let atual: { t: string; azul: boolean }[] = [];
  for (const palavra of palavras) {
    const nova = [...atual, palavra];
    if (atual.length && ctx.measureText(nova.map((w) => w.t).join(" ")).width > largura) { linhas.push(atual); atual = [palavra]; }
    else atual = nova;
  }
  if (atual.length) linhas.push(atual);
  return linhas;
}

function quebrar(ctx: CanvasRenderingContext2D, texto: string, largura: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of texto.split(/\s+/).filter(Boolean)) {
    const nova = atual ? `${atual} ${palavra}` : palavra;
    if (atual && ctx.measureText(nova).width > largura) { linhas.push(atual); atual = palavra; }
    else atual = nova;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

/** Shared by preview, PNG export and templates. No synthetic environment or altered equipment pixels. */
export function desenharIndustrial(ctx: CanvasRenderingContext2D, estado: EstudioState, formato: FormatoId, imagens: EstudioImagens, W: number, H: number): { blocoTopo: number } {
  const f = estado.formatos[formato];
  const p = imagens.paletaIndustrial;
  if (!p) return { blocoTopo: 0.7 };
  const maquinas = composicaoIndustrial({ ...estado, formato }) === "maquinas";
  const margem = 56, maxW = W - margem * 2;
  const logo = imagens.logoOriginal;
  const logoW = 220;
  const logoH = logo ? logoW * logo.naturalHeight / logo.naturalWidth : 0;
  const limiteTopo = margem + logoH + 40;
  const local = f.local.visivel !== false ? f.local.cidade.trim() : "";
  const localSize = Math.min(25, f.local.tamanhoCidade);
  const base = H - margem - (local ? localSize * 1.4 + 24 : 0);
  const titulo = f.titulo.visivel === false ? [] : linhasIndustrial(f.titulo.linhas);
  const fabricante = f.titulo.visivel === false ? "" : estado.anuncioIndustrial?.fabricante.trim().toUpperCase() ?? "";
  const itens = f.itens.visivel === false ? [] : dadosIndustrial(f.itens.lista);
  let tituloSize = f.titulo.tamanho * (maquinas ? 1.15 : 1.1);
  let dadoSize = Math.min(30, f.itens.tamanho);
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.letterSpacing = "0px";
  ctx.font = `800 ${tituloSize}px Montserrat, sans-serif`;
  // Long individual words shrink, while ordinary titles wrap without losing any words.
  const maiorPalavra = Math.max(1, ...[...titulo, fabricante].flatMap((l) => l.split(/\s+/)).map((l) => ctx.measureText(l).width));
  tituloSize *= Math.min(1, maxW / maiorPalavra);
  ctx.font = `800 ${tituloSize}px Montserrat, sans-serif`;
  let tituloLinhas = titulo.flatMap((l) => quebrar(ctx, l, maxW));
  let marcaLinhas = fabricante ? quebrar(ctx, fabricante, maxW) : [];
  ctx.font = `600 ${dadoSize}px Montserrat, sans-serif`;
  const maiorDado = Math.max(1, ...itens.flatMap((l) => l.split(/\s+/)).map((l) => ctx.measureText(l).width));
  dadoSize *= Math.min(1, (maxW - 22) / maiorDado);
  // Tópicos (padrão) ou texto corrido "a | b | c", escolhido no editor.
  const emTexto = estado.dadosIndustrial === "texto";
  const montarDados = () => (emTexto ? quebrar(ctx, itens.join(" | "), maxW) : itens.flatMap((l) => quebrar(ctx, `• ${l}`, maxW)));
  let dados = montarDados();
  const alturaBloco = () => (tituloLinhas.length + marcaLinhas.length) * tituloSize * 1.15 + dados.length * dadoSize * 1.65 + (f.titulo.divisor ? 32 : 16);
  // Keep the upper composition compact, leaving most of the canvas to the photograph.
  const disponivel = maquinas ? Math.min(base - limiteTopo, H * (emTexto ? 0.35 : 0.45)) : base - limiteTopo;
  const fator = Math.min(1, Math.max(1, disponivel) / Math.max(1, alturaBloco()));
  tituloSize *= fator; dadoSize *= fator;
  ctx.font = `800 ${tituloSize}px Montserrat, sans-serif`;
  tituloLinhas = titulo.flatMap((l) => quebrar(ctx, l, maxW));
  marcaLinhas = fabricante ? quebrar(ctx, fabricante, maxW) : [];
  ctx.font = `600 ${dadoSize}px Montserrat, sans-serif`;
  dados = montarDados();
  const altura = alturaBloco();
  // Sobe ou desce (antes só subia; nas linhas/máquinas o bloco já nasce no topo e não descia).
  const deslocamento = Math.min(0.5, Math.max(-0.5, f.textosDeslocamentoY ?? 0)) * H;
  // O texto nasce embaixo (logo acima da localização) também em máquinas e linhas: a foto fica clara em cima.
  const topo = Math.max(limiteTopo, Math.min(base - altura, base - altura + deslocamento));

  ctx.fillStyle = p.fundoBase; ctx.fillRect(0, 0, W, H);
  const original = imagens.foto;
  const recorte = estado.recortarEquipamento ? imagens.recorte : null;
  if (original) {
    ctx.save();
    if (recorte) {
      // Fill with the ORIGINAL environment, never a generated/neutral scene.
      const scale = Math.max(W / original.naturalWidth, H / original.naturalHeight) * 1.04;
      const dw = original.naturalWidth * scale, dh = original.naturalHeight * scale;
      ctx.filter = "blur(18px) brightness(45%)";
      ctx.drawImage(original, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      // Mesma foto do estilo Atual: ocupa o post inteiro (zoom e posição do editor), sem faixas escuras.
      const scale = Math.max(W / original.naturalWidth, H / original.naturalHeight) * (f.foto.zoom || 1);
      const dw = original.naturalWidth * scale, dh = original.naturalHeight * scale;
      ctx.filter = `brightness(${f.foto.brilho}%) contrast(${f.foto.contraste}%) saturate(${f.foto.saturacao}%)`;
      ctx.drawImage(original, (W - dw) / 2 + (f.foto.x || 0) * W, (H - dh) / 2 + (f.foto.y || 0) * H, dw, dh);
    }
    ctx.restore();
  }
  if (recorte) {
    // Equipamento recortado vai no espaço livre: acima do texto (padrão) ou abaixo, se o texto foi subido.
    const textoEmCima = topo + altura / 2 < H / 2;
    const photoTop = textoEmCima ? topo + altura + 32 : limiteTopo + 20;
    const photoBottom = textoEmCima ? base - 20 : topo - 24;
    const areaH = Math.max(H * 0.3, photoBottom - photoTop);
    const scale = Math.min(W * 0.88 / recorte.naturalWidth, areaH / recorte.naturalHeight);
    const dw = recorte.naturalWidth * scale, dh = recorte.naturalHeight * scale;
    const dy = photoTop + (areaH - dh) / 2;
    ctx.save(); ctx.fillStyle = p.sombra; ctx.filter = "blur(18px)";
    ctx.beginPath(); ctx.ellipse(W / 2, dy + dh, dw * 0.38, 14, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.drawImage(recorte, (W - dw) / 2, dy, dw, dh);
  }

  ctx.save(); ctx.globalAlpha = f.faixa.intensidade / 100;
  // Faixa escura: acompanha o texto. Entra aos poucos um pouco acima do título e fica na
  // intensidade escolhida da primeira linha até o fim da foto (sobe e desce junto com o texto).
  const inicioFaixa = Math.max(0, topo - H * 0.12);
  const cheia = Math.max(inicioFaixa + 1, topo);
  const faixa = ctx.createLinearGradient(0, inicioFaixa, 0, H);
  faixa.addColorStop(0, p.transparente); faixa.addColorStop(Math.min(0.99, (cheia - inicioFaixa) / Math.max(1, H - inicioFaixa)), p.escuro); faixa.addColorStop(1, p.escuro);
  ctx.fillStyle = faixa; ctx.fillRect(0, inicioFaixa, W, H - inicioFaixa);
  const cabecalho = ctx.createLinearGradient(0, 0, 0, limiteTopo);
  cabecalho.addColorStop(0, p.escuro); cabecalho.addColorStop(1, p.transparente);
  ctx.fillStyle = cabecalho; ctx.fillRect(0, 0, W, limiteTopo);
  // Localização: sem barra própria; fica no mesmo escuro da faixa (segue a intensidade).
  ctx.restore();

  if (logo) ctx.drawImage(logo, margem, margem, logoW, logoH);
  if (estado.cantoneiras !== false) desenharCantoneiras(ctx, W, H, p.cantoneira);
  let y = topo;
  ctx.font = `800 ${tituloSize}px Montserrat, sans-serif`;
  // Título: palavras escolhidas no editor (toque na palavra) saem em azul, como no modelo Atual.
  const azuis = new Set(f.titulo.azuis ?? []);
  const palavrasTitulo = f.titulo.visivel === false ? [] : f.titulo.linhas.map((l, i) =>
    l.toUpperCase().split(/\s+/).filter(Boolean).map((t, pi) => ({ t, azul: azuis.has(`${i}:${pi}`) })),
  ).filter((ws) => ws.length);
  for (const linha of palavrasTitulo.flatMap((ws) => quebrarPalavras(ctx, ws, maxW))) {
    let x = margem;
    for (const w of linha) {
      ctx.fillStyle = w.azul ? p.azul : p.texto;
      ctx.fillText(w.t, x, y + tituloSize);
      x += ctx.measureText(`${w.t} `).width;
    }
    y += tituloSize * 1.15;
  }
  ctx.fillStyle = p.azul;
  for (const linha of marcaLinhas) { ctx.fillText(linha, margem, y + tituloSize); y += tituloSize * 1.15; }
  if (f.titulo.divisor) { ctx.fillStyle = p.azul; ctx.fillRect(margem, y + 12, maquinas ? 130 : maxW, 2); }
  y += f.titulo.divisor ? 32 : 16;
  ctx.font = `600 ${dadoSize}px Montserrat, sans-serif`; ctx.fillStyle = p.metal;
  for (const dado of dados) { ctx.fillText(dado, margem, y + dadoSize); y += dadoSize * 1.65; }
  if (local) {
    // Localização no mesmo estilo dos dados técnicos: rótulo em azul e cidade no cinza dos dados.
    let rotulo = (f.local.rotulo || "Localização:").trim();
    if (rotulo === rotulo.toUpperCase()) rotulo = rotulo.charAt(0) + rotulo.slice(1).toLowerCase();
    let tam = Math.max(dadoSize, Math.min(localSize, 30));
    const medir = () => {
      ctx.font = `700 ${tam}px Montserrat, sans-serif`;
      const wr = ctx.measureText(`${rotulo} `).width;
      ctx.font = `600 ${tam}px Montserrat, sans-serif`;
      return { wr, total: wr + ctx.measureText(local).width };
    };
    let m = medir();
    if (m.total > maxW) { tam *= maxW / m.total; m = medir(); }
    ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = p.azulComplementar;
    ctx.fillRect(margem, H - margem - tam - 18, maxW, 1.5); ctx.restore();
    ctx.font = `700 ${tam}px Montserrat, sans-serif`; ctx.fillStyle = p.azul;
    ctx.fillText(rotulo, margem, H - margem);
    ctx.font = `600 ${tam}px Montserrat, sans-serif`; ctx.fillStyle = p.metal;
    ctx.fillText(local, margem + m.wr, H - margem);
  }
  ctx.restore();
  return { blocoTopo: topo / H };
}
