import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ListTodo, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { BotaoRecolher, useRecolhido } from "@/components/admin/Recolher";
import { cn } from "@/lib/utils";
import {
  excluirTarefa,
  listTarefas,
  marcarTarefa,
  salvarTarefa,
  type DonoTarefa,
  type Tarefa,
  type TipoTarefa,
} from "@/lib/tarefas.functions";

const TIPOS: { v: TipoTarefa; rotulo: string }[] = [
  { v: "tarefa", rotulo: "Tarefa" },
  { v: "ligar", rotulo: "Ligar" },
  { v: "whatsapp", rotulo: "WhatsApp" },
  { v: "email", rotulo: "E-mail" },
  { v: "visita", rotulo: "Visita" },
];
const rotuloTipo = (t: TipoTarefa) => TIPOS.find((x) => x.v === t)?.rotulo ?? "Tarefa";

type Aba = "hoje" | "atrasadas" | "proximas" | "feitas";

/** Data de hoje em Brasília, no formato AAAA-MM-DD. */
const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
function rotuloData(d: string | null, hoje: string): string {
  if (!d) return "sem data";
  if (d === hoje) return "hoje";
  const [a, m, dia] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(a!, m! - 1, dia!));
  const h = new Date(hoje + "T00:00:00Z");
  const dif = Math.round((dt.getTime() - h.getTime()) / 86400_000);
  if (dif === -1) return "ontem";
  if (dif === 1) return "amanhã";
  const semana = dt.toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" }).replace(".", "");
  return `${semana} ${String(dia).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

/** Tarefas e follow-ups de uma pessoa (Marina, Fabia ou Gabi). */
export function TarefasCard({
  dono,
  titulo = "Tarefas e follow-ups",
  recolher,
}: {
  dono: DonoTarefa;
  titulo?: string;
  /** Chave para lembrar se está recolhido; sem ela não aparece a setinha. */
  recolher?: string | undefined;
}) {
  const [recolhido, alternarRecolhido] = useRecolhido(recolher);
  const qc = useQueryClient();
  const fnListar = useServerFn(listTarefas);
  const fnSalvar = useServerFn(salvarTarefa);
  const fnMarcar = useServerFn(marcarTarefa);
  const fnExcluir = useServerFn(excluirTarefa);
  const chave = ["tarefas", dono];
  const { data, isLoading, error } = useQuery({ queryKey: chave, queryFn: () => fnListar({ data: { dono } }) });

  const hoje = hojeBR();
  const [aba, setAba] = useState<Aba>("hoje");
  const [novo, setNovo] = useState({ titulo: "", data: hoje, tipo: "tarefa" as TipoTarefa, relacionado: "" });
  const [salvando, setSalvando] = useState(false);

  const grupos = useMemo(() => {
    const t = data?.tarefas ?? [];
    const abertas = t.filter((x) => !x.feito_em);
    return {
      hoje: abertas.filter((x) => x.data === hoje),
      atrasadas: abertas.filter((x) => x.data != null && x.data < hoje),
      proximas: abertas.filter((x) => x.data == null || x.data > hoje),
      feitas: t.filter((x) => x.feito_em).sort((a, b) => (b.feito_em ?? "").localeCompare(a.feito_em ?? "")),
    };
  }, [data, hoje]);

  const atualizar = () => void qc.invalidateQueries({ queryKey: chave });

  async function adicionar() {
    if (!novo.titulo.trim()) {
      toast.error("Escreva a tarefa.");
      return;
    }
    setSalvando(true);
    try {
      await fnSalvar({ data: { dono, ...novo, data: novo.data || null } });
      setNovo({ titulo: "", data: hoje, tipo: "tarefa", relacionado: "" });
      if (novo.data && novo.data > hoje) setAba("proximas");
      else if (novo.data === hoje) setAba("hoje");
      atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function marcar(t: Tarefa, feita: boolean) {
    try {
      await fnMarcar({ data: { id: t.id, feita } });
      atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  async function excluir(t: Tarefa) {
    if (!window.confirm(`Excluir a tarefa "${t.titulo}"?`)) return;
    try {
      await fnExcluir({ data: { id: t.id } });
      atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir.");
    }
  }

  const lista = grupos[aba];
  const abas: { v: Aba; rotulo: string; n: number }[] = [
    { v: "hoje", rotulo: "Hoje", n: grupos.hoje.length },
    { v: "atrasadas", rotulo: "Atrasadas", n: grupos.atrasadas.length },
    { v: "proximas", rotulo: "Próximas", n: grupos.proximas.length },
    { v: "feitas", rotulo: "Feitas", n: grupos.feitas.length },
  ];

  return (
    <section className="rounded-3xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-graphite">
          <ListTodo className="h-5 w-5 text-metal" /> {titulo}
        </h2>
        <div className="flex items-center gap-2">
          <p className="text-xs text-metal">
            {grupos.hoje.length} para hoje
            {grupos.atrasadas.length > 0 && <span className="text-destructive"> · {grupos.atrasadas.length} atrasada(s)</span>}
          </p>
          {recolher && <BotaoRecolher recolhido={recolhido} onClick={alternarRecolhido} nome={titulo} />}
        </div>
      </div>
      {!recolhido && (<>

      <div className="mt-3 grid gap-2 sm:grid-cols-[10rem_8.5rem_minmax(0,1fr)_auto]">
        <Input
          placeholder="Nova tarefa (ex.: ligar para o Luciano)"
          value={novo.titulo}
          onChange={(e) => setNovo((n) => ({ ...n, titulo: e.target.value }))}
          onKeyDown={(e) => e.key === "Enter" && void adicionar()}
          className="h-11 rounded-2xl sm:col-span-4"
        />
        <Input
          type="date"
          value={novo.data}
          onChange={(e) => setNovo((n) => ({ ...n, data: e.target.value }))}
          className="h-11 rounded-2xl"
          aria-label="Data"
        />
        <select
          className="h-11 rounded-2xl border border-border bg-background px-3 text-sm"
          value={novo.tipo}
          onChange={(e) => setNovo((n) => ({ ...n, tipo: e.target.value as TipoTarefa }))}
          aria-label="Tipo"
        >
          {TIPOS.map((t) => (
            <option key={t.v} value={t.v}>
              {t.rotulo}
            </option>
          ))}
        </select>
        <Input
          placeholder="Cliente / empresa (opcional)"
          value={novo.relacionado}
          onChange={(e) => setNovo((n) => ({ ...n, relacionado: e.target.value }))}
          className="h-11 rounded-2xl"
        />
        <Button className="h-11 rounded-2xl" disabled={salvando} onClick={() => void adicionar()}>
          {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Adicionar
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {abas.map((a) => (
          <button
            key={a.v}
            type="button"
            onClick={() => setAba(a.v)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-medium",
              aba === a.v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background",
              a.v === "atrasadas" && a.n > 0 && aba !== a.v && "border-red-200 text-destructive",
            )}
          >
            {a.rotulo} · {a.n}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Loader2 className="mt-4 h-5 w-5 animate-spin text-metal" />
      ) : error ? (
        <p className="mt-4 text-sm text-destructive">{(error as Error).message}</p>
      ) : lista.length === 0 ? (
        <p className="mt-4 text-sm text-metal">
          {aba === "hoje" ? "Nada para hoje." : aba === "atrasadas" ? "Nenhuma atrasada." : aba === "feitas" ? "Nenhuma feita nos últimos 30 dias." : "Nenhuma tarefa futura."}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {lista.map((t) => {
            const r = rotuloData(t.data, hoje);
            const atrasada = !t.feito_em && t.data != null && t.data < hoje;
            return (
              <li key={t.id} className="flex items-center gap-3 py-3">
                <Checkbox checked={!!t.feito_em} onCheckedChange={(v) => void marcar(t, v === true)} aria-label="Feita" />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm text-graphite", t.feito_em && "text-metal line-through")}>{t.titulo}</p>
                  {t.relacionado && <p className="text-xs text-metal">{t.relacionado}</p>}
                </div>
                <span className="hidden rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold text-metal sm:inline">
                  {rotuloTipo(t.tipo)}
                </span>
                <span
                  className={cn(
                    "whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold",
                    t.feito_em
                      ? "bg-muted text-metal"
                      : atrasada
                        ? "bg-red-100 text-red-800"
                        : r === "hoje"
                          ? "bg-blue-100 text-blue-900"
                          : "bg-muted text-metal",
                  )}
                >
                  {t.feito_em ? "feita" : r}
                </span>
                <button
                  type="button"
                  className="text-metal hover:text-destructive"
                  aria-label={`Excluir ${t.titulo}`}
                  onClick={() => void excluir(t)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      </>)}
    </section>
  );
}
