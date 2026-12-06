import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CalendarClock, GripVertical, Loader2, Search, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  listNegociacoes,
  marcarRetorno,
  moverNegociacao,
  type DonoNegociacao,
  type Etapa,
  type Negociacao,
} from "@/lib/negociacoes.functions";

export const Route = createFileRoute("/_authenticated/admin/negociacoes")({
  head: () => ({ meta: [{ title: "Negociações — Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: NegociacoesPage,
});

const COLUNAS: { v: Etapa; rotulo: string; vazio: string }[] = [
  { v: "a_contatar", rotulo: "A contatar", vazio: "Empresas ainda sem contato" },
  { v: "contatado", rotulo: "Contatado", vazio: "Já falou com a empresa" },
  { v: "interessado", rotulo: "Interessado", vazio: "Pediu mais informação, fotos ou visita" },
  { v: "proposta", rotulo: "Proposta", vazio: "Recebeu valor / proposta" },
  { v: "vendido", rotulo: "Vendido", vazio: "Fechou negócio" },
];
const PESSOAS: { v: DonoNegociacao; rotulo: string }[] = [
  { v: "marina", rotulo: "Minhas" },
  { v: "fabia", rotulo: "Fabia" },
  { v: "gabi", rotulo: "Gabi" },
];

const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const ddmm = (d: string) => d.slice(0, 10).split("-").reverse().slice(0, 2).join("/");
function rotuloRetorno(d: string, hoje: string): { t: string; c: string } {
  if (d === hoje) return { t: "retorno hoje", c: "bg-blue-100 text-blue-900" };
  if (d < hoje) return { t: `retorno ${ddmm(d)} · atrasado`, c: "bg-red-100 text-red-800" };
  return { t: `retorno ${ddmm(d)}`, c: "bg-muted text-metal" };
}

function NegociacoesPage() {
  const qc = useQueryClient();
  const fnListar = useServerFn(listNegociacoes);
  const fnMover = useServerFn(moverNegociacao);
  const fnRetorno = useServerFn(marcarRetorno);
  const [dono, setDono] = useState<DonoNegociacao | null>(null);
  const chave = ["negociacoes", dono ?? "eu"];
  const { data, isLoading, error } = useQuery({ queryKey: chave, queryFn: () => fnListar({ data: dono ? { dono } : {} }) });
  const [projeto, setProjeto] = useState("todos");
  const [busca, setBusca] = useState("");
  const [verPerdidas, setVerPerdidas] = useState(false);
  const [arrastando, setArrastando] = useState<Negociacao | null>(null);
  const hoje = hojeBR();

  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const itens = data?.itens ?? [];
  const projetos = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of itens) m.set(i.projeto ?? "Outros anúncios", (m.get(i.projeto ?? "Outros anúncios") ?? 0) + 1);
    return [...m.entries()];
  }, [itens]);
  const termo = busca.trim().toLowerCase();
  const filtrados = itens.filter(
    (i) =>
      (projeto === "todos" || (i.projeto ?? "Outros anúncios") === projeto) &&
      (!termo || `${i.empresa} ${i.contato ?? ""} ${i.equipamento}`.toLowerCase().includes(termo)),
  );
  const porEtapa = (e: Etapa) => filtrados.filter((i) => i.etapa === e);
  const perdidas = porEtapa("perdido");

  function atualizarLocal(id: string, mudar: Partial<Negociacao>) {
    qc.setQueryData(chave, (old: typeof data) =>
      old ? { ...old, itens: old.itens.map((i) => (i.id === id ? { ...i, ...mudar } : i)) } : old,
    );
  }

  async function mover(n: Negociacao, etapa: Etapa) {
    if (n.etapa === etapa) return;
    const antes = n.etapa;
    atualizarLocal(n.id, { etapa });
    try {
      const r = await fnMover({ data: { id: n.id, etapa } });
      if (r.vendaCriada) toast.success(data?.admin ? "Venda criada em Vendas: confira o valor e confirme." : "Venda enviada para a Marina confirmar.");
    } catch (e) {
      atualizarLocal(n.id, { etapa: antes });
      toast.error(e instanceof Error ? e.message : "Não foi possível mover.");
    }
  }

  async function retorno(n: Negociacao, dataRetorno: string | null) {
    const antes = n.retorno;
    atualizarLocal(n.id, { retorno: dataRetorno });
    try {
      await fnRetorno({ data: { id: n.id, data: dataRetorno } });
      void qc.invalidateQueries({ queryKey: ["tarefas"] });
      if (dataRetorno) toast.success(`Retorno ${ddmm(dataRetorno)} salvo nas Tarefas.`);
    } catch (e) {
      atualizarLocal(n.id, { retorno: antes });
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  function aoSoltar(ev: DragEndEvent) {
    setArrastando(null);
    const n = itens.find((i) => i.id === ev.active.id);
    const etapa = ev.over?.id as Etapa | undefined;
    if (n && etapa) void mover(n, etapa);
  }

  if (isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (error || !data) return <p className="text-sm text-destructive">{(error as Error)?.message ?? "Não foi possível carregar."}</p>;

  const atual = dono ?? data.dono;
  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-border bg-surface p-5">
        <h1 className="text-2xl font-semibold text-graphite">Negociações</h1>
        <p className="text-sm text-metal">
          Cada empresa da prospecção é uma negociação. Arraste o cartão para a etapa certa e marque a data de retorno: ela vira tarefa sozinha.
        </p>
        {data.admin && (
          <div className="mt-3 flex flex-wrap gap-2">
            {PESSOAS.map((p) => (
              <button
                key={p.v}
                type="button"
                onClick={() => setDono(p.v)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm font-medium",
                  atual === p.v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background",
                )}
              >
                {p.rotulo}
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            className="h-10 max-w-full rounded-xl border border-input bg-background px-3 text-sm text-graphite"
            value={projeto}
            onChange={(e) => setProjeto(e.target.value)}
            aria-label="Projeto"
          >
            <option value="todos">Todos os projetos ({itens.length})</option>
            {projetos.map(([nome, n]) => (
              <option key={nome} value={nome}>
                {nome} ({n})
              </option>
            ))}
          </select>
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
            <Input className="pl-9" placeholder="Buscar empresa ou contato" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <button
            type="button"
            onClick={() => setVerPerdidas((v) => !v)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-medium",
              verPerdidas ? "border-graphite bg-graphite text-white" : "border-border bg-background",
            )}
          >
            Perdidas · {perdidas.length}
          </button>
        </div>
      </section>

      {itens.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-5 text-sm text-metal">
          Nenhuma empresa na prospecção ainda. As empresas adicionadas na Prospecção aparecem aqui.
        </p>
      ) : (
        <DndContext
          sensors={sensores}
          measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
          onDragStart={(ev: DragStartEvent) => setArrastando(itens.find((i) => i.id === ev.active.id) ?? null)}
          onDragEnd={aoSoltar}
          onDragCancel={() => setArrastando(null)}
        >
          <div className="flex snap-x gap-3 overflow-x-auto pb-2 xl:grid xl:grid-cols-5 xl:overflow-visible">
            {COLUNAS.map((c) => (
              <Coluna key={c.v} id={c.v} rotulo={c.rotulo} vazio={c.vazio} n={porEtapa(c.v).length}>
                {porEtapa(c.v).map((n) => (
                  <Cartao key={n.id} n={n} hoje={hoje} onRetorno={retorno} />
                ))}
              </Coluna>
            ))}
          </div>
          {(verPerdidas || arrastando) && (
            <Coluna id="perdido" rotulo="Perdido" vazio="Solte aqui quem não vai comprar" n={perdidas.length} larga>
              {verPerdidas && perdidas.map((n) => <Cartao key={n.id} n={n} hoje={hoje} onRetorno={retorno} />)}
            </Coluna>
          )}
          <DragOverlay>{arrastando && <CartaoVisual n={arrastando} hoje={hoje} sombra />}</DragOverlay>
        </DndContext>
      )}
    </div>
  );
}

function Coluna({
  id,
  rotulo,
  vazio,
  n,
  larga,
  children,
}: {
  id: Etapa;
  rotulo: string;
  vazio: string;
  n: number;
  larga?: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const temFilhos = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-w-[17rem] snap-start flex-col rounded-3xl bg-muted/60 p-2.5 transition-colors xl:min-w-0",
        larga && "mt-3 min-w-0",
        isOver && "bg-primary-soft ring-2 ring-primary",
        id === "perdido" && "bg-red-50",
      )}
    >
      <div className="flex items-center justify-between px-1.5 pb-2 pt-1 text-sm font-bold text-graphite">
        {id === "perdido" ? (
          <span className="flex items-center gap-1.5">
            <XCircle className="h-4 w-4 text-destructive" /> {rotulo}
          </span>
        ) : (
          rotulo
        )}
        <span className="rounded-full bg-surface px-2 text-xs font-semibold text-metal">{n}</span>
      </div>
      <div className={cn("space-y-2", !larga && "max-h-[68vh] overflow-y-auto pr-0.5", larga && "grid gap-2 space-y-0 sm:grid-cols-2 xl:grid-cols-5")}>
        {temFilhos ? (
          children
        ) : (
          <p className="rounded-2xl border border-dashed border-border px-2 py-3 text-center text-xs text-metal">{vazio}</p>
        )}
      </div>
    </div>
  );
}

function Cartao({ n, hoje, onRetorno }: { n: Negociacao; hoje: string; onRetorno: (n: Negociacao, d: string | null) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: n.id });
  return (
    <div ref={setNodeRef} className={cn(isDragging && "opacity-30")}>
      <CartaoVisual n={n} hoje={hoje} alca={{ ...attributes, ...listeners }} onRetorno={onRetorno} />
    </div>
  );
}

function CartaoVisual({
  n,
  hoje,
  alca,
  onRetorno,
  sombra,
}: {
  n: Negociacao;
  hoje: string;
  alca?: Record<string, unknown>;
  onRetorno?: (n: Negociacao, d: string | null) => void;
  sombra?: boolean;
}) {
  const [editando, setEditando] = useState(false);
  const r = n.retorno ? rotuloRetorno(n.retorno, hoje) : null;
  return (
    <div className={cn("rounded-2xl border border-border bg-surface p-2.5 text-xs", sombra && "rotate-1 shadow-xl")}>
      <div {...alca} className="flex cursor-grab touch-none items-start gap-1.5 active:cursor-grabbing">
        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-metal/60" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-tight text-graphite">{n.empresa}</p>
          <p className="mt-0.5 truncate text-metal">
            {[n.contato, n.contatadoEm ? `contato ${ddmm(n.contatadoEm)}` : null].filter(Boolean).join(" · ") || n.equipamento}
          </p>
          {n.obs && <p className="mt-0.5 line-clamp-2 text-metal/80">{n.obs}</p>}
        </div>
      </div>
      {onRetorno && (
        <div className="mt-2 flex items-center justify-between gap-2">
          {editando ? (
            <input
              type="date"
              autoFocus
              defaultValue={n.retorno ?? hoje}
              className="h-7 rounded-lg border border-border bg-background px-1.5 text-xs"
              onBlur={(e) => {
                setEditando(false);
                const v = e.target.value || null;
                if (v !== n.retorno) onRetorno(n, v);
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditando(true)}
              className={cn(
                "flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                r ? r.c : "border border-dashed border-border text-metal hover:text-primary",
              )}
            >
              <CalendarClock className="h-3 w-3" /> {r ? r.t : "marcar retorno"}
            </button>
          )}
          {n.retorno && !editando && (
            <button type="button" className="text-[11px] text-metal hover:text-destructive" onClick={() => onRetorno(n, null)}>
              tirar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
