import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  FileUp,
  MessageCircle,
  Trash2,
  Folders,
  ImageIcon,
  LayoutList,
  Link2,
  ListPlus,
  Loader2,
  Plus,
  Save,
  Search,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EstadoRegiaoSelect } from "@/components/admin/EstadoRegiaoSelect";
import { DisponibilidadeCard } from "@/components/admin/DisponibilidadeCard";
import {
  ORIGEM_CLIENTE,
  STATUS_CLIENTE,
  TIPO_CLIENTE,
  lerLinhasLote,
  type StatusCliente,
  type TipoCliente,
} from "@/lib/clientes";
import {
  createClienteDrafts,
  getCliente,
  publishClienteEquipments,
  saveCliente,
  setClienteEquipment,
  setClienteProjeto,
  unpublishClienteEquipments,
  addClienteHistorico,
  deleteClienteHistorico,
  type ClienteInput,
} from "@/lib/clientes.functions";
import { listAdminAnuncios } from "@/lib/equipments.functions";
import { listAdminColecoes } from "@/lib/colecoes.functions";
import { lerArquivoConversa, linkWhatsApp } from "@/lib/whatsapp-export";
import { formatarPreco } from "@/lib/preco";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./admin.clientes.index";

export const Route = createFileRoute("/_authenticated/admin/clientes/$id")({
  head: () => ({
    meta: [
      { title: "Cliente — Painel Conecta Ativos" },
      { name: "description", content: "Dados do cliente e equipamentos vinculados." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ClientePage,
});

const VAZIO: ClienteInput = {
  nome: "",
  cnpj: null,
  contato_nome: null,
  telefone: null,
  email: null,
  endereco: null,
  cidade: null,
  estado: null,
  observacoes: null,
  status: "Prospecção",
  tipo: "Vendedor",
  origem: null,
  trazido_por: null,
};

type Resultado = {
  publicados: string[];
  pendentes: { id: string; titulo: string; faltas: string[] }[];
};

function ClientePage() {
  const { id } = Route.useParams();
  const novo = id === "novo";
  const navigate = useNavigate();
  const qc = useQueryClient();

  const buscar = useServerFn(getCliente);
  const salvar = useServerFn(saveCliente);
  const criarRascunhos = useServerFn(createClienteDrafts);
  const vincularFn = useServerFn(setClienteEquipment);
  const publicarFn = useServerFn(publishClienteEquipments);
  const despublicarFn = useServerFn(unpublishClienteEquipments);
  const listarAnuncios = useServerFn(listAdminAnuncios);
  const listarProjetos = useServerFn(listAdminColecoes);
  const projetoFn = useServerFn(setClienteProjeto);
  const addHistoricoFn = useServerFn(addClienteHistorico);
  const delHistoricoFn = useServerFn(deleteClienteHistorico);

  const chave = ["admin-cliente", id];
  const { data, isLoading, error } = useQuery({
    queryKey: chave,
    queryFn: () => buscar({ data: { id } }),
    enabled: !novo,
  });

  const [form, setForm] = useState<ClienteInput>(VAZIO);
  const [salvando, setSalvando] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [loteAberto, setLoteAberto] = useState(false);
  const [textoLote, setTextoLote] = useState("");
  const [vincularAberto, setVincularAberto] = useState(false);
  const [projetoAberto, setProjetoAberto] = useState(false);
  const [nota, setNota] = useState("");
  const [buscaHist, setBuscaHist] = useState("");
  const [limiteHist, setLimiteHist] = useState(50);
  const [importando, setImportando] = useState(false);
  const [buscaVincular, setBuscaVincular] = useState("");
  const [confirmar, setConfirmar] = useState<"publicar" | "tirar" | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  // Preenche o formulário só ao abrir o cliente. Recarregar a página por outra ação
  // (vincular, nota, rascunho, voltar à aba) não pode apagar o que ainda não foi salvo.
  const carregado = useRef<string | null>(null);
  useEffect(() => {
    if (data?.cliente && carregado.current !== id) {
      carregado.current = id;
      const c = data.cliente as Partial<ClienteInput>;
      setForm({
        nome: c.nome ?? "",
        cnpj: c.cnpj ?? null,
        contato_nome: c.contato_nome ?? null,
        telefone: c.telefone ?? null,
        email: c.email ?? null,
        endereco: c.endereco ?? null,
        cidade: c.cidade ?? null,
        estado: c.estado ?? null,
        observacoes: c.observacoes ?? null,
        status: c.status ?? "Prospecção",
        tipo: c.tipo ?? "Vendedor",
        origem: c.origem ?? null,
        trazido_por: c.trazido_por ?? null,
      });
    }
  }, [data, id]);

  const anuncios = useQuery({
    queryKey: ["admin-anuncios"],
    queryFn: () => listarAnuncios(),
    enabled: vincularAberto,
  });

  const equipamentos = data?.equipamentos ?? [];
  const projetos = data?.projetos ?? [];
  const todosProjetos = useQuery({
    queryKey: ["admin-colecoes"],
    queryFn: () => listarProjetos(),
    enabled: projetoAberto,
  });
  const projetosLivres = (todosProjetos.data ?? []).filter(
    (p) => !projetos.some((v) => v.id === p.id),
  );

  async function vincularProjeto(colecaoId: string, sim: boolean) {
    try {
      const r = await projetoFn({ data: { clienteId: id, colecaoId, vincular: sim } });
      recarregar();
      toast.success(
        sim
          ? `Projeto vinculado${r.adicionados ? ` (${r.adicionados} anúncio(s) no cliente)` : ""}.`
          : "Projeto desvinculado. Os anúncios continuam no cliente.",
      );
      if (sim) setProjetoAberto(false);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Não foi possível alterar o vínculo do projeto.",
      );
    }
  }
  const vinculados = useMemo(() => new Set(equipamentos.map((e) => e.id)), [equipamentos]);
  const prontos = equipamentos.filter((e) => !e.publicado && e.faltas.length === 0);
  const nSelPublicados = equipamentos.filter((e) => e.publicado && selecionados.has(e.id)).length;
  const nSelRascunhos = equipamentos.filter((e) => !e.publicado && selecionados.has(e.id)).length;

  const set = <K extends keyof ClienteInput>(k: K, v: ClienteInput[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: chave });
    void qc.invalidateQueries({ queryKey: ["admin-clientes"] });
  };

  async function adicionarNota() {
    const texto = nota.trim();
    if (!texto) return;
    try {
      await addHistoricoFn({
        data: {
          clienteId: id,
          origem: "manual",
          itens: [{ data: new Date().toISOString(), autor: null, texto }],
        },
      });
      setNota("");
      recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a nota.");
    }
  }

  async function importarConversa(file: File | undefined) {
    if (!file) return;
    setImportando(true);
    try {
      const itens = await lerArquivoConversa(file);
      if (!itens.length) {
        toast.error("Não encontrei mensagens nesse arquivo. Use “Exportar conversa” do WhatsApp.");
        return;
      }
      const r = await addHistoricoFn({ data: { clienteId: id, origem: "whatsapp", itens } });
      toast.success(
        `${r.inseridos} mensagem(ns) importada(s)${r.repetidos ? `, ${r.repetidos} já estavam salvas` : ""}.`,
      );
      recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível importar a conversa.");
    } finally {
      setImportando(false);
    }
  }

  async function apagarHistorico(hid: string) {
    try {
      await delHistoricoFn({ data: { id: hid } });
      recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível apagar.");
    }
  }

  async function salvarCliente() {
    if (!form.nome.trim()) {
      toast.error("Informe o nome da empresa.");
      return;
    }
    setSalvando(true);
    try {
      const r = await salvar({ data: { ...(novo ? {} : { id }), values: form } });
      toast.success("Cliente salvo.");
      void qc.invalidateQueries({ queryKey: ["admin-clientes"] });
      if (novo) void navigate({ to: "/admin/clientes/$id", params: { id: r.id }, replace: true });
      else recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarUm() {
    setOcupado(true);
    try {
      const r = await criarRascunhos({
        data: { clienteId: id, itens: [{ titulo: "Novo equipamento", descricao: null }] },
      });
      recarregar();
      const novoId = r.ids[0];
      if (novoId) void navigate({ to: "/admin/equipamentos", search: { rascunho: novoId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível criar o rascunho.");
    } finally {
      setOcupado(false);
    }
  }

  async function adicionarLote() {
    const itens = lerLinhasLote(textoLote);
    if (!itens.length) {
      toast.error("Cole ao menos uma linha.");
      return;
    }
    setOcupado(true);
    try {
      const r = await criarRascunhos({ data: { clienteId: id, itens } });
      toast.success(`${r.ids.length} rascunho(s) criado(s).`);
      setTextoLote("");
      setLoteAberto(false);
      recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível criar os rascunhos.");
    } finally {
      setOcupado(false);
    }
  }

  async function vincular(equipmentId: string, sim: boolean) {
    try {
      await vincularFn({ data: { clienteId: id, equipmentId, vincular: sim } });
      if (!sim)
        setSelecionados((s) => {
          const n = new Set(s);
          n.delete(equipmentId);
          return n;
        });
      recarregar();
      toast.success(sim ? "Anúncio vinculado." : "Anúncio desvinculado.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível alterar o vínculo.");
    }
  }

  async function tirarDoArSelecionados() {
    setConfirmar(null);
    setOcupado(true);
    try {
      const r = await despublicarFn({ data: { clienteId: id, ids: [...selecionados] } });
      toast.success(`${r.despublicados.length} anúncio(s) tirado(s) do ar.`);
      setResultado(null);
      setSelecionados(new Set());
      recarregar();
      void qc.invalidateQueries({ queryKey: ["admin-anuncios"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível tirar do ar.");
    } finally {
      setOcupado(false);
    }
  }

  async function publicarSelecionados() {
    setConfirmar(null);
    setOcupado(true);
    try {
      const ids = equipamentos
        .filter((e) => !e.publicado && selecionados.has(e.id))
        .map((e) => e.id);
      const r = await publicarFn({ data: { ids } });
      setResultado(r);
      setSelecionados(new Set());
      recarregar();
      void qc.invalidateQueries({ queryKey: ["admin-anuncios"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível publicar.");
    } finally {
      setOcupado(false);
    }
  }

  const alternar = (eid: string, v: boolean) =>
    setSelecionados((s) => {
      const n = new Set(s);
      if (v) n.add(eid);
      else n.delete(eid);
      return n;
    });

  if (!novo && isLoading)
    return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (!novo && error) return <p className="text-sm text-destructive">{(error as Error).message}</p>;
  if (!novo && !data) return <p className="text-sm text-metal">Cliente não encontrado.</p>;

  const campo = (k: keyof ClienteInput, label: string, tipo = "text") => (
    <div className="min-w-0">
      <Label htmlFor={`cli-${k}`} className="mb-1.5 block text-xs font-medium text-metal">
        {label}
      </Label>
      <Input
        id={`cli-${k}`}
        type={tipo}
        className="h-11 rounded-2xl"
        value={(form[k] as string | null) ?? ""}
        onChange={(e) => set(k, e.target.value as never)}
      />
    </div>
  );

  const termo = buscaVincular.trim().toLowerCase();
  const candidatos = (anuncios.data ?? [])
    .filter((a) => !vinculados.has(a.id))
    .filter(
      (a) =>
        !termo ||
        [a.titulo, a.fabricante, a.modelo, a.cidade]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(termo),
    )
    .slice(0, 50);

  const historico = data?.historico ?? [];
  const totalHistorico = data?.totalHistorico ?? 0;
  const termoHist = buscaHist.trim().toLowerCase();
  const histFiltrado = termoHist
    ? historico.filter((h) => `${h.autor ?? ""} ${h.texto}`.toLowerCase().includes(termoHist))
    : historico;
  const wa = linkWhatsApp(form.telefone);
  const fmtData = (iso: string) =>
    new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const historicoSecao = () => (
    <section className="rounded-3xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-graphite">
          Histórico de contato ({totalHistorico})
        </h2>
        <div className="flex flex-wrap gap-2">
          {wa && (
            <Button asChild variant="outline" className="rounded-2xl">
              <a href={wa} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4" /> Abrir no WhatsApp
              </a>
            </Button>
          )}
          <Button asChild variant="outline" className="rounded-2xl" disabled={importando}>
            <label className="cursor-pointer">
              {importando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileUp className="h-4 w-4" />
              )}{" "}
              Importar conversa do WhatsApp
              <input
                type="file"
                accept=".txt,.zip,text/plain,application/zip"
                className="sr-only"
                onChange={(e) => {
                  void importarConversa(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-metal">
        No WhatsApp: abra a conversa → Mais → Exportar conversa → Sem mídia. Pode importar de novo
        depois; mensagens repetidas não duplicam.
      </p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Textarea
          rows={2}
          className="rounded-2xl"
          placeholder="Nova nota (ex.: liguei, enviei proposta, visita marcada...)"
          value={nota}
          onChange={(e) => setNota(e.target.value)}
        />
        <Button
          className="rounded-2xl sm:self-end"
          disabled={!nota.trim()}
          onClick={() => void adicionarNota()}
        >
          Adicionar nota
        </Button>
      </div>

      {historico.length > 0 && (
        <>
          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
            <Input
              className="h-10 rounded-2xl pl-10"
              placeholder="Buscar no histórico"
              value={buscaHist}
              onChange={(e) => setBuscaHist(e.target.value)}
            />
          </div>
          <ul className="mt-3 grid max-h-[480px] gap-2 overflow-y-auto pr-1">
            {histFiltrado.slice(0, limiteHist).map((h) => (
              <li key={h.id} className="group rounded-2xl border border-border p-3">
                <div className="flex items-center gap-2 text-xs text-metal">
                  <span>{fmtData(h.data)}</span>
                  {h.autor && <span className="font-medium text-graphite">{h.autor}</span>}
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5",
                      h.origem === "whatsapp" ? "bg-primary-soft text-primary-deep" : "bg-muted",
                    )}
                  >
                    {h.origem === "whatsapp" ? "WhatsApp" : "Nota"}
                  </span>
                  <button
                    type="button"
                    aria-label="Apagar"
                    onClick={() => void apagarHistorico(h.id)}
                    className="ml-auto text-metal opacity-60 hover:text-destructive hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-graphite">
                  {h.texto}
                </p>
              </li>
            ))}
          </ul>
          {histFiltrado.length > limiteHist && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 rounded-xl"
              onClick={() => setLimiteHist((n) => n + 100)}
            >
              Mostrar mais
            </Button>
          )}
          {totalHistorico > historico.length && (
            <p className="mt-2 text-xs text-metal">
              Mostrando as {historico.length} mais recentes de {totalHistorico}.
            </p>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <Link to="/admin/clientes" className="text-sm text-primary hover:underline">
          ← Clientes
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 truncate text-2xl font-semibold text-graphite">
            {novo ? "Novo cliente" : form.nome || "Cliente"}
          </h1>
          {!novo && <StatusBadge status={form.status} />}
        </div>
        <p className="mt-1 text-sm text-metal">Só você vê. Nada daqui aparece no site.</p>
      </div>

      <section className="rounded-3xl border border-border bg-surface p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {campo("nome", "Nome (empresa) *")}
          {campo("cnpj", "CNPJ")}
          {campo("contato_nome", "Contato")}
          {campo("telefone", "Telefone", "tel")}
          {campo("email", "E-mail", "email")}
          {campo("endereco", "Endereço")}
          {campo("cidade", "Cidade")}
          <div className="min-w-0">
            <Label className="mb-1.5 block text-xs font-medium text-metal">Estado ou região</Label>
            <EstadoRegiaoSelect
              value={form.estado ?? ""}
              onChange={(v) => set("estado", v || null)}
            />
          </div>
          <div className="min-w-0">
            <Label className="mb-1.5 block text-xs font-medium text-metal">Tipo</Label>
            <Select value={form.tipo} onValueChange={(v) => set("tipo", v as TipoCliente)}>
              <SelectTrigger className="h-11 rounded-2xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPO_CLIENTE.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0">
            <Label className="mb-1.5 block text-xs font-medium text-metal">Como chegou</Label>
            <Select
              value={form.origem ?? "nao"}
              onValueChange={(v) => set("origem", v === "nao" ? null : v)}
            >
              <SelectTrigger className="h-11 rounded-2xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="nao">Não informado</SelectItem>
                {ORIGEM_CLIENTE.map((o) => (
                  <SelectItem key={o} value={o}>
                    {o}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0">
            <Label className="mb-1.5 block text-xs font-medium text-metal">Trazido por</Label>
            <Select
              value={form.trazido_por ?? "conecta"}
              onValueChange={(v) => set("trazido_por", (v === "conecta" ? null : v) as never)}
            >
              <SelectTrigger className="h-11 rounded-2xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="conecta">Marina / Conecta</SelectItem>
                <SelectItem value="fabia">Fabia (45% se vender · 7% se outra vender)</SelectItem>
                <SelectItem value="gabi">Gabi (45% se vender · 7% se outra vender)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0">
            <Label className="mb-1.5 block text-xs font-medium text-metal">Status</Label>
            <Select value={form.status} onValueChange={(v) => set("status", v as StatusCliente)}>
              <SelectTrigger className="h-11 rounded-2xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_CLIENTE.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <Label htmlFor="cli-obs" className="mb-1.5 block text-xs font-medium text-metal">
              Observações
            </Label>
            <Textarea
              id="cli-obs"
              rows={3}
              className="rounded-2xl"
              value={form.observacoes ?? ""}
              onChange={(e) => set("observacoes", e.target.value)}
            />
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={() => void salvarCliente()} disabled={salvando} className="rounded-2xl">
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{" "}
            Salvar cliente
          </Button>
        </div>
      </section>

      {!novo && historicoSecao()}

      {!novo && (
        <section className="rounded-3xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-graphite">
              Projetos do cliente ({projetos.length})
            </h2>
            <Button
              variant="outline"
              className="rounded-2xl"
              onClick={() => setProjetoAberto(true)}
            >
              <Folders className="h-4 w-4" /> Vincular projeto
            </Button>
          </div>
          {projetos.length === 0 ? (
            <p className="mt-3 text-sm text-metal">Nenhum projeto vinculado.</p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {projetos.map((p) => (
                <li
                  key={p.id}
                  className="flex min-w-0 items-center gap-3 rounded-2xl border border-border p-3"
                >
                  <Folders className="h-4 w-4 shrink-0 text-metal" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-graphite">{p.nome}</p>
                    <p className="text-xs text-metal">
                      {p.numEquipamentos} anúncio(s) · {p.ativa ? "Ativo no site" : "Inativo"}
                    </p>
                  </div>
                  <Link
                    to="/admin/colecoes"
                    search={{ abrir: p.id, ver: "detalhado" }}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    Abrir
                  </Link>
                  <button
                    type="button"
                    onClick={() => void vincularProjeto(p.id, false)}
                    className="inline-flex items-center gap-1 text-xs text-metal hover:text-destructive"
                  >
                    <Unlink className="h-3.5 w-3.5" /> Desvincular
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {!novo && equipamentos.length > 0 && (
        <DisponibilidadeCard clienteId={id} equipamentos={equipamentos} />
      )}

      {!novo && (
        <section className="rounded-3xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-graphite">
              Equipamentos do cliente ({equipamentos.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              {equipamentos.length > 0 &&
                (projetos.length > 0 ? (
                  // Uma tela só: abre o projeto já no modo Detalhado.
                  <Button asChild className="rounded-2xl">
                    <Link
                      to="/admin/colecoes"
                      search={{ abrir: projetos[0].id, ver: "detalhado" }}
                    >
                      <LayoutList className="h-4 w-4" /> Abrir projeto
                    </Link>
                  </Button>
                ) : (
                  <Button asChild className="rounded-2xl">
                    <Link to="/admin/clientes/$id/visao" params={{ id }}>
                      <LayoutList className="h-4 w-4" /> Visão do projeto
                    </Link>
                  </Button>
                ))}
              {equipamentos.length > 0 && (
                <Button asChild variant="outline" className="rounded-2xl">
                  <Link to="/proposta/$id" params={{ id }}>
                    <FileUp className="h-4 w-4" /> PDF para o cliente
                  </Link>
                </Button>
              )}
              <Button
                variant="outline"
                className="rounded-2xl"
                disabled={ocupado}
                onClick={() => void adicionarUm()}
              >
                <Plus className="h-4 w-4" /> Adicionar equipamento
              </Button>
              <Button variant="outline" className="rounded-2xl" onClick={() => setLoteAberto(true)}>
                <ListPlus className="h-4 w-4" /> Adicionar em lote
              </Button>
              <Button
                variant="outline"
                className="rounded-2xl"
                onClick={() => setVincularAberto(true)}
              >
                <Link2 className="h-4 w-4" /> Vincular anúncio existente
              </Button>
            </div>
          </div>

          {equipamentos.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-muted/50 p-3">
              <label className="flex items-center gap-2 px-2 text-sm text-graphite">
                <Checkbox
                  aria-label="Selecionar todos"
                  checked={
                    selecionados.size === 0
                      ? false
                      : selecionados.size === equipamentos.length
                        ? true
                        : "indeterminate"
                  }
                  onCheckedChange={(v) =>
                    setSelecionados(v === true ? new Set(equipamentos.map((e) => e.id)) : new Set())
                  }
                />
                Selecionar todos
              </label>
              <Button
                variant="ghost"
                size="sm"
                className="rounded-xl"
                disabled={prontos.length === 0}
                onClick={() => setSelecionados(new Set(prontos.map((e) => e.id)))}
              >
                Só os prontos ({prontos.length})
              </Button>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                  disabled={nSelPublicados === 0 || ocupado}
                  onClick={() => setConfirmar("tirar")}
                >
                  Tirar do ar ({nSelPublicados})
                </Button>
                <Button
                  size="sm"
                  className="rounded-xl"
                  disabled={nSelRascunhos === 0 || ocupado}
                  onClick={() => setConfirmar("publicar")}
                >
                  Publicar ({nSelRascunhos})
                </Button>
              </div>
            </div>
          )}

          {resultado && (
            <div className="mt-3 rounded-2xl border border-border p-3 text-sm">
              <p className="font-medium text-graphite">
                {resultado.publicados.length} publicado(s), {resultado.pendentes.length}{" "}
                pendente(s).
              </p>
              {resultado.pendentes.map((p) => (
                <p key={p.id} className="text-metal">
                  {p.titulo} – falta: {p.faltas.join(", ")}
                </p>
              ))}
            </div>
          )}

          {equipamentos.length === 0 ? (
            <p className="mt-6 text-center text-sm text-metal">
              Nenhum equipamento vinculado ainda.
            </p>
          ) : (
            <ul className="mt-4 grid gap-2">
              {equipamentos.map((e) => {
                const preco =
                  e.modo_preco === "oferta"
                    ? "Faça sua oferta"
                    : e.modo_preco === "consulta" || e.sob_consulta
                      ? "Sob consulta"
                      : e.preco_min
                        ? formatarPreco(Number(e.preco_min))
                        : "Sem preço";
                return (
                  <li
                    key={e.id}
                    className="flex min-w-0 items-center gap-3 rounded-2xl border border-border p-3"
                  >
                    <Checkbox
                      aria-label={`Selecionar ${e.titulo || "equipamento"}`}
                      checked={selecionados.has(e.id)}
                      onCheckedChange={(v) => alternar(e.id, v === true)}
                    />
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-muted">
                      {e.capaUrl ? (
                        <img
                          src={e.capaUrl}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-metal">
                          <ImageIcon className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-graphite">
                        {e.titulo || "Sem título"}
                      </p>
                      <p className="flex flex-wrap gap-x-3 text-xs text-metal">
                        <span className={cn(e.publicado ? "text-primary" : "")}>
                          {e.publicado ? "Publicado" : "Rascunho"}
                        </span>
                        <span>{preco}</span>
                        {e.refsPreco > 0 && (
                          <span>
                            {e.refsPreco} {e.refsPreco === 1 ? "referência" : "referências"} de
                            preço
                          </span>
                        )}
                        {!e.publicado && e.faltas.length > 0 && (
                          <span className="text-destructive">Falta: {e.faltas.join(", ")}</span>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                      <Link
                        to="/admin/equipamentos"
                        search={e.rascunho ? { rascunho: e.id } : { id: e.id }}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        Editar
                      </Link>
                      <button
                        type="button"
                        onClick={() => void vincular(e.id, false)}
                        className="inline-flex items-center gap-1 text-xs text-metal hover:text-destructive"
                      >
                        <Unlink className="h-3.5 w-3.5" /> Desvincular
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <Dialog open={loteAberto} onOpenChange={setLoteAberto}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Adicionar em lote</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-metal">
            Uma linha por equipamento: <strong>Título | especificações</strong>. Cada linha vira um
            rascunho com a cidade/UF do cliente.
          </p>
          <Textarea
            rows={10}
            className="rounded-2xl font-mono text-xs"
            placeholder={
              "Fresa ferramenteira Veker | ISO 40 | X:800 mm | Y:450 mm | Z:400 mm\nPrensa excêntrica | 30 toneladas"
            }
            value={textoLote}
            onChange={(e) => setTextoLote(e.target.value)}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-metal">{lerLinhasLote(textoLote).length} linha(s)</span>
            <Button className="rounded-2xl" disabled={ocupado} onClick={() => void adicionarLote()}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Criar rascunhos
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={projetoAberto} onOpenChange={setProjetoAberto}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Vincular projeto</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-metal">
            Os anúncios do projeto entram na lista deste cliente. Nada muda no site.
          </p>
          <div className="max-h-80 overflow-y-auto">
            {todosProjetos.isLoading ? (
              <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-metal" />
            ) : projetosLivres.length === 0 ? (
              <p className="py-6 text-center text-sm text-metal">Nenhum projeto disponível.</p>
            ) : (
              <ul className="grid gap-1">
                {projetosLivres.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-muted"
                  >
                    <span className="min-w-0 truncate text-sm">
                      {p.nome}{" "}
                      <span className="text-metal">({(p.colecao_equipments ?? []).length})</span>
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0 rounded-xl"
                      onClick={() => void vincularProjeto(p.id, true)}
                    >
                      Vincular
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={vincularAberto} onOpenChange={setVincularAberto}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Vincular anúncio existente</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
            <Input
              className="h-11 rounded-2xl pl-10"
              placeholder="Buscar por título, fabricante, modelo ou cidade"
              value={buscaVincular}
              onChange={(e) => setBuscaVincular(e.target.value)}
            />
          </div>
          <div className="max-h-80 overflow-y-auto">
            {anuncios.isLoading ? (
              <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-metal" />
            ) : candidatos.length === 0 ? (
              <p className="py-6 text-center text-sm text-metal">Nenhum anúncio encontrado.</p>
            ) : (
              <ul className="grid gap-1">
                {candidatos.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-muted"
                  >
                    <span className="min-w-0 truncate text-sm">
                      {a.titulo || `${a.fabricante} ${a.modelo}`}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0 rounded-xl"
                      onClick={() => void vincular(a.id, true)}
                    >
                      Vincular
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmar !== null} onOpenChange={(o) => !o && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmar === "tirar"
                ? `Tirar ${nSelPublicados} anúncio(s) do ar?`
                : `Publicar ${nSelRascunhos} anúncio(s)?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar === "tirar"
                ? "Eles saem do site e voltam a ser rascunho. Nada é apagado."
                : "Os que estiverem completos vão para o site agora. Os incompletos continuam como rascunho e aparecem no resumo."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void (confirmar === "tirar" ? tirarDoArSelecionados() : publicarSelecionados())
              }
            >
              {confirmar === "tirar" ? "Tirar do ar" : "Publicar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
