import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Plus, Settings, X, LayoutGrid, List, LayoutList } from "lucide-react";
import { toast } from "sonner";
import { BotaoApagar } from "@/components/admin/BotaoApagar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { QuickPriceDialog } from "./QuickPriceDialog";
import { VisaoProjeto } from "./VisaoProjeto";
import { changeProjectMembership, type ColecaoInput } from "@/lib/colecoes.functions";
import {
  deleteEquipment,
  setEquipmentPublished,
  updateEquipmentQuickPrice,
  type listAdminAnuncios,
} from "@/lib/equipments.functions";
import { formatLocation } from "@/data/equipment";
import { linkColecao } from "@/lib/colecoes";
import { formatarPreco } from "@/lib/preco";
import { formatarPercentual, lerPercentual } from "@/lib/comissao";
import { textoPreco, precoEmPromocao } from "@/lib/promocao";
import {
  temPrecoReduzido,
  precisaConfirmarReducao,
  type DecisaoReducao,
} from "@/lib/preco-reduzido";
import { matchesSearch } from "@/lib/search-term";
import { THEMES } from "@/lib/themes";
import { dadosTecnicos } from "@/lib/exportar-planilha";
import { reduzirPrecoPercentual, precoComNovaComissao } from "@/lib/project-price";

type Anuncio = Awaited<ReturnType<typeof listAdminAnuncios>>[number];
type Bulk = "reduzir" | "comissao";
type Vista = "catalogo" | "lista" | "detalhado";

// Lembra o modo escolhido por projeto, para voltar nele depois de editar um anúncio.
const chaveVista = (id?: string) => `projeto-vista:${id ?? "novo"}`;
function lerVista(id?: string, inicial?: Vista): Vista {
  if (inicial) return inicial;
  try {
    const v = sessionStorage.getItem(chaveVista(id));
    if (v === "catalogo" || v === "lista" || v === "detalhado") return v;
  } catch {
    /* sem armazenamento: usa o padrão */
  }
  return "catalogo";
}
export function ProjectWorkspace({
  form,
  anuncios,
  onChange,
  onSettings,
  onBack,
  refresh,
  vistaInicial,
}: {
  form: ColecaoInput;
  anuncios: Anuncio[];
  onChange: (f: ColecaoInput) => void;
  onSettings: () => void;
  onBack: () => void;
  refresh: () => Promise<void>;
  vistaInicial?: Vista;
}) {
  const [view, setViewState] = useState<Vista>(() => {
    const v = lerVista(form.id, vistaInicial);
    return v === "detalhado" && !form.clienteId ? "catalogo" : v;
  });
  const setView = (v: Vista) => {
    setViewState(v);
    try {
      sessionStorage.setItem(chaveVista(form.id), v);
    } catch {
      /* ignora */
    }
  };
  const [search, setSearch] = useState("");
  const [theme, setTheme] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Anuncio | null>(null);
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [percent, setPercent] = useState("");
  const [confirm, setConfirm] = useState(false);
  const membership = useServerFn(changeProjectMembership),
    publish = useServerFn(setEquipmentPublished),
    price = useServerFn(updateEquipmentQuickPrice),
    apagar = useServerFn(deleteEquipment);
  const itens = anuncios.filter((a) => form.equipmentIds.includes(a.id));
  const adicionar = anuncios.filter(
    (a) =>
      !form.equipmentIds.includes(a.id) &&
      (!theme || a.setores.includes(theme)) &&
      matchesSearch(
        {
          titulo: a.titulo ?? undefined,
          fabricante: a.fabricante,
          modelo: a.modelo,
          cidade: a.cidade ?? undefined,
        },
        search,
      ),
  );
  const clientes = itens.reduce((t, a) => t + (a.valorCliente ?? 0), 0);
  const site = itens.reduce((t, a) => t + (precoEmPromocao(a) ?? a.preco_min ?? 0), 0);
  const ganho = itens.reduce(
    (t, a) =>
      t +
      (a.valorCliente != null && a.preco_min != null
        ? (precoEmPromocao(a) ?? a.preco_min) - a.valorCliente
        : 0),
    0,
  );
  const noAr = itens.filter((a) => a.publicado).length;
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  async function membro(a: Anuncio, add: boolean) {
    await run(async () => {
      if (!form.id) return;
      await membership({ data: { projetoId: form.id, equipmentId: a.id, adicionar: add } });
      onChange({
        ...form,
        equipmentIds: add
          ? [...form.equipmentIds, a.id]
          : form.equipmentIds.filter((id) => id !== a.id),
        ...(!add && form.capa_equipment_id === a.id ? { capa_equipment_id: null } : {}),
      });
      setSelected((s) => s.filter((id) => id !== a.id));
    });
  }
  async function publicar(ids: string[], publicado: boolean) {
    await run(async () => {
      for (const id of ids) await publish({ data: { id, publicado } });
      toast.success("Situação atualizada");
    });
  }
  async function applyBulk(decisao?: DecisaoReducao) {
    const pct = lerPercentual(percent);
    if (pct == null || (bulk === "reduzir" && (pct <= 0 || pct >= 100))) {
      toast.error("Informe um percentual válido.");
      return;
    }
    const rows = itens.filter((a) => selected.includes(a.id));
    if (bulk === "comissao" && rows.some((a) => a.valorCliente == null)) {
      toast.error("Preencha o valor do cliente de todos os anúncios selecionados.");
      return;
    }
    if (bulk === "reduzir" && rows.some((a) => a.preco_min == null)) {
      toast.error("Selecione apenas anúncios com preço informado.");
      return;
    }
    const items = rows.map((a) => ({
      id: a.id,
      preco_min:
        bulk === "reduzir"
          ? reduzirPrecoPercentual(a.preco_min ?? 0, pct)
          : precoComNovaComissao(a.valorCliente, pct),
      ...(bulk === "comissao"
        ? { precificacao: { valor_cliente: a.valorCliente, comissao_pct: pct } }
        : {}),
      reducao: decisao,
    }));
    if (
      !decisao &&
      items.some((i) => {
        const a = rows.find((r) => r.id === i.id);
        return a && i.preco_min != null && precisaConfirmarReducao(a, i.preco_min);
      })
    ) {
      setConfirm(true);
      return;
    }
    await run(async () => {
      await price({ data: { items } });
      setBulk(null);
      setConfirm(false);
      setPercent("");
      toast.success("Preços atualizados");
    });
  }
  function priceDisplay(a: Anuncio) {
    const promo = precoEmPromocao(a);
    return (
      <p className="flex flex-wrap items-baseline gap-2 text-sm font-semibold text-graphite">
        {(promo != null || temPrecoReduzido(a)) && (
          <del className="text-xs font-normal text-metal">
            {formatarPreco(promo != null ? (a.preco_min ?? 0) : (a.preco_anterior ?? 0))}
          </del>
        )}
        <span className={temPrecoReduzido(a) ? "text-price-reduced" : ""}>{textoPreco(a)}</span>
      </p>
    );
  }
  function info(a: Anuncio) {
    const final = precoEmPromocao(a) ?? a.preco_min;
    return (
      <p className="break-words text-xs text-metal">
        Cliente {a.valorCliente == null ? "—" : formatarPreco(a.valorCliente)} ·{" "}
        {a.comissaoPct == null ? "—" : `${formatarPercentual(a.comissaoPct)}%`} · ganho{" "}
        {a.valorCliente != null && final != null ? formatarPreco(final - a.valorCliente) : "—"}
      </p>
    );
  }
  function controls(a: Anuncio) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2 text-xs text-metal">
          <Switch
            aria-label={`Publicação de ${a.titulo}`}
            checked={a.publicado}
            disabled={busy}
            onCheckedChange={(v) => void publicar([a.id], v)}
          />
          {a.publicado ? "No ar" : a.rascunho ? "Rascunho" : "Fora do ar"}
        </label>
        <Button variant="link" size="sm" disabled={busy} onClick={() => setEditing(a)}>
          Editar preço
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={busy}
          aria-label={`Tirar ${a.titulo} do projeto`}
          onClick={() => void membro(a, false)}
        >
          <X className="h-4 w-4" />
        </Button>
        <BotaoApagar
          pergunta="Tem certeza que deseja apagar este anúncio?"
          detalhe={`${a.titulo ?? "O anúncio"} será removido do site, do painel e de todos os projetos. Não dá para desfazer. (Para só tirar deste projeto, use o X.)`}
          onApagar={() =>
            run(async () => {
              await apagar({ data: { id: a.id } });
              toast.success("Anúncio apagado.");
            })
          }
        />
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-6">
      <header className="space-y-4 border-b border-border pb-5">
        <Button variant="link" className="px-0" onClick={onBack}>
          Projetos
        </Button>
        <div className="flex flex-wrap justify-between gap-4">
          <div>
            <h1 className="break-words text-2xl font-semibold text-graphite">{form.nome}</h1>
            <p className="mt-1 text-sm text-metal">
              {formatLocation("", form.estado ?? "")} · {form.ativa ? "Página do projeto no site" : "Só interno"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onSettings}>
              <Settings className="h-4 w-4" />
              Configurações do projeto
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(linkColecao(form.slug)).then(
                  () => toast.success("Copiado"),
                  () => toast.error("Não foi possível copiar."),
                )
              }
            >
              <Copy className="h-4 w-4" />
              Copiar link
            </Button>
            {form.id && (
              <Button asChild>
                <Link
                  to="/admin/equipamentos"
                  search={{
                    projeto: form.id,
                    voltarProjeto: form.id,
                    ...(form.estado ? { estado: form.estado } : {}),
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Novo anúncio neste projeto
                </Link>
              </Button>
            )}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-4 text-sm lg:grid-cols-5">
          {[
            ["Valor dos clientes", formatarPreco(clientes)],
            ["Preço no site", formatarPreco(site)],
            ["Ganho", formatarPreco(ganho)],
            ["No ar", String(noAr)],
            ["Fora do ar", String(itens.length - noAr)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-metal">{label}</dt>
              <dd className="mt-1 font-semibold text-graphite">{value}</dd>
            </div>
          ))}
        </dl>
      </header>
      <div
        className={
          view === "detalhado"
            ? "min-w-0"
            : "grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
        }
      >
        <section className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-graphite">No projeto ({itens.length})</h2>
            <div className="flex gap-1" role="group" aria-label="Visualização">
              <Button
                size="sm"
                variant={view === "catalogo" ? "default" : "outline"}
                onClick={() => setView("catalogo")}
              >
                <LayoutGrid className="h-4 w-4" />
                Catálogo
              </Button>
              <Button
                size="sm"
                variant={view === "lista" ? "default" : "outline"}
                onClick={() => setView("lista")}
              >
                <List className="h-4 w-4" />
                Lista
              </Button>
              {form.clienteId && (
                <Button
                  size="sm"
                  variant={view === "detalhado" ? "default" : "outline"}
                  onClick={() => setView("detalhado")}
                >
                  <LayoutList className="h-4 w-4" />
                  Detalhado
                </Button>
              )}
            </div>
          </div>
          {view === "detalhado" && form.clienteId && form.id && (
            <VisaoProjeto id={form.clienteId} voltarProjeto={form.id} somenteIds={form.equipmentIds} />
          )}
          {view === "lista" && (
            <div className="mb-4 flex flex-wrap items-center gap-2 border-y border-border py-3">
              <Checkbox
                aria-label="Selecionar todos"
                checked={itens.length > 0 && itens.every((a) => selected.includes(a.id))}
                onCheckedChange={(v) => setSelected(v ? itens.map((a) => a.id) : [])}
              />
              <span className="text-xs text-metal">
                {selected.filter((id) => form.equipmentIds.includes(id)).length} selecionados
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !selected.length}
                onClick={() => void publicar(selected, false)}
              >
                Tirar do ar
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !selected.length}
                onClick={() => void publicar(selected, true)}
              >
                Pôr no ar
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !selected.length}
                onClick={() => {
                  setBulk("reduzir");
                  setPercent("");
                }}
              >
                Reduzir preço em %
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !selected.length}
                onClick={() => {
                  setBulk("comissao");
                  setPercent("");
                }}
              >
                Mudar comissão
              </Button>
            </div>
          )}
          {view !== "detalhado" && itens.length === 0 && (
            <p className="py-8 text-sm text-metal">Nenhum anúncio neste projeto.</p>
          )}
          {view !== "detalhado" && (
          <div
            className={
              view === "catalogo"
                ? "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3"
                : "divide-y divide-border"
            }
          >
            {itens.map((a) =>
              view === "catalogo" ? (
                <article
                  key={a.id}
                  className="min-w-0 overflow-hidden rounded-lg border border-border bg-card"
                >
                  <Link
                    to="/admin/equipamentos"
                    search={{ id: a.id, ...(form.id ? { voltarProjeto: form.id } : {}) }}
                    aria-label={`Editar ${a.titulo ?? "anúncio"}`}
                    className="block aspect-[4/3] bg-muted"
                  >
                    {a.capaUrl && (
                      <img
                        src={a.capaUrl}
                        alt={a.titulo ?? ""}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    )}
                  </Link>
                  <div className="space-y-2 p-3">
                    <h3 className="break-words text-sm font-semibold text-graphite">
                      <Link to="/admin/equipamentos" search={{ id: a.id, ...(form.id ? { voltarProjeto: form.id } : {}) }} className="hover:underline">
                        {a.titulo || `${a.fabricante} ${a.modelo}`}
                      </Link>
                    </h3>
                    {priceDisplay(a)}
                    {info(a)}
                    {controls(a)}
                  </div>
                </article>
              ) : (
                <article key={a.id} className="flex min-w-0 flex-wrap items-center gap-3 py-3">
                  <Checkbox
                    aria-label={`Selecionar ${a.titulo}`}
                    checked={selected.includes(a.id)}
                    onCheckedChange={(v) =>
                      setSelected((s) => (v ? [...s, a.id] : s.filter((id) => id !== a.id)))
                    }
                  />
                  {a.capaUrl && (
                    <Link to="/admin/equipamentos" search={{ id: a.id, ...(form.id ? { voltarProjeto: form.id } : {}) }} className="shrink-0">
                      <img
                        src={a.capaUrl}
                        alt=""
                        className="h-14 w-16 shrink-0 rounded-lg object-cover"
                      />
                    </Link>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="break-words text-sm font-semibold text-graphite">
                      <Link to="/admin/equipamentos" search={{ id: a.id, ...(form.id ? { voltarProjeto: form.id } : {}) }} className="hover:underline">
                        {a.titulo || `${a.fabricante} ${a.modelo}`}
                      </Link>
                    </h3>
                    {priceDisplay(a)}
                    {info(a)}
                  </div>
                  {controls(a)}
                </article>
              ),
            )}
          </div>
          )}
        </section>
        {view !== "detalhado" && (
        <aside className="min-w-0 space-y-3 border-t border-border pt-5 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
          <h2 className="font-semibold text-graphite">Adicionar ao projeto</h2>
          <Input
            aria-label="Buscar anúncios para adicionar"
            placeholder="Buscar anúncios"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant={!theme ? "default" : "outline"} onClick={() => setTheme("")}>
              Todos
            </Button>
            {THEMES.map((t) => (
              <Button
                key={t}
                className="h-auto whitespace-normal text-left text-xs"
                size="sm"
                variant={theme === t ? "default" : "outline"}
                onClick={() => setTheme(t)}
              >
                {t}
              </Button>
            ))}
          </div>
          <div className="max-h-[70dvh] divide-y divide-border overflow-y-auto">
            {adicionar.map((a) => (
              <article key={a.id} className="flex min-w-0 items-center gap-2 py-3">
                {a.capaUrl && (
                  <img
                    src={a.capaUrl}
                    alt=""
                    className="h-12 w-14 shrink-0 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-xs font-medium text-graphite">
                    {a.titulo || `${a.fabricante} ${a.modelo}`}
                  </h3>
                  <p className="mt-1 break-words text-[11px] text-metal">
                    {[a.setores[0], dadosTecnicos(a.tecnicos).capacidade]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <Button
                    variant="link"
                    size="sm"
                    className="px-0"
                    disabled={busy}
                    onClick={() => void membro(a, true)}
                  >
                    <Plus className="h-3 w-3" />
                    Adicionar
                  </Button>
                </div>
              </article>
            ))}
            {!adicionar.length && (
              <p className="py-6 text-sm text-metal">Nenhum anúncio encontrado.</p>
            )}
          </div>
        </aside>
        )}
      </div>
      {editing && (
        <QuickPriceDialog
          key={editing.id}
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
      <Dialog
        open={bulk != null}
        onOpenChange={(o) => {
          if (!o && !busy) {
            setBulk(null);
            setConfirm(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm
                ? "Mostrar como preço reduzido no site?"
                : bulk === "reduzir"
                  ? "Reduzir preço em %"
                  : "Mudar comissão"}
            </DialogTitle>
            <DialogDescription>{selected.length} anúncios selecionados</DialogDescription>
          </DialogHeader>
          {confirm ? (
            <DialogFooter>
              <Button disabled={busy} variant="outline" onClick={() => void applyBulk("nao")}>
                Não
              </Button>
              <Button disabled={busy} onClick={() => void applyBulk("sim")}>
                Sim
              </Button>
            </DialogFooter>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void applyBulk();
              }}
            >
              <Label htmlFor="bulk-pct">
                {bulk === "reduzir" ? "Redução (%)" : "Comissão (%)"}
              </Label>
              <Input
                id="bulk-pct"
                inputMode="decimal"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
              <DialogFooter>
                <Button disabled={busy} type="submit">
                  Aplicar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
