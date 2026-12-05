import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";

import { TarefasCard } from "@/components/admin/TarefasCard";
import { cn } from "@/lib/utils";
import { listTarefas, type DonoTarefa } from "@/lib/tarefas.functions";

export const Route = createFileRoute("/_authenticated/admin/tarefas")({
  head: () => ({ meta: [{ title: "Tarefas — Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: TarefasPage,
});

const PESSOAS: { v: DonoTarefa; rotulo: string }[] = [
  { v: "marina", rotulo: "Minhas" },
  { v: "fabia", rotulo: "Fabia" },
  { v: "gabi", rotulo: "Gabi" },
];

function TarefasPage() {
  const fn = useServerFn(listTarefas);
  // Sem dono: o servidor responde de quem são (a vendedora logada vê só as dela).
  const { data, isLoading } = useQuery({ queryKey: ["tarefas", "eu"], queryFn: () => fn({ data: {} }) });
  const [dono, setDono] = useState<DonoTarefa | null>(null);
  if (isLoading || !data) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  const atual = dono ?? data.dono;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Tarefas</h1>
        <p className="text-sm text-muted-foreground">Follow-ups e o que precisa ser feito, com data.</p>
      </div>
      {data.admin && (
        <div className="flex flex-wrap gap-2">
          {PESSOAS.map((p) => (
            <button
              key={p.v}
              type="button"
              onClick={() => setDono(p.v)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm font-medium",
                atual === p.v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface",
              )}
            >
              {p.rotulo}
            </button>
          ))}
        </div>
      )}
      <TarefasCard key={atual} dono={atual} titulo={atual === "marina" || !data.admin ? "Minhas tarefas" : `Tarefas da ${atual === "fabia" ? "Fabia" : "Gabi"}`} />
    </div>
  );
}
