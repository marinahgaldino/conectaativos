import { useState } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Camera, ExternalLink, ImageIcon, Loader2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { valorPreenchido } from "@/data/equipment";
import type { ItemPlanilha } from "@/lib/cliente-planilha.functions";
import { camposTecnicos } from "@/lib/cliente-planilha";
import { rotuloEstado } from "@/lib/exportar-planilha";
import { equipmentCode } from "@/lib/lead-form";
import { formatarPreco } from "@/lib/preco";
import {
  getVisaoProprietario,
  responderProprietario,
  pedirValorProprietario,
  sugerirProprietario,
  type PerguntaProprietario,
} from "@/lib/proprietario.functions";
import { dominioReferencia, resumoReferencias } from "@/lib/referencias-preco";
import { cn } from "@/lib/utils";

/** Visão do projeto para o proprietário dos equipamentos (link secreto, sem login). */
export const Route = createFileRoute("/p/$token")({
  loader: ({ params }) => getVisaoProprietario({ data: { token: params.token } }),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({
    meta: [
      { title: "Seus equipamentos | Conecta Ativos" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PaginaProprietario,
  errorComponent: ({ error }) => (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <p className="text-lg font-semibold text-graphite">Não foi possível abrir esta página.</p>
      <p className="mt-2 text-sm text-metal">
        {error instanceof Error ? error.message : "Tente novamente mais tarde."}
      </p>
    </div>
  ),
});

function PaginaProprietario() {
  const data = Route.useLoaderData();
  const { token } = Route.useParams();
  const porItem = new Map<string, PerguntaProprietario[]>();
  for (const p of data.perguntas) porItem.set(p.equipment_id, [...(porItem.get(p.equipment_id) ?? []), p]);
  const abertas = data.perguntas.filter((p) => p.tipo === "pergunta" && p.status === "aberta").length;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-graphite">
        <div className="mx-auto flex max-w-6xl items-center px-4 py-4">
          <p className="text-base font-semibold tracking-wide text-white">
            CONECTA <span className="text-primary">ATIVOS</span>
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-semibold text-graphite">{data.cliente.nome}</h1>
          <p className="mt-1 max-w-3xl text-sm text-metal">
            Esta página é só sua. Confira os dados dos seus equipamentos, responda às perguntas e, se
            quiser, acrescente informações. Tudo o que você escrever passa pela revisão da Conecta
            Ativos antes de ir para o anúncio.
          </p>
          {abertas > 0 && (
            <p className="mt-2 text-sm font-semibold text-primary">
              {abertas} {abertas === 1 ? "pergunta aguardando" : "perguntas aguardando"} sua resposta
            </p>
          )}
          {data.itens.length > 0 && (() => {
            const comValor = data.itens.filter(
              (i) =>
                i.valorCliente != null ||
                (porItem.get(i.id) ?? []).some((p) => p.tipo === "valor" && p.status !== "descartada" && p.valor_pedido != null),
            ).length;
            return (
              <div className="mt-3 max-w-3xl">
                <p className="text-sm text-graphite">
                  <b>{comValor} de {data.itens.length}</b> {data.itens.length === 1 ? "equipamento" : "equipamentos"} com valor informado
                </p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round((comValor * 100) / data.itens.length)}%` }} />
                </div>
              </div>
            );
          })()}
        </div>
        {data.itens.map((item) => (
          <ItemProprietario
            key={item.id}
            token={token}
            item={item}
            perguntas={porItem.get(item.id) ?? []}
          />
        ))}
      </main>
    </div>
  );
}

function ItemProprietario({
  item,
  token,
  perguntas,
}: {
  item: ItemPlanilha;
  token: string;
  perguntas: PerguntaProprietario[];
}) {
  const titulo =
    item.titulo?.trim() ||
    [valorPreenchido(item.fabricante), valorPreenchido(item.modelo)].filter(Boolean).join(" ") ||
    "Sem título";
  const local = [item.cidade, item.estado ? rotuloEstado(item.estado) : ""].filter(Boolean).join(" / ");
  const dados: Array<[string, string]> = [
    ["Código", equipmentCode(item)],
    ["Fabricante", valorPreenchido(item.fabricante)],
    ["Modelo", valorPreenchido(item.modelo)],
    ["Ano", item.ano ? String(item.ano) : ""],
    ["Condição", item.novo ? "Novo" : "Usado"],
    ["Local", local],
    ...camposTecnicos(item.tecnicos),
    ["O que acompanha", item.itens_inclusos?.trim() ?? ""],
  ];
  const resumo = resumoReferencias(item.referencias);
  const perguntasDoItem = perguntas.filter((p) => p.tipo === "pergunta");
  const sugestoes = perguntas.filter((p) => p.tipo === "sugestao");

  return (
    <article className="grid gap-5 rounded-3xl border border-border bg-surface p-5 lg:grid-cols-[280px_minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <Fotos urls={item.fotosUrls} titulo={titulo} />
      </div>
      <div className="min-w-0">
        <h2 className="text-lg font-semibold leading-snug text-graphite">{titulo}</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {dados
            .filter(([, v]) => v)
            .map(([rotulo, valor]) => (
              <div key={rotulo} className="flex min-w-0 gap-2">
                <dt className="shrink-0 text-metal">{rotulo}:</dt>
                <dd className="min-w-0 break-words font-medium text-graphite">{valor}</dd>
              </div>
            ))}
        </dl>
        {item.descricao?.trim() && <Descricao texto={item.descricao.trim()} />}
        <div className="mt-4 border-t border-border pt-3">
          <p className="text-sm font-semibold text-graphite">Quanto você quer receber por este equipamento?</p>
          {item.valorCliente != null ? (
            <p className="mt-1 text-2xl font-semibold text-graphite">{formatarPreco(Number(item.valorCliente))}</p>
          ) : (
            !perguntas.some((p) => p.tipo === "valor" && p.status === "respondida" && p.valor_pedido != null) && (
              <p className="mt-0.5 text-xs font-medium text-[#8A5300]">Ainda não informado</p>
            )
          )}
          <MudarValor token={token} equipmentId={item.id} temValor={item.valorCliente != null} pedidos={perguntas.filter((p) => p.tipo === "valor")} />
        </div>
      </div>
      <div className="min-w-0 lg:border-l lg:border-border lg:pl-5">
        <p className="text-xs text-metal">Similares no mercado</p>
        {item.referencias.length === 0 ? (
          <p className="mt-2 text-sm text-metal">Nenhum similar cadastrado ainda.</p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {item.referencias.map((r) => (
              <li key={r.id} className="rounded-2xl border border-border bg-background p-3">
                {r.url ? (
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="line-clamp-2 break-words text-sm font-medium text-primary hover:underline"
                  >
                    {r.titulo || dominioReferencia(r.url)}
                    <ExternalLink className="ml-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
                  </a>
                ) : (
                  <p className="line-clamp-2 break-words text-sm font-medium text-graphite">
                    {r.titulo || "Referência sem link"}
                  </p>
                )}
                <div className="mt-1 flex items-end justify-between gap-3">
                  <span className="truncate text-xs text-metal">{dominioReferencia(r.url)}</span>
                  <span className="shrink-0 text-sm font-semibold text-graphite">
                    {r.preco != null ? formatarPreco(Number(r.preco)) : "Sem preço"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {resumo && resumo.qtd > 1 && (
          <p className="mt-2 rounded-2xl bg-muted/60 px-3 py-2 text-xs text-graphite">
            {resumo.qtd} preços: de {formatarPreco(resumo.min)} a {formatarPreco(resumo.max)}
          </p>
        )}
      </div>

      <div className="min-w-0 border-t border-border pt-4 lg:col-span-3">
        {perguntasDoItem.length > 0 && (
          <>
            <p className="text-sm font-semibold text-graphite">Perguntas da Conecta Ativos</p>
            <div className="mt-2 grid gap-2 lg:grid-cols-2">
              {perguntasDoItem.map((p) => (
                <Resposta key={p.id} token={token} pergunta={p} />
              ))}
            </div>
          </>
        )}
        {sugestoes.length > 0 && (
          <div className="mt-3 grid gap-2 lg:grid-cols-2">
            {sugestoes.map((s) => (
              <div key={s.id} className="rounded-2xl bg-muted p-3">
                <p className="text-xs text-metal">
                  Você acrescentou · {s.status === "aprovada" ? "revisado" : "em revisão"}
                </p>
                {s.resposta && <p className="mt-0.5 whitespace-pre-line text-sm text-graphite">{s.resposta}</p>}
                <FotosEnviadas urls={s.fotosUrls} />
              </div>
            ))}
          </div>
        )}
        <Sugerir token={token} equipmentId={item.id} />
      </div>
    </article>
  );
}

function Resposta({ token, pergunta }: { token: string; pergunta: PerguntaProprietario }) {
  const responder = useServerFn(responderProprietario);
  const router = useRouter();
  const [texto, setTexto] = useState(pergunta.resposta ?? "");
  const [fotos, setFotos] = useState<string[]>([]);
  const temResposta = !!pergunta.resposta || (pergunta.fotosUrls?.length ?? 0) > 0;
  const [editando, setEditando] = useState(!temResposta);
  const [enviando, setEnviando] = useState(false);
  const revisada = pergunta.status === "aprovada";

  async function enviar() {
    if (!texto.trim() && fotos.length === 0) return;
    setEnviando(true);
    try {
      await responder({ data: { token, id: pergunta.id, resposta: texto, fotos } });
      toast.success("Resposta enviada. Obrigado!");
      setFotos([]);
      setEditando(false);
      await router.invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-background p-3">
      <p className="text-sm font-medium text-graphite">{pergunta.pergunta}</p>
      {editando && !revisada ? (
        <div className="mt-2 space-y-2">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            placeholder="Sua resposta"
            aria-label={"Resposta para: " + (pergunta.pergunta ?? "")}
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
          />
          <FotosEnviadas urls={pergunta.fotosUrls} />
          <PreviaFotos fotos={fotos} onChange={setFotos} />
          <div className="flex flex-wrap items-center gap-2">
            <AnexarFoto fotos={fotos} onChange={setFotos} desabilitado={enviando} />
            <Button
              size="sm"
              className="rounded-full"
              disabled={(!texto.trim() && fotos.length === 0) || enviando}
              onClick={() => void enviar()}
            >
              {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Enviar resposta
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 rounded-xl bg-muted p-2.5">
          <p className="text-xs text-metal">Sua resposta · {revisada ? "revisada" : "em revisão"}</p>
          {pergunta.resposta && (
            <p className="mt-0.5 whitespace-pre-line text-sm text-graphite">{pergunta.resposta}</p>
          )}
          <FotosEnviadas urls={pergunta.fotosUrls} />
          {!revisada && (
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="mt-1 text-xs font-medium text-primary hover:underline"
            >
              Alterar resposta ou enviar mais fotos
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Sugerir({ token, equipmentId }: { token: string; equipmentId: string }) {
  const sugerir = useServerFn(sugerirProprietario);
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function enviar() {
    if (!texto.trim() && fotos.length === 0) return;
    setEnviando(true);
    try {
      await sugerir({ data: { token, equipmentId, texto, fotos } });
      toast.success("Enviado. Obrigado!");
      setTexto("");
      setFotos([]);
      await router.invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="mt-3">
      <p className="text-sm font-medium text-graphite">Quer acrescentar algo sobre este equipamento?</p>
      <p className="text-xs text-metal">
        Ex.: estado de conservação, manutenções, acessórios que acompanham, motivo da venda. Pode anexar fotos.
      </p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={2}
          aria-label="Informação adicional sobre o equipamento"
          className="min-w-0 flex-1 rounded-xl border border-input bg-background px-3 py-2 text-sm"
        />
        <div className="flex gap-2 sm:self-end">
          <AnexarFoto fotos={fotos} onChange={setFotos} desabilitado={enviando} className="h-10" />
          <Button
            className="rounded-full"
            disabled={(!texto.trim() && fotos.length === 0) || enviando}
            onClick={() => void enviar()}
          >
            {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Enviar
          </Button>
        </div>
      </div>
      {fotos.length > 0 && (
        <div className="mt-2">
          <PreviaFotos fotos={fotos} onChange={setFotos} />
        </div>
      )}
    </div>
  );
}

const MAX_FOTOS = 5;

/** Reduz a foto no navegador (lado maior até 1600 px, JPEG) antes de enviar. */
function reduzirFoto(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) {
        reject(new Error("Não foi possível ler a foto."));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não foi possível ler a foto. Use JPG ou PNG."));
    };
    img.src = url;
  });
}

function AnexarFoto({
  fotos,
  onChange,
  desabilitado,
  className,
}: {
  fotos: string[];
  onChange: (fotos: string[]) => void;
  desabilitado?: boolean;
  className?: string;
}) {
  const [lendo, setLendo] = useState(false);
  const cheio = fotos.length >= MAX_FOTOS;

  async function escolher(lista: FileList | null) {
    const arquivos = Array.from(lista ?? []).filter((a) => a.type.startsWith("image/"));
    if (arquivos.length === 0) return;
    const vagas = MAX_FOTOS - fotos.length;
    if (arquivos.length > vagas) toast.error("Envie no máximo " + MAX_FOTOS + " fotos por vez.");
    setLendo(true);
    try {
      const novas: string[] = [];
      for (const a of arquivos.slice(0, Math.max(0, vagas))) novas.push(await reduzirFoto(a));
      onChange([...fotos, ...novas]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ler a foto.");
    } finally {
      setLendo(false);
    }
  }

  return (
    <label
      className={cn(
        "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-background px-3 text-sm font-medium text-graphite hover:bg-muted",
        (desabilitado || lendo || cheio) && "pointer-events-none opacity-50",
        className,
      )}
    >
      {lendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
      Anexar foto
      <input
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Anexar foto"
        disabled={desabilitado || lendo || cheio}
        onChange={(e) => {
          void escolher(e.target.files);
          e.target.value = "";
        }}
      />
    </label>
  );
}

function PreviaFotos({ fotos, onChange }: { fotos: string[]; onChange: (fotos: string[]) => void }) {
  if (fotos.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {fotos.map((f, i) => (
        <div key={i} className="relative">
          <img src={f} alt={"Foto " + (i + 1)} className="h-16 w-16 rounded-xl object-cover" />
          <button
            type="button"
            aria-label={"Tirar foto " + (i + 1)}
            onClick={() => onChange(fotos.filter((_, j) => j !== i))}
            className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-background text-graphite"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

function FotosEnviadas({ urls }: { urls?: string[] }) {
  if (!urls || urls.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-2">
      {urls.map((u, i) => (
        <a key={u} href={u} target="_blank" rel="noopener noreferrer" title="Abrir foto inteira">
          <img src={u} alt={"Foto enviada " + (i + 1)} loading="lazy" className="h-16 w-16 rounded-xl object-cover" />
        </a>
      ))}
    </div>
  );
}

function Fotos({ urls, titulo }: { urls: string[]; titulo: string }) {
  const [atual, setAtual] = useState(0);
  const principal = urls[atual] ?? urls[0];
  if (!principal)
    return (
      <div className="flex aspect-[4/5] w-full items-center justify-center rounded-2xl bg-muted text-metal">
        <ImageIcon className="h-8 w-8" />
      </div>
    );
  return (
    <div className="min-w-0">
      <a href={principal} target="_blank" rel="noopener noreferrer" title="Abrir foto inteira">
        <img
          src={principal}
          alt={titulo}
          loading="lazy"
          className="aspect-[4/5] w-full rounded-2xl bg-muted object-contain"
        />
      </a>
      {urls.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {urls.map((u, i) => (
            <button
              key={u}
              type="button"
              aria-label={`Ver foto ${i + 1}`}
              onClick={() => setAtual(i)}
              className={cn(
                "h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2",
                i === atual ? "border-primary" : "border-transparent",
              )}
            >
              <img src={u} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Descricao({ texto }: { texto: string }) {
  const [aberta, setAberta] = useState(false);
  const longa = texto.length > 280;
  return (
    <div className="mt-3 text-sm text-graphite">
      <p className="text-xs text-metal">Descrição</p>
      <p className={cn("mt-1 whitespace-pre-line", !aberta && longa && "line-clamp-4")}>{texto}</p>
      {longa && (
        <button
          type="button"
          onClick={() => setAberta((v) => !v)}
          className="mt-1 text-xs font-medium text-primary hover:underline"
        >
          {aberta ? "Mostrar menos" : "Ver descrição inteira"}
        </button>
      )}
    </div>
  );
}

/** Campo para o proprietário pedir outro valor. Só muda o anúncio depois do OK da Conecta Ativos. */
function MudarValor({ token, equipmentId, temValor, pedidos }: { token: string; equipmentId: string; temValor: boolean; pedidos: PerguntaProprietario[] }) {
  const pedir = useServerFn(pedirValorProprietario);
  const router = useRouter();
  const [valor, setValor] = useState("");
  const [enviando, setEnviando] = useState(false);
  const pendente = pedidos.filter((p) => p.status === "respondida" && p.valor_pedido != null).at(-1);

  function numero(t: string): number {
    const limpo = t.replace(/[^\d,.]/g, "");
    const semMilhar = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo.replace(/\.(?=\d{3}(\D|$))/g, "");
    return Number(semMilhar);
  }

  async function enviar() {
    const n = numero(valor);
    if (!(n > 0)) { toast.error("Informe o valor, ex.: 8.500"); return; }
    setEnviando(true);
    try {
      await pedir({ data: { token, equipmentId, valor: n } });
      toast.success("Valor enviado. A Conecta Ativos confirma com você antes de atualizar.");
      setValor("");
      await router.invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="mt-3">
      {pendente && (
        <p className="mb-2 rounded-xl bg-muted px-3 py-2 text-xs text-graphite">
          Você pediu {formatarPreco(Number(pendente.valor_pedido))} · em revisão
        </p>
      )}
      <p className="text-xs font-medium text-graphite">{temValor || pendente ? "Quer mudar o valor?" : "Valor (R$)"}</p>
      <form
        className="mt-1 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <input
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          inputMode="decimal"
          placeholder="Ex.: 85.000"
          aria-label="Valor que você quer receber"
          className={cn(
            "h-12 min-w-0 flex-1 rounded-xl border bg-background px-3 text-base",
            temValor || pendente ? "border-input" : "border-2 border-primary",
          )}
        />
        <Button type="submit" className="h-12 rounded-full px-5" disabled={!valor.trim() || enviando}>
          {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Enviar valor
        </Button>
      </form>
      <p className="mt-1 text-xs text-metal">A Conecta Ativos confirma com você antes de atualizar o anúncio.</p>
      <p className="mt-1 text-xs text-metal">
        Se um comprador fizer uma oferta abaixo desse valor, avisamos você antes, para decidir se aceita.
      </p>
    </div>
  );
}
