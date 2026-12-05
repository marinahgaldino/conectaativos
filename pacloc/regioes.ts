// Estados e regiões do Brasil, para o filtro de localização do Marketplace.
// O campo "estado" dos anúncios guarda a UF (ex.: "SP") ou só a região (ex.: "Sudeste").

export const REGIOES = ["Sudeste", "Sul", "Centro-Oeste", "Nordeste", "Norte"] as const;
export type Regiao = (typeof REGIOES)[number];

export const ESTADOS: Record<string, { nome: string; regiao: Regiao }> = {
  AC: { nome: "Acre", regiao: "Norte" },
  AP: { nome: "Amapá", regiao: "Norte" },
  AM: { nome: "Amazonas", regiao: "Norte" },
  PA: { nome: "Pará", regiao: "Norte" },
  RO: { nome: "Rondônia", regiao: "Norte" },
  RR: { nome: "Roraima", regiao: "Norte" },
  TO: { nome: "Tocantins", regiao: "Norte" },
  AL: { nome: "Alagoas", regiao: "Nordeste" },
  BA: { nome: "Bahia", regiao: "Nordeste" },
  CE: { nome: "Ceará", regiao: "Nordeste" },
  MA: { nome: "Maranhão", regiao: "Nordeste" },
  PB: { nome: "Paraíba", regiao: "Nordeste" },
  PE: { nome: "Pernambuco", regiao: "Nordeste" },
  PI: { nome: "Piauí", regiao: "Nordeste" },
  RN: { nome: "Rio Grande do Norte", regiao: "Nordeste" },
  SE: { nome: "Sergipe", regiao: "Nordeste" },
  DF: { nome: "Distrito Federal", regiao: "Centro-Oeste" },
  GO: { nome: "Goiás", regiao: "Centro-Oeste" },
  MT: { nome: "Mato Grosso", regiao: "Centro-Oeste" },
  MS: { nome: "Mato Grosso do Sul", regiao: "Centro-Oeste" },
  ES: { nome: "Espírito Santo", regiao: "Sudeste" },
  MG: { nome: "Minas Gerais", regiao: "Sudeste" },
  RJ: { nome: "Rio de Janeiro", regiao: "Sudeste" },
  SP: { nome: "São Paulo", regiao: "Sudeste" },
  PR: { nome: "Paraná", regiao: "Sul" },
  RS: { nome: "Rio Grande do Sul", regiao: "Sul" },
  SC: { nome: "Santa Catarina", regiao: "Sul" },
};

const semAcento = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** Lê o campo "estado" do anúncio: UF e região (ou só a região). */
export function localDoAnuncio(estado: string | null | undefined): { uf: string | null; regiao: Regiao | null } {
  const v = (estado ?? "").trim();
  if (!v) return { uf: null, regiao: null };
  const uf = v.toUpperCase();
  if (ESTADOS[uf]) return { uf, regiao: ESTADOS[uf].regiao };
  const chave = semAcento(v.replace(/^regi[aã]o\s+/i, ""));
  const regiao = REGIOES.find((r) => semAcento(r) === chave) ?? null;
  if (regiao) return { uf: null, regiao };
  const porNome = Object.entries(ESTADOS).find(([, e]) => semAcento(e.nome) === chave);
  return porNome ? { uf: porNome[0], regiao: porNome[1].regiao } : { uf: null, regiao: null };
}

/** O anúncio entra no filtro? `local` é uma UF ("SP") ou uma região ("Sudeste"). */
export function anuncioNoLocal(estado: string | null | undefined, local: string): boolean {
  if (!local) return true;
  const l = localDoAnuncio(estado);
  if (ESTADOS[local.toUpperCase()]) return l.uf === local.toUpperCase();
  return l.regiao !== null && semAcento(l.regiao) === semAcento(local);
}

export interface LocaisCatalogo {
  regioes: { nome: Regiao; total: number; estados: { uf: string; nome: string; total: number }[] }[];
}

export function contarLocais(estados: (string | null | undefined)[]): LocaisCatalogo {
  const porRegiao = new Map<Regiao, { total: number; estados: Map<string, number> }>();
  for (const e of estados) {
    const l = localDoAnuncio(e);
    if (!l.regiao) continue;
    const r = porRegiao.get(l.regiao) ?? { total: 0, estados: new Map<string, number>() };
    r.total += 1;
    if (l.uf) r.estados.set(l.uf, (r.estados.get(l.uf) ?? 0) + 1);
    porRegiao.set(l.regiao, r);
  }
  return {
    regioes: REGIOES.filter((r) => porRegiao.has(r)).map((nome) => {
      const r = porRegiao.get(nome)!;
      return {
        nome,
        total: r.total,
        estados: [...r.estados.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([uf, total]) => ({ uf, nome: ESTADOS[uf]!.nome, total })),
      };
    }),
  };
}

/** Rótulo curto do filtro escolhido. */
export function rotuloLocal(local: string): string {
  if (!local) return "Todo o Brasil";
  const uf = local.toUpperCase();
  return ESTADOS[uf] ? uf : local;
}
