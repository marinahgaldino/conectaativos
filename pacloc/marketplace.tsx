import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { Check, ChevronDown, ChevronUp, MapPin, Search, X } from "lucide-react";

import { EquipmentCard } from "@/components/site/EquipmentCard";
import { Footer } from "@/components/site/Footer";
import { Navbar } from "@/components/site/Navbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type Equipment } from "@/data/equipment";
import { deduplicateById } from "@/lib/deduplicate-equipment";
import { normalizeSectors, THEMES } from "@/lib/themes";
import { ESTADOS, rotuloLocal, type LocaisCatalogo } from "@/lib/regioes";
import { cn } from "@/lib/utils";

const SITE_URL = "https://conectaativos.ind.br";
const title = "Marketplace — Todos os equipamentos | Conecta Ativos";
const description =
  "Catálogo completo de equipamentos industriais usados e verificados: filtre por categoria ou setor e encontre o ativo ideal para a sua operação.";

const searchSchema = z.object({
  q: fallback(z.string(), "").default(""),
  categoria: fallback(z.string(), "").default(""),
  local: fallback(z.string(), "").default(""),
  setores: z.preprocess(normalizeSectors, z.string().array()).default([])
    .transform((values) => values.length === 1 ? values[0] ?? "" : values),
});

interface LoteCatalogo {
  itens: Equipment[];
  total: number;
  temMais: boolean;
}

async function buscarLote(pagina: number, q: string, categoria: string, setores: string[], local: string): Promise<LoteCatalogo> {
  const params = new URLSearchParams({ pagina: String(pagina) });
  if (q) params.set("q", q);
  if (categoria) params.set("categoria", categoria);
  if (local) params.set("local", local);
  for (const s of setores) params.append("setor", s);
  const response = await fetch(`/api/public/catalogo?${params}`);
  if (!response.ok) throw new Error(`Catálogo indisponível (${response.status})`);
  return (await response.json()) as LoteCatalogo;
}

export const Route = createFileRoute("/marketplace")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/marketplace` },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/marketplace` }],
  }),
  component: MarketplacePage,
  errorComponent: () => (
    <div className="grid min-h-screen place-items-center px-5 text-center text-sm text-metal">
      Não foi possível carregar o catálogo agora. Atualize a página.
    </div>
  ),
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-5 text-center text-sm text-metal">
      Página não encontrada.
    </div>
  ),
});

function MarketplacePage() {
  const { q, categoria, local, setores: setorSearch } = Route.useSearch();
  const setores = normalizeSectors(setorSearch);
  const navigate = useNavigate({ from: "/marketplace" });
  const [expandido, setExpandido] = useState(false);
  const [listaCategorias, setListaCategorias] = useState(false);
  const [listaLocais, setListaLocais] = useState(false);

  const tags = useQuery({
    queryKey: ["catalogo-tags"],
    queryFn: async () => {
      const response = await fetch("/api/public/catalogo-setores");
      if (!response.ok) throw new Error("Tags indisponíveis");
      return (await response.json()) as {
        setores: { nome: string; total: number }[];
        categorias: { nome: string; total: number }[];
        locais?: LocaisCatalogo;
        total: number;
      };
    },
    staleTime: 5 * 60 * 1000,
  });

  const catalogo = useInfiniteQuery({
    queryKey: ["catalogo", q, categoria, local, [...setores].sort().join("|")],
    queryFn: ({ pageParam }) => buscarLote(pageParam, q, categoria, setores, local),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.temMais ? pages.length + 1 : undefined),
    staleTime: 60 * 1000,
  });

  const itens = deduplicateById(catalogo.data?.pages.flatMap((p) => p.itens) ?? []);
  const total = catalogo.data?.pages[0]?.total ?? 0;

  const temFiltro = Boolean(categoria) || setores.length > 0;
  const regioes = tags.data?.locais?.regioes ?? [];
  // Atalhos ao lado de "Todo o Brasil": as regiões e os 2 estados com mais anúncios.
  const atalhosLocal = [
    ...regioes.map((r) => r.nome as string),
    ...regioes
      .flatMap((r) => r.estados)
      .sort((a, b) => b.total - a.total)
      .slice(0, 2)
      .map((e) => e.uf),
  ];
  const escolherLocal = (valor: string) => {
    setListaLocais(false);
    navigate({ search: (prev) => ({ ...prev, local: prev.local === valor ? "" : valor }) });
  };
  const limparTags = () => navigate({ search: (prev) => ({ ...prev, categoria: "", setores: [] }) });
  const alternarCategoria = (slug: string) =>
    navigate({ search: (prev) => ({ ...prev, categoria: prev.categoria === slug ? "" : slug }) });
  const alternarSetor = (nome: string) =>
    navigate({
      search: (prev) => {
        const atual = normalizeSectors(prev.setores);
        return { ...prev, setores: atual.includes(nome) ? atual.filter((s) => s !== nome) : [...atual, nome] };
      },
    });

  const rotuloCategoria =
    setores.length === 0 && !categoria
      ? `Todos os equipamentos${tags.data ? ` (${tags.data.total})` : ""}`
      : setores.length === 1
        ? `${setores[0]} (${tags.data?.setores.find((t) => t.nome === setores[0])?.total ?? 0})`
        : setores.length > 1
          ? `${setores.length} categorias`
          : "Filtro ativo";

  const chipBase =
    "inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-all duration-200 active:scale-[0.97]";
  const chipAtivo = "border-primary bg-primary text-primary-foreground shadow-soft";
  const chipInativo = "border-border bg-surface text-graphite hover:border-primary/40 hover:bg-primary-soft";

  return (
    <div className="min-w-0 overflow-x-hidden bg-background">
      <Navbar />
      <main className="site-container min-w-0 px-5 pb-16 pt-24 md:px-8 md:pt-[138px] lg:pt-[154px]">
        <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-graphite lg:text-[34px]">
          Marketplace
        </h1>
        <p className="mt-1 text-sm text-metal lg:text-base">
          Todos os equipamentos publicados, organizados por categoria e setor.
        </p>

        {/* Busca */}
        <form
          className="mt-5 min-w-0"
          onSubmit={(event) => {
            event.preventDefault();
            const valor = new FormData(event.currentTarget).get("q");
            navigate({ search: (prev) => ({ ...prev, q: String(valor ?? "").trim() }) });
          }}
        >
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 shrink-0 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="q"
              defaultValue={q}
              key={q}
              placeholder="Buscar equipamento, marca ou cidade"
              aria-label="Buscar equipamento, marca ou cidade"
              className="h-12 rounded-2xl border-border bg-surface pl-11 text-sm shadow-soft lg:text-base"
            />
          </div>
        </form>

        {/* Localização: estado ou região */}
        {regioes.length > 0 && (
          <div className="relative mt-3 min-w-0">
            <div className="-mx-5 flex items-center gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
              <span className="shrink-0 text-xs text-metal md:text-sm">Localização:</span>
              <button
                type="button"
                onClick={() => setListaLocais((v) => !v)}
                aria-expanded={listaLocais}
                className={cn(chipBase, "h-9 gap-1 px-3.5", local ? chipInativo : chipAtivo)}
              >
                <MapPin className="h-3.5 w-3.5" />
                {local ? "Mudar local" : "Todo o Brasil"}
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              {[...new Set([...(local && !atalhosLocal.includes(local) ? [local] : []), ...atalhosLocal])].map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={local === v}
                  onClick={() => escolherLocal(v)}
                  className={cn(chipBase, "h-9 px-3.5", local === v ? chipAtivo : chipInativo)}
                >
                  {rotuloLocal(v)}
                </button>
              ))}
            </div>
            {listaLocais && (
              <>
                <div className="fixed inset-0 z-[57]" onClick={() => setListaLocais(false)} aria-hidden />
                <div
                  role="dialog"
                  aria-label="Escolher localização"
                  className="absolute left-0 top-12 z-[58] max-h-[60dvh] w-[min(300px,calc(100vw-2.5rem))] overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-2xl md:left-24"
                >
                  {[
                    { valor: "", rotulo: "Todo o Brasil", total: tags.data?.total, forte: true },
                    ...regioes.flatMap((r) => [
                      { valor: r.nome as string, rotulo: `Região ${r.nome}`, total: r.total, forte: true },
                      ...r.estados.map((e) => ({ valor: e.uf, rotulo: `${ESTADOS[e.uf]?.nome ?? e.uf} (${e.uf})`, total: e.total, forte: false })),
                    ]),
                  ].map(({ valor, rotulo, total: n, forte }) => {
                    const marcado = local === valor;
                    return (
                      <button
                        key={valor || "brasil"}
                        type="button"
                        onClick={() => {
                          setListaLocais(false);
                          navigate({ search: (prev) => ({ ...prev, local: valor }) });
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-xl py-2 pr-3 text-left text-sm hover:bg-primary-soft",
                          forte ? "pl-3 font-semibold text-graphite" : "pl-7 text-graphite/85",
                          forte && valor && "mt-1 border-t border-border pt-2.5",
                          marcado && "text-primary",
                        )}
                      >
                        <span className="flex-1">{rotulo}</span>
                        {marcado && <Check className="h-4 w-4 shrink-0 text-primary" />}
                        {n !== undefined && <span className="text-xs font-normal text-metal">{n}</span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* Celular: um botão "Categoria" que abre a lista de baixo para cima */}
        <button
          type="button"
          onClick={() => setListaCategorias(true)}
          className="mt-5 flex h-11 w-full min-w-0 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-left text-sm shadow-soft md:hidden"
        >
          <span className="shrink-0 text-metal">Categoria:</span>
          <span className="min-w-0 flex-1 truncate font-semibold text-graphite">{rotuloCategoria}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-metal" />
        </button>
        {listaCategorias && (
          <>
            <div className="fixed inset-0 z-[57] bg-black/40 md:hidden" onClick={() => setListaCategorias(false)} aria-hidden />
            <div
              role="dialog"
              aria-label="Escolher categoria"
              className="fixed inset-x-0 bottom-0 z-[61] max-h-[80dvh] overflow-y-auto rounded-t-3xl bg-surface px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2 shadow-2xl md:hidden"
            >
              <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-border" />
              <p className="mb-1 mt-3 text-xs font-bold uppercase tracking-wider text-primary">Categorias</p>
              <ul className="divide-y divide-border">
                {[
                  { nome: "", rotulo: "Todos os equipamentos", total: tags.data?.total },
                  ...THEMES.map((s) => ({ nome: s, rotulo: s, total: tags.data?.setores.find((t) => t.nome === s)?.total ?? 0 })),
                ].map(({ nome, rotulo, total: n }) => {
                  const marcado = nome ? setores.length === 1 && setores[0] === nome : !temFiltro;
                  return (
                    <li key={nome || "todos"}>
                      <button
                        type="button"
                        onClick={() => {
                          setListaCategorias(false);
                          navigate({ search: (prev) => ({ ...prev, categoria: "", setores: nome ? [nome] : [] }) });
                        }}
                        className="flex w-full items-center gap-2.5 py-3 text-left text-[15px] text-graphite"
                      >
                        <span className={cn("flex-1", marcado && "font-semibold text-primary")}>
                          {rotulo}
                          {n !== undefined ? <span className="text-[13px] font-normal text-metal"> ({n})</span> : null}
                        </span>
                        {marcado && <Check className="h-4 w-4 shrink-0 text-primary" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        )}

        {/* Computador: etiquetas em destaque; "Ver todas" abre a lista completa */}
        <div className="mt-5 hidden min-w-0 items-start gap-2 md:flex">
          <div
            className={cn(
              "flex min-w-0 flex-1 gap-2",
              expandido ? "flex-wrap" : "flex-nowrap overflow-hidden",
            )}
          >
            <button
              type="button"
              onClick={limparTags}
              aria-pressed={!temFiltro}
              className={cn(chipBase, !temFiltro ? chipAtivo : chipInativo)}
            >
              Todos os equipamentos{tags.data ? ` (${tags.data.total})` : ""}
            </button>
            {THEMES.map((s) => ({ nome: s, total: tags.data?.setores.find((t) => t.nome === s)?.total ?? 0 })).map(({ nome: s, total: n }) => (
              <button
                key={s}
                type="button"
                aria-pressed={setores.includes(s)}
                onClick={() => alternarSetor(s)}
                className={cn(chipBase, setores.includes(s) ? chipAtivo : chipInativo)}
              >
                {s} ({n})
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setExpandido((v) => !v)}
            aria-expanded={expandido}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-3 text-xs font-medium text-metal transition-colors hover:border-primary/40 hover:text-primary"
          >
            {expandido ? (
              <>
                Recolher <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Ver todas <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        {(q || temFiltro || local) && (
          <div className="mt-3 flex min-w-0 items-center gap-2 text-sm text-metal">
            <span className="truncate">
              {total} {total === 1 ? "equipamento encontrado" : "equipamentos encontrados"}
              {q ? ` para “${q}”` : ""}
              {local ? ` em ${rotuloLocal(local) === local.toUpperCase() ? ESTADOS[local.toUpperCase()]?.nome ?? local : `Região ${local}`}` : ""}
            </span>
            <button
              type="button"
              onClick={() => navigate({ search: { q: "", categoria: "", local: "", setores: [] } })}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium text-primary hover:bg-primary-soft"
            >
              <X className="h-3.5 w-3.5" />
              Limpar filtros
            </button>
          </div>
        )}

        {/* Grade de anúncios */}
        {catalogo.isPending ? (
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} aria-hidden="true" className="min-w-0 overflow-hidden rounded-3xl border border-border bg-surface">
                <div className="aspect-[4/3] w-full animate-pulse bg-border/60" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-border/60" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-border/50" />
                </div>
              </div>
            ))}
          </div>
        ) : catalogo.isError ? (
          <div className="mt-6 rounded-3xl border border-dashed border-border bg-surface p-8 text-center">
            <p className="text-sm font-medium text-graphite">Não foi possível carregar os anúncios.</p>
            <Button variant="outline" className="mt-4 rounded-full" onClick={() => catalogo.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : itens.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-border bg-surface p-8 text-center">
            <p className="text-sm font-medium text-graphite">Nenhum equipamento encontrado.</p>
            <p className="mt-1 text-sm text-metal">Tente outro termo ou limpe os filtros.</p>
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
              {itens.map((equipment) => (
                <EquipmentCard key={equipment.id} equipment={equipment} />
              ))}
            </div>

            <div className="mt-8 flex flex-col items-center gap-2">
              <p className="text-xs text-metal">
                Mostrando {itens.length} de {total} equipamentos
              </p>
              {catalogo.hasNextPage && (
                <Button
                  variant="outline"
                  onClick={() => catalogo.fetchNextPage()}
                  disabled={catalogo.isFetchingNextPage}
                  className="h-11 rounded-full border-border px-6 text-sm font-semibold text-graphite hover:bg-primary-soft hover:text-primary-deep active:scale-[0.98]"
                >
                  {catalogo.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
                </Button>
              )}
            </div>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
