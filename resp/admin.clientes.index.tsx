import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatLocation } from "@/data/equipment";
import { listClientes } from "@/lib/clientes.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/clientes/")({
  head: () => ({
    meta: [
      { title: "Clientes — Painel Conecta Ativos" },
      { name: "description", content: "Clientes donos dos equipamentos, só para a administradora." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Clientes — Painel Conecta Ativos" },
      { property: "og:description", content: "Gestão de clientes do painel Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ClientesPage,
});

const normalizar = (v: string) =>
  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
        status === "Aprovado" && "bg-primary text-primary-foreground",
        status === "Proposta enviada" && "bg-primary-soft text-primary-deep",
        status === "Recusado" && "bg-destructive/10 text-destructive",
        status === "Prospecção" && "bg-muted text-metal",
      )}
    >
      {status}
    </span>
  );
}

function ClientesPage() {
  const buscar = useServerFn(listClientes);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-clientes"], queryFn: () => buscar() });
  const [termo, setTermo] = useState("");
  const [tipo, setTipo] = useState<"todos" | "Vendedor" | "Comprador">("todos");

  const lista = useMemo(() => {
    const t = normalizar(termo);
    return (data ?? [])
      .filter(
        (c) =>
          tipo === "todos" ||
          c.tipo === tipo ||
          c.tipo === "Vendedor e comprador",
      )
      .filter(
        (c) =>
          !t ||
          normalizar(
            [c.nome, c.cidade, c.estado, c.contato_nome, c.status, c.tipo, c.origem]
              .filter(Boolean)
              .join(" "),
          ).includes(t),
      );
  }, [data, termo, tipo]);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-graphite">Clientes</h1>
        <Button asChild className="rounded-2xl">
          <Link to="/admin/clientes/$id" params={{ id: "novo" }}>
            <Plus className="h-4 w-4" /> Novo cliente
          </Link>
        </Button>
      </div>
      <p className="mt-1 text-sm text-metal">Só você vê. Nada daqui aparece no site.</p>

      <div className="relative mt-5">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
        <Input
          className="h-11 rounded-2xl pl-10 pr-10"
          placeholder="Buscar por nome, cidade, contato, status ou origem"
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
        />
        {termo && (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => setTermo("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-metal hover:text-graphite"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {(
          [
            ["todos", "Todos"],
            ["Vendedor", "Vendedores"],
            ["Comprador", "Compradores"],
          ] as const
        ).map(([v, l]) => (
          <button
            key={v}
            type="button"
            onClick={() => setTipo(v)}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
              tipo === v
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-metal hover:bg-primary-soft hover:text-primary-deep",
            )}
          >
            {l}
          </button>
        ))}
      </div>

      {isLoading && <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />}
      {error && <p className="mt-6 text-sm text-destructive">{(error as Error).message}</p>}
      {data && lista.length === 0 && (
        <p className="mt-10 text-center text-sm text-metal">
          {data.length === 0 ? "Nenhum cliente cadastrado ainda." : "Nenhum cliente encontrado."}
        </p>
      )}

      <ul className="mt-5 grid grid-cols-1 gap-3">
        {lista.map((c) => (
          <li key={c.id} className="min-w-0">
            <Link
              to="/admin/clientes/$id"
              params={{ id: c.id }}
              className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-primary sm:flex-row sm:items-center sm:gap-4"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-graphite">{c.nome}</p>
                <p className="truncate text-sm text-metal">
                  {[
                    c.tipo,
                    c.origem ? `via ${c.origem}` : null,
                    c.cidade || c.estado ? formatLocation(c.cidade, c.estado ?? "") : null,
                    c.contato_nome,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Sem localização ou contato"}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <StatusBadge status={c.status} />
                <span className="text-sm text-metal">
                  {c.numEquipamentos} {c.numEquipamentos === 1 ? "equipamento" : "equipamentos"}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
