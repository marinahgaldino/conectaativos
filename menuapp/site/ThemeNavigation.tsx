import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronRight } from "lucide-react";
import { useThemeCounts } from "@/lib/theme-queries";
import { useSearchTerm } from "@/lib/search-term";
import { THEME_INFO, visibleThemes, type Tema } from "@/lib/themes";

export function DesktopThemeNavigation() {
  const counts = useThemeCounts();
  const themes = visibleThemes(counts.data?.setores ?? []);
  return (
    <nav aria-label="Temas" className="hidden h-[42px] border-b-2 border-primary bg-theme-bar md:block">
      <div className="site-container flex h-full min-w-0 items-center justify-center">
        {themes.map(({ nome, total }) => (
          <a key={nome} href={`/${THEME_INFO[nome as Tema].slug}`}
            className="flex h-6 min-w-0 items-center justify-center gap-1 border-r border-graphite-foreground/20 px-2 text-center text-[10px] font-medium leading-tight text-graphite-foreground transition-colors hover:text-primary lg:px-4 lg:text-[13px]">
            <span className="min-w-0">{nome}</span>
            <span className="shrink-0 text-graphite-foreground/55">({total})</span>
          </a>
        ))}
        <Link to="/marketplace" search={{ setores: [] }} className="flex shrink-0 items-center gap-1 px-2 text-[11px] font-semibold text-primary lg:px-4 lg:text-[13px]">
          Ver todos <ArrowRight className="h-3.5 w-3.5 shrink-0" />
        </Link>
      </div>
    </nav>
  );
}

export function MobileThemeNavigation() {
  const counts = useThemeCounts();
  const themes = visibleThemes(counts.data?.setores ?? []);
  // Com algo digitado na busca, os tipos saem e os resultados sobem.
  const buscando = useSearchTerm().trim().length > 0;
  if (!counts.data || buscando) return null;
  return (
    <section aria-label="Navegue por tipo" className="site-container min-w-0 pb-9 app:hidden md:hidden">
      <p className="mb-3 text-[11px] font-semibold text-metal">NAVEGUE POR TIPO</p>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        {themes.map(({ nome, total }) => (
          <a key={nome} href={`/${THEME_INFO[nome as Tema].slug}`}
            className="flex h-[112px] min-w-0 flex-col justify-center rounded-[14px] border border-l-[3px] border-border border-l-primary bg-surface px-3 py-3 shadow-soft transition-colors hover:bg-primary-soft">
            <span className="block min-h-10 w-full min-w-0 text-[11px] font-semibold leading-5 text-graphite">{nome}</span>
            <span className="mt-2 grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
              <span className="text-xs text-muted-foreground">{total} anúncios</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-primary" />
            </span>
          </a>
        ))}
      </div>
      <Link to="/marketplace" search={{ setores: [] }} className="mt-3 inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-primary">
        Ver todos os equipamentos ({counts.data.total}) <ArrowRight className="h-4 w-4 shrink-0" />
      </Link>
    </section>
  );
}