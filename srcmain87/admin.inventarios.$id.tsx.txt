import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, CloudOff, Copy, Download, Link2, Loader2, Plus, Search, Users, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FotoBorda } from "@/components/inventario/FotoBorda";
import { useEnvioInventario } from "@/components/inventario/envio";
import {
  addArea,
  definirEquipeInventario,
  exportarInventario,
  getInventario,
  linkCliente,
  listEquipe,
  processarItem,
  salvarItem,
  type ItemLista,
} from "@/lib/inventario.functions";
import { registrarModoOffline, salvarCache } from "@/lib/inventario-offline";
import { cn } from "@/lib/utils";

const SITUACAO: Record<string, string> = {
  funcionando: "em operação",
  parado: "fora de operação",
  manutencao: "precisa de manutenção",
  sucata: "sucata",
};

export const Route = createFileRoute("/_authenticated/admin/inventarios/$id")({
  validateSearch: (s: Record<string, unknown>): { ver?: "itens" | "preco" } => ({ ver: s.ver === "preco" ? "preco" : undefined }),
  head: () => ({ meta: [{ title: "Inventário — Painel Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: InventarioPage,
});

const ROTULO: Record<string, { txt: string; cls: string }> = {
  processando: { txt: "IA lendo", cls: "bg-primary-soft text-primary-deep" },
  conferir: { txt: "Conferir", cls: "bg-[#FFF4E0] text-[#8A5300]" },
  pronto: { txt: "Pronto", cls: "bg-[#DCFCE7] text-[#15803D]" },
};

function Precificacao({ itens, areas }: { itens: ItemLista[]; areas: Map<string, string> }) {
  const qc = useQueryClient();
  const fnSalvar = useServerFn(salvarItem);
  const [so, setSo] = useState<"todos" | "sem">("sem");
  const lista = itens.filter((i) => so === "todos" || i.valor_venda == null).sort((a, b) => a.numero - b.numero);
  const salvar = useMutation({
    mutationFn: (v: { id: string; campos: Record<string, unknown> }) => fnSalvar({ data: v }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["inventario"] }),
    onError: (e) => toast.error((e as Error).message),
  });
  const brl = (n: number | null) => (n == null ? "" : n.toLocaleString("pt-BR"));
  const total = (k: "valor_compra" | "valor_venda") => itens.reduce((s, i) => s + (i[k] ?? 0) * (i.quantidade || 1), 0);

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap gap-2 text-sm">
        {(["sem", "todos"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setSo(k)} className={cn("rounded-full border px-3 py-1", so === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface")}>
            {k === "sem" ? `Sem preço (${itens.filter((i) => i.valor_venda == null).length})` : `Todos (${itens.length})`}
          </button>
        ))}
        <span className="ml-auto text-xs text-metal">
          Compra total: <b className="text-graphite">R$ {total("valor_compra").toLocaleString("pt-BR")}</b> · Venda total:{" "}
          <b className="text-graphite">R$ {total("valor_venda").toLocaleString("pt-BR")}</b>
        </span>
      </div>
      <ul className="grid gap-2">
        {lista.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-3">
            {i.capa ? <img src={i.capa} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <span className="h-12 w-12 rounded-xl bg-muted" />}
            <Link to="/admin/inventarios/item/$itemId" params={{ itemId: i.id }} className="min-w-[160px] flex-1">
              <span className="block text-sm font-semibold text-graphite">{i.titulo || i.codigo}</span>
              <span className="text-xs text-metal">
                {i.codigo} · {i.quantidade} un{i.area_id && areas.get(i.area_id) ? ` · ${areas.get(i.area_id)}` : ""}
              </span>
              {(i.valor_cliente != null || i.obs_cliente || i.dados_cliente) && (
                <span className="mt-1 block rounded-lg bg-muted px-2 py-1 text-[11px] text-graphite">
                  <b>Cliente:</b> {i.valor_cliente != null ? `R$ ${i.valor_cliente.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "sem valor"}
                  {i.obs_cliente ? ` · ${i.obs_cliente}` : ""}
                  {i.dados_cliente ? ` · Dados: ${i.dados_cliente}` : ""}
                </span>
              )}
            </Link>
            <label className="text-[11px] text-metal">
              Compra R$
              <Input
                inputMode="decimal"
                className="h-9 w-28 rounded-xl"
                defaultValue={brl(i.valor_compra)}
                onBlur={(e) => e.target.value !== brl(i.valor_compra) && salvar.mutate({ id: i.id, campos: { valor_compra: e.target.value } })}
              />
            </label>
            <label className="text-[11px] text-metal">
              Venda R$
              <Input
                inputMode="decimal"
                className="h-9 w-28 rounded-xl"
                defaultValue={brl(i.valor_venda)}
                onBlur={(e) => e.target.value !== brl(i.valor_venda) && salvar.mutate({ id: i.id, campos: { valor_venda: e.target.value } })}
              />
            </label>
          </li>
        ))}
      </ul>
      {lista.length === 0 && <p className="text-sm text-metal">Tudo precificado.</p>}
    </div>
  );
}

/** Endereço neutro (Cloudflare Pages, sem marca) que abre a página do cliente. */
const LINK_BASE = "https://inventariowillmaquinas.pages.dev/";

/** Link para o dono informar valores e observações por item, numa página sem a marca. */
function LinkCliente({ inventarioId, token, ativo, obsGeral, respostas, aoMudar }: { inventarioId: string; token: string | null; ativo: boolean; obsGeral: string | null; respostas: number; aoMudar: () => void }) {
  const fn = useServerFn(linkCliente);
  const copiar = async (t: string) => {
    try {
      await navigator.clipboard.writeText(LINK_BASE + t);
      toast.success("Link copiado.");
    } catch {
      toast.message(LINK_BASE + t);
    }
  };
  const mudar = useMutation({
    mutationFn: (v: boolean) => fn({ data: { inventario_id: inventarioId, ativo: v } }),
    onSuccess: (r) => {
      aoMudar();
      if (r.ativo) void copiar(r.token);
      else toast.success("Link desativado.");
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <div className="mt-4 rounded-2xl border border-border bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-graphite">
          <Link2 className="h-4 w-4 text-primary" /> Link do cliente
          <span className="font-normal text-metal">· página sem a marca, para o dono informar valores</span>
        </p>
        {ativo && token ? (
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" className="rounded-2xl" onClick={() => void copiar(token)}>
              <Copy className="h-4 w-4" /> Copiar link
            </Button>
            <Button size="sm" variant="ghost" className="rounded-2xl text-metal" disabled={mudar.isPending} onClick={() => mudar.mutate(false)}>
              Desativar
            </Button>
          </div>
        ) : (
          <Button size="sm" className="ml-auto rounded-2xl" disabled={mudar.isPending} onClick={() => mudar.mutate(true)}>
            {mudar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Gerar link
          </Button>
        )}
      </div>
      {ativo && token && (
        <p className="mt-1 break-all text-[11px] text-metal">
          {LINK_BASE + token} · {respostas} {respostas === 1 ? "item com valor do cliente" : "itens com valor do cliente"} (veja em Precificação)
        </p>
      )}
      {obsGeral && <p className="mt-1 rounded-lg bg-muted px-2 py-1 text-[11px] text-graphite"><b>Observação geral do cliente:</b> {obsGeral}</p>}
    </div>
  );
}

/** Quem da equipe de inventário pode coletar aqui (administradora e vendedoras já podem sempre). */
function QuemColeta({ inventarioId, equipe, aoMudar }: { inventarioId: string; equipe: string[]; aoMudar: () => void }) {
  const fnEquipe = useServerFn(listEquipe);
  const fnDefinir = useServerFn(definirEquipeInventario);
  const q = useQuery({ queryKey: ["inventario-equipe"], queryFn: () => fnEquipe(), retry: 0 });
  const definir = useMutation({
    mutationFn: (ids: string[]) => fnDefinir({ data: { inventario_id: inventarioId, user_ids: ids } }),
    onSuccess: aoMudar,
    onError: (e) => toast.error((e as Error).message),
  });
  const ativos = (q.data ?? []).filter((m) => m.ativo);
  if (!q.data) return null;
  return (
    <div className="mt-4 rounded-2xl border border-border bg-surface p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-graphite">
        <Users className="h-4 w-4 text-primary" /> Quem coleta pelo app
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="rounded-full bg-muted px-3 py-1 text-xs text-metal">Marina, Gabrieli e Fabia</span>
        {ativos.map((m) => {
          const dentro = equipe.includes(m.user_id);
          return (
            <button
              key={m.user_id}
              type="button"
              disabled={definir.isPending}
              onClick={() => definir.mutate(dentro ? equipe.filter((x) => x !== m.user_id) : [...equipe, m.user_id])}
              className={cn("rounded-full border px-3 py-1 text-xs", dentro ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-metal")}
            >
              {dentro ? "✓ " : "+ "}
              {m.nome}
            </button>
          );
        })}
        {ativos.length === 0 && (
          <Link to="/admin/inventarios" className="text-xs text-primary">
            Cadastrar alguém da equipe
          </Link>
        )}
      </div>
    </div>
  );
}

/** Lê um item com a IA (só o item escolhido, para não gastar à toa). */
function BotaoLerIA({ itemId, aoTerminar }: { itemId: string; aoTerminar: () => void }) {
  const fnIA = useServerFn(processarItem);
  const ler = useMutation({
    mutationFn: () => fnIA({ data: { id: itemId } }),
    onSuccess: (r) => {
      if (r && "ok" in r && r.ok === false) toast.error(`A IA não conseguiu ler: ${(r as { erro?: string }).erro ?? "tente de novo"}`);
      else toast.success("Item lido pela IA");
      aoTerminar();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <button
      type="button"
      disabled={ler.isPending}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        ler.mutate();
      }}
      className="flex shrink-0 items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-70"
    >
      {ler.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {ler.isPending ? "Lendo…" : "Ler com IA"}
    </button>
  );
}

function InventarioPage() {
  const { id } = Route.useParams();
  const { ver = "itens" } = Route.useSearch();
  const qc = useQueryClient();
  const fnGet = useServerFn(getInventario);
  const fnArea = useServerFn(addArea);
  const fnExport = useServerFn(exportarInventario);
  const q = useQuery({
    queryKey: ["inventario", id],
    queryFn: () => fnGet({ data: { id } }),
    refetchInterval: (query) => (query.state.data?.itens.some((i) => i.status === "processando") ? 5000 : false),
  });
  const atualizar = () => void qc.invalidateQueries({ queryKey: ["inventario", id] });
  const envio = useEnvioInventario(atualizar);
  useEffect(() => registrarModoOffline(["/app"]), [id]);
  useEffect(() => {
    if (q.data) salvarCache({ id, nome: q.data.inventario.nome, areas: q.data.areas });
  }, [q.data, id]);
  const [filtroArea, setFiltroArea] = useState<string>("");
  const [filtroStatus, setFiltroStatus] = useState<"" | "pronto" | "conferir">("");
  const [busca, setBusca] = useState("");
  const irPara = useNavigate();
  // Visão da lista: compacta ou com fotos grandes (lembra a última escolha neste aparelho).
  const [visao, setVisao] = useState<"lista" | "fotos">(() => {
    try {
      return localStorage.getItem("inventario-visao") === "fotos" ? "fotos" : "lista";
    } catch {
      return "lista";
    }
  });
  const trocarVisao = (v: "lista" | "fotos") => {
    setVisao(v);
    try {
      localStorage.setItem("inventario-visao", v);
    } catch {
      /* navegador sem localStorage */
    }
  };
  // Ao voltar de um item, a lista abre no item em que você estava (não no início).
  const voltou = useRef(false);
  useEffect(() => {
    if (!q.data || voltou.current) return;
    voltou.current = true;
    let ultimo: string | null = null;
    try {
      ultimo = sessionStorage.getItem(`inv-ultimo:${id}`);
    } catch {
      /* navegador sem sessionStorage */
    }
    if (!ultimo) return;
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-item-id="${ultimo}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.classList.add("ring-2", "ring-primary", "rounded-2xl");
      window.setTimeout(() => el.classList.remove("ring-2", "ring-primary", "rounded-2xl"), 1500);
    });
  }, [q.data, id]);
  const [novaArea, setNovaArea] = useState("");

  const criarArea = useMutation({
    mutationFn: () => fnArea({ data: { inventario_id: id, nome: novaArea } }),
    onSuccess: () => {
      setNovaArea("");
      atualizar();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const exportar = useMutation({
    mutationFn: () => fnExport({ data: { id } }),
    onSuccess: (r) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
      a.download = `${r.nome.replace(/[^\wÀ-ú -]/g, "").trim() || "inventario"}.csv`;
      a.click();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const areas = useMemo(() => new Map((q.data?.areas ?? []).map((a) => [a.id, a.nome])), [q.data]);
  if (q.isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (q.error || !q.data) return <p className="mt-6 text-sm text-destructive">{(q.error as Error)?.message}</p>;
  const inv = q.data.inventario as { nome: string; cidade?: string | null; estado?: string | null; data_visita?: string | null };
  const sem = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const termos = sem(busca).split(/\s+/).filter(Boolean);
  const itens = q.data.itens.filter(
    (i) =>
      (!termos.length ||
        termos.every((t) => sem([i.codigo, i.titulo, i.tipo, i.fabricante, i.capacidade, i.material, i.area_id ? areas.get(i.area_id) : ""].filter(Boolean).join(" ")).includes(t))) &&
      (!filtroArea || i.area_id === filtroArea) &&
      (!filtroStatus || (filtroStatus === "pronto" ? i.status === "pronto" : i.status === "conferir" || i.status === "processando")),
  );
  const n = (s: string) => q.data.itens.filter((i) => i.status === s).length;

  return (
    <div className="min-w-0 max-w-3xl pb-24">
      <Link to="/admin/inventarios" className="inline-flex items-center gap-1 text-sm text-metal hover:text-graphite">
        <ArrowLeft className="h-4 w-4" /> Inventários
      </Link>
      <h1 className="mt-2 text-2xl font-semibold text-graphite">{inv.nome}</h1>
      <p className="text-sm text-metal">
        {[inv.cidade && `${inv.cidade}${inv.estado ? `/${inv.estado}` : ""}`, inv.data_visita && `visita ${inv.data_visita.split("-").reverse().join("/")}`].filter(Boolean).join(" · ")}
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {(
          [
            ["itens", q.data.itens.length, "text-graphite", ""],
            ["prontos", n("pronto"), "text-[#15803D]", "pronto"],
            ["conferir", n("conferir") + n("processando"), "text-[#8A5300]", "conferir"],
          ] as const
        ).map(([r, v, c, f]) => (
          <button
            key={r}
            type="button"
            aria-pressed={filtroStatus === f}
            onClick={() => {
              setFiltroStatus(f);
              if (ver !== "itens") void irPara({ to: "/admin/inventarios/$id", params: { id }, search: { ver: undefined } });
            }}
            className={cn(
              "rounded-2xl border bg-surface p-2 transition-colors hover:border-primary",
              filtroStatus === f ? "border-primary ring-2 ring-primary/30" : "border-border",
            )}
          >
            <b className={cn("block text-lg", c)}>{v}</b>
            <span className="text-xs text-metal">{r}</span>
          </button>
        ))}
      </div>

      {q.data.papel === "admin" && (
        <LinkCliente
          inventarioId={id}
          token={(q.data.inventario as { link_token?: string | null }).link_token ?? null}
          ativo={Boolean((q.data.inventario as { link_ativo?: boolean }).link_ativo)}
          obsGeral={(q.data.inventario as { link_obs?: string | null }).link_obs ?? null}
          respostas={q.data.itens.filter((i) => i.valor_cliente != null).length}
          aoMudar={atualizar}
        />
      )}

      <QuemColeta inventarioId={id} equipe={((q.data.inventario as { equipe?: string[] }).equipe ?? []) as string[]} aoMudar={atualizar} />

      <div className="mt-4 flex gap-2 border-b border-border text-sm">
        {(["itens", "preco"] as const).map((k) => (
          <Link
            key={k}
            to="/admin/inventarios/$id"
            params={{ id }}
            search={{ ver: k === "preco" ? "preco" : undefined }}
            className={cn("-mb-px border-b-2 px-3 py-2 font-semibold", ver === k ? "border-primary text-primary" : "border-transparent text-metal")}
          >
            {k === "itens" ? "Itens" : "Precificação"}
          </Link>
        ))}
        <button type="button" className="ml-auto flex items-center gap-1 px-2 text-xs font-semibold text-primary" disabled={exportar.isPending} onClick={() => exportar.mutate()}>
          <Download className="h-4 w-4" /> Planilha
        </button>
      </div>

      {ver === "preco" ? (
        <Precificacao itens={q.data.itens} areas={areas} />
      ) : (
        <>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
            <Input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, código, fabricante, capacidade…"
              className="h-11 rounded-2xl pl-9 pr-9"
            />
            {busca && (
              <button type="button" aria-label="Limpar busca" onClick={() => setBusca("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-metal hover:text-graphite">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {busca && <p className="mt-1 text-xs text-metal">{itens.length} {itens.length === 1 ? "item encontrado" : "itens encontrados"}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setFiltroArea("")} className={cn("rounded-full border px-3 py-1 text-xs", !filtroArea ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface")}>
              Todas as áreas
            </button>
            {q.data.areas.map((a) => (
              <button key={a.id} type="button" onClick={() => setFiltroArea(a.id)} className={cn("rounded-full border px-3 py-1 text-xs", filtroArea === a.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface")}>
                {a.nome}
              </button>
            ))}
            <span className="flex items-center gap-1">
              <Input className="h-7 w-28 rounded-full text-xs" placeholder="+ área" value={novaArea} onChange={(e) => setNovaArea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && novaArea.trim() && criarArea.mutate()} />
              {novaArea.trim() && (
                <button type="button" aria-label="Criar área" onClick={() => criarArea.mutate()}>
                  <Plus className="h-4 w-4 text-primary" />
                </button>
              )}
            </span>
          </div>

          {(envio.pendentes > 0 || !envio.online) && (
            <p className={cn("mt-3 flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs", envio.online ? "bg-primary-soft text-primary-deep" : "bg-[#FFF4E0] text-[#8A5300]")}>
              {!envio.online && <CloudOff className="h-4 w-4" />}
              {envio.online
                ? `Enviando ${envio.pendentes} ${envio.pendentes === 1 ? "item guardado" : "itens guardados"} no celular…`
                : `Sem internet · ${envio.pendentes} ${envio.pendentes === 1 ? "item guardado" : "itens guardados"} no celular, envia quando o sinal voltar`}
            </p>
          )}
          {itens.length === 0 && <p className="mt-6 rounded-2xl bg-muted p-4 text-sm text-metal">{filtroStatus || filtroArea || busca ? "Nenhum item neste filtro." : 'Nenhum item ainda. Toque em "+ Item" para começar.'}</p>}
          {itens.length > 0 && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(["lista", "fotos"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => trocarVisao(v)}
                  className={cn("rounded-2xl border py-2 text-sm font-semibold", visao === v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-graphite")}
                >
                  {v === "lista" ? "Lista" : "Fotos grandes"}
                </button>
              ))}
            </div>
          )}
          {visao === "fotos" && (
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {itens.map((i) => (
                <li key={i.id} data-item-id={i.id}>
                  <Link to="/admin/inventarios/item/$itemId" params={{ itemId: i.id }} className="block overflow-hidden rounded-2xl border border-border bg-surface transition-colors hover:border-primary">
                    <span className="relative block aspect-[4/3] bg-muted">
                      {i.capa && <FotoBorda src={i.capa} lazy className="absolute inset-0 h-full w-full" />}
                      <span className={cn("absolute right-2 top-2 rounded-full px-2.5 py-0.5 text-[11px] font-bold", ROTULO[i.status]?.cls)}>{ROTULO[i.status]?.txt ?? i.status}</span>
                    </span>
                    <span className="block p-3">
                      <span className="block text-[15px] font-semibold text-graphite">{i.titulo || (i.status === "processando" ? "lendo fotos…" : "sem nome")}</span>
                      <span className="block text-[11px] font-medium text-metal">{i.codigo}</span>
                      <span className="mt-0.5 block text-xs text-metal">
                        {[i.fabricante, i.capacidade, i.material, i.quantidade > 1 && `${i.quantidade} unidades`, SITUACAO[i.estado ?? ""] ?? i.estado].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <ul className={cn("mt-3 grid gap-2", visao === "fotos" && "hidden")}>
            {itens.map((i) => (
              <li key={i.id} data-item-id={visao === "lista" ? i.id : undefined}>
                <Link to="/admin/inventarios/item/$itemId" params={{ itemId: i.id }} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 transition-colors hover:border-primary">
                  {i.capa ? <img src={i.capa} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-xl bg-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-graphite">{i.titulo || (i.status === "processando" ? "lendo fotos…" : "sem nome")}</span>
                    <span className="block truncate text-xs text-metal">
                      {[i.codigo, i.area_id && areas.get(i.area_id), i.quantidade > 1 && `${i.quantidade} unidades`, SITUACAO[i.estado ?? ""] ?? i.estado, (i.ia_erro || !i.lido) && "IA não leu"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {q.data.papel === "admin" && i.status !== "processando" && (!i.lido || i.ia_erro) && (i.capa || i.tem_fala) && <BotaoLerIA itemId={i.id} aoTerminar={atualizar} />}
                  <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold", ROTULO[i.status]?.cls)}>{ROTULO[i.status]?.txt ?? i.status}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/app/coleta/$id" params={{ id }} className="fixed bottom-6 right-6 z-40 rounded-full bg-primary px-6 py-4 text-sm font-bold text-primary-foreground shadow-lg">
            + Item
          </Link>
        </>
      )}

    </div>
  );
}
