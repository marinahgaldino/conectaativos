import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BadgeDollarSign,
  BookUser,
  Folders,
  GripVertical,
  ClipboardCheck,
  HandCoins,
  Handshake,
  Home,
  ImageIcon,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  Package,
  Settings,
  Store,
  Target,
  Users,
} from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getMyAccess } from "@/lib/equipments.functions";
import { listVendedoras } from "@/lib/vendedoras.functions";
import { VENDEDORAS_PADRAO, type VendedoraSlug } from "@/lib/vendedoras";

import { Logo } from "@/components/site/Logo";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { WhatsAppLateral, abrirListaWhats, nomeNoWhats } from "@/whatsapp/WhatsAppLateral";

const navAdmin = [
  { to: "/admin", label: "Anúncios", icon: Package, grupo: "Vendas" },
  { to: "/admin/tarefas", label: "Tarefas", icon: ListTodo, grupo: "Vendas" },
  { to: "/admin/negociacoes", label: "Negociações", icon: Handshake, grupo: "Vendas" },
  { to: "/admin/colecoes", label: "Projetos", icon: Folders, grupo: "Vendas" },
  { to: "/admin/base", label: "Clientes", icon: Users, grupo: "Vendas" },
  { to: "/admin/vendas", label: "Vendas", icon: BadgeDollarSign, grupo: "Vendas" },
  { to: "/admin/solicitacoes", label: "Quero vender", icon: HandCoins, grupo: "Vendas" },
  { to: "/admin/inventarios", label: "Inventários", icon: ClipboardCheck, grupo: "Operação" },
  { to: "/admin/estudio", label: "Estúdio de Posts", icon: ImageIcon, grupo: "Divulgação" },
  { to: "/admin/ordem", label: "Ordem da vitrine", icon: GripVertical, grupo: "Divulgação" },
  { to: "/admin/configuracoes", label: "Configurações", icon: Settings, grupo: "Ajustes" },
] as const;

/** Título de grupo do menu lateral (só no computador; no celular o menu é a barra de atalhos). */
/** Cadastros novos em "Quero vender" (ainda não atendidos): número no menu, atualiza a cada minuto. */
function useNovasSolicitacoes(ativo: boolean): number {
  const { data } = useQuery({
    queryKey: ["admin", "solicitacoes", "novas"],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { count, error } = await (supabase as any).from("solicitacoes_venda").select("id", { count: "exact", head: true }).eq("status", "novo");
      return error ? 0 : (count ?? 0);
    },
    enabled: ativo,
    refetchInterval: 60_000,
  });
  return data ?? 0;
}

function Numerinho({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="ml-auto min-w-[20px] shrink-0 rounded-full bg-destructive px-1.5 text-center text-[11px] font-bold leading-5 text-white" aria-label={`${n} novo(s)`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

function TituloGrupo({ titulo }: { titulo: string }) {
  return (
    <li className="hidden px-3.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-metal/70 md:block md:w-full">
      {titulo}
    </li>
  );
}

const navCliente = [
  { to: "/admin/equipamentos", label: "Enviar equipamento", icon: Package },
  { to: "/meus-anuncios", label: "Meus anúncios", icon: ClipboardCheck },
] as const;

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Painel administrativo — Conecta Ativos" },
      {
        name: "description",
        content: "Gestão de equipamentos, empresas e leads do marketplace Conecta Ativos.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Painel administrativo — Conecta Ativos" },
      { property: "og:description", content: "Gestão do marketplace Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      // Adicionar à tela inicial do celular: abre o painel em tela cheia, como aplicativo.
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Conecta" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black" },
    ],
    links: [{ rel: "manifest", href: "/manifest.webmanifest" }],
  }),
  component: AdminLayout,
});

/** Menu da vendedora (computador): o CRM dela, agrupado. */
function MenuVendedora({ pathname, carteira, slug }: { pathname: string; carteira?: string; slug: VendedoraSlug }) {
  const classe = (ativo: boolean) =>
    cn(
      "flex w-full min-w-0 items-center gap-2 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors duration-200",
      ativo ? "bg-primary text-primary-foreground" : "text-metal hover:bg-primary-soft hover:text-primary-deep",
    );
  const painel = pathname === `/admin/vendedora/${slug}`;
  const naBase = pathname.startsWith("/admin/base");
  const ancora = (id: string, rotulo: string, Icone: typeof Package) => (
    <li className="shrink-0 md:w-full">
      <Link to="/admin/vendedora/$slug" params={{ slug }} hash={id} className={classe(false)}>
        <Icone className="h-4 w-4 shrink-0" />
        <span className="truncate">{rotulo}</span>
      </Link>
    </li>
  );
  return (
    <>
      <li className="shrink-0 md:w-full">
        <Link to="/admin/vendedora/$slug" params={{ slug }} className={classe(painel)}>
          <Home className="h-4 w-4 shrink-0" />
          <span className="truncate">Início</span>
        </Link>
      </li>
      <TituloGrupo titulo="Meu trabalho" />
      <li className="shrink-0 md:w-full">
        <Link to="/admin/tarefas" className={classe(pathname.startsWith("/admin/tarefas"))}>
          <ListTodo className="h-4 w-4 shrink-0" />
          <span className="truncate">Tarefas</span>
        </Link>
      </li>
      <li className="shrink-0 md:w-full">
        <Link to="/admin/negociacoes" className={classe(pathname.startsWith("/admin/negociacoes"))}>
          <Handshake className="h-4 w-4 shrink-0" />
          <span className="truncate">Negociações</span>
        </Link>
      </li>
      <li className="shrink-0 md:w-full">
        <Link to="/admin/prospeccao" className={classe(pathname.startsWith("/admin/prospeccao"))}>
          <Target className="h-4 w-4 shrink-0" />
          <span className="truncate">Prospecção</span>
        </Link>
      </li>
      <TituloGrupo titulo="Carteira" />
      <li className="shrink-0 md:w-full">
        <Link to="/admin/base" search={{ carteira: slug } as never} className={classe(naBase && carteira === slug)}>
          <Users className="h-4 w-4 shrink-0" />
          <span className="truncate">Meus clientes</span>
        </Link>
      </li>
      {ancora("meus-anuncios", "Meus anúncios", Package)}
      <li className="shrink-0 md:w-full">
        <a href="/marketplace" target="_blank" rel="noreferrer" className={classe(false)}>
          <Store className="h-4 w-4 shrink-0" />
          <span className="truncate">Anúncios do site</span>
        </a>
      </li>
      <li className="shrink-0 md:w-full">
        <Link to="/admin/base" className={classe(naBase && carteira !== slug)}>
          <BookUser className="h-4 w-4 shrink-0" />
          <span className="truncate">Contatos (Base)</span>
        </Link>
      </li>
      <TituloGrupo titulo="Resultados" />
      {ancora("minhas-vendas", "Minhas vendas", BadgeDollarSign)}
      <TituloGrupo titulo="Comunicação" />
      <li className="shrink-0 md:w-full">
        <button type="button" onClick={() => abrirListaWhats()} className={classe(false)}>
          <MessageCircle className="h-4 w-4 shrink-0" />
          <span className="truncate">WhatsApp</span>
        </button>
      </li>
      {ancora("meu-email", "Meu e-mail", Mail)}
      <TituloGrupo titulo="Outros" />
      <li className="shrink-0 md:w-full">
        <Link to="/admin/inventarios" className={classe(pathname.startsWith("/admin/inventarios"))}>
          <ClipboardCheck className="h-4 w-4 shrink-0" />
          <span className="truncate">Inventários</span>
        </Link>
      </li>
    </>
  );
}

function AdminLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const busca = useRouterState({ select: (s) => s.location.search as { ver?: string; carteira?: string } });
  const buscarAcesso = useServerFn(getMyAccess);
  // Abre na hora com o último acesso conhecido (guardado neste aparelho) e confere com o servidor em seguida.
  // Antes, se o servidor demorasse, a tela ficava em "Carregando..." como se fosse anunciante.
  const { data: acesso } = useQuery({
    queryKey: ["me", "access"],
    queryFn: async () => {
      const r = await buscarAcesso();
      try {
        localStorage.setItem("acesso-cache", JSON.stringify(r));
      } catch {
        /* sem armazenamento */
      }
      return r;
    },
    placeholderData: () => {
      try {
        const salvo = typeof localStorage === "undefined" ? null : localStorage.getItem("acesso-cache");
        return salvo ? (JSON.parse(salvo) as Awaited<ReturnType<typeof getMyAccess>>) : undefined;
      } catch {
        return undefined;
      }
    },
  });
  const isAdmin = acesso?.isAdmin ?? false;
  const novasSolicitacoes = useNovasSolicitacoes(isAdmin);
  // Conta de vendedora: só o painel dela (sem os menus de anunciante nem os da administradora).
  const vendedora = (acesso?.vendedora ?? null) as { slug: VendedoraSlug; nome: string; cor: string } | null;
  const nav = isAdmin ? navAdmin : vendedora ? [] : navCliente;
  const navigate = useNavigate();
  useEffect(() => {
    // Páginas só da administradora: vendedora que abrir pelo endereço volta para o painel dela.
    const soAdmin = ["/admin/estudio", "/admin/ordem", "/admin/configuracoes"].some((p) => pathname === p || pathname.startsWith(p + "/"));
    if (!isAdmin && vendedora && (soAdmin || pathname === "/admin" || pathname === "/admin/")) {
      void navigate({ to: "/admin/vendedora/$slug", params: { slug: vendedora.slug } });
    }
  }, [isAdmin, vendedora, pathname, navigate]);
  const buscarVendedoras = useServerFn(listVendedoras);
  const { data: vendedoras } = useQuery({
    queryKey: ["vendedoras"],
    queryFn: () => buscarVendedoras(),
    enabled: isAdmin,
  });
  const listaVendedoras =
    (!isAdmin && vendedora ? [vendedora] : null) ??
    vendedoras ??
    Object.values(VENDEDORAS_PADRAO).map((v) => ({
      slug: v.slug as VendedoraSlug,
      nome: v.nome,
      cor: v.cor,
    }));

  const paineisVendedoras = listaVendedoras.map((v) => {
    const active = pathname === `/admin/vendedora/${v.slug}`;
    return (
      <li key={v.slug} className="shrink-0 md:w-full">
        <Link
          to="/admin/vendedora/$slug"
          params={{ slug: v.slug }}
          className={cn(
            "flex min-w-0 items-center gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-200",
            active ? "text-white" : "text-metal hover:bg-primary-soft hover:text-primary-deep",
          )}
          style={active ? { background: v.cor } : undefined}
        >
          <span
            className="mx-0.5 h-3 w-3 shrink-0 rounded-full"
            style={{ background: active ? "#fff" : v.cor }}
          />
          <span className="truncate">Painel {v.nome}</span>
        </Link>
      </li>
    );
  });

  // Submenu de Clientes: Base geral, recortes e carteiras.
  const itemSub = (rotulo: string, ver?: string, carteira?: string, cor?: string, extra?: string) => {
    const ativo = pathname === "/admin/base" && (busca?.ver ?? undefined) === ver && (busca?.carteira ?? undefined) === carteira;
    return (
      <li key={rotulo + (ver ?? "") + (carteira ?? "")}>
        <Link
          to="/admin/base"
          search={{ ver, carteira } as never}
          className={cn(
            "flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm transition-colors",
            ativo ? "bg-primary-soft font-semibold text-primary-deep" : "text-metal hover:text-primary-deep",
          )}
        >
          {cor && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: cor }} />}
          <span className="truncate">{rotulo}</span>
          {extra}
        </Link>
      </li>
    );
  };
  const subClientes = (
    <li className="shrink-0 md:w-full">
      <ul className="ml-5 flex gap-1 border-l-2 border-border pl-2 md:flex-col">
        {itemSub("Base geral")}
        {itemSub("Vendem no site", "vendem")}
        {itemSub("Leads", "leads")}
        {itemSub("Procuras em aberto", "procuras")}
        <li className="hidden px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase text-metal md:block">Carteiras</li>
        {itemSub("Marina", undefined, "marina", "#1675E8")}
        {itemSub("Gabrieli", undefined, "gabi", "#C2185B")}
        {itemSub("Fabia", undefined, "fabia", "#7B1FA2")}
        <li>
          <Link
            to="/admin/clientes"
            className={cn(
              "flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm transition-colors",
              pathname.startsWith("/admin/clientes") ? "bg-primary-soft font-semibold text-primary-deep" : "text-metal hover:text-primary-deep",
            )}
          >
            Projetos de clientes
          </Link>
        </li>
      </ul>
    </li>
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-graphite/90 backdrop-blur-xl">
        <div className="flex h-16 w-full items-center gap-4 px-4 lg:px-6">
          <Link to="/" className="min-w-0 shrink-0">
            <Logo />
          </Link>
          <span className="ml-auto shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-graphite-foreground/80">
            {isAdmin ? "Administradora" : vendedora ? "Vendedora" : "Anunciante"}
          </span>
        </div>
      </header>

      <div className="grid w-full gap-6 px-4 py-6 md:grid-cols-[minmax(0,170px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,220px)_minmax(0,1fr)] lg:px-6">
        <nav className={cn("min-w-0", (isAdmin || vendedora) && "hidden md:block")}>
          <ul className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:gap-0.5 md:overflow-visible md:pb-0">
            {nav.map((item: { to: string; label: string; icon: typeof Package; grupo?: string }, i: number) => {
              const grupoAnterior = i > 0 ? (nav[i - 1] as { grupo?: string }).grupo : undefined;
              const titulo = isAdmin && item.grupo && item.grupo !== grupoAnterior ? <TituloGrupo titulo={item.grupo} /> : null;
              const depois =
                isAdmin && item.to === "/admin/solicitacoes" ? (
                  <>
                    <TituloGrupo titulo="Equipe" />
                    {paineisVendedoras}
                  </>
                ) : null;
          const sub =
            isAdmin && item.to === "/admin/base" && (pathname.startsWith("/admin/base") || pathname.startsWith("/admin/clientes"))
              ? subClientes
              : null;
              const active =
                pathname === item.to ||
                (item.to !== "/admin" && item.to !== "/admin/base" && pathname.startsWith(item.to + "/")) ||
                (item.to === "/admin/base" && (pathname.startsWith("/admin/base") || pathname.startsWith("/admin/clientes")));
              return (
                <Fragment key={item.to}>
                  {titulo}
                  <li className="shrink-0 md:w-full">
                    <Link
                      to={item.to as "/admin"}
                      className={cn(
                        "flex min-w-0 items-center gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-200",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-metal hover:bg-primary-soft hover:text-primary-deep",
                      )}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {item.to === "/admin/solicitacoes" && <Numerinho n={novasSolicitacoes} />}
                    </Link>
                  </li>
                  {sub}
                {depois}
                </Fragment>
              );
            })}
            {!isAdmin && vendedora && <MenuVendedora pathname={pathname} carteira={busca?.carteira} slug={vendedora.slug} />}
          </ul>
        </nav>

        <main className={cn("min-w-0", (isAdmin || vendedora) && "pb-24 md:pb-0")}>
          {/* Rotas filhas do painel renderizam aqui. */}
          <Outlet />
        </main>
      </div>
      {/* WhatsApp da empresa: administradora e vendedoras (cada uma assina com o próprio nome). */}
      {(isAdmin || vendedora) && (
        <BarraCelular
          pathname={pathname}
          isAdmin={isAdmin}
          vendedora={vendedora}
          vendedoras={listaVendedoras}
          carteira={busca?.carteira}
        />
      )}
      {(isAdmin || vendedora) && (
        <WhatsAppLateral assinatura={nomeNoWhats(vendedora, isAdmin)} podeConfigurar={isAdmin} semBotaoNoCelular={!isAdmin && !!vendedora} />
      )}
    </div>
  );
}


/* ───────────── Celular: barra fixa embaixo + "Mais" (jeito de aplicativo) ───────────── */

type ItemBarra = {
  to: string;
  label: string;
  icon: typeof Package;
  search?: Record<string, string>;
  params?: Record<string, string>;
  /** Botão em vez de link (ex.: abrir o WhatsApp). */
  acao?: () => void;
};

function BarraCelular({
  pathname,
  isAdmin,
  vendedora,
  vendedoras,
  carteira,
}: {
  pathname: string;
  isAdmin: boolean;
  vendedora: { slug: VendedoraSlug; nome: string; cor: string } | null;
  vendedoras: { slug: VendedoraSlug; nome: string; cor: string }[];
  carteira?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const novasSolicitacoes = useNovasSolicitacoes(isAdmin);
  const navigate = useNavigate();
  const emailAberto = useRouterState({ select: (s) => (s.location.search as { email?: unknown }).email }) != null;
  useEffect(() => setAberto(false), [pathname]);

  const principais: ItemBarra[] = isAdmin
    ? [
        { to: "/admin", label: "Anúncios", icon: Package },
        { to: "/admin/base", label: "Clientes", icon: Users },
        { to: "/admin/colecoes", label: "Projetos", icon: Folders },
        { to: "/admin/inventarios", label: "Inventários", icon: ClipboardCheck },
      ]
    : [
        { to: "/admin/vendedora/$slug", label: "Pipeline", icon: LayoutDashboard, params: { slug: vendedora?.slug ?? "" } },
        { to: "/admin/base", label: "Clientes", icon: Users, search: { carteira: vendedora?.slug ?? "" } },
        { to: "", label: "WhatsApp", icon: MessageCircle, acao: abrirListaWhats },
        { to: "/admin/vendedora/$slug", label: "E-mail", icon: Mail, params: { slug: vendedora?.slug ?? "" }, search: { email: "1" } },
      ];
  const ativo = (i: ItemBarra) => {
    if (i.to === "/admin") return pathname === "/admin" || pathname === "/admin/" || pathname.startsWith("/admin/equipamentos");
    if (i.to === "/admin/base") {
      const naBase = pathname.startsWith("/admin/base") || pathname.startsWith("/admin/clientes");
      // Vendedora: "Clientes" fica ativo na carteira e na base geral.
      if (!isAdmin) return naBase;
      return naBase && (i.search ? carteira === i.search.carteira : !carteira || isAdmin);
    }
    if (i.acao) return false;
    if (i.label === "E-mail") return pathname === `/admin/vendedora/${i.params?.slug}` && emailAberto;
    if (i.params?.slug) return pathname === `/admin/vendedora/${i.params.slug}` && !emailAberto;
    return pathname === i.to || pathname.startsWith(i.to + "/");
  };

  const grupos: { titulo: string; itens: { to: string; label: string; params?: Record<string, string>; cor?: string }[] }[] = isAdmin
    ? [
        {
          titulo: "Vendas",
          itens: [
            { to: "/admin/tarefas", label: "Tarefas" },
            { to: "/admin/negociacoes", label: "Negociações" },
            { to: "/admin/vendas", label: "Vendas" },
            { to: "/admin/solicitacoes", label: "Quero vender" },
          ],
        },
        {
          titulo: "Equipe",
          itens: vendedoras.map((v) => ({ to: "/admin/vendedora/$slug", label: `Painel ${v.nome}`, params: { slug: v.slug }, cor: v.cor })),
        },
        {
          titulo: "Divulgação",
          itens: [
            { to: "/admin/estudio", label: "Estúdio de Posts" },
            { to: "/admin/ordem", label: "Ordem da vitrine" },
          ],
        },
        { titulo: "Ajustes", itens: [{ to: "/admin/configuracoes", label: "Configurações" }] },
      ]
    : [{ titulo: "Outros", itens: [{ to: "/admin/tarefas", label: "Tarefas" }, { to: "/admin/negociacoes", label: "Negociações" }, { to: "/admin/prospeccao", label: "Prospecção" }, { to: "/admin/inventarios", label: "Inventários" }] }];

  const sair = async () => {
    try { localStorage.removeItem("acesso-cache"); } catch { /* ignora */ }
    await supabase.auth.signOut();
    void navigate({ to: "/" });
  };

  return (
    <div data-barra-celular className="md:hidden">
      {/* Botões flutuantes das páginas (Novo anúncio, + Item, WhatsApp) sobem para ficar acima da barra. */}
      <style>{`@media (max-width: 767px) { .fixed[class*="bottom-"]:not([data-barra-celular] *) { bottom: calc(5.5rem + env(safe-area-inset-bottom)) !important; } }`}</style>

      {aberto && (
        <>
          <button type="button" aria-label="Fechar menu" className="fixed inset-0 z-[55] bg-graphite/45" onClick={() => setAberto(false)} />
          <div className="fixed inset-x-0 bottom-0 z-[58] max-h-[80dvh] overflow-y-auto rounded-t-3xl bg-surface px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-2 shadow-2xl">
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-border" />
            {grupos
              .filter((g) => g.itens.length)
              .map((g) => (
                <div key={g.titulo} className="mt-3">
                  <p className="mb-1 text-xs font-bold uppercase tracking-wider text-primary">{g.titulo}</p>
                  <ul className="divide-y divide-border">
                    {g.itens.map((i) => (
                      <li key={i.label}>
                        <Link
                          to={i.to as "/admin"}
                          params={i.params as never}
                          className="flex items-center gap-2.5 py-3 text-[15px] text-graphite"
                        >
                          {i.cor && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: i.cor }} />}
                          <span className="flex-1">{i.label}</span>
                          {i.to === "/admin/solicitacoes" && <Numerinho n={novasSolicitacoes} />}
                          <span className="text-metal">›</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            <button type="button" onClick={() => void sair()} className="mt-4 flex w-full items-center gap-2.5 py-3 text-[15px] text-destructive">
              <LogOut className="h-4 w-4" /> Sair
            </button>
          </div>
        </>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-[60] flex justify-around border-t border-border bg-surface/95 px-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl">
        {principais.map((i) => {
          const on = !aberto && ativo(i);
          if (i.acao)
            return (
              <button
                key={i.label}
                type="button"
                onClick={i.acao}
                className="flex min-w-[60px] flex-col items-center gap-0.5 text-[11px] font-medium text-metal"
              >
                <i.icon className="h-[22px] w-[22px]" />
                {i.label}
              </button>
            );
          return (
            <Link
              key={i.label}
              to={i.to as "/admin"}
              search={(i.search ?? {}) as never}
              params={i.params as never}
              className={cn("flex min-w-[60px] flex-col items-center gap-0.5 text-[11px]", on ? "font-bold text-primary" : "font-medium text-metal")}
            >
              <i.icon className="h-[22px] w-[22px]" />
              {i.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setAberto((x) => !x)}
          className={cn("flex min-w-[60px] flex-col items-center gap-0.5 text-[11px]", aberto ? "font-bold text-primary" : "font-medium text-metal")}
        >
          <span className="relative">
            <Menu className="h-[22px] w-[22px]" />
            {novasSolicitacoes > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-destructive ring-2 ring-surface" />}
          </span>
          Mais
        </button>
      </nav>
    </div>
  );
}
