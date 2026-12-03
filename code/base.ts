/**
 * Base Conecta: regras compartilhadas entre o navegador e o servidor
 * (tipos de produção, perfis, carteiras e a leitura automática de um texto colado).
 */

export const SETORES = [
  "Alimentos",
  "Bebidas",
  "Laticínios",
  "Doces e confeitaria",
  "Farmacêutico",
  "Cosméticos",
  "Químicos e solventes",
  "Tintas e adesivos",
  "Plásticos e embalagens",
  "Metalurgia e usinagem",
  "Ferramentaria",
  "Agro",
  "Outros",
] as const;
export type Setor = (typeof SETORES)[number];

export const PERFIS = ["Indústria", "Dealer/revendedor"] as const;
export type Perfil = (typeof PERFIS)[number];

export const CARTEIRAS = ["marina", "gabi", "fabia"] as const;
export type Carteira = (typeof CARTEIRAS)[number];

export const NOME_CARTEIRA: Record<Carteira, string> = { marina: "Marina", gabi: "Gabrieli", fabia: "Fabia" };
export const COR_CARTEIRA: Record<Carteira, string> = { marina: "#1675E8", gabi: "#C2185B", fabia: "#7B1FA2" };

export const ehSetor = (v: unknown): v is Setor => SETORES.includes(v as Setor);
export const ehPerfil = (v: unknown): v is Perfil => PERFIS.includes(v as Perfil);
export const ehCarteira = (v: unknown): v is Carteira => CARTEIRAS.includes(v as Carteira);

export const normalizar = (v: string) =>
  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Mesmas regras usadas na carga inicial da Base: sugere o tipo de produção pelo texto. */
export function sugerirSetor(texto: string): Setor | null {
  const x = normalizar(texto);
  if (!x) return null;
  const regras: [RegExp, Setor][] = [
    [/(revenda|revendedor|dealer)/, "Outros"],
    [/cosm/, "Cosméticos"],
    [/(farma|laborat|medicament)/, "Farmacêutico"],
    [/(latic|leite|queijo|iogurte)/, "Laticínios"],
    [/(bebida|cervej|suco|refrigerante|vinho|destil|cacha|agua mineral)/, "Bebidas"],
    [/(biscoit|doce|chocolate|bala|confeit|sorvete)/, "Doces e confeitaria"],
    [/(nutricao animal|racao|pet food)/, "Agro"],
    [/(aliment|massa|cafe|tempero|farinha|acai|fruta|carne|frigor|congelad|panific|milho|cereal|snack|molho|suplement|nutri)/, "Alimentos"],
    [/(racao|fertiliz|adjuvante|agric|agro|defensiv|semente)/, "Agro"],
    [/(tinta|verniz|adesiv|\bcola\b|selante|impermeab)/, "Tintas e adesivos"],
    [/(quim|saneant|solvente|automotiv|aditivo|limpeza)/, "Químicos e solventes"],
    [/(plast|embalag|injec|sopro|rotul)/, "Plásticos e embalagens"],
    [/ferramentaria/, "Ferramentaria"],
    [/(usinag|metal|estampar|caldeir|fundi|cnc|siderur|mecanic)/, "Metalurgia e usinagem"],
  ];
  for (const [re, s] of regras) if (re.test(x)) return s;
  return null;
}

export const sugerirPerfil = (texto: string): Perfil | null =>
  /(revenda|revendedor|dealer|comercio de maquinas|maquinas usadas)/.test(normalizar(texto)) ? "Dealer/revendedor" : null;

/** Só dígitos, com 55 quando for número brasileiro sem DDI. */
export function digitosTelefone(t: string | null | undefined): string {
  const d = String(t ?? "").replace(/\D/g, "");
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

export interface ContatoLido {
  nome: string;
  empresa: string;
  cargo: string;
  telefone: string;
  email: string;
  site: string;
  cidade: string;
  estado: string;
  procura: string;
  setor: Setor | null;
  perfil: Perfil | null;
}

const UFS = "AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO";
const DOMINIOS_PESSOAIS = /^(gmail|hotmail|outlook|yahoo|live|icloud|uol|bol|terra|ig)\./i;

/**
 * Lê uma mensagem, assinatura de e-mail ou cartão colado e separa os dados do contato.
 * Tudo vem como sugestão: a vendedora confere antes de salvar.
 */
export function lerContato(texto: string): ContatoLido {
  const t = String(texto ?? "").replace(/\r/g, "");
  const linhas = t.split("\n").map((l) => l.replace(/^[\s*_~>-]+|[\s*_~]+$/g, "").trim()).filter(Boolean);

  const email = t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? "";
  const tel =
    t.match(/(\+?55[\s.-]?)?\(?\b[1-9]{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}\b/)?.[0]?.trim() ?? "";
  const site =
    t.match(/\b(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|ind|net|org|eng|agr)(\.br)?(\/[^\s]*)?/i)?.[0] ?? "";
  const local = t.match(new RegExp(`([A-ZÀ-Ú][\\wÀ-ú' ]{2,40})\\s*[-/,]\\s*(${UFS})\\b`));

  const rotulo = (re: RegExp) => {
    const l = linhas.find((x) => re.test(x));
    return l ? l.replace(re, "").replace(/^[\s:–-]+/, "").trim() : "";
  };
  let nome = rotulo(/^(nome|contato)\s*[:–-]/i);
  let empresa = rotulo(/^(empresa|raz[aã]o social|companhia)\s*[:–-]/i);
  let cargo = rotulo(/^(cargo|fun[cç][aã]o)\s*[:–-]/i);

  // Apresentação na mensagem: "aqui é a Ana Souza, compradora da Doces Exemplo Ltda".
  const apres = t.match(/(?:aqui [eé]|sou|meu nome [eé]|me chamo)\s+(?:[oa]\s+)?([A-ZÀ-Ú][a-zà-ú]+(?:\s+(?:d[aeo]s?\s+)?[A-ZÀ-Ú][a-zà-ú]+){0,4})/);
  if (!nome && apres) nome = apres[1]!.trim();
  const cargoTxt = t.match(/\b(comprador[a]?|gerente[^,.\n]{0,30}|diretor[a]?[^,.\n]{0,30}|propriet[aá]ri[oa]|s[oó]ci[oa]|engenheir[oa][^,.\n]{0,30}|supervisor[a]?[^,.\n]{0,30}|coordenador[a]?[^,.\n]{0,30}|analista[^,.\n]{0,30})/i);
  if (!cargo && cargoTxt) cargo = cargoTxt[1]!.replace(/\s+(da|do|na|no|de)\s.*$/i, "").trim();
  const empTxt = t.match(/([A-ZÀ-Ú][\wÀ-ú&.'-]*(?:[ \t]+[\wÀ-ú&.'-]+){0,5}[ \t]+(?:Ltda\.?|S\.?[ \t]?A\.?|EIRELI|ME)\b)/);

  // Assinatura comum: "Fulano de Tal" / "Cargo" / "Empresa".
  const semDados = linhas.filter(
    (l) => !/[@\d]{3,}/.test(l) && !/^(nome|empresa|cargo|contato|ol[aá]|bom dia|boa tarde|boa noite|oi)\b/i.test(l) && l.length <= 60,
  );
  if (!nome) {
    const ass = semDados.find((l) => /^[A-ZÀ-Ú][a-zà-ú]+(\s+(d[aeo]s?\s+)?[A-ZÀ-Ú][a-zà-ú]+){1,4}$/.test(l));
    if (ass) nome = ass;
  }
  if (!empresa) {
    const emp = linhas.find(
      (l) => l.length <= 60 && /\b(ltda|s\/?a|eireli|me|ind[uú]stria|com[eé]rcio|alimentos|bebidas|qu[ií]mica|metal[uú]rgica|ferramentaria)\b/i.test(l),
    );
    if (empTxt) empresa = empTxt[1]!.replace(/^(da|do|na|no)\s+/i, "").trim();
    else if (emp) empresa = emp.replace(/^(empresa)\s*[:–-]\s*/i, "");
    else if (email && !DOMINIOS_PESSOAIS.test(email.split("@")[1] ?? "")) {
      const d = (email.split("@")[1] ?? "").split(".")[0] ?? "";
      empresa = d ? d.charAt(0).toUpperCase() + d.slice(1) : "";
    }
  }

  const frase = t.match(/(procuro|procuramos|preciso|precisamos|interesse (em|no|na)|tem (um|uma)|estou buscando|buscamos|quero comprar|gostaria de)(?:[^\n?!.]|\.(?=\S))*/i)?.[0] ?? "";

  const base = [empresa, t].join(" ");
  return {
    nome,
    empresa,
    cargo,
    telefone: tel,
    email,
    site: site && !site.includes("@") && !email.endsWith(site) ? site : "",
    cidade: local?.[1]?.trim() ?? "",
    estado: local?.[2] ?? "",
    procura: frase.trim(),
    setor: sugerirSetor(base),
    perfil: sugerirPerfil(base),
  };
}

/** Palavras que contam na comparação entre o que o cliente procura e o título de um anúncio. */
export function palavrasChave(texto: string): string[] {
  const fora = new Set([
    "de", "da", "do", "das", "dos", "para", "com", "sem", "em", "um", "uma", "ate", "e", "ou", "a", "o", "as", "os",
    "procuro", "preciso", "usado", "usada", "novo", "nova", "litros", "l", "kg", "r", "mil", "inox",
  ]);
  return [...new Set(normalizar(texto).split(/[^a-z0-9]+/).filter((p) => p.length >= 3 && !fora.has(p)))];
}

/** Anúncio combina com a procura quando a palavra principal (a primeira) e mais uma batem, ou só a principal se a procura for curta. */
export function combina(procura: string, titulo: string): boolean {
  const p = palavrasChave(procura);
  if (!p.length) return false;
  const t = new Set(palavrasChave(titulo));
  const raiz = (w: string) => w.replace(/(es|s)$/, "");
  const tem = (w: string) => t.has(w) || [...t].some((x) => raiz(x) === raiz(w));
  if (!tem(p[0]!)) return false;
  // Números (capacidade, aço 316) não eliminam: a vendedora decide se serve.
  const resto = p.slice(1).filter((w) => !/^\d+$/.test(w));
  return resto.length === 0 || resto.some(tem);
}
