import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight, Heart, House, LayoutGrid, Menu, MessageCircle } from "lucide-react";

import { EquipmentCard } from "@/components/site/EquipmentCard";
import { CONTATO, type Equipment } from "@/data/equipment";
import { useAppNativo } from "@/lib/app-nativo";
import { useFavorites } from "@/lib/favorites";
import { useThemeCounts } from "@/lib/theme-queries";
import { THEME_INFO, visibleThemes, type Tema } from "@/lib/themes";
import { cn } from "@/lib/utils";

const SellRequestDialog = React.lazy(() =>
  import("@/components/site/SellRequestDialog").then((m) => ({ default: m.SellRequestDialog })),
);

type Aba = "favoritos" | "contato" | "mais" | null;

const PROCURO_URL = `${CONTATO.whatsappUrl}?text=${encodeURIComponent("Olá! Procuro um equipamento: ")}`;

/** Menu de baixo do app (só aparece dentro do app do iPhone/Android). */
export function AppNav() {
  const noApp = useAppNativo();
  const caminho = useRouterState({ select: (s) => s.location.pathname });
  const [aba, setAba] = React.useState<Aba>(null);
  const [vender, setVender] = React.useState(false);

  // Trocou de página: fecha o que estiver aberto.
  React.useEffect(() => setAba(null), [caminho]);

  // Áreas da equipe (painel, inventário, login) têm o próprio menu.
  const areaEquipe = /^\/(admin|app|auth|p|proposta|meus-anuncios|reset-password)(\/|$)/.test(caminho);
  if (!noApp || areaEquipe) return null;

  const naInicio = caminho === "/";
  const ativo: Exclude<Aba, null> | "inicio" | "equipamentos" | null =
    aba ?? (naInicio ? "inicio" : "equipamentos");

  const item = (
    chave: string,
    rotulo: string,
    Icone: typeof House,
    conteudo: { to: "/" | "/marketplace" } | { onClick: () => void },
  ) => {
    const classe = cn(
      "flex min-w-[60px] flex-col items-center gap-0.5 text-[11px]",
      ativo === chave ? "font-bold text-primary" : "font-medium text-metal",
    );
    const dentro = (
      <>
        <Icone className="h-[22px] w-[22px]" />
        {rotulo}
      </>
    );
    return "to" in conteudo ? (
      <Link key={chave} to={conteudo.to} className={classe} onClick={() => setAba(null)}>
        {dentro}
      </Link>
    ) : (
      <button key={chave} type="button" className={classe} onClick={conteudo.onClick}>
        {dentro}
      </button>
    );
  };

  const alternar = (a: Exclude<Aba, null>) => () => setAba((atual) => (atual === a ? null : a));

  return (
    <>
      {/* Espaço no fim da página para o menu de baixo não cobrir o conteúdo. */}
      <div aria-hidden className="h-[calc(64px+env(safe-area-inset-bottom))]" />
      {aba === "favoritos" && <TelaFavoritos />}
      {(aba === "contato" || aba === "mais") && (
        <>
          <div className="fixed inset-0 z-[57] bg-black/40" onClick={() => setAba(null)} aria-hidden />
          <div
            role="dialog"
            aria-label={aba === "contato" ? "Contato" : "Mais opções"}
            className="fixed inset-x-0 bottom-0 z-[58] max-h-[80dvh] overflow-y-auto rounded-t-3xl bg-surface px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-2 shadow-2xl"
          >
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-border" />
            {aba === "contato" ? (
              <Grupo titulo="Fale com a Conecta">
                <Linha href={CONTATO.whatsappUrl} externo rotulo="WhatsApp" detalhe={CONTATO.whatsappLabel} />
                <Linha href={CONTATO.instagramUrl} externo rotulo="Instagram" detalhe={CONTATO.instagramLabel} />
              </Grupo>
            ) : (
              <MenuMais
                onVender={() => {
                  setAba(null);
                  setVender(true);
                }}
              />
            )}
          </div>
        </>
      )}
      <nav
        aria-label="Menu do app"
        className="fixed inset-x-0 bottom-0 z-[60] flex justify-around border-t border-border bg-surface/95 px-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl"
      >
        {item("inicio", "Início", House, { to: "/" })}
        {item("equipamentos", "Equipamentos", LayoutGrid, { to: "/marketplace" })}
        {item("favoritos", "Favoritos", Heart, { onClick: alternar("favoritos") })}
        {item("contato", "Contato", MessageCircle, { onClick: alternar("contato") })}
        {item("mais", "Mais", Menu, { onClick: alternar("mais") })}
      </nav>
      {vender && (
        <React.Suspense fallback={null}>
          <SellRequestDialog open={vender} onOpenChange={setVender} />
        </React.Suspense>
      )}
    </>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <p className="mb-1 text-xs font-bold uppercase tracking-wider text-primary">{titulo}</p>
      <ul className="divide-y divide-border">{children}</ul>
    </div>
  );
}

function Linha({
  rotulo,
  detalhe,
  href,
  externo,
  to,
  search,
  onClick,
}: {
  rotulo: React.ReactNode;
  detalhe?: string;
  href?: string;
  externo?: boolean;
  to?: string;
  search?: Record<string, unknown>;
  onClick?: () => void;
}) {
  const conteudo = (
    <>
      <span className="flex-1">
        {rotulo}
        {detalhe && <span className="block text-xs text-metal">{detalhe}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-metal" />
    </>
  );
  const classe = "flex w-full items-center gap-2.5 py-3 text-left text-[15px] text-graphite";
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className={classe}>
          {conteudo}
        </button>
      ) : to ? (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <Link to={to as any} search={search as any} className={classe}>
          {conteudo}
        </Link>
      ) : (
        <a href={href} className={classe} {...(externo ? { target: "_blank", rel: "noreferrer" } : {})}>
          {conteudo}
        </a>
      )}
    </li>
  );
}

function MenuMais({ onVender }: { onVender: () => void }) {
  const counts = useThemeCounts();
  const temas = visibleThemes(counts.data?.setores ?? []);
  return (
    <>
      <Grupo titulo="Vender e comprar">
        <Linha rotulo="Quero vender meu equipamento" onClick={onVender} />
        <Linha rotulo="Procuro um equipamento" href={PROCURO_URL} externo />
      </Grupo>
      <Grupo titulo="Categorias">
        <Linha
          to="/marketplace"
          search={{ setores: [] }}
          rotulo={
            <>
              <b>Todos os equipamentos</b>
              {counts.data ? <span className="text-[13px] text-metal"> ({counts.data.total})</span> : null}
            </>
          }
        />
        {temas.map(({ nome }) => (
          <Linha key={nome} href={`/${THEME_INFO[nome as Tema].slug}`} rotulo={nome} />
        ))}
      </Grupo>
      <Grupo titulo="Área da equipe">
        <Linha href="/app?entrar=1" rotulo="Fazer login" />
      </Grupo>
      <Grupo titulo="Sobre">
        <Linha href={CONTATO.instagramUrl} externo rotulo="Instagram" />
        <Linha href="/termos" rotulo="Termos de Uso" />
      </Grupo>
    </>
  );
}

function TelaFavoritos() {
  const { favorites } = useFavorites();
  const [todos, setTodos] = React.useState<Equipment[]>(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem("conecta-catalogo-v3") ?? "[]");
      return Array.isArray(salvo) ? (salvo as Equipment[]) : [];
    } catch {
      return [];
    }
  });
  const [carregando, setCarregando] = React.useState(todos.length === 0);

  React.useEffect(() => {
    let ativo = true;
    fetch("/api/public/equipments")
      .then((r) => (r.ok ? (r.json() as Promise<Equipment[]>) : Promise.reject(new Error(String(r.status)))))
      .then((lista) => {
        if (ativo) setTodos(lista);
      })
      .catch(() => {})
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  const lista = todos.filter((e) => favorites.includes(e.id));

  return (
    <div className="fixed inset-x-0 bottom-0 top-[calc(4rem+env(safe-area-inset-top))] z-[45] overflow-y-auto bg-background">
      <div className="site-container pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5">
        <h1 className="text-[22px] font-semibold text-graphite">Favoritos</h1>
        <p className="mt-0.5 text-[13px] text-metal">Equipamentos que você salvou para ver depois.</p>
        {lista.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border bg-surface p-8 text-center text-sm text-metal">
            {carregando && favorites.length > 0
              ? "Carregando..."
              : "Você ainda não favoritou nenhum equipamento. Toque no coração de um anúncio para salvar."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3">
            {lista.map((e) => (
              <EquipmentCard key={e.id} equipment={e} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
