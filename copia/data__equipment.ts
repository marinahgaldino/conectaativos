/**
 * Fonte única de dados do marketplace.
 *
 * A UI consome apenas os tipos e funções deste módulo. Quando o Lovable Cloud
 * (Supabase) for ligado, basta trocar o corpo das funções por consultas —
 * nenhum componente precisa mudar.
 */
import { formatarFaixaPreco } from "../lib/preco";

export type EquipmentStatus = "disponivel" | "reservado" | "vendido";

export type CategorySlug =
  | "motores-eletricos"
  | "bombas-industriais"
  | "motoredutores"
  | "compressores"
  | "geradores"
  | "geradores-vapor-caldeiras"
  | "transformadores"
  | "tanques"
  | "linhas-industriais"
  | "outro";

/** Item da galeria do anúncio (foto enviada, vídeo enviado ou link externo). */
export interface MediaItem {
  tipo: "foto" | "video" | "embed";
  url: string;
  /** Foto antiga com marca gravada nos pixels; não recebe outra camada. */
  legacyWatermark?: boolean;
  /** Miniatura leve (WebP) para listas e tira de fotos. */
  thumb?: string;
}

export interface Equipment {
  id: string;
  /** Miniatura leve da capa (cards). Ausente: usar `imagem`. */
  imagemThumb?: string | undefined;
  linkCode?: string | undefined;
  titulo: string;
  fabricante: string;
  modelo: string;
  categoria: CategorySlug;
  cidade: string;
  estado: string;
  ano: number | null;
  precoPromocional?: number | null;
  precoAnterior?: number | null;
  precoReduzidoEm?: string | null;
  modoPreco?: "preco" | "consulta" | "oferta";
  preco: { min: number; max: number } | null; // null = sob consulta
  status: EquipmentStatus;
  verificado: boolean;
  destaque: boolean;
  novo: boolean;
  /** Capa (usada no card da Home). */
  imagem: string;
  /** Configuração única da marca central exibida sobre fotos limpas. */
  watermarkOpacity?: number;
  watermarkSize?: number;
  /** A capa já contém uma marca antiga gravada nos pixels. */
  legacyWatermark?: boolean;
  /** Fotos + vídeos do anúncio, começando pela capa. */
  galeria?: MediaItem[];
  especificacoes?: Record<string, string>;
  /** Setores / aplicações (tags livres). */
  setores?: string[];
  /** O que acompanha o equipamento (texto livre; coluna itens_inclusos). */
  itensInclusos?: string;
}

export interface Category {
  slug: CategorySlug;
  nome: string;
  /** Nome do ícone Lucide usado pelo componente de categorias. */
  icone:
    | "motor"
    | "bomba"
    | "redutor"
    | "compressor"
    | "gerador"
    | "caldeira"
    | "transformador"
    | "tanque"
    | "linha"
    | "outro";
}

export const categories: Category[] = [
  { slug: "motores-eletricos", nome: "Motores Elétricos", icone: "motor" },
  { slug: "bombas-industriais", nome: "Bombas Industriais", icone: "bomba" },
  { slug: "motoredutores", nome: "Motoredutores", icone: "redutor" },
  { slug: "compressores", nome: "Compressores", icone: "compressor" },
  { slug: "geradores", nome: "Geradores", icone: "gerador" },
  { slug: "geradores-vapor-caldeiras", nome: "Geradores de Vapor / Caldeiras", icone: "caldeira" },
  { slug: "transformadores", nome: "Transformadores", icone: "transformador" },
  { slug: "tanques", nome: "Tanques", icone: "tanque" },
  { slug: "linhas-industriais", nome: "Linhas Industriais", icone: "linha" },
  { slug: "outro", nome: "Outro", icone: "outro" },
];

/** Categorias fixas do marketplace (sem a opção livre "outro"). */
export function isKnownCategory(slug: string): slug is CategorySlug {
  return categories.some((c) => c.slug === slug) && slug !== "outro";
}

/** Catálogo agora vive no banco; a lista local fica vazia para não exibir dados desatualizados. */
export const equipments: Equipment[] = [];

/** Regiões do Brasil — alternativa mais ampla à UF para não especificar demais o local. */
export const regioes = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"] as const;

/** UFs — para quem prefere indicar o estado exato. */
export const ufs = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export function getFeaturedEquipments(): Equipment[] {
  return equipments;
}

export function getCategoryName(slug: CategorySlug): string {
  return categories.find((c) => c.slug === slug)?.nome ?? slug;
}

/** Texto salvo no banco quando o fabricante fica em branco no cadastro. */
const FABRICANTE_VAZIO = /^nao informado$/i;

/**
 * Valor digitado pelo anunciante, ou "" quando não informado.
 * Trata vazio e "Não informado" (com ou sem acento) como ausente —
 * cobre anúncios antigos já salvos com o texto literal.
 */
export function valorPreenchido(valor: string | null | undefined): string {
  const v = (valor ?? "").trim();
  if (!v) return "";
  const semAcento = v.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return FABRICANTE_VAZIO.test(semAcento) ? "" : v;
}

export function fabricanteInformado(fabricante: string | null | undefined): boolean {
  return valorPreenchido(fabricante) !== "";
}

/** Nome de reserva do anúncio: "Fabricante Modelo", pulando o fabricante ausente. */
export function tituloAnuncio(
  fabricante: string | null | undefined,
  modelo: string | null | undefined,
): string {
  return [valorPreenchido(fabricante), (modelo ?? "").trim()].filter(Boolean).join(" ");
}

export function formatPriceRange(preco: Equipment["preco"]): string {
  if (!preco) return "Sob consulta";
  return formatarFaixaPreco(preco.min, preco.max);
}

/** Localização exibida: "Campinas / SP" ou apenas "SP" quando a cidade não foi informada. */
export function formatLocation(cidade: string | null | undefined, estado: string): string {
  const c = (cidade ?? "").trim();
  const e = regioes.includes(estado as (typeof regioes)[number]) ? `Região ${estado}` : estado;
  return c ? `${c} / ${e}` : e;
}

export const statusLabel: Record<EquipmentStatus, string> = {
  disponivel: "Disponível",
  reservado: "Reservado",
  vendido: "Vendido",
};

/** Atributos técnicos por categoria (Etapa 3 do wizard admin). */
export const technicalFields: Record<CategorySlug, string[]> = {
  "motores-eletricos": [
    "Potência (CV)",
    "Potência (kW)",
    "RPM",
    "Carcaça",
    "Peso (kg)",
    "Voltagem",
  ],
  "bombas-industriais": [
    "Vazão (m³/h)",
    "Altura manométrica (m)",
    "Diâmetro do rotor (mm)",
    "Material",
    "Peso (kg)",
  ],
  motoredutores: ["Redução", "Torque (Nm)", "RPM de saída", "Tipo de eixo", "Peso (kg)"],
  compressores: ["Vazão (m³/min)", "Pressão (bar)", "Potência (kW)", "Tipo", "Horas de uso"],
  geradores: ["Potência (kVA)", "Motor", "Combustível", "Horas de uso", "Painel"],
  "geradores-vapor-caldeiras": [
    "Superfície de aquecimento",
    "Produção de vapor",
    "P.M.T.A.",
    "Teste hidrostático",
    "Número de ordem",
  ],
  transformadores: [
    "Potência (kVA)",
    "Tensão primária",
    "Tensão secundária",
    "Tipo de isolação",
    "Peso (kg)",
  ],
  tanques: ["Capacidade (L)", "Material", "Pressão de trabalho", "Dimensões", "Peso (kg)"],
  "linhas-industriais": ["Capacidade produtiva", "Comprimento (m)", "Automação", "Itens inclusos"],
  outro: [],
};

export const CONTATO = {
  whatsappLabel: "(19) 99224-5656",
  whatsappUrl: "https://wa.me/5519992245656",
  instagramLabel: "@conectaativos",
  instagramUrl: "https://instagram.com/conectaativos",
} as const;
