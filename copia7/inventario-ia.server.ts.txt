/**
 * Inventário: a IA (Claude) lê as fotos (principalmente a plaqueta) e a fala de quem coletou
 * e devolve os campos da ficha. Regra: só preenche o que viu ou ouviu; o que ficou em dúvida
 * vai para "conferir". Só roda no servidor.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const MODELO_IA = "claude-haiku-4-5-20251001";
const BUCKET = "inventario";

export const CAMPOS_IA = [
  "titulo",
  "tipo",
  "fabricante",
  "modelo",
  "numero_serie",
  "ano",
  "capacidade",
  "potencia",
  "tensao",
  "material",
  "estado",
  "condicao",
  "quantidade",
  "observacoes",
] as const;
export type CampoIA = (typeof CAMPOS_IA)[number];

export interface RespostaIA {
  titulo: string;
  tipo: string;
  fabricante: string;
  modelo: string;
  numero_serie: string;
  ano: string;
  capacidade: string;
  potencia: string;
  tensao: string;
  material: string;
  estado: string;
  condicao: string;
  quantidade: number;
  observacoes: string;
  conferir: string[];
}

const SISTEMA = `Você ajuda a fazer o inventário de equipamentos industriais usados numa fábrica.
Recebe fotos de UM equipamento (geral, plaqueta de identificação, detalhes) e o que a pessoa falou sobre ele.
Preencha a ficha usando a ferramenta registrar_item.

Regras:
- Só preencha o que você LEU nas fotos (sobretudo a plaqueta) ou OUVIU na fala. Nunca invente fabricante, modelo, número de série, ano ou capacidade.
- Campo sem informação: deixe vazio ("").
- Se a fala e a plaqueta discordarem, use a plaqueta e coloque o campo em "conferir".
- Coloque em "conferir" todo campo que você leu com dúvida (plaqueta borrada, número cortado, estimativa da pessoa como "uns 5 mil litros").
- "titulo": nome curto em português, como num anúncio, sem emojis. Ex.: "Tanque inox 316 5.000 L com agitador".
- "tipo": categoria simples (Tanque, Bomba, Reator, Misturador, Envasadora, Empacotadora, Compressor, Trocador de calor, Moinho, Filtro, Esteira, Caldeira, Motor, Painel elétrico, Outro). Se a plaqueta disser o tipo do equipamento (ex.: "Equipamento: Empacotadora"), use esse.
- "estado": "funcionando", "parado", "sucata" ou "" se não souber.
- "condicao": "usado", "novo" ou "". Equipamento de fábrica sem sinal de novo é "usado" só se a pessoa disser ou estiver claro na foto; senão "".
- "capacidade", "potencia", "tensao": com unidade (ex.: "5.000 L", "7,5 CV", "380 V").
- "quantidade": número de unidades iguais que a pessoa disser; padrão 1.
- "observacoes": o resto útil que a pessoa falou ou que aparece (ex.: "falta motor", "com painel", "monofásica"), em frases curtas. Só fatos: não escreva estimativas nem valores aproximados (nada de "estimado", "cerca de", "~"), e não comente desgaste, legibilidade da plaqueta ou qualidade da foto — o que não deu para ler fica vazio e vai para "conferir".`;

const FERRAMENTA = {
  name: "registrar_item",
  description: "Registra os dados do equipamento no inventário.",
  input_schema: {
    type: "object",
    properties: {
      titulo: { type: "string" },
      tipo: { type: "string" },
      fabricante: { type: "string" },
      modelo: { type: "string" },
      numero_serie: { type: "string" },
      ano: { type: "string" },
      capacidade: { type: "string" },
      potencia: { type: "string" },
      tensao: { type: "string" },
      material: { type: "string" },
      estado: { type: "string", enum: ["funcionando", "parado", "sucata", ""] },
      condicao: { type: "string", enum: ["usado", "novo", ""] },
      quantidade: { type: "integer", minimum: 1 },
      observacoes: { type: "string" },
      conferir: { type: "array", items: { type: "string", enum: [...CAMPOS_IA] } },
    },
    required: ["titulo", "tipo", "quantidade", "conferir"],
  },
};

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const tipoImagem = (p: string) => (/\.png$/i.test(p) ? "image/png" : /\.webp$/i.test(p) ? "image/webp" : "image/jpeg");

export async function chaveIA(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb.from("config_segredos").select("valor").eq("chave", "anthropic_api_key").maybeSingle();
  return (data as { valor?: string } | null)?.valor ?? null;
}

/** Chama a IA com as fotos (até 4) e a fala; devolve os campos limpos. */
export async function lerItemComIA(sb: SupabaseClient, fotos: string[], fala: string | null): Promise<RespostaIA> {
  const chave = await chaveIA(sb);
  if (!chave) throw new Error("A chave da IA ainda não foi configurada (Inventários › Configurar IA).");

  const conteudo: unknown[] = [];
  for (const p of fotos.slice(0, 4)) {
    let buf: ArrayBuffer;
    if (p.startsWith("r2/")) {
      const { r2Ler } = await import("@/lib/r2.server");
      const r = await r2Ler("inventario/" + p).catch(() => null);
      if (!r) continue;
      buf = await r.arrayBuffer();
    } else {
      const { data, error } = await sb.storage.from(BUCKET).download(p);
      if (error || !data) continue;
      buf = await data.arrayBuffer();
    }
    if (buf.byteLength > 4_500_000) continue; // a API aceita até ~5 MB por imagem
    conteudo.push({ type: "image", source: { type: "base64", media_type: tipoImagem(p), data: base64(buf) } });
  }
  conteudo.push({
    type: "text",
    text: `Fala de quem coletou: ${fala?.trim() ? `"${fala.trim().slice(0, 3000)}"` : "(não falou nada)"}\nFotos enviadas: ${conteudo.length}.`,
  });

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": chave, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODELO_IA,
      max_tokens: 1024,
      system: SISTEMA,
      tools: [FERRAMENTA],
      tool_choice: { type: "tool", name: "registrar_item" },
      messages: [{ role: "user", content: conteudo }],
    }),
  });
  const j = (await r.json().catch(() => null)) as { content?: { type: string; input?: unknown }[]; error?: { message?: string } } | null;
  if (!r.ok || !j) throw new Error(`IA: ${j?.error?.message ?? `erro ${r.status}`}`);
  const uso = j.content?.find((c) => c.type === "tool_use")?.input as Partial<RespostaIA> | undefined;
  if (!uso) throw new Error("IA: resposta sem ficha.");

  // "<UNKNOWN>", "desconhecido" etc. = a IA não leu nada: fica vazio.
  const txt = (v: unknown, max = 300) => {
    const t = typeof v === "string" ? v.trim().replace(/[<>]/g, "").trim() : "";
    return /^(unknown|desconhecid[oa]|n\/?a|-+)$/i.test(t) ? "" : t.slice(0, max);
  };
  const qtd = Number(uso.quantidade);
  return {
    titulo: txt(uso.titulo, 160),
    tipo: txt(uso.tipo, 60),
    fabricante: txt(uso.fabricante, 120),
    modelo: txt(uso.modelo, 120),
    numero_serie: txt(uso.numero_serie, 120),
    ano: txt(uso.ano, 20),
    capacidade: txt(uso.capacidade, 80),
    potencia: txt(uso.potencia, 80),
    tensao: txt(uso.tensao, 80),
    material: txt(uso.material, 80),
    estado: ["funcionando", "parado", "sucata"].includes(String(uso.estado)) ? String(uso.estado) : "",
    condicao: ["usado", "novo"].includes(String(uso.condicao)) ? String(uso.condicao) : "",
    quantidade: Number.isFinite(qtd) && qtd >= 1 ? Math.min(Math.round(qtd), 9999) : 1,
    observacoes: txt(uso.observacoes, 2000),
    conferir: Array.isArray(uso.conferir)
      ? [...new Set(uso.conferir.filter((c): c is string => (CAMPOS_IA as readonly string[]).includes(String(c))))]
      : [],
  };
}
