import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ImageIcon, Loader2, Pencil, Search } from "lucide-react";
import { toast } from "sonner";

import { LinkProprietario, PerguntasItem } from "@/components/admin/ProprietarioAdmin";
import { ReferenciasPreco } from "@/components/admin/ReferenciasPreco";
import { valorPreenchido } from "@/data/equipment";
import { camposTecnicos, precoAtualAnuncio, totaisPlanilha } from "@/lib/cliente-planilha";
import { getClientePlanilha, type ItemPlanilha } from "@/lib/cliente-planilha.functions";
import { listPerguntasCliente, type PerguntaProprietario } from "@/lib/proprietario.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatarPercentual, ganhoComissao, lerPercentual, precoComComissao } from "@/lib/comissao";
import { deleteEquipment, getMyAccess, updateEquipmentQuickPrice } from "@/lib/equipments.functions";
import { BotaoApagar } from "@/components/admin/BotaoApagar";
import { rotuloEstado } from "@/lib/exportar-planilha";
import { equipmentCode } from "@/lib/lead-form";
import { formatarCampoPreco, formatarPreco, lerPrecoBrasileiro } from "@/lib/preco";
import { precisaConfirmarReducao, type DecisaoReducao } from "@/lib/preco-reduzido";
import { modoPreco, precoEmPromocao, textoPreco, type ModoPreco } from "@/lib/promocao";
import { cn } from "@/lib/utils";
import { casaBusca } from "@/lib/busca";
import { TEXTOS_MODO, useModoProjeto, type ModoProjeto } from "@/lib/modo-projeto";

/**
 * Visão detalhada dos equipamentos de um cliente (ficha, valores, perguntas ao
 * proprietário e similares). Usada sozinha (/admin/clientes/$id/visao) e dentro do
 * projeto, no modo "Detalhado" — aí `voltarProjeto` faz o "Editar" voltar ao projeto.
 */
export function VisaoProjeto({
  id,
  voltarProjeto,
  somenteIds,
}: {
  id: string;
  voltarProjeto?: string;
  somenteIds?: string[];
}) {
  const embutido = Boolean(voltarProjeto);
  const buscar = useServerFn(getClientePlanilha);
  const qc = useQueryClient();
  const chave = ["admin-cliente-visao", id];
  const { data, isLoading, error } = useQuery({
    queryKey: chave,
    queryFn: () => buscar({ data: { id } }),
  });
  const atualizar = () => void qc.invalidateQueries({ queryKey: chave });
  const buscarPerguntas = useServerFn(listPerguntasCliente);
  const chavePerguntas = ["cliente-perguntas", id];
  const { data: perguntas = [] } = useQuery({
    queryKey: chavePerguntas,
    queryFn: () => buscarPerguntas({ data: { clienteId: id } }),
  });
  const atualizarPerguntas = () => {
    void qc.invalidateQueries({ queryKey: chavePerguntas });
    void qc.invalidateQueries({ queryKey: chave });
  };
  const pendentes = perguntas.filter((p) => p.status === "respondida").length;
  const perguntasPorItem = new Map<string, PerguntaProprietario[]>();
  for (const p of perguntas)
    perguntasPorItem.set(p.equipment_id, [...(perguntasPorItem.get(p.equipment_id) ?? []), p]);
  const [modo, setModo] = useModoProjeto(id);
  const [busca, setBusca] = useState("");

  // Volta para o mesmo ponto da página depois de editar um equipamento.
  const chaveScroll = `visao-scroll:${id}`;
  useEffect(() => {
    if (!data) return;
    let y: number | null = null;
    try {
      const v = sessionStorage.getItem(chaveScroll);
      if (v) {
        y = Number(v);
        sessionStorage.removeItem(chaveScroll);
      }
    } catch {
      /* sem armazenamento: segue sem restaurar */
    }
    if (y == null || Number.isNaN(y)) return;
    const alvo = y;
    // Espera as fotos/linhas renderizarem para a altura ficar certa.
    const t1 = requestAnimationFrame(() => window.scrollTo({ top: alvo }));
    const t2 = window.setTimeout(() => window.scrollTo({ top: alvo }), 300);
    return () => {
      cancelAnimationFrame(t1);
      window.clearTimeout(t2);
    };
  }, [data, chaveScroll]);

  if (isLoading)
    return (
      <p className="flex items-center gap-2 text-sm text-metal">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
      </p>
    );
  if (error || !data)
    return <p className="text-sm text-destructive">Não foi possível carregar este cliente.</p>;

  const { cliente } = data;
  const itens = somenteIds ? data.itens.filter((i) => somenteIds.includes(i.id)) : data.itens;
  const t = totaisPlanilha(itens);
  const termo = busca.trim();
  const visiveis = termo
    ? itens.filter(
        (item) =>
          casaBusca(
            {
              titulo: item.titulo,
              fabricante: item.fabricante,
              modelo: item.modelo,
              cidade: item.cidade,
              ano: item.ano,
              tecnicos: item.tecnicos,
            },
            termo,
          ) || equipmentCode(item).toLowerCase().includes(termo.toLowerCase()),
      )
    : itens;

  return (
    <div className="min-w-0 space-y-5">
      <div>
        {!embutido && (
          <Link
            to="/admin/clientes/$id"
            params={{ id }}
            className="text-sm text-primary hover:underline"
          >
            ← {cliente.nome}
          </Link>
        )}
        <div className={cn("flex flex-wrap items-center gap-3", !embutido && "mt-2")}>
          {!embutido && (
            <h1 className="text-2xl font-semibold text-graphite">Visão do projeto</h1>
          )}
          <div
            className="ml-auto flex rounded-2xl border border-border p-0.5 text-sm"
            role="radiogroup"
            aria-label="Tipo do projeto"
          >
            {(
              [
                ["venda", "Venda"],
                ["consulta", "Consulta de preço"],
              ] as Array<[ModoProjeto, string]>
            ).map(([m, rotulo]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={modo === m}
                onClick={() => setModo(m)}
                className={cn(
                  "rounded-xl px-3 py-1.5 font-medium",
                  modo === m
                    ? "bg-primary text-primary-foreground"
                    : "text-metal hover:text-graphite",
                )}
              >
                {rotulo}
              </button>
            ))}
          </div>
          <Link
            to="/proposta/$id"
            params={{ id }}
            search={modo === "consulta" ? { modo: "consulta" } : {}}
            className="rounded-2xl border border-border px-4 py-2 text-sm font-medium text-primary hover:border-primary"
          >
            PDF para o cliente
          </Link>
        </div>
        <p className="mt-1 text-sm text-metal">Só você vê. Nada daqui aparece no site.</p>
        <LinkProprietario clienteId={id} pendentes={pendentes} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Total rotulo="Equipamentos" valor={String(t.total)} />
        <Total
          rotulo={modo === "consulta" ? TEXTOS_MODO.consulta.total : "Soma dos preços no site"}
          valor={formatarPreco(t.precoSite)}
          nota={`${t.comPreco} de ${t.total} com preço`}
        />
        <Total
          rotulo="Soma do valor do cliente"
          valor={formatarPreco(t.valorCliente)}
          nota={`${t.comValorCliente} de ${t.total} informados`}
        />
        <Total
          rotulo="Soma das médias dos similares"
          valor={formatarPreco(t.mediaSimilares)}
          nota={`${t.comSimilares} de ${t.total} com similares`}
        />
      </div>

      {itens.length === 0 ? (
        <p className="py-10 text-center text-sm text-metal">Nenhum equipamento vinculado ainda.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar equipamento, fabricante, modelo ou código"
                aria-label="Buscar equipamento no projeto"
                className="pl-9"
              />
            </div>
            {termo && (
              <span className="text-sm text-metal">
                {visiveis.length} de {itens.length}
              </span>
            )}
          </div>
          {termo && visiveis.length === 0 && (
            <p className="py-10 text-center text-sm text-metal">
              Nenhum equipamento encontrado para essa busca.
            </p>
          )}
          <div className="hidden gap-5 px-5 text-xs font-semibold uppercase tracking-wide text-metal 2xl:grid 2xl:grid-cols-[340px_minmax(0,1.4fr)_220px_minmax(340px,1fr)]">
            <span>Foto</span>
            <span>Equipamento</span>
            <span>Valor</span>
            <span>Similares</span>
          </div>
          {visiveis.map((item) => (
            <Linha
              clienteId={id}
              voltarProjeto={voltarProjeto}
              key={item.id}
              item={item}
              aoMudar={atualizar}
              modo={modo}
              perguntas={perguntasPorItem.get(item.id) ?? []}
              aoMudarPerguntas={atualizarPerguntas}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Total({ rotulo, valor, nota }: { rotulo: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <p className="text-xs text-metal">{rotulo}</p>
      <p className="mt-1 text-xl font-semibold text-graphite">{valor}</p>
      {nota && <p className="mt-0.5 text-xs text-metal">{nota}</p>}
    </div>
  );
}

function Linha({
  item,
  aoMudar,
  clienteId,
  voltarProjeto,
  modo,
  perguntas,
  aoMudarPerguntas,
}: {
  item: ItemPlanilha;
  aoMudar: () => void;
  clienteId: string;
  voltarProjeto?: string;
  modo: ModoProjeto;
  perguntas: PerguntaProprietario[];
  aoMudarPerguntas: () => void;
}) {
  const titulo =
    item.titulo?.trim() ||
    [valorPreenchido(item.fabricante), valorPreenchido(item.modelo)].filter(Boolean).join(" ") ||
    "Sem título";
  const precoAtual = precoAtualAnuncio(item);
  const fnAcesso = useServerFn(getMyAccess);
  const { data: acesso } = useQuery({ queryKey: ["me", "access"], queryFn: () => fnAcesso() });
  const fnApagar = useServerFn(deleteEquipment);
  const local = [item.cidade, item.estado ? rotuloEstado(item.estado) : ""]
    .filter(Boolean)
    .join(" / ");
  const dados: Array<[string, string]> = [
    ["Código", equipmentCode(item)],
    ["Fabricante", valorPreenchido(item.fabricante)],
    ["Modelo", valorPreenchido(item.modelo)],
    ["Ano", item.ano ? String(item.ano) : ""],
    ["Condição", item.novo ? "Novo" : "Usado"],
    ["Tema", item.setores.join(", ")],
    ["Local", local],
    ...camposTecnicos(item.tecnicos),
    ["O que acompanha", item.itens_inclusos?.trim() ?? ""],
  ];

  return (
    <article className="grid gap-5 rounded-3xl border border-border bg-surface p-5 lg:grid-cols-[280px_minmax(0,1.4fr)_minmax(0,1fr)] 2xl:grid-cols-[340px_minmax(0,1.4fr)_220px_minmax(340px,1fr)]">
      <div className="min-w-0 lg:row-span-2">
        <Fotos urls={item.fotosUrls} titulo={titulo} />
      </div>

      <div className="min-w-0 @container lg:col-start-2 lg:row-start-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-xs font-medium",
              item.publicado ? "bg-primary/10 text-primary" : "bg-muted text-metal",
            )}
          >
            {item.publicado ? "Publicado" : "Rascunho"}
          </span>
          <Link
            to="/admin/equipamentos"
            search={
              item.rascunho
                ? { rascunho: item.id, ...(voltarProjeto ? { voltarProjeto } : { visao: clienteId }) }
                : { id: item.id, ...(voltarProjeto ? { voltarProjeto } : { visao: clienteId }) }
            }
            onClick={() => {
              try {
                sessionStorage.setItem(`visao-scroll:${clienteId}`, String(window.scrollY));
              } catch {
                /* ignora */
              }
            }}
            className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            <Pencil className="h-3.5 w-3.5" /> Editar
          </Link>
          {acesso?.isAdmin && (
            <BotaoApagar
              pergunta="Tem certeza que deseja apagar este anúncio?"
              detalhe={`${titulo} será removido do site, do painel e do projeto. Não dá para desfazer.`}
              onApagar={async () => {
                try {
                  await fnApagar({ data: { id: item.id } });
                  toast.success("Anúncio apagado.");
                  aoMudar();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            />
          )}
        </div>
        <h2 className="mt-2 text-lg font-semibold leading-snug text-graphite">{titulo}</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm @lg:grid-cols-2">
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
      </div>

      <div className="min-w-0 border-border lg:col-start-2 lg:row-start-2 lg:border-t lg:pt-4 2xl:col-start-3 2xl:row-start-1 2xl:border-l 2xl:border-t-0 2xl:pl-5 2xl:pt-0">
        <ValorEditavel item={item} aoMudar={aoMudar} tipoProjeto={modo} />
      </div>

      <div className="min-w-0 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:border-l lg:border-border lg:pl-5 2xl:col-start-4">
        <p className="text-xs text-metal 2xl:hidden">Similares</p>
        <ReferenciasPreco
          equipmentId={item.id}
          inicial={item.referencias}
          compacto
          precoAtual={precoAtual}
          aoMudar={aoMudar}
        />
      </div>
      <div className="min-w-0 lg:col-span-3 2xl:col-span-4">
        <PerguntasItem
          clienteId={clienteId}
          equipmentId={item.id}
          perguntas={perguntas}
          aoMudar={aoMudarPerguntas}
        />
      </div>
    </article>
  );
}

const MODOS: Array<[ModoPreco, string]> = [
  ["preco", "Preço"],
  ["oferta", "Oferta"],
  ["consulta", "Consulta"],
];

/** Preço no site, valor do cliente e comissão editáveis direto na visão do projeto. */
function ValorEditavel({
  item,
  aoMudar,
  tipoProjeto,
}: {
  item: ItemPlanilha;
  aoMudar: () => void;
  tipoProjeto: ModoProjeto;
}) {
  const salvar = useServerFn(updateEquipmentQuickPrice);
  const inicial = {
    modo: modoPreco(item),
    preco: item.preco_min == null ? "" : formatarPreco(Number(item.preco_min)),
    cliente: item.valorCliente == null ? "" : formatarPreco(Number(item.valorCliente)),
    pct: item.comissaoPct == null ? "" : formatarPercentual(Number(item.comissaoPct)),
  };
  const [modo, setModo] = useState<ModoPreco>(inicial.modo);
  const [preco, setPreco] = useState(inicial.preco);
  const [cliente, setCliente] = useState(inicial.cliente);
  const [pct, setPct] = useState(inicial.pct);
  const [confirmar, setConfirmar] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Recarregou do servidor (depois de salvar): volta a mostrar o que está gravado.
  const assinatura = `${inicial.modo}|${inicial.preco}|${inicial.cliente}|${inicial.pct}`;
  useEffect(() => {
    const [m, p, c, x] = assinatura.split("|");
    setModo(m as ModoPreco);
    setPreco(p ?? "");
    setCliente(c ?? "");
    setPct(x ?? "");
    setConfirmar(false);
  }, [assinatura]);

  const mudou =
    modo !== inicial.modo ||
    lerPrecoBrasileiro(preco) !== lerPrecoBrasileiro(inicial.preco) ||
    lerPrecoBrasileiro(cliente) !== lerPrecoBrasileiro(inicial.cliente) ||
    lerPercentual(pct) !== lerPercentual(inicial.pct);

  const valorPreco = lerPrecoBrasileiro(preco);
  const promocao = modo === "preco" ? precoEmPromocao({ ...item, preco_min: valorPreco }) : null;
  const ganho = ganhoComissao(
    modo === "preco" ? (promocao ?? valorPreco) : null,
    lerPrecoBrasileiro(cliente),
  );

  function calcular(c: string, p: string) {
    setCliente(c);
    setPct(p);
    const v = lerPrecoBrasileiro(c);
    const percent = lerPercentual(p);
    if (v != null && percent != null) setPreco(formatarPreco(precoComComissao(v, percent)));
  }

  function desfazer() {
    setModo(inicial.modo);
    setPreco(inicial.preco);
    setCliente(inicial.cliente);
    setPct(inicial.pct);
    setConfirmar(false);
  }

  async function gravar(reducao?: DecisaoReducao) {
    if (preco.trim() && valorPreco == null) {
      toast.error("Preço inválido");
      return;
    }
    if (cliente.trim() && lerPrecoBrasileiro(cliente) == null) {
      toast.error("Valor do cliente inválido");
      return;
    }
    if (pct.trim() && lerPercentual(pct) == null) {
      toast.error("Comissão inválida");
      return;
    }
    if (modo === "preco" && valorPreco == null) {
      toast.error("Digite o preço ou escolha Oferta / Consulta.");
      return;
    }
    const precoMudou = valorPreco !== lerPrecoBrasileiro(inicial.preco);
    if (precoMudou && precisaConfirmarReducao(item, valorPreco) && !reducao) {
      setConfirmar(true);
      return;
    }
    setSalvando(true);
    try {
      await salvar({
        data: {
          items: [
            {
              id: item.id,
              ...(precoMudou ? { preco_min: valorPreco, reducao } : {}),
              ...(modo !== inicial.modo ? { modo_preco: modo } : {}),
              precificacao: {
                valor_cliente: lerPrecoBrasileiro(cliente),
                comissao_pct: lerPercentual(pct),
              },
            },
          ],
        },
      });
      toast.success("Valores salvos");
      aoMudar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
      setConfirmar(false);
    }
  }

  const campo = "h-9 rounded-xl text-right text-sm font-medium";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (mudou) void gravar();
      }}
    >
      <p className="text-xs text-metal">
        {tipoProjeto === "consulta" ? TEXTOS_MODO.consulta.valorItem : "Preço no site"}
      </p>
      <p className="mt-1 text-2xl font-semibold text-graphite">
        {textoPreco({
          ...item,
          modo_preco: modo,
          sob_consulta: modo === "consulta",
          preco_min: valorPreco,
          preco_max: null,
        })}
      </p>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Como o preço aparece no site">
        {MODOS.map(([m, rotulo]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={modo === m}
            onClick={() => setModo(m)}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-medium",
              modo === m ? "bg-primary text-primary-foreground" : "bg-muted text-metal",
            )}
          >
            {rotulo}
          </button>
        ))}
      </div>

      <div className="mt-3 space-y-2 text-sm">
        <label className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-metal">Preço (R$)</span>
          <Input
            inputMode="decimal"
            value={preco}
            placeholder="—"
            onChange={(e) => {
              setPreco(e.target.value);
              if (e.target.value.trim() && modo !== "preco") setModo("preco");
            }}
            onBlur={(e) => setPreco(formatarCampoPreco(e.target.value))}
            className={cn(campo, "max-w-[9.5rem]")}
          />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-metal">Valor do cliente</span>
          <Input
            inputMode="decimal"
            value={cliente}
            placeholder="—"
            onChange={(e) => calcular(e.target.value, pct)}
            onBlur={(e) => setCliente(formatarCampoPreco(e.target.value))}
            className={cn(campo, "max-w-[9.5rem]")}
          />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-metal">Comissão (%)</span>
          <Input
            inputMode="decimal"
            value={pct}
            placeholder="—"
            onChange={(e) => calcular(cliente, e.target.value)}
            className={cn(campo, "max-w-[6rem]")}
          />
        </label>
        <div className="flex justify-between gap-3">
          <span className="text-metal">Ganho</span>
          <span className="font-medium text-graphite">
            {ganho ? formatarPreco(ganho.valor) : "—"}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-metal">Negociável</span>
          <span className="font-medium text-graphite">{item.negociavel ? "Sim" : "Não"}</span>
        </div>
      </div>

      {confirmar ? (
        <div className="mt-3 rounded-xl bg-muted p-3 text-sm">
          <p className="font-medium text-graphite">Mostrar como preço reduzido no site?</p>
          <div className="mt-2 flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={salvando}
              onClick={() => void gravar("nao")}
            >
              Não
            </Button>
            <Button type="button" size="sm" disabled={salvando} onClick={() => void gravar("sim")}>
              Sim
            </Button>
          </div>
        </div>
      ) : (
        mudou && (
          <div className="mt-3 flex gap-2">
            <Button type="submit" size="sm" className="rounded-xl" disabled={salvando}>
              {salvando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}{" "}
              Salvar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="rounded-xl"
              disabled={salvando}
              onClick={desfazer}
            >
              Desfazer
            </Button>
          </div>
        )
      )}
    </form>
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
