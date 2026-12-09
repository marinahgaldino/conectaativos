import { useMemo, useState, type ReactNode } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, FileSpreadsheet, ImageIcon, ImagePlus, Link2, MessageCircle, MoreHorizontal, Plus, Search, Star, Trash2, X } from "lucide-react";
import { salvarArquivo } from "@/lib/salvar-arquivo";
import { toast } from "sonner";

import { AnalisePanel } from "@/components/admin/AnalisePanel";
import { RascunhosPanel } from "@/components/admin/RascunhosPanel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { tituloAnuncio } from "@/data/equipment";
import { formatarPercentual, ganhoComissao } from "@/lib/comissao";
import { formatarPreco } from "@/lib/preco";
import { abaDoAnuncio, podeDestacar, precoAnuncio, situacaoLabel, type AbaAnuncios } from "@/lib/admin-anuncios";
import { useDraftStore } from "@/lib/admin-drafts";
import {
  MAX_DESTAQUES,
  deleteEquipment,
  duplicateEquipment,
  listAdminAnuncios,
  markEquipmentSold,
  setEquipmentOrder,
  setEquipmentPinned,
  setEquipmentPublished,
  toggleEquipmentFeatured,
} from "@/lib/equipments.functions";
import { listAdminColecoes } from "@/lib/colecoes.functions";
import { listClientes } from "@/lib/clientes.functions";
import { precoEmPromocao } from "@/lib/promocao";
import { semCapacidade } from "@/lib/ordem-capacidade";
import { matchesSearch } from "@/lib/search-term";
import { THEMES } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { whatsappReply } from "@/lib/whatsapp";
import { compartilharNoWhats } from "@/components/admin/CompartilharWhats";
import { equipmentLinkParam } from "@/lib/equipment-link";

const ABAS: AbaAnuncios[] = ["no-ar", "rascunhos", "analise", "fora", "todos"];
const ABA_LABEL: Record<AbaAnuncios, string> = {
  "no-ar": "No ar",
  rascunhos: "Rascunhos",
  analise: "Em análise",
  fora: "Vendidos / fora do ar",
  todos: "Todos",
};
const TODOS = "todos";

export const Route = createFileRoute("/_authenticated/admin/")({
  validateSearch: (s: Record<string, unknown>): { aba?: AbaAnuncios } =>
    typeof s["aba"] === "string" && (ABAS as string[]).includes(s["aba"]) ? { aba: s["aba"] as AbaAnuncios } : {},
  head: () => ({
    meta: [
      { title: "Anúncios — Painel Conecta Ativos" },
      { name: "description", content: "Gerencie anúncios no ar, rascunhos, envios em análise e vendidos." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Anúncios — Painel Conecta Ativos" },
      { property: "og:description", content: "Gerencie os anúncios do marketplace Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminAnuncios,
});

const KEY = ["admin", "anuncios"];

type Anuncio = Awaited<ReturnType<typeof listAdminAnuncios>>[number];

function AdminAnuncios() {
  const { aba = "todos" } = Route.useSearch();
  const navigate = useNavigate({ from: "/admin/" });
  const qc = useQueryClient();
  const listar = useServerFn(listAdminAnuncios);
  const { data, isLoading } = useQuery({ queryKey: KEY, queryFn: () => listar() });
  const todos = data ?? [];
  const { drafts } = useDraftStore();

  const [busca, setBusca] = useState("");
  const [tema, setTema] = useState(TODOS);
  const [paraExcluir, setParaExcluir] = useState<Anuncio | null>(null);
  const [paraOrdem, setParaOrdem] = useState<Anuncio | null>(null);
  const [ordemValor, setOrdemValor] = useState("");
  const [verSemCapacidade, setVerSemCapacidade] = useState(false);
  const [soDestaques, setSoDestaques] = useState(false);
  const [modo, setModo] = useState<"lista" | "projetos">("lista");
  const [projeto, setProjeto] = useState(TODOS);
  const [abertos, setAbertos] = useState<Set<string> | null>(null);

  // Projetos (coleções) e o nome do cliente de cada um, para filtrar e agrupar.
  const listarProjetos = useServerFn(listAdminColecoes);
  const listarClientes = useServerFn(listClientes);
  const qProjetos = useQuery({ queryKey: ["admin-colecoes"], queryFn: () => listarProjetos() });
  const qClientes = useQuery({ queryKey: ["admin-clientes"], queryFn: () => listarClientes() });
  const projetos = useMemo(() => {
    const nomeCliente = new Map((qClientes.data ?? []).map((c) => [c.id, c.nome as string]));
    return (qProjetos.data ?? []).map((c) => {
      const cli = c.cliente_colecoes?.[0]?.cliente_id;
      const empresa = cli ? nomeCliente.get(cli) : undefined;
      return {
        id: c.id as string,
        titulo: empresa || c.nome,
        sub: empresa ? c.nome : "",
        ids: new Set((c.colecao_equipments ?? []).map((x) => x.equipment_id)),
      };
    });
  }, [qProjetos.data, qClientes.data]);
  const emAlgumProjeto = useMemo(() => {
    const s = new Set<string>();
    for (const p of projetos) for (const id of p.ids) s.add(id);
    return s;
  }, [projetos]);

  const atualizar = () => {
    void qc.invalidateQueries({ queryKey: ["admin"] });
    void qc.invalidateQueries({ queryKey: ["equipments"] });
  };
  const erro = (fallback: string) => (e: unknown) => toast.error(e instanceof Error ? e.message : fallback);

  const fnDestaque = useServerFn(toggleEquipmentFeatured);
  const fnPublicar = useServerFn(setEquipmentPublished);
  const fnVendido = useServerFn(markEquipmentSold);
  const fnDuplicar = useServerFn(duplicateEquipment);
  const fnExcluir = useServerFn(deleteEquipment);
  const fnOrdem = useServerFn(setEquipmentOrder);
  const fnFixar = useServerFn(setEquipmentPinned);
  const fixar = useMutation({
    mutationFn: (v: { id: string; fixar: boolean }) => fnFixar({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.fixar ? "Anúncio fixado no topo." : "Anúncio desafixado.");
      atualizar();
    },
    onError: erro("Não foi possível fixar o anúncio."),
  });

  const destaque = useMutation({
    mutationFn: (v: { id: string; destaque: boolean }) => fnDestaque({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.destaque ? "Anúncio destacado." : "Destaque removido.");
      atualizar();
    },
    onError: erro("Não foi possível alterar o destaque."),
  });
  const publicar = useMutation({
    mutationFn: (v: { id: string; publicado: boolean }) => fnPublicar({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.publicado ? "Anúncio no ar." : "Anúncio fora do ar.");
      atualizar();
    },
    onError: erro("Não foi possível alterar o anúncio."),
  });
  const vendido = useMutation({
    mutationFn: (v: { id: string }) => fnVendido({ data: v }),
    onSuccess: () => {
      toast.success("Marcado como vendido e retirado do site.");
      atualizar();
    },
    onError: erro("Não foi possível marcar como vendido."),
  });
  const duplicar = useMutation({
    mutationFn: (v: { id: string }) => fnDuplicar({ data: v }),
    onSuccess: () => {
      toast.success("Cópia criada fora do ar.");
      atualizar();
    },
    onError: erro("Não foi possível duplicar."),
  });
  const excluir = useMutation({
    mutationFn: (v: { id: string }) => fnExcluir({ data: v }),
    onSuccess: () => {
      toast.success("Anúncio apagado.");
      setParaExcluir(null);
      atualizar();
    },
    onError: erro("Não foi possível excluir."),
  });
  const ordem = useMutation({
    mutationFn: (v: { id: string; ordem: number | null }) => fnOrdem({ data: v }),
    onSuccess: () => {
      toast.success("Ordem de exibição salva.");
      setParaOrdem(null);
      atualizar();
    },
    onError: erro("Não foi possível salvar a ordem."),
  });

  const totalDestaques = todos.filter((e) => e.destaque).length;
  const listaSemCapacidade = todos.filter((e) => semCapacidade(e.tecnicos as Record<string, unknown> | null));

  const contagem = useMemo(() => {
    const c: Record<AbaAnuncios, number> = { "no-ar": 0, rascunhos: drafts.length, analise: 0, fora: 0, todos: todos.length };
    for (const e of todos) c[abaDoAnuncio(e)] += 1;
    return c;
  }, [todos, drafts.length]);

  const filtrada = todos.filter((e) => {
    if (aba !== "todos" && abaDoAnuncio(e) !== aba) return false;
    if (tema !== TODOS && !e.setores.includes(tema)) return false;
    if (soDestaques && !e.destaque) return false;
    return matchesSearch(
      { titulo: e.titulo ?? undefined, fabricante: e.fabricante, modelo: e.modelo, cidade: e.cidade ?? undefined, estado: e.estado },
      busca,
    );
  });
  const projetoSel = projetos.find((p) => p.id === projeto);
  const lista = filtrada.filter((e) =>
    projeto === TODOS ? true : projeto === "sem" ? !emAlgumProjeto.has(e.id) : !!projetoSel?.ids.has(e.id),
  );
  const grupos = [
    ...projetos.map((p) => ({ ...p, itens: filtrada.filter((e) => p.ids.has(e.id)) })),
    { id: "sem", titulo: "Sem projeto", sub: "Anúncios avulsos", ids: new Set<string>(), itens: filtrada.filter((e) => !emAlgumProjeto.has(e.id)) },
  ].filter((g) => g.itens.length > 0);
  const estaAberto = (id: string) => (abertos ? abertos.has(id) : grupos[0]?.id === id);
  function alternarGrupo(id: string) {
    const atual = new Set(abertos ?? (grupos[0] ? [grupos[0].id] : []));
    if (atual.has(id)) atual.delete(id);
    else atual.add(id);
    setAbertos(atual);
  }
  function verProjeto(id: string) {
    setProjeto(id);
    setModo("lista");
    window.scrollTo({ top: 0 });
  }

  function clicarEstrela(e: Anuncio) {
    if (!podeDestacar(totalDestaques, e.destaque, MAX_DESTAQUES)) {
      toast.error("Você já tem 4 destaques. Tire um antes de adicionar outro.");
      return;
    }
    destaque.mutate({ id: e.id, destaque: !e.destaque });
  }

  const ocupado = destaque.isPending || publicar.isPending || vendido.isPending || duplicar.isPending;

  const [exportando, setExportando] = useState(false);
  async function exportar() {
    setExportando(true);
    try {
      const { gerarPlanilha } = await import("@/lib/exportar-planilha");
      const blob = await gerarPlanilha(lista);
      const dia = new Date().toISOString().slice(0, 10);
      const r = await salvarArquivo(blob, `anuncios-${aba}-${dia}.xlsx`);
      if (r !== "cancelado") toast.success("Planilha pronta.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar a planilha.");
    } finally {
      setExportando(false);
    }
  }

  async function copiarLink(e: Anuncio) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/equipamento/${equipmentLinkParam(e)}`);
      toast.success("Link do anúncio copiado");
    } catch {
      toast.error("Não foi possível copiar. Permita o acesso à área de transferência.");
    }
  }

  async function copiarResposta(e: Anuncio) {
    try {
      await navigator.clipboard.writeText(whatsappReply(e));
      toast.success("Copiado");
    } catch {
      toast.error("Não foi possível copiar. Permita o acesso à área de transferência.");
    }
  }

  function Menu({ e }: { e: Anuncio }) {
    const noAr = abaDoAnuncio(e) === "no-ar";
    return (
      <>
      <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full text-destructive hover:bg-destructive/10" aria-label="Apagar anúncio" onClick={() => setParaExcluir(e)}>
        <Trash2 className="h-5 w-5" />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full" aria-label="Mais ações">
            <MoreHorizontal className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={() => void compartilharNoWhats(whatsappReply(e), e.titulo ?? undefined)}>Compartilhar no WhatsApp</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copiarResposta(e)}>Copiar resposta para WhatsApp</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => duplicar.mutate({ id: e.id })}>
            Duplicar
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/equipamento/$id" params={{ id: equipmentLinkParam(e) }} target="_blank" rel="noreferrer">Ver no site</Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {e.status !== "vendido" && (
            <DropdownMenuItem onSelect={() => vendido.mutate({ id: e.id })}>Marcar como vendido</DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => publicar.mutate({ id: e.id, publicado: !noAr })}>
            {noAr ? "Tirar do ar" : "Colocar no ar"}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => fixar.mutate({ id: e.id, fixar: e.ordem_exibicao == null })}>
            {e.ordem_exibicao == null ? "Fixar no topo" : "Desafixar"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setOrdemValor(e.ordem_exibicao ? String(e.ordem_exibicao) : "");
              setParaOrdem(e);
            }}
          >
            Definir ordem de exibição
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setParaExcluir(e)}>
            Apagar anúncio
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      </>
    );
  }

  const nomeDe = (e: Anuncio) => e.titulo?.trim() || tituloAnuncio(e.fabricante, e.modelo);
  const temaDe = (e: Anuncio) => THEMES.find((t) => e.setores.includes(t)) ?? e.setores[0] ?? "—";

  const reduzido = (e: Anuncio) =>
    e.preco_anterior != null && e.preco_min != null && Number(e.preco_anterior) > Number(e.preco_min);

  function Pilula({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: ReactNode }) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={ativo}
        className={cn(
          "h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors",
          ativo ? "bg-graphite text-white" : "border border-border bg-surface text-graphite hover:bg-muted",
        )}
      >
        {children}
      </button>
    );
  }

  const chip = "inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-graphite transition-colors hover:bg-muted";

  function cartao(e: Anuncio) {
    const a = abaDoAnuncio(e);
    return (
      <li key={e.id} className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-soft">
        <div className="relative aspect-[4/3] overflow-hidden bg-muted">
          {e.capaUrl ? (
            <img src={e.capaUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <div className="grid h-full w-full place-items-center text-metal">
              <ImageIcon className="h-8 w-8" strokeWidth={1.4} />
            </div>
          )}
          <button
            type="button"
            onClick={() => clicarEstrela(e)}
            disabled={ocupado}
            aria-label={e.destaque ? "Remover destaque" : "Destacar"}
            aria-pressed={e.destaque}
            className="absolute left-2.5 top-2.5 inline-flex h-9 items-center gap-1 rounded-full bg-white/95 px-2.5 text-xs font-bold text-primary shadow-sm disabled:opacity-60"
          >
            <Star className={cn("h-4 w-4", e.destaque ? "fill-primary text-primary" : "text-metal")} />
            {e.destaque && "Destaque"}
          </button>
          <span
            className={cn(
              "absolute right-2.5 top-2.5 rounded-full px-2.5 py-1 text-xs font-semibold",
              a === "no-ar" ? "bg-graphite/85 text-white" : "bg-white/95 text-graphite",
            )}
          >
            {situacaoLabel(e)}
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col p-3.5">
          <Link
            to="/admin/equipamentos"
            search={{ id: e.id }}
            className="line-clamp-2 break-words text-[15px] font-semibold leading-5 text-graphite hover:text-primary"
          >
            {nomeDe(e)}
          </Link>
          <p className="mt-0.5 truncate text-xs text-metal">
            {temaDe(e)} · {e.estado}
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-base font-bold text-primary">{precoAnuncio(e)}</span>
            {reduzido(e) && (
              <>
                <span className="text-xs text-metal line-through">{formatarPreco(Number(e.preco_anterior))}</span>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Preço reduzido</span>
              </>
            )}
            {!reduzido(e) && precoEmPromocao(e) != null && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Promoção</span>
            )}
          </div>
          <InfoComissao e={e} />
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
            <span className={cn(chip, "hover:bg-surface")} title="Cliques no WhatsApp">
              <MessageCircle className="h-3.5 w-3.5" /> {e.whatsappCliques}
            </span>
            <Link to="/admin/equipamentos" search={{ id: e.id }} className={chip}>
              Editar
            </Link>
            <a href={`/admin/estudio?anuncio=${e.id}`} className={chip} title="Criar post no Estúdio">
              <ImagePlus className="h-3.5 w-3.5" /> Post
            </a>
            <button type="button" onClick={() => void copiarLink(e)} className={chip} title="Copiar link do anúncio">
              <Link2 className="h-3.5 w-3.5" /> Link
            </button>
            <span className="ml-auto" />
            <Menu e={e} />
          </div>
        </div>
      </li>
    );
  }

  return (
    <div className="min-w-0 pb-24 md:pb-0">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-graphite">Anúncios</h1>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="h-10 shrink-0 rounded-full px-3"
            disabled={exportando || lista.length === 0}
            onClick={() => void exportar()}
            aria-label="Exportar planilha"
            title="Exportar planilha"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span className="ml-1 hidden md:inline">{exportando ? "Gerando…" : "Exportar planilha"}</span>
          </Button>
          <Button asChild className="h-10 shrink-0 rounded-full px-4">
            <Link to="/admin/equipamentos" search={{}}>
              <Plus className="mr-1 h-4 w-4" /> Novo
            </Link>
          </Button>
        </div>
      </div>

      <Dialog open={verSemCapacidade} onOpenChange={setVerSemCapacidade}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Anúncios sem capacidade</DialogTitle>
            <DialogDescription>Sem o item "Capacidade" ou com um valor que não deu para ler (ex.: 5.000 L, 3.000 unid/h).</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-border">
            {listaSemCapacidade.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 break-words text-sm text-graphite">{nomeDe(e)}</span>
                <Link to="/admin/equipamentos" search={{ id: e.id }} className="shrink-0 text-sm font-medium text-primary hover:underline">
                  Editar
                </Link>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <div className="relative mt-4 min-w-0">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={busca}
          onChange={(ev) => setBusca(ev.target.value)}
          placeholder="Buscar título, fabricante, modelo ou cidade"
          aria-label="Buscar por título, fabricante, modelo ou cidade"
          className="h-11 rounded-2xl pl-11 pr-11"
        />
        {busca !== "" && (
          <button
            type="button"
            onClick={() => setBusca("")}
            aria-label="Limpar busca"
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-metal hover:bg-muted hover:text-graphite"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
        {ABAS.filter((a) => a !== "analise" || contagem.analise > 0 || aba === "analise")
          .sort((x, y) => (x === "todos" ? -1 : y === "todos" ? 1 : 0))
          .map((a) => (
            <Pilula
              key={a}
              ativo={aba === a}
              onClick={() => void navigate({ search: a === "todos" ? {} : { aba: a }, replace: true })}
            >
              {a === "fora" ? "Vendidos / fora" : ABA_LABEL[a]} · {contagem[a]}
            </Pilula>
          ))}
        <Pilula ativo={soDestaques} onClick={() => setSoDestaques((v) => !v)}>
          Destaques · {totalDestaques}
        </Pilula>
        {listaSemCapacidade.length > 0 && (
          <Pilula ativo={false} onClick={() => setVerSemCapacidade(true)}>
            Sem capacidade · {listaSemCapacidade.length}
          </Pilula>
        )}
      </div>

      {aba === "rascunhos" ? (
        <div className="mt-5">
          <RascunhosPanel />
        </div>
      ) : aba === "analise" ? (
        <div className="mt-5">
          <AnalisePanel />
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-center">
            <div className="grid grid-cols-2 rounded-2xl bg-muted p-1 text-sm font-semibold md:w-72" role="tablist">
              {(["lista", "projetos"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={modo === m}
                  onClick={() => setModo(m)}
                  className={cn("h-9 rounded-xl transition-colors", modo === m ? "bg-surface text-graphite shadow-sm" : "text-metal")}
                >
                  {m === "lista" ? "Lista" : "Por projeto"}
                </button>
              ))}
            </div>
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 md:flex md:justify-end">
              {modo === "lista" && (
                <Select value={projeto} onValueChange={setProjeto}>
                  <SelectTrigger className="!h-10 w-full min-w-0 rounded-2xl md:w-64" aria-label="Projeto">
                    <span className="truncate">
                      <span className="text-metal">Projeto:</span>{" "}
                      <span className="font-semibold text-graphite">
                        {projeto === TODOS ? "Todos" : projeto === "sem" ? "Sem projeto" : (projetoSel?.titulo ?? "…")}
                      </span>
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TODOS}>Todos os projetos</SelectItem>
                    {projetos.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.titulo} ({p.ids.size})
                      </SelectItem>
                    ))}
                    <SelectItem value="sem">Sem projeto</SelectItem>
                  </SelectContent>
                </Select>
              )}
              <Select value={tema} onValueChange={setTema}>
                <SelectTrigger className={cn("!h-10 w-full min-w-0 rounded-2xl md:w-56", modo === "projetos" && "col-span-2")} aria-label="Tema">
                  <SelectValue placeholder="Tema" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS}>Todos os temas</SelectItem>
                  {THEMES.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {isLoading ? (
            <p className="mt-6 text-sm text-metal">Carregando anúncios…</p>
          ) : modo === "projetos" ? (
            qProjetos.isLoading ? (
              <p className="mt-6 text-sm text-metal">Carregando projetos…</p>
            ) : grupos.length === 0 ? (
              <p className="mt-6 rounded-3xl border border-border bg-surface p-5 text-sm text-metal shadow-soft">
                Nenhum anúncio encontrado.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {grupos.map((g) => {
                  const aberto = estaAberto(g.id);
                  return (
                    <li
                      key={g.id}
                      className={cn(
                        "rounded-3xl border bg-surface shadow-soft",
                        g.id === "sem" ? "border-dashed border-border" : "border-border",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => alternarGrupo(g.id)}
                        aria-expanded={aberto}
                        className="flex w-full items-center gap-3 p-4 text-left"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-graphite">{g.titulo}</span>
                          <span className="block truncate text-xs text-metal">
                            {g.sub ? `${g.sub} · ` : ""}
                            {g.itens.length} {g.itens.length === 1 ? "anúncio" : "anúncios"}
                          </span>
                        </span>
                        <ChevronDown className={cn("h-5 w-5 shrink-0 text-metal transition-transform", aberto && "rotate-180")} />
                      </button>
                      {aberto && (
                        <div className="px-4 pb-4">
                          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:thin]">
                            {g.itens.slice(0, 12).map((e) => (
                              <Link
                                key={e.id}
                                to="/admin/equipamentos"
                                search={{ id: e.id }}
                                className="w-32 shrink-0 md:w-44"
                              >
                                <div className="aspect-[4/3] overflow-hidden rounded-xl bg-muted">
                                  {e.capaUrl ? (
                                    <img src={e.capaUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                                  ) : (
                                    <div className="grid h-full w-full place-items-center text-metal">
                                      <ImageIcon className="h-5 w-5" strokeWidth={1.6} />
                                    </div>
                                  )}
                                </div>
                                <p className="mt-1 truncate text-xs font-medium text-graphite">{nomeDe(e)}</p>
                                <p className="truncate text-[11px] text-metal">{precoAnuncio(e)}</p>
                              </Link>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => verProjeto(g.id)}
                            className="mt-3 text-sm font-semibold text-primary hover:underline"
                          >
                            Ver {g.itens.length === 1 ? "o anúncio" : `os ${g.itens.length}`} deste projeto →
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          ) : lista.length === 0 ? (
            <p className="mt-6 rounded-3xl border border-border bg-surface p-5 text-sm text-metal shadow-soft">
              Nenhum anúncio encontrado.
            </p>
          ) : (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {lista.map((e) => cartao(e))}
            </ul>
          )}
        </>
      )}

      <Dialog open={paraOrdem !== null} onOpenChange={(o) => !o && setParaOrdem(null)}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>Ordem de exibição</DialogTitle>
            <DialogDescription>
              1 aparece primeiro no site (depois dos destaques). Deixe vazio para seguir pelos mais recentes.
            </DialogDescription>
          </DialogHeader>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            value={ordemValor}
            onChange={(ev) => setOrdemValor(ev.target.value)}
            placeholder="—"
            className="h-11 rounded-2xl"
            aria-label="Ordem de exibição"
          />
          <DialogFooter>
            <Button variant="outline" className="rounded-2xl" onClick={() => setParaOrdem(null)}>Cancelar</Button>
            <Button
              className="rounded-2xl"
              disabled={ordem.isPending}
              onClick={() => {
                if (!paraOrdem) return;
                const v = ordemValor.trim();
                const n = v === "" ? null : Math.max(1, Math.round(Number(v)));
                if (n !== null && Number.isNaN(n)) return;
                ordem.mutate({ id: paraOrdem.id, ordem: n });
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={paraExcluir !== null} onOpenChange={(o) => !o && setParaExcluir(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tem certeza que deseja apagar este anúncio?</AlertDialogTitle>
            <AlertDialogDescription>
              {paraExcluir ? nomeDe(paraExcluir) : ""} será removido do site e do painel. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={excluir.isPending}
              onClick={(ev) => {
                ev.preventDefault();
                if (paraExcluir) excluir.mutate({ id: paraExcluir.id });
              }}
            >
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}


/** Só admin: valor do cliente, comissão e ganho (ou piso em "Faça sua oferta"). */
function InfoComissao({ e }: { e: { valorCliente?: number | null; comissaoPct?: number | null; preco_min: number | null; modo_preco?: string | null } }) {
  if (e.valorCliente == null) return null;
  if (e.modo_preco === "oferta") return <p className="truncate text-xs text-metal">Piso (valor do cliente): {formatarPreco(e.valorCliente)}</p>;
  const g = ganhoComissao(e.preco_min, e.valorCliente);
  return <p className="mt-1 text-xs leading-4 text-metal">Cliente {formatarPreco(e.valorCliente)}{e.comissaoPct != null && ` · ${formatarPercentual(e.comissaoPct)}%`}{g && <> · <span className="font-semibold text-emerald-700">Ganho {formatarPreco(Math.round(g.valor * 100) / 100)}</span></>}</p>;
}
