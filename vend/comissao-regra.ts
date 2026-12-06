/**
 * Regra de comissão das vendedoras (sobre a comissão líquida, depois do imposto). Segura para o navegador.
 *  - Só vendeu: 38%
 *  - Trouxe o cliente e vendeu: 45%
 *  - Trouxe o cliente e outra vendeu: 7% para quem trouxe (e 38% para quem vendeu)
 * Teto: as vendedoras juntas nunca passam de 45%; a Conecta fica sempre com 55% ou mais.
 */
export const PCT_VENDEU = 38;
export const PCT_TROUXE_E_VENDEU = 45;
export const PCT_TROUXE = 7;
export const TETO_VENDEDORAS = 45;

/** % de quem vendeu. `manual` (ajuste da administradora) vale, mas nunca passa do teto. */
export function pctVendedora(vendedora: string | null, trazidoPor: string | null, manual?: number | null): number {
  const outraTrouxe = !!trazidoPor && trazidoPor !== vendedora;
  const regra = trazidoPor && trazidoPor === vendedora ? PCT_TROUXE_E_VENDEU : PCT_VENDEU;
  const teto = outraTrouxe ? TETO_VENDEDORAS - PCT_TROUXE : TETO_VENDEDORAS;
  const v = manual == null || !Number.isFinite(manual) ? regra : manual;
  return Math.max(0, Math.min(v, teto));
}

/** % de quem trouxe o cliente quando outra pessoa vendeu (0 se não houver). */
export function pctCaptacao(vendedora: string | null, trazidoPor: string | null): number {
  return trazidoPor && trazidoPor !== vendedora ? PCT_TROUXE : 0;
}

export const TEXTO_REGRA = `Vende: ${PCT_VENDEU}% · Trouxe e vendeu: ${PCT_TROUXE_E_VENDEU}% · Trouxe, outra vendeu: ${PCT_TROUXE}%`;

/**
 * Divide o ganho de uma venda (comissão bruta da Conecta) entre quem vendeu, quem trouxe e a Conecta.
 * Base = ganho menos o imposto. `vendedora` nula = venda da administradora (só a captação, se houver).
 */
export function partesVenda(
  ganho: number | null,
  vendedora: string | null,
  trazidoPor: string | null,
  impostoPct: number,
): { liquido: number; pctVend: number; vend: number; pctCapt: number; capt: number; conecta: number } | null {
  if (ganho == null || !Number.isFinite(ganho) || ganho <= 0) return null;
  const liquido = ganho * (1 - impostoPct / 100);
  const pctVend = vendedora ? pctVendedora(vendedora, trazidoPor) : 0;
  const pctCapt = pctCaptacao(vendedora, trazidoPor);
  const vend = Math.round((liquido * pctVend) / 100);
  const capt = Math.round((liquido * pctCapt) / 100);
  return { liquido: Math.round(liquido), pctVend, vend, pctCapt, capt, conecta: Math.round(liquido) - vend - capt };
}
