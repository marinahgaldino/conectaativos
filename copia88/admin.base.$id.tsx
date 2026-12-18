import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, Eye, KeyRound, Loader2, Mail, MessageCircle, RefreshCw, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  acharDuplicado,
  addLead,
  addProcura,
  anotarContato,
  atualizarProcura,
  criarContato,
  fecharLead,
  getContato,
  saveContato,
  type ContatoFicha,
  type DadosContato,
} from "@/lib/base.functions";
import { CARTEIRAS, COR_CARTEIRA, lerContato, NOME_CARTEIRA, PERFIS, SETORES, sugerirPerfil, sugerirSetor } from "@/lib/base";
import { emailsContato, enviarEmail, type ConversaFicha } from "@/lib/email.functions";
import { abrirConversaWhats } from "@/whatsapp/WhatsAppLateral";
import { ListaOrcamento } from "@/components/base/ListaOrcamento";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/base/$id")({
  // ?de=<ficha da empresa>: "Adicionar contato" já vem com os dados da empresa preenchidos.
  validateSearch: (s: Record<string, unknown>): { de?: string } => ({
    de: typeof s.de === "string" && /^[0-9a-f-]{36}$/i.test(s.de) ? s.de : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Contato — Painel Conecta Ativos" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ContatoPage,
});

const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

function Cartao({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-graphite">{titulo}</h2>
        {extra}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-metal">{rotulo}</span>
      {children}
    </label>
  );
}

const selectCls = "h-10 w-full rounded-2xl border border-input bg-transparent px-3 text-sm text-graphite";

function FormDados({
  dados,
  setDados,
  admin,
  mostrarCarteira,
}: {
  dados: DadosContato;
  setDados: (d: DadosContato) => void;
  admin: boolean;
  mostrarCarteira: boolean;
}) {
  const set = (k: keyof DadosContato) => (e: { target: { value: string } }) => setDados({ ...dados, [k]: e.target.value });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 p-3 sm:col-span-2">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-[#1675E8]"
          checked={dados.contato_chave ?? false}
          onChange={(e) => setDados({ ...dados, contato_chave: e.target.checked })}
        />
        <span>
          <span className="block text-sm font-semibold text-graphite">Contato-chave</span>
          <span className="block text-xs text-metal">É a pessoa que decide a compra ou a venda do equipamento na empresa.</span>
        </span>
      </label>
      <Campo rotulo="Nome completo do contato">
        <Input className="rounded-2xl" value={dados.nome ?? ""} onChange={set("nome")} />
      </Campo>
      <Campo rotulo="Empresa">
        <Input className="rounded-2xl" value={dados.empresa ?? ""} onChange={set("empresa")} />
      </Campo>
      <Campo rotulo="Cargo">
        <Input className="rounded-2xl" value={dados.cargo ?? ""} onChange={set("cargo")} />
      </Campo>
      <Campo rotulo="WhatsApp / telefone">
        <Input className="rounded-2xl" inputMode="tel" value={dados.telefone ?? ""} onChange={set("telefone")} />
      </Campo>
      <Campo rotulo="E-mail">
        <Input className="rounded-2xl" type="email" value={dados.email ?? ""} onChange={set("email")} />
      </Campo>
      <Campo rotulo="LinkedIn (opcional)">
        <Input className="rounded-2xl" placeholder="linkedin.com/in/…" value={dados.linkedin_url ?? ""} onChange={set("linkedin_url")} />
      </Campo>
      <Campo rotulo="Site da empresa">
        <Input className="rounded-2xl" value={dados.site_url ?? ""} onChange={set("site_url")} />
      </Campo>
      <Campo rotulo="Cidade">
        <Input className="rounded-2xl" value={dados.cidade ?? ""} onChange={set("cidade")} />
      </Campo>
      <Campo rotulo="UF">
        <Input className="rounded-2xl" maxLength={2} value={dados.estado ?? ""} onChange={set("estado")} />
      </Campo>
      <Campo rotulo="Tipo de produção">
        <select className={selectCls} value={dados.setor ?? ""} onChange={set("setor")}>
          <option value="">—</option>
          {SETORES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </Campo>
      <Campo rotulo="Perfil">
        <select className={selectCls} value={dados.perfil ?? ""} onChange={set("perfil")}>
          <option value="">—</option>
          {PERFIS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </Campo>
      {mostrarCarteira && (
        <Campo rotulo="Carteira">
          <select className={selectCls} value={dados.carteira ?? "marina"} onChange={set("carteira")} disabled={!admin}>
            {CARTEIRAS.map((c) => (
              <option key={c} value={c}>
                {NOME_CARTEIRA[c]}
              </option>
            ))}
          </select>
        </Campo>
      )}
      <Campo rotulo="Segmento (como a empresa se descreve)">
        <Input className="rounded-2xl" value={dados.segmento ?? ""} onChange={set("segmento")} />
      </Campo>
      <div className="sm:col-span-2">
        <Campo rotulo="Observações">
          <Textarea rows={3} className="rounded-2xl" value={dados.observacoes ?? ""} onChange={set("observacoes")} />
        </Campo>
      </div>
    </div>
  );
}

function ContatoPage() {
  const { id } = Route.useParams();
  return id === "novo" ? <NovoContato /> : <Ficha id={id} />;
}

/** Cadastro com o máximo automático: cola a mensagem/assinatura e os campos se preenchem. */
function NovoContato() {
  const navigate = useNavigate();
  const { de } = Route.useSearch();
  const buscarEmpresa = useServerFn(getContato);
  const empresaBase = useQuery({ queryKey: ["base-contato", de], queryFn: () => buscarEmpresa({ data: { id: de! } }), enabled: !!de });
  const qc = useQueryClient();
  const criar = useServerFn(criarContato);
  const duplicado = useServerFn(acharDuplicado);
  const [colado, setColado] = useState("");
  const [dados, setDados] = useState<DadosContato>({ carteira: "marina", contato_chave: true });
  const [procura, setProcura] = useState("");
  const [lido, setLido] = useState(false);

  // Vindo de "Adicionar contato" numa empresa: copia os dados da empresa.
  useEffect(() => {
    const e = empresaBase.data?.contato;
    if (!e) return;
    setDados((d) => ({
      ...d,
      empresa: d.empresa || e.empresa || "",
      site_url: d.site_url || e.site_url || "",
      cidade: d.cidade || e.cidade || "",
      estado: d.estado || e.estado || "",
      setor: d.setor || e.setor || "",
      segmento: d.segmento || e.segmento || "",
      perfil: d.perfil || e.perfil || "",
      carteira: e.carteira,
    }));
  }, [empresaBase.data]);

  function ler() {
    const l = lerContato(colado);
    setDados((d) => ({
      ...d,
      nome: d.nome || l.nome,
      empresa: d.empresa || l.empresa,
      cargo: d.cargo || l.cargo,
      telefone: d.telefone || l.telefone,
      email: d.email || l.email,
      site_url: d.site_url || l.site,
      cidade: d.cidade || l.cidade,
      estado: d.estado || l.estado,
      setor: d.setor || l.setor || "",
      perfil: d.perfil || l.perfil || "",
    }));
    if (l.procura && !procura) setProcura(l.procura);
    setLido(true);
  }

  // Sugere tipo de produção/perfil enquanto digita a empresa ou o segmento.
  useEffect(() => {
    const base = [dados.empresa, dados.segmento].filter(Boolean).join(" ");
    if (!base) return;
    const s = sugerirSetor(base);
    const p = sugerirPerfil(base);
    if ((s && !dados.setor) || (p && !dados.perfil)) setDados((d) => ({ ...d, setor: d.setor || s || "", perfil: d.perfil || p || "" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados.empresa, dados.segmento]);

  const chave = `${dados.telefone ?? ""}|${dados.email ?? ""}|${dados.empresa ?? ""}`;
  const [chaveDebounce, setChaveDebounce] = useState(chave);
  useEffect(() => {
    const t = setTimeout(() => setChaveDebounce(chave), 600);
    return () => clearTimeout(t);
  }, [chave]);
  const dup = useQuery({
    queryKey: ["base-dup", chaveDebounce],
    queryFn: () => duplicado({ data: { telefone: dados.telefone, email: dados.email, empresa: dados.empresa } }),
    enabled: chaveDebounce.replace(/\|/g, "").length > 3,
  });

  const salvar = useMutation({
    mutationFn: () => criar({ data: { dados, procura, origem: colado.trim() ? "dados lidos de mensagem colada" : undefined } }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["base-contatos"] });
      toast.success("Contato salvo na Base.");
      void navigate({ to: "/admin/base/$id", params: { id: r.id } });
    },
    onError: erro,
  });

  return (
    <div className="min-w-0">
      <Link to="/admin/base" className="inline-flex items-center gap-1 text-sm text-metal hover:text-graphite">
        <ArrowLeft className="h-4 w-4" /> Base Conecta
      </Link>
      <h1 className="mt-2 text-2xl font-semibold text-graphite">
        Novo contato{empresaBase.data?.contato.empresa ? ` · ${empresaBase.data.contato.empresa}` : ""}
      </h1>
      {de && (
        <p className="text-sm text-metal">
          Dados da empresa já preenchidos. Coloque o contato-chave: nome completo, cargo, telefone e e-mail.
        </p>
      )}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Colar e preencher sozinho">
          <p className="text-sm text-metal">
            Cole aqui a mensagem do WhatsApp, a assinatura do e-mail ou o cartão. O painel separa nome, empresa, telefone, e-mail,
            site, cidade, o que a pessoa procura e sugere o tipo de produção.
          </p>
          <Textarea
            rows={8}
            className="mt-3 rounded-2xl"
            placeholder={"Ex.:\nBoa tarde, aqui é a Ana Souza, compradora da Doces Exemplo Ltda (Campinas/SP).\nProcuro um tanque inox 316 de 5.000 L.\n(19) 99999-0000 · ana@docesexemplo.com.br"}
            value={colado}
            onChange={(e) => setColado(e.target.value)}
          />
          <Button type="button" className="mt-3 rounded-2xl" disabled={!colado.trim()} onClick={ler}>
            <Sparkles className="h-4 w-4" /> Preencher automaticamente
          </Button>
          {lido && <p className="mt-2 text-xs text-metal">Confira os campos ao lado antes de salvar.</p>}
        </Cartao>
        <div className="space-y-4">
          <Cartao titulo="Dados">
            <FormDados dados={dados} setDados={setDados} admin mostrarCarteira={false} />
          </Cartao>
          <Cartao titulo="O que procura (opcional)">
            <Input
              className="rounded-2xl"
              placeholder="Ex.: caldeira a lenha 500 kg/h, até R$ 80 mil"
              value={procura}
              onChange={(e) => setProcura(e.target.value)}
            />
          </Cartao>
          {!!dup.data?.length && (
            <div className="rounded-2xl p-3 text-sm" style={{ background: "#FFF4E0", color: "#8A5300" }}>
              <p className="font-semibold">Parece que já existe na Base:</p>
              <ul className="mt-1 space-y-1">
                {dup.data.map((d) => (
                  <li key={d.id}>
                    {d.podeAbrir ? (
                      <Link to="/admin/base/$id" params={{ id: d.id }} className="underline">
                        {[d.nome, d.empresa].filter(Boolean).join(" · ")}
                      </Link>
                    ) : (
                      [d.nome, d.empresa].filter(Boolean).join(" · ")
                    )}{" "}
                    ({d.motivo}, carteira {NOME_CARTEIRA[d.carteira]})
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Button type="button" className="w-full rounded-2xl" disabled={salvar.isPending} onClick={() => salvar.mutate()}>
            {salvar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Salvar contato
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Conversas por e-mail com o contato (Gmail de quem está logada; a administradora vê as de todas). */
function EmailsCard({ id, email, novo, setNovo }: { id: string; email: string | null; novo: boolean; setNovo: (v: boolean) => void }) {
  const qc = useQueryClient();
  const fnLer = useServerFn(emailsContato);
  const fnEnviar = useServerFn(enviarEmail);
  const q = useQuery({
    queryKey: ["email-contato", id],
    queryFn: () => fnLer({ data: { id, atualizar: true } }),
    enabled: !!email,
    staleTime: 60_000,
  });
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [assunto, setAssunto] = useState("");
  const [texto, setTexto] = useState("");
  const [todas, setTodas] = useState(false);

  const enviar = useMutation({
    mutationFn: (v: { texto: string; assunto?: string; threadId?: string }) => fnEnviar({ data: { id, ...v } }),
    onSuccess: (_r, v) => {
      toast.success("E-mail enviado.");
      if (v.threadId) setRespostas((r) => ({ ...r, [v.threadId!]: "" }));
      else {
        setAssunto("");
        setTexto("");
        setNovo(false);
      }
      void qc.invalidateQueries({ queryKey: ["email-contato", id] });
      void qc.invalidateQueries({ queryKey: ["base-contato", id] });
      void qc.invalidateQueries({ queryKey: ["base-contatos"] });
    },
    onError: erro,
  });

  const ligado = q.data?.ligado ?? false;
  const conversas: ConversaFicha[] = q.data?.conversas ?? [];
  const visiveis = todas ? conversas : conversas.slice(0, 3);

  return (
    <div id="emails">
      <Cartao
        titulo="E-mails"
        extra={
          email ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-metal hover:text-graphite"
              disabled={q.isFetching}
              onClick={() => void q.refetch()}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", q.isFetching && "animate-spin")} /> sincronizado com o Gmail
            </button>
          ) : undefined
        }
      >
        {!email ? (
          <p className="text-sm text-metal">Cadastre o e-mail do contato (em Editar) para conversar por aqui.</p>
        ) : q.isLoading ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-metal" />
        ) : (
          <div className="space-y-3">
            {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
            {q.data?.avisos.map((a) => (
              <p key={a} className="text-xs text-[#B26A00]">
                {a}
              </p>
            ))}
            {!ligado && (
              <p className="rounded-2xl bg-muted p-3 text-sm text-graphite">
                Seu Gmail ainda não está ligado ao painel.{" "}
                <Link to="/admin/email" className="font-semibold text-primary underline">
                  Ligar meu Gmail
                </Link>
              </p>
            )}
            {conversas.length === 0 && <p className="text-sm text-metal">Nenhum e-mail trocado com {email} ainda.</p>}
            {visiveis.map((cv) => (
              <div key={`${cv.conta}:${cv.threadId}`} className="rounded-2xl border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-sm font-semibold text-graphite">{cv.assunto}</p>
                  <span className="shrink-0 text-xs text-metal">
                    {cv.mensagens.length} {cv.mensagens.length === 1 ? "mensagem" : "mensagens"}
                    {q.data?.eu !== cv.conta ? ` · Gmail de ${NOME_CARTEIRA[cv.conta]}` : ""}
                  </span>
                </div>
                {cv.mensagens.map((m) => (
                  <div key={m.id} className={cn("mt-2 flex", m.enviada ? "justify-end" : "justify-start")}>
                    <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm", m.enviada ? "bg-primary-soft" : "bg-muted")}>
                      <p className="text-xs text-metal">
                        <b className="text-graphite">{m.quem}</b>
                        {m.de ? ` · ${m.de}` : ""} · {dataHora(m.data)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-graphite">{m.texto || "(sem texto)"}</p>
                    </div>
                  </div>
                ))}
                {ligado && q.data?.eu === cv.conta && (
                  <div className="mt-3 flex gap-2">
                    <Textarea
                      rows={1}
                      className="min-h-10 rounded-2xl"
                      placeholder="Responder…"
                      value={respostas[cv.threadId] ?? ""}
                      onChange={(e) => setRespostas((r) => ({ ...r, [cv.threadId]: e.target.value }))}
                    />
                    <Button
                      type="button"
                      className="rounded-2xl"
                      disabled={!(respostas[cv.threadId] ?? "").trim() || enviar.isPending}
                      onClick={() => enviar.mutate({ texto: respostas[cv.threadId] ?? "", threadId: cv.threadId, assunto: `Re: ${cv.assunto}` })}
                    >
                      {enviar.isPending && enviar.variables?.threadId === cv.threadId && <Loader2 className="h-4 w-4 animate-spin" />} Enviar
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {conversas.length > 3 && (
              <button type="button" className="text-xs text-primary underline" onClick={() => setTodas(!todas)}>
                {todas ? "Mostrar menos" : `Ver todas as ${conversas.length} conversas`}
              </button>
            )}
            {ligado &&
              (novo ? (
                <div className="space-y-2 rounded-2xl border border-border p-3">
                  <p className="text-xs text-metal">Para: {email} · sai do seu Gmail, com a sua assinatura</p>
                  <Input className="rounded-2xl" placeholder="Assunto" value={assunto} onChange={(e) => setAssunto(e.target.value)} />
                  <Textarea rows={5} className="rounded-2xl" placeholder="Mensagem" value={texto} onChange={(e) => setTexto(e.target.value)} />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      className="rounded-2xl"
                      disabled={!assunto.trim() || !texto.trim() || enviar.isPending}
                      onClick={() => enviar.mutate({ texto, assunto })}
                    >
                      {enviar.isPending && !enviar.variables?.threadId && <Loader2 className="h-4 w-4 animate-spin" />} Enviar
                    </Button>
                    <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setNovo(false)}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              ) : (
                <button type="button" className="text-sm font-semibold text-primary" onClick={() => setNovo(true)}>
                  + Novo e-mail
                </button>
              ))}
          </div>
        )}
      </Cartao>
    </div>
  );
}

const paraDados = (c: ContatoFicha): DadosContato => ({
  nome: c.nome ?? "",
  empresa: c.empresa ?? "",
  cargo: c.cargo ?? "",
  telefone: c.telefone ?? "",
  email: c.email ?? "",
  site_url: c.site_url ?? "",
  linkedin_url: c.linkedin_url ?? "",
  cidade: c.cidade ?? "",
  estado: c.estado ?? "",
  setor: c.setor ?? "",
  segmento: c.segmento ?? "",
  perfil: c.perfil ?? "",
  carteira: c.carteira,
  contato_chave: c.contato_chave,
  observacoes: c.observacoes ?? "",
});

function Ficha({ id }: { id: string }) {
  const qc = useQueryClient();
  const buscar = useServerFn(getContato);
  const { data, isLoading, error } = useQuery({ queryKey: ["base-contato", id], queryFn: () => buscar({ data: { id } }) });
  const atualizar = () => {
    void qc.invalidateQueries({ queryKey: ["base-contato", id] });
    void qc.invalidateQueries({ queryKey: ["base-contatos"] });
  };
  const fnSalvar = useServerFn(saveContato);
  const fnAnotar = useServerFn(anotarContato);
  const fnProcura = useServerFn(addProcura);
  const fnAtProcura = useServerFn(atualizarProcura);
  const fnLead = useServerFn(addLead);
  const fnFecharLead = useServerFn(fecharLead);

  const [editando, setEditando] = useState(false);
  const [dados, setDados] = useState<DadosContato>({});
  const [nota, setNota] = useState("");
  const [novaProcura, setNovaProcura] = useState("");
  const [leadAberto, setLeadAberto] = useState(false);
  const [leadEq, setLeadEq] = useState("");
  const [leadObs, setLeadObs] = useState("");
  const [novoEmail, setNovoEmail] = useState(false);

  useEffect(() => {
    if (data && !editando) setDados(paraDados(data.contato));
  }, [data, editando]);

  const salvar = useMutation({
    mutationFn: (d: DadosContato) => fnSalvar({ data: { id, dados: d } }),
    onSuccess: () => {
      setEditando(false);
      atualizar();
      toast.success("Salvo.");
    },
    onError: erro,
  });
  const acao = useMutation({ mutationFn: (f: () => Promise<unknown>) => f(), onSuccess: atualizar, onError: erro });

  const procurasAbertas = useMemo(() => (data?.procuras ?? []).filter((p) => p.status === "aberta").length, [data]);

  if (isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (error || !data) return <p className="mt-6 text-sm text-destructive">{(error as Error)?.message ?? "Contato não encontrado."}</p>;
  const c = data.contato;
  const leadAtivo = data.leads.some((l) => l.status === "aberto");
  const pode = data.podeEditar;
  // O que falta para o contato-chave ficar completo.
  const ehEmpresa = !c.nome?.trim();
  const falta = ehEmpresa ? [] : [
    !c.nome?.includes(" ") && "nome completo",
    !c.cargo && "cargo",
    !c.telefone && "telefone",
    !c.email && "e-mail",
  ].filter(Boolean) as string[];

  function avisar(titulo: string, procuraId: string, equipmentId: string) {
    if (!c.telefone) {
      toast.error("Este contato não tem telefone.");
      return;
    }
    const primeiro = (c.nome ?? "").split(" ")[0];
    abrirConversaWhats(
      c.telefone,
      `Olá${primeiro ? `, ${primeiro}` : ""}! Você tinha comentado que procurava algo assim e acabou de entrar um anúncio: ${titulo}. Posso te mandar as fotos e os detalhes?`,
    );
    acao.mutate(() => fnAtProcura({ data: { id: procuraId, acao: "avisado", equipmentId } }));
  }

  return (
    <div className={cn("min-w-0", !pode && "[&_[data-acao]]:hidden")}>
      <Link to="/admin/base" className="inline-flex items-center gap-1 text-sm text-metal hover:text-graphite">
        <ArrowLeft className="h-4 w-4" /> Base Conecta
      </Link>
      {!pode && (
        <p className="mt-3 flex items-center gap-2 rounded-2xl bg-muted px-4 py-2.5 text-sm text-graphite">
          <Eye className="h-4 w-4 shrink-0 text-metal" /> Contato da carteira de <b>{NOME_CARTEIRA[c.carteira]}</b>: você vê tudo, mas
          quem edita, anota e manda mensagem é ela.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-graphite">
            {c.nome || c.empresa || "Contato"}
            {c.nome && c.empresa && <span className="font-normal text-metal"> · {c.empresa}</span>}
          </h1>
          <p className="text-sm text-metal">
            {[c.cargo, [c.cidade, c.estado].filter(Boolean).join("/"), `na base desde ${new Date(c.created_at).toLocaleDateString("pt-BR")}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {c.contato_chave && (
              <span className="inline-flex items-center gap-1 rounded-full bg-graphite px-2.5 py-0.5 text-xs font-medium text-white">
                <KeyRound className="h-3 w-3" /> Contato-chave
              </span>
            )}
            {data.vendeNoSite.length > 0 && (
              <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">Vende no site</span>
            )}
            {leadAtivo && (
              <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: "#DCFCE7", color: "#15803D" }}>
                Lead
              </span>
            )}
            {c.perfil && <span className="rounded-full border border-graphite px-2.5 py-0.5 text-xs font-medium text-graphite">{c.perfil}</span>}
            {c.setor && <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary-deep">{c.setor}</span>}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-graphite">
              <span className="h-2 w-2 rounded-full" style={{ background: COR_CARTEIRA[c.carteira] }} /> {NOME_CARTEIRA[c.carteira]}
            </span>
          </div>
        </div>
        <div className="flex gap-2" data-acao>
          <Button
            type="button"
            className="rounded-2xl bg-[#25D366] text-white hover:bg-[#1ebe5b]"
            disabled={!c.telefone}
            onClick={() => c.telefone && abrirConversaWhats(c.telefone, "")}
          >
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </Button>
          <Button
            type="button"
            className="rounded-2xl"
            disabled={!c.email}
            onClick={() => {
              setNovoEmail(true);
              document.getElementById("emails")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <Mail className="h-4 w-4" /> E-mail
          </Button>
          {!editando && (
            <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setEditando(true)}>
              Editar
            </Button>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Cartao titulo="Dados">
            {ehEmpresa && !editando && (
              <p className="mb-3 rounded-2xl px-3 py-2 text-xs" style={{ background: "#FFF4E0", color: "#8A5300" }}>
                Ficha da empresa, ainda sem pessoa. Adicione o contato-chave em <b>Pessoas da empresa</b>.
              </p>
            )}
            {falta.length > 0 && !editando && (
              <p className="mb-3 rounded-2xl px-3 py-2 text-xs" style={{ background: "#FFF4E0", color: "#8A5300" }}>
                Para o contato-chave ficar completo, falta: <b>{falta.join(", ")}</b>.
              </p>
            )}
            {editando ? (
              <>
                <FormDados dados={dados} setDados={setDados} admin={data.admin} mostrarCarteira />
                <div className="mt-3 flex gap-2">
                  <Button type="button" className="rounded-2xl" disabled={salvar.isPending} onClick={() => salvar.mutate(dados)}>
                    {salvar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
                  </Button>
                  <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setEditando(false)}>
                    Cancelar
                  </Button>
                </div>
              </>
            ) : (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {(
                  [
                    ["WhatsApp / telefone", c.telefone],
                    ["E-mail", c.email],
                    ["Empresa", c.empresa],
                    ["Cargo", c.cargo],
                    ["LinkedIn", c.linkedin_url],
                    ["Site da empresa", c.site_url],
                    ["Segmento", c.segmento],
                    ["Cidade", [c.cidade, c.estado].filter(Boolean).join("/")],
                    ["Observações", c.observacoes],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-xs text-metal">{k}</dt>
                    <dd className="break-words font-medium text-graphite">{v || "—"}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Cartao>

          {c.empresa && (
            <Cartao
              titulo="Pessoas da empresa"
              extra={
                <Link
                  to="/admin/base/$id"
                  params={{ id: "novo" }}
                  search={{ de: c.id }}
                  data-acao
                  className="rounded-2xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                >
                  + Adicionar contato
                </Link>
              }
            >
              {data.daEmpresa.filter((p) => p.nome).length === 0 ? (
                <p className="text-sm text-metal">Nenhuma pessoa cadastrada nesta empresa ainda.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.daEmpresa
                    .filter((p) => p.nome)
                    .map((p) => (
                      <li key={p.id}>
                        <Link to="/admin/base/$id" params={{ id: p.id }} className="flex items-center gap-2 text-sm hover:text-primary">
                          <span className="font-semibold text-graphite">{p.nome}</span>
                          {p.cargo && <span className="text-metal">· {p.cargo}</span>}
                          {p.contato_chave && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-graphite px-2 py-0.5 text-[11px] text-white">
                              <KeyRound className="h-3 w-3" /> Contato-chave
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                </ul>
              )}
            </Cartao>
          )}

          <Cartao titulo="Lead">
            <div className="space-y-2">
              {data.leads.map((l) => (
                <div
                  key={l.id}
                  className={cn("rounded-2xl border p-3", l.status === "aberto" ? "border-[#BBF7D0] bg-[#F0FDF4]" : "border-border")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-graphite">Oportunidade{l.equipment ? `: ${l.equipment.titulo}` : ""}</p>
                    <span className="text-xs font-semibold text-metal">
                      {{ aberto: "Em andamento", venda: "Virou venda", nao_avancou: "Não avançou" }[l.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-metal">
                    {l.autor ? `Marcado por ${l.autor} · ` : ""}
                    {dataHora(l.created_at)}
                    {l.observacao ? ` · "${l.observacao}"` : ""}
                  </p>
                  {l.status === "aberto" ? (
                    <div className="mt-2 flex gap-2" data-acao>
                      <Button type="button" size="sm" className="rounded-2xl" onClick={() => acao.mutate(() => fnFecharLead({ data: { id: l.id, status: "venda" } }))}>
                        Virou venda
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-2xl"
                        onClick={() => acao.mutate(() => fnFecharLead({ data: { id: l.id, status: "nao_avancou" } }))}
                      >
                        Não avançou
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-acao
                      className="mt-1 text-xs text-primary underline"
                      onClick={() => acao.mutate(() => fnFecharLead({ data: { id: l.id, status: "aberto" } }))}
                    >
                      Reabrir
                    </button>
                  )}
                </div>
              ))}
            </div>
            {!pode && data.leads.length === 0 && <p className="text-sm text-metal">Sem lead.</p>}
            {leadAberto ? (
              <div className="mt-3 space-y-2" data-acao>
                <select className={selectCls} value={leadEq} onChange={(e) => setLeadEq(e.target.value)}>
                  <option value="">Anúncio (opcional)</option>
                  {data.anuncios.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.titulo}
                    </option>
                  ))}
                </select>
                <Input className="rounded-2xl" placeholder="Observação (ex.: pediu visita técnica)" value={leadObs} onChange={(e) => setLeadObs(e.target.value)} />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    className="rounded-2xl"
                    onClick={() =>
                      acao.mutate(async () => {
                        await fnLead({ data: { id, equipmentId: leadEq || null, observacao: leadObs } });
                        setLeadAberto(false);
                        setLeadEq("");
                        setLeadObs("");
                      })
                    }
                  >
                    Salvar lead
                  </Button>
                  <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setLeadAberto(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                data-acao
                className="mt-3 rounded-2xl border-[#15803D] text-[#15803D]"
                onClick={() => setLeadAberto(true)}
              >
                + Marcar como lead
              </Button>
            )}
          </Cartao>

          {data.ligadoA.length > 0 && (
            <Cartao titulo="Ligado a">
              <div className="flex flex-wrap gap-2">
                {data.ligadoA.map((l, i) =>
                  l.clienteId && data.admin ? (
                    <Link
                      key={i}
                      to="/admin/clientes/$id"
                      params={{ id: l.clienteId }}
                      className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground"
                    >
                      Cliente · {l.titulo}
                    </Link>
                  ) : (
                    <span key={i} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-metal">
                      {l.tipo} · {l.titulo}
                    </span>
                  ),
                )}
              </div>
              {data.vendeNoSite.length > 0 && (
                <p className="mt-2 text-xs text-metal">No site agora: {data.vendeNoSite.map((v) => v.titulo).join(", ")}</p>
              )}
            </Cartao>
          )}

          {pode && <EmailsCard id={id} email={c.email} novo={novoEmail} setNovo={setNovoEmail} />}
        </div>

        <div className="space-y-4">
          <Cartao
            titulo="O que procura"
            extra={
              procurasAbertas > 0 ? (
                <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: "#FFF4E0", color: "#B26A00" }}>
                  {procurasAbertas} em aberto
                </span>
              ) : undefined
            }
          >
            {data.admin && (
              <ListaOrcamento contatoId={id} aoMudar={atualizar} cancelar={(pid) => fnAtProcura({ data: { id: pid, acao: "cancelada" } })} />
            )}
            <div className="space-y-2">
              {data.procuras.filter((p) => !p.lista).map((p) => (
                <div key={p.id} className="rounded-2xl border border-border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-graphite">{p.descricao}</p>
                      <p className="text-xs text-metal">
                        {dataHora(p.created_at)}
                        {p.autor ? ` · ${p.autor}` : ""}
                      </p>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
                      style={
                        p.status === "aberta"
                          ? { background: "#FFF4E0", color: "#B26A00" }
                          : p.status === "avisado"
                            ? { background: "#E7F0FD", color: "#1675E8" }
                            : { background: "#F0F2F5", color: "#54656F" }
                      }
                    >
                      {{ aberta: "Em aberto", avisado: "Avisado", atendida: "Atendida", cancelada: "Cancelada" }[p.status]}
                    </span>
                  </div>
                  {p.compativeis.map((e) => (
                    <div key={e.id} className="mt-2 rounded-2xl border border-[#BFE8CC] bg-[#EAF8EF] p-3">
                      <p className="text-sm font-semibold text-[#0B6B3A]">Anúncio compatível</p>
                      <p className="text-sm text-graphite">{e.titulo}</p>
                      <div className="mt-2 flex flex-wrap gap-2" data-acao>
                        <Button type="button" size="sm" className="rounded-2xl bg-[#25D366] text-white hover:bg-[#1ebe5b]" onClick={() => avisar(e.titulo, p.id, e.id)}>
                          Avisar pelo WhatsApp
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rounded-2xl"
                          onClick={() => acao.mutate(() => fnAtProcura({ data: { id: p.id, acao: "nao_serve", equipmentId: e.id } }))}
                        >
                          Não serve
                        </Button>
                      </div>
                    </div>
                  ))}
                  <div className="mt-2 flex flex-wrap gap-3 text-xs" data-acao>
                    {p.status !== "atendida" && (
                      <button type="button" className="text-primary underline" onClick={() => acao.mutate(() => fnAtProcura({ data: { id: p.id, acao: "atendida" } }))}>
                        Marcar como atendida
                      </button>
                    )}
                    {p.status === "aberta" ? (
                      <button type="button" className="text-metal underline" onClick={() => acao.mutate(() => fnAtProcura({ data: { id: p.id, acao: "cancelada" } }))}>
                        Não procura mais
                      </button>
                    ) : (
                      <button type="button" className="text-metal underline" onClick={() => acao.mutate(() => fnAtProcura({ data: { id: p.id, acao: "reabrir" } }))}>
                        Reabrir
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2" data-acao>
              <Input
                className="rounded-2xl"
                placeholder="Ex.: caldeira a lenha 500 kg/h, até R$ 80 mil"
                value={novaProcura}
                onChange={(e) => setNovaProcura(e.target.value)}
              />
              <Button
                type="button"
                className="rounded-2xl"
                disabled={!novaProcura.trim()}
                onClick={() =>
                  acao.mutate(async () => {
                    await fnProcura({ data: { id, descricao: novaProcura } });
                    setNovaProcura("");
                  })
                }
              >
                + Adicionar
              </Button>
            </div>
          </Cartao>

          <Cartao titulo="Histórico" extra={<span className="text-xs text-metal">tudo fica salvo, nada se apaga</span>}>
            <div className="flex gap-2" data-acao>
              <Input className="rounded-2xl" placeholder="Anotar: ligação, visita, proposta…" value={nota} onChange={(e) => setNota(e.target.value)} />
              <Button
                type="button"
                variant="outline"
                className="rounded-2xl"
                disabled={!nota.trim()}
                onClick={() =>
                  acao.mutate(async () => {
                    await fnAnotar({ data: { id, texto: nota } });
                    setNota("");
                  })
                }
              >
                Anotar
              </Button>
            </div>
            <ul className="mt-3 space-y-2">
              {data.eventos.map((e) => (
                <li key={e.id} className="flex gap-3 text-sm">
                  <span className="w-[110px] shrink-0 font-semibold text-graphite">{dataHora(e.created_at)}</span>
                  <span className="min-w-0 text-metal">
                    {e.autor ? <b className="text-graphite">{e.autor}: </b> : null}
                    {e.texto}
                  </span>
                </li>
              ))}
            </ul>
          </Cartao>
        </div>
      </div>
    </div>
  );
}
