import { useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ClipboardList, KeyRound, Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { criarInventario, listInventarios, salvarChaveIA } from "@/lib/inventario.functions";

export const Route = createFileRoute("/_authenticated/admin/inventarios/")({
  head: () => ({ meta: [{ title: "Inventários — Painel Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: Inventarios,
});

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-semibold text-graphite">{titulo}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

const dataBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

function Inventarios() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fnList = useServerFn(listInventarios);
  const fnCriar = useServerFn(criarInventario);
  const fnChave = useServerFn(salvarChaveIA);
  const q = useQuery({ queryKey: ["inventarios"], queryFn: () => fnList() });
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ nome: "", empresa: "", endereco: "", cidade: "", estado: "", data_visita: "", areas: "" });
  const [chave, setChave] = useState("");

  const criar = useMutation({
    mutationFn: () => fnCriar({ data: f }),
    onSuccess: (r) => navigate({ to: "/admin/inventarios/$id", params: { id: r.id } }),
    onError: (e) => toast.error((e as Error).message),
  });
  const gravarChave = useMutation({
    mutationFn: () => fnChave({ data: { chave } }),
    onSuccess: () => {
      setChave("");
      toast.success("Chave da IA salva.");
      void qc.invalidateQueries({ queryKey: ["inventarios"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="min-w-0 max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-graphite">Inventários</h1>
          <p className="text-sm text-metal">Fotografe, fale e siga para o próximo: a IA preenche a ficha.</p>
        </div>
        <Button className="rounded-2xl" onClick={() => setNovo(!novo)}>
          <Plus className="h-4 w-4" /> Novo inventário
        </Button>
      </div>

      <div className="mt-5 space-y-4">
        {novo && (
          <Cartao titulo="Novo inventário">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2 text-xs text-metal">
                Nome
                <Input className="mt-1 rounded-2xl" placeholder="Ex.: Will Máquinas — Paranapiacaba" value={f.nome} onChange={set("nome")} />
              </label>
              <label className="text-xs text-metal">
                Empresa
                <Input className="mt-1 rounded-2xl" value={f.empresa} onChange={set("empresa")} />
              </label>
              <label className="text-xs text-metal">
                Data da visita
                <Input type="date" className="mt-1 rounded-2xl" value={f.data_visita} onChange={set("data_visita")} />
              </label>
              <label className="sm:col-span-2 text-xs text-metal">
                Endereço
                <Input className="mt-1 rounded-2xl" value={f.endereco} onChange={set("endereco")} />
              </label>
              <label className="text-xs text-metal">
                Cidade
                <Input className="mt-1 rounded-2xl" value={f.cidade} onChange={set("cidade")} />
              </label>
              <label className="text-xs text-metal">
                UF
                <Input className="mt-1 rounded-2xl" maxLength={2} value={f.estado} onChange={set("estado")} />
              </label>
              <label className="sm:col-span-2 text-xs text-metal">
                Áreas da fábrica (separe por vírgula; dá para criar depois)
                <Textarea rows={2} className="mt-1 rounded-2xl" placeholder="Galpão 1, Galpão 2, Pátio" value={f.areas} onChange={set("areas")} />
              </label>
            </div>
            <Button className="mt-3 w-full rounded-2xl" disabled={!f.nome.trim() || criar.isPending} onClick={() => criar.mutate()}>
              {criar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Criar e começar
            </Button>
          </Cartao>
        )}

        {q.isLoading && <Loader2 className="mx-auto h-6 w-6 animate-spin text-metal" />}
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {q.data && q.data.inventarios.length === 0 && !novo && (
          <p className="rounded-2xl bg-muted p-4 text-sm text-metal">Nenhum inventário ainda. Toque em "Novo inventário".</p>
        )}
        <ul className="grid gap-2">
          {q.data?.inventarios.map((i) => (
            <li key={i.id}>
              <Link
                to="/admin/inventarios/$id"
                params={{ id: i.id }}
                className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-primary"
              >
                <ClipboardList className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-graphite">{i.nome}</span>
                  <span className="block truncate text-xs text-metal">
                    {[i.cidade && `${i.cidade}${i.estado ? `/${i.estado}` : ""}`, i.data_visita && `visita ${dataBr(i.data_visita)}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-metal">
                  <b className="block text-base text-graphite">{i.itens}</b>
                  itens{i.conferir ? ` · ${i.conferir} conferir` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {q.data?.admin && (
          <Cartao titulo={q.data.iaConfigurada ? "IA configurada" : "Configurar a IA"}>
            <p className="text-sm text-metal">
              {q.data.iaConfigurada
                ? "A leitura de plaqueta e da fala está ligada. Para trocar a chave, cole a nova abaixo."
                : "Cole aqui a chave da API da Anthropic (começa com sk-ant-). Ela fica guardada só no servidor e não aparece de novo."}
            </p>
            <div className="mt-2 flex gap-2">
              <Input type="password" autoComplete="off" className="rounded-2xl" placeholder="sk-ant-…" value={chave} onChange={(e) => setChave(e.target.value)} />
              <Button className="rounded-2xl" disabled={!chave.trim() || gravarChave.isPending} onClick={() => gravarChave.mutate()}>
                <KeyRound className="h-4 w-4" /> Salvar
              </Button>
            </div>
          </Cartao>
        )}
      </div>
    </div>
  );
}
