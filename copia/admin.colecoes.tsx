import { ProjectWorkspace } from "@/components/admin/ProjectWorkspace";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, MoreHorizontal, Plus, Save, Trash2 } from "lucide-react";
import { regioes, ufs } from "@/data/equipment";
import { SelectGroup, SelectLabel } from "@/components/ui/select";
import { toast } from "sonner";
import { deleteColecao, listAdminColecoes, saveColecao, type ColecaoInput } from "@/lib/colecoes.functions";
import { listAdminAnuncios } from "@/lib/equipments.functions";
import { listClientes, saveCliente, setClienteProjeto } from "@/lib/clientes.functions";
import { linkColecao, slugColecao } from "@/lib/colecoes";
import { matchesSearch } from "@/lib/search-term";
import { formatarPercentual, lerPercentual } from "@/lib/comissao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const collectionOptions = queryOptions({
  queryKey: ["admin-colecoes"],
  queryFn: () => listAdminColecoes(),
});
const equipmentOptions = queryOptions({
  queryKey: ["admin-anuncios", "com-rascunhos"],
  // Projeto pode existir sem estar no ar: rascunhos também entram.
  queryFn: () => listAdminAnuncios({ data: { incluirRascunhos: true } }),
});
const empty: ColecaoInput = {
  nome: "",
  slug: "",
  descricao: "",
  capa_equipment_id: null,
  estado: "",
  ativa: false,
  mostrar_na_home: false,
  ordem: 0,
  equipmentIds: [],
};
type ColecaoAdmin = Awaited<ReturnType<typeof listAdminColecoes>>[number];
function paraForm(c: ColecaoAdmin): ColecaoInput {
  return {
    id: c.id,
    nome: c.nome,
    slug: c.slug,
    descricao: c.descricao ?? "",
    capa_equipment_id: c.capa_equipment_id,
    estado: c.estado ?? "",
    ativa: c.ativa,
    mostrar_na_home: c.mostrar_na_home,
    ordem: c.ordem,
    equipmentIds: c.colecao_equipments.map((e) => e.equipment_id),
    comissao_padrao_pct: c.comissao_padrao_pct,
    clienteId: c.cliente_colecoes?.[0]?.cliente_id ?? null,
  };
}
export const Route = createFileRoute("/_authenticated/admin/colecoes")({
  // ?abrir=<id do projeto>: abre direto a tela do projeto (ex.: ao voltar do editor de anúncio).
  validateSearch: (search: Record<string, unknown>): { abrir?: string } =>
    typeof search["abrir"] === "string" && /^[0-9a-f-]{36}$/i.test(search["abrir"])
      ? { abrir: search["abrir"] }
      : {},
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(collectionOptions),
      context.queryClient.ensureQueryData(equipmentOptions),
    ]),
  head: () => ({
    meta: [
      { title: "Projetos — Conecta Ativos" },
      { name: "description", content: "Gestão dos projetos de equipamentos da Conecta Ativos." },
      { property: "og:title", content: "Projetos — Conecta Ativos" },
      { property: "og:description", content: "Gestão dos projetos de equipamentos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminColecoes,
});

function AdminColecoes() {
  const { data: colecoes } = useSuspenseQuery(collectionOptions);
  const { data: anuncios } = useSuspenseQuery(equipmentOptions);
  const { abrir: abrirId } = Route.useSearch();
  const navegar = useNavigate();
  const [form, setForm] = useState<ColecaoInput | null>(() => {
    const c = abrirId ? colecoes.find((x) => x.id === abrirId) : undefined;
    return c ? paraForm(c) : null;
  });
  const [search, setSearch] = useState("");
  const [filtro, setFiltro] = useState<"todos" | "site" | "interno">("todos");
  const [buscaProj, setBuscaProj] = useState("");
  const [verSemProjeto, setVerSemProjeto] = useState(false);
  const [menuProjeto, setMenuProjeto] = useState<string | null>(null);
  const [comissaoTxt, setComissaoTxt] = useState(
    form?.comissao_padrao_pct == null ? "" : formatarPercentual(form.comissao_padrao_pct),
  );
  const abrir = (f: ColecaoInput) => {
    setForm(f);
    setSettings(!f.id);
    setSearch("");
    setClienteSel(f.clienteId ?? "");
    setNovoCliente("");
    setNovoContato("");
    setComissaoTxt(f.comissao_padrao_pct == null ? "" : formatarPercentual(f.comissao_padrao_pct));
  };
  const [settings, setSettings] = useState(false);
  const [snapshot, setSnapshot] = useState<ColecaoInput | null>(null);
  const fecharConfig = () => {
    setSettings(false);
    if (!form?.id) setForm(null);
    else if (snapshot) {
      setForm(snapshot);
      setComissaoTxt(
        snapshot.comissao_padrao_pct == null
          ? ""
          : formatarPercentual(snapshot.comissao_padrao_pct),
      );
    }
  };
  const [saving, setSaving] = useState(false);
  const salvar = useServerFn(saveColecao);
  const buscarClientes = useServerFn(listClientes);
  const criarCliente = useServerFn(saveCliente);
  const vincularCliente = useServerFn(setClienteProjeto);
  const clientes = useQuery({
    queryKey: ["admin-clientes"],
    queryFn: () => buscarClientes(),
  });
  const [clienteSel, setClienteSel] = useState(form?.clienteId ?? "");
  const [novoCliente, setNovoCliente] = useState("");
  const [novoContato, setNovoContato] = useState("");
  const queryClient = useQueryClient();
  const update = (values: Partial<ColecaoInput>) => setForm((f) => (f ? { ...f, ...values } : f));
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-colecoes"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-anuncios"] }),
      queryClient.invalidateQueries({ queryKey: ["catalogo"] }),
    ]);
  };
  const apagarFn = useServerFn(deleteColecao);
  const [apagando, setApagando] = useState<{ id: string; nome: string; total: number } | null>(null);
  const [confirmacao, setConfirmacao] = useState("");
  async function apagarProjeto() {
    if (!apagando) return;
    setSaving(true);
    try {
      const r = await apagarFn({ data: { id: apagando.id, apagarAnuncios: true } });
      await refresh();
      toast.success(
        `Projeto apagado. ${r.apagados} ${r.apagados === 1 ? "anúncio apagado" : "anúncios apagados"}` +
          (r.mantidos ? `; ${r.mantidos} ficaram porque estão em outro projeto.` : "."),
      );
      setApagando(null);
      setConfirmacao("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível apagar o projeto.");
    } finally {
      setSaving(false);
    }
  }
  const emProjeto = new Set(colecoes.flatMap((c) => c.colecao_equipments.map((e) => e.equipment_id)));
  // Anúncio que já está em outro projeto não aparece para ser adicionado a este.
  const emOutroProjeto = (id: string) =>
    colecoes.some((c) => c.id !== form?.id && c.colecao_equipments.some((e) => e.equipment_id === id));
  const semProjeto = anuncios.filter((a) => a.publicado && a.status !== "vendido" && !emProjeto.has(a.id));
  const nomesClientes = new Map((clientes.data ?? []).map((x) => [x.id, x.nome] as const));
  const clienteDoProjeto = (c: ColecaoAdmin) => {
    const id = c.cliente_colecoes?.[0]?.cliente_id;
    return id ? (nomesClientes.get(id) ?? "") : "";
  };
  const capaDoProjeto = (c: ColecaoAdmin) => {
    const ids = new Set(c.colecao_equipments.map((e) => e.equipment_id));
    const escolhida = c.capa_equipment_id
      ? anuncios.find((a) => a.id === c.capa_equipment_id)
      : undefined;
    return escolhida?.capaUrl ?? anuncios.find((a) => ids.has(a.id) && a.capaUrl)?.capaUrl ?? null;
  };
  async function save(values: ColecaoInput, doFormulario = false) {
    setSaving(true);
    try {
      if (!doFormulario) {
        // Atalhos da lista (ex.: "Deixar só interno"): não mexem no cliente nem no nome.
        await salvar({ data: values });
        await refresh();
        toast.success("Projeto salvo");
        return;
      }
      // Cliente dono dos equipamentos: escolhido na lista ou criado aqui.
      let clienteId = clienteSel && clienteSel !== "novo" ? clienteSel : null;
      let clienteNome = clientes.data?.find((c) => c.id === clienteId)?.nome ?? "";
      if (clienteSel === "novo") {
        clienteNome = novoCliente.trim();
        if (!clienteNome) throw new Error("Informe a empresa do novo cliente.");
        const r = await criarCliente({
          data: {
            values: {
              nome: clienteNome,
              cnpj: null,
              contato_nome: novoContato.trim() || null,
              telefone: null,
              email: null,
              endereco: null,
              cidade: null,
              estado: null,
              observacoes: null,
              status: "Aprovado",
              tipo: "Vendedor",
              origem: null,
            },
          },
        });
        clienteId = r.id;
      }
      // Projeto só interno: o nome é o do cliente (não aparece no site).
      if (!values.ativa) {
        const nome = clienteNome || values.nome.trim();
        if (!nome) throw new Error("Escolha o cliente.");
        values = {
          ...values,
          nome,
          mostrar_na_home: false,
          slug: values.id ? values.slug : slugColecao(nome),
        };
      }
      const result = await salvar({ data: values });
      const projetoId = String(result.id);
      if (values.clienteId && values.clienteId !== clienteId)
        await vincularCliente({ data: { clienteId: values.clienteId, colecaoId: projetoId, vincular: false } });
      if (clienteId && clienteId !== values.clienteId)
        await vincularCliente({ data: { clienteId, colecaoId: projetoId, vincular: true } });
      values = { ...values, clienteId };
      setClienteSel(clienteId ?? "");
      setNovoCliente("");
      setNovoContato("");
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["admin-clientes"] })]);
      if (form) setForm({ ...values, id: projetoId });
      setSettings(false);
      toast.success("Projeto salvo");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o projeto.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="min-w-0">
      {!form && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-graphite">Projetos</h1>
          <Button onClick={() => abrir({ ...empty })}>
            <Plus className="h-4 w-4" />
            Novo projeto
          </Button>
        </div>
      )}
      {form ? (
        <>
          {form.id && (
            <ProjectWorkspace
              form={form}
              anuncios={anuncios.filter((a) => form.equipmentIds.includes(a.id) || !emOutroProjeto(a.id))}
              onChange={setForm}
              onSettings={() => {
                setSnapshot(form);
                setSettings(true);
              }}
              onBack={() => {
                setForm(null);
                if (abrirId) void navegar({ to: "/admin/colecoes", search: {}, replace: true });
              }}
              refresh={refresh}
            />
          )}
          <Dialog
            open={settings}
            onOpenChange={(o) => {
              if (!saving && !o) fecharConfig();
            }}
          >
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>{form.id ? "Configurações do projeto" : "Novo projeto"}</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void save({ ...form, comissao_padrao_pct: lerPercentual(comissaoTxt) }, true);
                }}
                className="space-y-5"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label>Cliente (proprietário dos equipamentos)</Label>
                    <Select value={clienteSel || "nenhum"} onValueChange={(v) => setClienteSel(v === "nenhum" ? "" : v)}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={clientes.isLoading ? "Carregando..." : "Escolha o cliente"} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="nenhum">Sem cliente</SelectItem>
                        <SelectItem value="novo">+ Novo cliente</SelectItem>
                        {(clientes.data ?? []).map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.contato_nome ? `${c.nome} · ${c.contato_nome}` : c.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {clienteSel === "novo" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="colecao-novo-cliente">Empresa</Label>
                      <Input
                        id="colecao-novo-cliente"
                        required
                        value={novoCliente}
                        onChange={(e) => setNovoCliente(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="colecao-novo-contato">Contato</Label>
                      <Input
                        id="colecao-novo-contato"
                        value={novoContato}
                        onChange={(e) => setNovoContato(e.target.value)}
                      />
                    </div>
                  </div>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={form.ativa}
                    onCheckedChange={(v) => update({ ativa: v, ...(v ? {} : { mostrar_na_home: false }) })}
                  />
                  Mostrar como projeto no site
                  <span className="text-xs text-metal">
                    {form.ativa ? "(página própria com nome do projeto)" : "(só interno: anúncios aparecem soltos)"}
                  </span>
                </label>
                {form.ativa && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="colecao-nome">Nome do projeto</Label>
                    <Input
                      id="colecao-nome"
                      required
                      value={form.nome}
                      onChange={(e) =>
                        update({
                          nome: e.target.value,
                          ...(!form.id && form.slug === slugColecao(form.nome)
                            ? { slug: slugColecao(e.target.value) }
                            : {}),
                        })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="colecao-slug">Endereço do projeto</Label>
                    <Input
                      id="colecao-slug"
                      required
                      value={form.slug}
                      onChange={(e) => update({ slug: slugColecao(e.target.value) })}
                    />
                  </div>
                </div>
                )}
                <div>
                  <Label>Estado ou região (opcional)</Label>
                  <Select
                    value={form.estado || "nenhum"}
                    onValueChange={(v) => update({ estado: v === "nenhum" ? "" : v })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Escolha a UF ou a região" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nenhum">Não informar</SelectItem>
                      <SelectGroup>
                        <SelectLabel>Região</SelectLabel>
                        {regioes.map((r) => (
                          <SelectItem key={r} value={r}>{`Região ${r}`}</SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>Estado (UF)</SelectLabel>
                        {ufs.map((uf) => (
                          <SelectItem key={uf} value={uf}>
                            {uf}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      {form.estado &&
                        !ufs.includes(form.estado as (typeof ufs)[number]) &&
                        !regioes.includes(form.estado as (typeof regioes)[number]) && (
                          <SelectItem value={form.estado}>{form.estado} (atual)</SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="max-w-xs">
                  <Label htmlFor="colecao-comissao">Comissão padrão (%)</Label>
                  <Input
                    id="colecao-comissao"
                    inputMode="decimal"
                    placeholder="Ex.: 8,5"
                    value={comissaoTxt}
                    onChange={(e) => setComissaoTxt(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-metal">Só você vê.</p>
                </div>
                <div>
                  <Label htmlFor="colecao-descricao">Descrição curta (opcional)</Label>
                  <Textarea
                    id="colecao-descricao"
                    value={form.descricao}
                    onChange={(e) => update({ descricao: e.target.value })}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      disabled={!form.ativa}
                      checked={form.mostrar_na_home}
                      onCheckedChange={(v) => update({ mostrar_na_home: v })}
                    />
                    Mostrar na Home
                  </label>
                  <div>
                    <Label htmlFor="colecao-ordem">Ordem</Label>
                    <Input
                      id="colecao-ordem"
                      type="number"
                      className="w-24"
                      value={form.ordem}
                      onChange={(e) => update({ ordem: Number(e.target.value) })}
                    />
                  </div>
                </div>
                <div>
                  <Label>Foto de capa (opcional)</Label>
                  <Select
                    value={form.capa_equipment_id ?? "nenhuma"}
                    onValueChange={(v) => update({ capa_equipment_id: v === "nenhuma" ? null : v })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nenhuma">Sem capa</SelectItem>
                      {anuncios
                        .filter((a) => form.equipmentIds.includes(a.id) && a.capaUrl)
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.titulo || `${a.fabricante} ${a.modelo}`}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {form.capa_equipment_id && (
                    <img
                      src={anuncios.find((a) => a.id === form.capa_equipment_id)?.capaUrl ?? ""}
                      alt="Capa do projeto"
                      className="mt-3 h-32 w-44 rounded-lg object-contain"
                    />
                  )}
                </div>
                {!form.id && (
                  <div>
                    <Label htmlFor="colecao-busca">
                      Anúncios do projeto ({form.equipmentIds.length})
                    </Label>
                    <Input
                      id="colecao-busca"
                      placeholder="Buscar por título, fabricante, modelo ou cidade"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <div className="mt-3 max-h-96 space-y-1 overflow-y-auto divide-y divide-border">
                      {anuncios
                    .filter((a) => !emOutroProjeto(a.id))
                        .filter((a) =>
                          matchesSearch(
                            {
                              titulo: a.titulo ?? undefined,
                              fabricante: a.fabricante,
                              modelo: a.modelo,
                              cidade: a.cidade ?? undefined,
                            },
                            search,
                          ),
                        )
                        .map((a) => (
                          <label
                            key={a.id}
                            className="flex min-w-0 items-center gap-3 py-3 text-sm"
                          >
                            <Checkbox
                              checked={form.equipmentIds.includes(a.id)}
                              onCheckedChange={(v) =>
                                update({
                                  equipmentIds: v
                                    ? [...form.equipmentIds, a.id]
                                    : form.equipmentIds.filter((id) => id !== a.id),
                                  ...(!v && form.capa_equipment_id === a.id
                                    ? { capa_equipment_id: null }
                                    : {}),
                                })
                              }
                            />
                            {a.capaUrl && (
                              <img
                                src={a.capaUrl}
                                alt=""
                                className="h-12 w-16 rounded-lg object-cover"
                              />
                            )}
                            <span className="min-w-0 break-words">
                              {a.titulo || `${a.fabricante} ${a.modelo}`}
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}
                <div className="sticky bottom-0 flex gap-3 border-t border-border bg-background py-3">
                  <Button disabled={saving} type="submit">
                    <Save className="h-4 w-4" />
                    {saving ? "Salvando..." : "Salvar projeto"}
                  </Button>
                  <Button variant="outline" type="button" disabled={saving} onClick={fecharConfig}>
                    Cancelar
                  </Button>
                  {form.id && (
                    <Button asChild variant="ghost" type="button">
                      <Link
                        to="/admin/equipamentos"
                        search={{
                          projeto: form.id,
                          ...(form.estado ? { estado: form.estado } : {}),
                        }}
                      >
                        <Plus className="h-4 w-4" />
                        Novo anúncio neste projeto
                      </Link>
                    </Button>
                  )}
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <>
        {(() => {
            const norm = (s: string) =>
              s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
            const termo = norm(buscaProj.trim());
            const visiveis = colecoes.filter(
              (c) =>
                (filtro === "todos" || (filtro === "site" ? c.ativa : !c.ativa)) &&
                (!termo || norm(`${c.nome} ${clienteDoProjeto(c)}`).includes(termo)),
            );
            const noSite = colecoes.filter((c) => c.ativa).length;
            const filtros: Array<[typeof filtro, string]> = [
              ["todos", `Todos (${colecoes.length})`],
              ["site", `No site (${noSite})`],
              ["interno", `Só interno (${colecoes.length - noSite})`],
            ];
            return (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-3">
                  <div
                    className="flex rounded-2xl border border-border p-0.5 text-sm"
                    role="radiogroup"
                    aria-label="Filtrar projetos"
                  >
                    {filtros.map(([k, rotulo]) => (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={filtro === k}
                        onClick={() => setFiltro(k)}
                        className={cn(
                          "rounded-xl px-3 py-1.5 font-medium",
                          filtro === k
                            ? "bg-primary text-primary-foreground"
                            : "text-metal hover:text-graphite",
                        )}
                      >
                        {rotulo}
                      </button>
                    ))}
                  </div>
                  <Input
                    value={buscaProj}
                    onChange={(e) => setBuscaProj(e.target.value)}
                    placeholder="Buscar cliente ou projeto"
                    aria-label="Buscar cliente ou projeto"
                    className="max-w-xs rounded-xl"
                  />
                </div>
                {visiveis.length === 0 && (
                  <p className="py-10 text-center text-sm text-metal">Nenhum projeto encontrado.</p>
                )}
                <div className="grid gap-3 lg:grid-cols-2">
                  {visiveis.map((c) => {
                    const cli = clienteDoProjeto(c);
                    const capa = capaDoProjeto(c);
                    const rotuloNome = c.ativa ? "Nome no site" : "Nome do projeto";
                    return (
                      <div
                        key={c.id}
                        className="flex min-w-0 gap-4 rounded-3xl border border-border bg-surface p-4"
                      >
                        {capa ? (
                          <img
                            src={capa}
                            alt=""
                            loading="lazy"
                            className="h-20 w-20 shrink-0 rounded-2xl bg-muted object-cover"
                          />
                        ) : (
                          <div className="h-20 w-20 shrink-0 rounded-2xl bg-muted" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-xs font-medium",
                                c.ativa ? "bg-primary/10 text-primary" : "bg-muted text-metal",
                              )}
                            >
                              {c.ativa ? "No site como projeto" : "Só interno"}
                            </span>
                            {c.mostrar_na_home && (
                              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-metal">
                                Home
                              </span>
                            )}
                            <span className="text-xs text-metal">
                              {c.colecao_equipments.length} anúncios
                            </span>
                          </div>
                          <h2 className="mt-1.5 truncate text-base font-semibold text-graphite">
                            {cli || c.nome}
                          </h2>
                          <p className="truncate text-sm text-metal">
                            {!cli
                              ? "Projeto por tema · sem cliente"
                              : cli === c.nome
                                ? `${rotuloNome}: igual ao cliente`
                                : `${rotuloNome}: ${c.nome}`}
                          </p>
                          <div className="relative mt-2 flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              className="h-8 rounded-full"
                              onClick={() => abrir(paraForm(c))}
                            >
                              Abrir
                            </Button>
                            {c.cliente_colecoes?.[0]?.cliente_id && (
                              <Button asChild size="sm" variant="outline" className="h-8 rounded-full">
                                <Link
                                  to="/admin/clientes/$id/visao"
                                  params={{ id: c.cliente_colecoes[0].cliente_id }}
                                >
                                  Visão
                                </Link>
                              </Button>
                            )}
                            {c.ativa && (
                              <Button asChild size="sm" variant="outline" className="h-8 rounded-full">
                                <Link to="/projeto/$slug" params={{ slug: c.slug }}>
                                  Ver no site
                                </Link>
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 rounded-full"
                              onClick={() =>
                                void navigator.clipboard.writeText(linkColecao(c.slug)).then(
                                  () => toast.success("Copiado"),
                                  () => toast.error("Não foi possível copiar."),
                                )
                              }
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copiar link
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 rounded-full px-2 text-metal"
                              aria-label={`Mais opções de ${cli || c.nome}`}
                              aria-expanded={menuProjeto === c.id}
                              onClick={() => setMenuProjeto(menuProjeto === c.id ? null : c.id)}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                            {menuProjeto === c.id && (
                              <div className="absolute left-0 top-full z-20 mt-1 grid min-w-[15rem] gap-1 rounded-2xl border border-border bg-background p-1.5 shadow-lg">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => {
                                    setMenuProjeto(null);
                                    void save({
                                      id: c.id,
                                      nome: c.nome,
                                      slug: c.slug,
                                      descricao: c.descricao ?? "",
                                      capa_equipment_id: c.capa_equipment_id,
                                      estado: c.estado ?? "",
                                      ativa: !c.ativa,
                                      mostrar_na_home: c.mostrar_na_home,
                                      ordem: c.ordem,
                                      equipmentIds: c.colecao_equipments.map((e) => e.equipment_id),
                                    });
                                  }}
                                  className="rounded-xl px-3 py-2 text-left text-sm text-graphite hover:bg-muted"
                                >
                                  {c.ativa ? "Deixar só interno" : "Mostrar como projeto no site"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuProjeto(null);
                                    setConfirmacao("");
                                    setApagando({
                                      id: c.id,
                                      nome: c.nome,
                                      total: c.colecao_equipments.length,
                                    });
                                  }}
                                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-destructive hover:bg-muted"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Apagar projeto
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {semProjeto.length > 0 && (
                  <div className="mt-6 rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-3 text-sm text-graphite">
                    <button
                      type="button"
                      onClick={() => setVerSemProjeto((v) => !v)}
                      className="text-left"
                    >
                      <span className="font-semibold">
                        {semProjeto.length}{" "}
                        {semProjeto.length === 1
                          ? "anúncio no site sem projeto"
                          : "anúncios no site sem projeto"}
                      </span>{" "}
                      <span className="text-primary">· {verSemProjeto ? "Esconder lista" : "Ver lista"}</span>
                    </button>
                    {verSemProjeto && (
                      <>
                        <p className="mt-1 text-xs text-metal">
                          Para incluir, abra o projeto e marque o anúncio, ou crie um Novo projeto.
                        </p>
                        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                          {semProjeto.map((a) => (
                            <li key={a.id} className="truncate">
                              · {a.titulo || `${a.fabricante} ${a.modelo}`}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
              </>
            );
          })()}
        <Dialog open={!!apagando} onOpenChange={(o) => !o && setApagando(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Apagar projeto</DialogTitle>
            </DialogHeader>
            {apagando && (
              <div className="space-y-3 text-sm">
                <p>
                  Isso apaga o projeto <strong>{apagando.nome}</strong> e{" "}
                  <strong>
                    {apagando.total === 1 ? "o 1 anúncio" : `os ${apagando.total} anúncios`}
                  </strong>{" "}
                  que {apagando.total === 1 ? "está" : "estão"} dentro dele (fotos, preços e dados). Anúncio que também estiver em outro projeto não é apagado.
                </p>
                <p className="font-medium text-destructive">Não tem como desfazer.</p>
                <label className="block space-y-1">
                  <span className="text-metal">Para confirmar, digite APAGAR</span>
                  <Input value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
                </label>
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    disabled={saving || confirmacao.trim().toUpperCase() !== "APAGAR"}
                    onClick={() => void apagarProjeto()}
                  >
                    <Trash2 className="h-4 w-4" />
                    {saving ? "Apagando..." : "Apagar projeto e anúncios"}
                  </Button>
                  <Button variant="outline" onClick={() => setApagando(null)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
        </>
      )}
    </div>
  );
}
