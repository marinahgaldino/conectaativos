import * as React from "react";

import { Link, useRouterState } from "@tanstack/react-router";

import { EquipmentCard } from "@/components/site/EquipmentCard";
import { Reveal } from "@/components/site/Reveal";
import { Button } from "@/components/ui/button";
import { equipments as initialEquipments, type Equipment } from "@/data/equipment";
import { matchesSearch, useSearchTerm } from "@/lib/search-term";

export function FeaturedEquipment() {
  const [todos, setEquipments] = React.useState<Equipment[]>(initialEquipments);
  const [carregando, setCarregando] = React.useState(true);
  const termo = useSearchTerm();
  const buscando = termo.trim().length > 0;
  const destaques = React.useMemo(
    () => todos.filter((item) => item.destaque && matchesSearch(item, termo)).slice(0, 4),
    [todos, termo],
  );

  // Com algo digitado, procura no catálogo inteiro (não só nos 4 destaques).
  const [resultado, setResultado] = React.useState<{
    termo: string;
    itens: Equipment[];
    total: number;
  } | null>(null);
  React.useEffect(() => {
    const q = termo.trim();
    if (!q) {
      setResultado(null);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q, pagina: "1" });
        const r = await fetch(`/api/public/catalogo?${params}`, { signal: ctrl.signal });
        if (!r.ok) throw new Error(String(r.status));
        const lote = (await r.json()) as { itens: Equipment[]; total: number };
        setResultado({ termo: q, itens: lote.itens.slice(0, 8), total: lote.total });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setResultado({ termo: q, itens: [], total: 0 });
      }
    }, 300);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [termo]);
  const procurando = buscando && resultado?.termo !== termo.trim();
  const equipments = buscando ? (resultado?.itens ?? []) : destaques;
  const location = useRouterState({ select: (s) => s.location });

  // Chegou de outra página (ou recarregou) com #equipamentos na URL: rola até a vitrine
  // depois que a lista termina de carregar, para cair no lugar certo.
  React.useEffect(() => {
    if (location.hash !== "equipamentos") return;
    if (carregando) return;
    document.getElementById("equipamentos")?.scrollIntoView({ block: "start" });
  }, [location.pathname, location.hash, carregando]);

  // A busca começa imediatamente: antes esperávamos um "momento livre" do
  // navegador (~0,9 s) antes de pedir o catálogo.
  React.useEffect(() => {
    let active = true;
    const CHAVE = "conecta-catalogo-v3";

    // Visita repetida: mostra na hora a última lista guardada no navegador.
    try {
      const salvo = localStorage.getItem(CHAVE);
      if (salvo) {
        const lista = JSON.parse(salvo) as Equipment[];
        if (Array.isArray(lista) && lista.length > 0) {
          setEquipments(lista);
          setCarregando(false);
        }
      }
    } catch {
      /* ignora cache corrompido */
    }

    const refresh = async () => {
      try {
        const response = await fetch("/api/public/equipments");
        if (!response.ok) throw new Error(`Catálogo indisponível (${response.status})`);
        const published = (await response.json()) as Equipment[];
        if (active) setEquipments(published);
        try {
          localStorage.setItem(CHAVE, JSON.stringify(published));
        } catch {
          /* armazenamento cheio/bloqueado */
        }
      } catch (error) {
        // O catálogo inicial continua utilizável mesmo se a atualização falhar.
        console.error("Não foi possível atualizar os equipamentos publicados", error);
      } finally {
        if (active) setCarregando(false);
      }
    };

    void refresh();

    return () => {
      active = false;
    };
  }, []);

  return (
    <section id="equipamentos" className="section-gap pt-0 lg:pt-0">
      <div className="site-container min-w-0">
        <Reveal className="flex min-w-0 items-end justify-between gap-4 app:justify-center app:text-center">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-graphite app:text-[22px] lg:text-[34px]">
              {buscando ? `Resultados para “${termo.trim()}”` : "Equipamentos em destaque"}
            </h2>
            <p className="mt-1 text-sm text-metal lg:text-base">
              {buscando
                ? procurando
                  ? "Procurando..."
                  : `${resultado?.total ?? 0} equipamento(s) encontrado(s).`
                : "Seleção dos principais equipamentos disponíveis."}
            </p>
          </div>
          <Button
            asChild
            variant="outline"
            className={`shrink-0 rounded-full border-primary/40 bg-primary-soft px-5 font-semibold text-primary hover:bg-primary hover:text-primary-foreground ${buscando ? "" : "app:hidden"}`}
          >
            {buscando ? (
              <Link to="/marketplace" search={{ q: termo.trim() }}>
                {(resultado?.total ?? 0) > equipments.length
                  ? `Ver todos (${resultado?.total})`
                  : "Ver marketplace"}
              </Link>
            ) : (
              <Link to="/marketplace">Ver marketplace</Link>
            )}
          </Button>
        </Reveal>

        {(carregando || procurando) && equipments.length === 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-3 md:mt-6 md:grid-cols-[repeat(2,minmax(0,1fr))] md:pb-0 lg:mt-8 lg:grid-cols-[repeat(4,minmax(0,1fr))] lg:gap-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                aria-hidden="true"
                className="min-w-0 overflow-hidden rounded-3xl border border-border bg-surface"
              >
                <div className="aspect-[4/3] w-full animate-pulse bg-border/60" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-border/60" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-border/50" />
                  <div className="h-3 w-2/5 animate-pulse rounded bg-border/40" />
                </div>
              </div>
            ))}
          </div>
        ) : equipments.length === 0 ? (
          <Reveal className="mt-4 rounded-3xl border border-dashed border-border bg-surface p-8 text-center lg:mt-8">
            {buscando ? (
              <>
                <p className="text-sm font-medium text-graphite">Nenhum equipamento encontrado.</p>
                <p className="mt-1 text-sm text-metal">
                  Tente outra palavra ou fale com a gente: podemos localizar o equipamento para
                  você.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-graphite">
                  Nenhum equipamento publicado ainda.
                </p>
                <p className="mt-1 text-sm text-metal">
                  Os anúncios aparecerão aqui assim que forem cadastrados no painel.
                </p>
              </>
            )}
          </Reveal>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 md:mt-6 md:grid-cols-[repeat(2,minmax(0,1fr))] md:pb-0 lg:mt-8 lg:grid-cols-[repeat(4,minmax(0,1fr))] lg:gap-4">
            {equipments.map((equipment, index) => (
              <Reveal key={equipment.id} delay={index * 50} className="h-full min-w-0">
                <EquipmentCard equipment={equipment} />
              </Reveal>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
