/**
 * WhatsApp da empresa ao lado do painel admin (API oficial da Meta, coexistência):
 * lista de conversas, conversa aberta e resposta. O número continua funcionando no celular.
 * Nunca envia pelo caminho pago: fora das 24 h abre o WhatsApp do aparelho com o texto pronto (grátis).
 *
 * Uso: coloque <WhatsAppLateral /> uma vez no layout das telas de admin.
 * Depende de: @tanstack/react-query, lucide-react, sonner e dos componentes shadcn Button/Input/Textarea.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Check, CheckCheck, Clock, Loader2, Megaphone, MessageCircle, Plus, Search, Send, Settings, Smartphone, UserPlus, X } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { criarContato, nomesWhats, type QuemWhats } from "@/lib/base.functions";
import { anuncioDoWhats } from "@/lib/whatsapp-anuncio.functions";
import { linkEnvioImagemWhats, midiaWhats } from "@/lib/whatsapp-midia.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { abrirNoAparelho, comAssinatura, definirAssinatura, janelaAberta, linhaAssinatura, telefoneLegivel, textoModelo, whatsappApi, type WhatsMensagem } from "./whatsapp";
import { WhatsAppConectar } from "./WhatsAppConectar";

const NOME_EMPRESA = "Conecta Ativos";
const LARGURA = 440;

/** Abre uma conversa no painel com o texto pronto (ex.: botão "WhatsApp" na ficha do cliente). */
export const EVENTO_ABRIR_WHATS = "conecta-abrir-whats";
/** Abre o painel do WhatsApp na lista de conversas (botão do menu de baixo no celular). */
export const EVENTO_ABRIR_LISTA_WHATS = "conecta-abrir-lista-whats";
export function abrirListaWhats() {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_LISTA_WHATS));
}
export function abrirConversaWhats(telefone: string, texto = "") {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_WHATS, { detail: { telefone, texto } }));
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
function quando(iso: string): string {
  const dia = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const d = new Date(iso), hoje = new Date(), ontem = new Date(hoje.getTime() - 86400000);
  if (dia(d) === dia(hoje)) return hora(iso);
  if (dia(d) === dia(ontem)) return "ontem";
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
}

function Status({ m }: { m: WhatsMensagem }) {
  if (m.direcao !== "saida") return null;
  if (m.status === "enviando") return <Clock className="size-3.5" aria-label="Enviando" />;
  if (m.status === "falhou") return <X className="size-3.5 text-destructive" aria-label="Não enviada" />;
  if (m.status === "lida") return <CheckCheck className="size-3.5 text-[#34B7F1]" aria-label="Lida" />;
  if (m.status === "entregue") return <CheckCheck className="size-3.5" aria-label="Entregue" />;
  return <Check className="size-3.5" aria-label="Enviada" />;
}

/** Nome que sai no WhatsApp para cada conta, quando é diferente do nome do painel. */
const NOME_NO_WHATS: Record<string, string> = { gabi: "Gabrieli" };
export function nomeNoWhats(v: { slug: string; nome: string } | null | undefined, isAdmin: boolean): string {
  if (isAdmin) return "Marina";
  if (!v) return "";
  return NOME_NO_WHATS[v.slug] ?? v.nome;
}

export function WhatsAppLateral({
  assinatura = "",
  podeConfigurar = false,
  semBotaoNoCelular = false,
}: {
  assinatura?: string;
  podeConfigurar?: boolean;
  /** Vendedora: no celular o WhatsApp abre pelo menu de baixo (sem o botão verde flutuante). */
  semBotaoNoCelular?: boolean;
}) {
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const status = useQuery({ queryKey: ["whats", "status"], queryFn: whatsappApi.status, staleTime: 60_000 });
  const conectado = !!status.data?.conectado;
  const conversas = useQuery({ queryKey: ["whats", "conversas"], queryFn: whatsappApi.conversas, enabled: conectado, refetchInterval: aberto ? 10_000 : 30_000 });
  const [aberta, setAberta] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const [busca, setBusca] = useState("");
  const [config, setConfig] = useState(false);
  const [nova, setNova] = useState(false);
  useEffect(() => { definirAssinatura(assinatura); }, [assinatura]);
  const naoLidas = (conversas.data ?? []).reduce((n, c) => n + c.naoLidas, 0);
  // Quem já está na Base geral ou nos Clientes aparece pelo nome (comparando o telefone).
  const fnNomes = useServerFn(nomesWhats);
  const telefones = useMemo(() => (conversas.data ?? []).map((c) => c.telefone).sort(), [conversas.data]);
  const quem = useQuery({
    queryKey: ["whats", "quem", telefones.join(",")],
    queryFn: () => fnNomes({ data: { telefones } }),
    enabled: telefones.length > 0,
    staleTime: 5 * 60_000,
  });
  const quemDe = (tel: string): QuemWhats | undefined => quem.data?.[tel];
  const atualizar = () => void qc.invalidateQueries({ queryKey: ["whats"] });

  // Trava contra toque duplo: enquanto uma mensagem está saindo, outros toques são ignorados.
  const travaEnvio = useRef(false);
  const enviar = useMutation({
    mutationFn: (x: { telefone: string; texto: string }) => whatsappApi.enviar(x.telefone, x.texto),
    onMutate: (x) => {
      // Mostra na hora (sem esperar o WhatsApp responder) e já limpa a caixa de texto.
      setRascunho("");
      qc.setQueryData<WhatsMensagem[]>(["whats", "mensagens", x.telefone], (old) => [
        ...(old ?? []),
        { id: `tmp-${Date.now()}`, telefone: x.telefone, direcao: "saida", texto: comAssinatura(x.texto), em: new Date().toISOString(), status: "enviando" },
      ]);
    },
    onSuccess: () => { atualizar(); },
    onError: (e, x) => {
      // Trava de custo do servidor: fora das 24 h, manda grátis pelo WhatsApp do aparelho.
      if ((e as { codigo?: string }).codigo === "janela_fechada") { abrirNoAparelho(x.telefone, x.texto); atualizar(); return; }
      // No celular, sair do app no meio do envio corta a resposta, mas a mensagem pode ter saído.
      // Só devolve o texto para a caixa se ela de fato não estiver na conversa.
      const desde = Date.now() - 10 * 60_000;
      void whatsappApi.mensagens(x.telefone)
        .then((l) => l.some((m) => m.direcao === "saida" && m.status !== "falhou" && new Date(m.em).getTime() >= desde && m.texto.includes(x.texto.trim())))
        .catch(() => false)
        .then((saiu) => {
          atualizar();
          if (saiu) return;
          setRascunho((atual) => atual.trim() ? atual : x.texto);
          toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
        });
    },
    onSettled: () => { travaEnvio.current = false; },
  });
  // Imagem colada (Ctrl+V) ou arrastada: vai para o R2 e sai pelo WhatsApp com a legenda da caixa.
  const pedirLink = useServerFn(linkEnvioImagemWhats);
  const enviarImg = useMutation({
    mutationFn: async (x: { telefone: string; arquivo: File; legenda: string }) => {
      const pronto = await prepararImagem(x.arquivo);
      const l = await pedirLink({ data: { mime: pronto.type as "image/jpeg" | "image/png" } });
      const up = await fetch(l.enviar, { method: "PUT", headers: { "Content-Type": pronto.type }, body: pronto });
      if (!up.ok) throw new Error("Não foi possível subir a imagem.");
      return whatsappApi.enviarImagem(x.telefone, { chave: l.chave, link: l.link, mime: pronto.type }, x.legenda);
    },
    onMutate: (x) => {
      setRascunho("");
      qc.setQueryData<WhatsMensagem[]>(["whats", "mensagens", x.telefone], (old) => [
        ...(old ?? []),
        { id: `tmp-${Date.now()}`, telefone: x.telefone, direcao: "saida", texto: x.legenda.trim() ? `[imagem] ${x.legenda}` : "[imagem]", em: new Date().toISOString(), status: "enviando" },
      ]);
    },
    onSuccess: () => { atualizar(); },
    onError: (e, x) => {
      setRascunho(x.legenda);
      atualizar();
      toast.error((e as { codigo?: string }).codigo === "janela_fechada"
        ? "Sem mensagem do cliente nas últimas 24 h: envie a imagem pelo WhatsApp do celular."
        : e instanceof Error ? e.message : "Não foi possível enviar a imagem.");
    },
    onSettled: () => { travaEnvio.current = false; },
  });
  const mandarImagem = (telefone: string, arquivo: File, legenda: string) => {
    if (travaEnvio.current) return;
    travaEnvio.current = true;
    enviarImg.mutate({ telefone, arquivo, legenda });
  };
  const mandar = (telefone: string, texto: string) => {
    if (!texto.trim() || travaEnvio.current) return;
    travaEnvio.current = true;
    enviar.mutate({ telefone, texto });
  };

  function abrirConversa(telefone: string, texto = "") {
    setAberta(telefone);
    setRascunho(texto);
    setAberto(true);
    void whatsappApi.marcarLida(telefone).then(atualizar).catch(() => undefined);
  }

  useEffect(() => {
    const aoAbrir = (e: Event) => {
      const c = (e as CustomEvent<{ telefone: string; texto: string }>).detail;
      if (!conectado) { abrirNoAparelho(c.telefone, c.texto); return; }
      abrirConversa(c.telefone.replace(/\D/g, "").replace(/^(\d{10,11})$/, "55$1"), c.texto);
    };
    const aoAbrirLista = () => setAberto(true);
    window.addEventListener(EVENTO_ABRIR_WHATS, aoAbrir);
    window.addEventListener(EVENTO_ABRIR_LISTA_WHATS, aoAbrirLista);
    return () => {
      window.removeEventListener(EVENTO_ABRIR_WHATS, aoAbrir);
      window.removeEventListener(EVENTO_ABRIR_LISTA_WHATS, aoAbrirLista);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conectado]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (conversas.data ?? []).filter((c) => {
      const q = quem.data?.[c.telefone];
      return !termo || [c.telefone, c.nomePerfil, q?.nome, q?.empresa].some((x) => (x ?? "").toLowerCase().includes(termo));
    });
  }, [conversas.data, busca, quem.data]);
  const nomeDe = (tel: string) => quemDe(tel)?.nome ?? conversas.data?.find((c) => c.telefone === tel)?.nomePerfil ?? telefoneLegivel(tel);

  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-label="WhatsApp"
        className={cn("fixed bottom-4 left-4 z-40 flex items-center gap-1.5 rounded-full bg-[#25D366] p-3 font-bold text-white shadow-lg", aberto && "hidden", semBotaoNoCelular && "max-md:hidden")}>
        <MessageCircle className="size-5" />
        {naoLidas > 0 && <span className="rounded-full bg-white px-1.5 text-xs leading-5 text-[#128C7E]">{naoLidas}</span>}
      </button>

      {/* z acima do menu de baixo do app (z-60); topo e base respeitam a área segura do celular. */}
      <aside className={cn("fixed inset-y-0 right-0 z-[70] flex flex-col border-l bg-background pb-[env(safe-area-inset-bottom)] shadow-xl", !aberto && "hidden")}
        style={{ width: `min(${LARGURA}px, 100vw)` }} aria-label={`WhatsApp ${NOME_EMPRESA}`}>
        <div className="flex items-center gap-2 bg-[#008069] px-3 pb-2.5 pt-[max(0.625rem,calc(env(safe-area-inset-top)+0.5rem))] text-white">
          {aberta || config || nova
            ? <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Voltar" onClick={() => { setAberta(null); setConfig(false); setNova(false); }}><ArrowLeft /></Button>
            : <MessageCircle className="ml-1 size-5" />}
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{config ? "Conexão do número" : nova ? "Nova conversa" : aberta ? nomeDe(aberta) : "WhatsApp"}</p>
            <p className="truncate text-xs text-white/80">{aberta ? [quemDe(aberta)?.empresa, telefoneLegivel(aberta)].filter(Boolean).join(" · ") : conectado ? `${NOME_EMPRESA} · ${status.data?.numero ?? ""}` : "Aguardando conectar o número"}</p>
          </div>
          {!config && !aberta && !nova && <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Nova conversa" onClick={() => setNova(true)}><Plus /></Button>}
        {podeConfigurar && !config && !aberta && !nova && <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Conexão do número" onClick={() => setConfig(true)}><Settings /></Button>}
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Fechar" onClick={() => setAberto(false)}><X /></Button>
        </div>

        {config ? (
          <WhatsAppConectar />
        ) : nova ? (
        <NovaConversa aoAbrir={() => setNova(false)} aoEnviado={(tel) => { setNova(false); abrirConversa(tel); }} />
      ) : !conectado ? (
          <div className="space-y-3 p-5 text-sm">
            <Smartphone className="size-8" />
            <p className="font-bold">O WhatsApp ainda não está conectado</p>
            <p className="text-muted-foreground">Depois de conectar o número na Meta (coexistência) e cadastrar as chaves no Supabase, as conversas aparecem aqui. O WhatsApp continua funcionando normalmente no celular.</p>
            <div className="flex flex-wrap gap-2">
            <Button type="button" className="bg-[#25D366] text-white hover:bg-[#1ebe5b]" onClick={() => setNova(true)}><Plus /> Nova conversa</Button>
            {podeConfigurar && <Button type="button" variant="outline" onClick={() => setConfig(true)}><Settings /> Conectar o número</Button>}
          </div>
          </div>
        ) : aberta ? (
          <Conversa telefone={aberta} nome={nomeDe(aberta).split(" ")[0] ?? ""} quem={quemDe(aberta)} nomePerfil={conversas.data?.find((c) => c.telefone === aberta)?.nomePerfil}
            aoSalvar={() => void qc.invalidateQueries({ queryKey: ["whats", "quem"] })} rascunho={rascunho} setRascunho={setRascunho}
            enviando={enviar.isPending || enviarImg.isPending} aoEnviar={() => mandar(aberta, rascunho)}
            aoEnviarImagem={(arquivo) => mandarImagem(aberta, arquivo, rascunho)} />
        ) : (
          <>
            <div className="border-b p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-9" placeholder="Buscar nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </div>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {conversas.isLoading && <li className="p-4 text-sm text-muted-foreground"><Loader2 className="mr-1 inline size-4 animate-spin" /> Carregando…</li>}
              {!conversas.isLoading && !lista.length && <li className="p-4 text-sm text-muted-foreground">Nenhuma conversa{busca ? " encontrada" : " ainda"}.</li>}
              {lista.map((c) => (
                <li key={c.telefone}>
                  <button type="button" onClick={() => abrirConversa(c.telefone)} className="flex w-full items-start gap-3 border-b px-3 py-2.5 text-left hover:bg-muted/50">
                    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full font-bold", quemDe(c.telefone) ? "bg-[#D9FDD3] text-[#008069]" : "bg-[#DFE5E7] text-[#54656F]")}>{(nomeDe(c.telefone).replace(/[^A-Za-zÀ-ú]/g, "") || "?").slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-bold">{nomeDe(c.telefone)}</span>
                          {quemDe(c.telefone) && <Etiqueta q={quemDe(c.telefone)!} />}
                        </span>
                        <span className={cn("shrink-0 text-xs", c.naoLidas ? "font-bold text-[#128C7E]" : "text-muted-foreground")}>{quando(c.ultima.em)}</span>
                      </span>
                      {quemDe(c.telefone)?.empresa && <span className="block truncate text-xs text-muted-foreground">{quemDe(c.telefone)!.empresa}</span>}
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground"><Status m={c.ultima} /><span className="truncate">{c.ultima.texto}</span></span>
                        {c.naoLidas > 0 && <span className="shrink-0 rounded-full bg-[#25D366] px-1.5 text-xs font-bold leading-5 text-white">{c.naoLidas}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </>
  );
}

const NOME_CARTEIRA_CURTO: Record<string, string> = { marina: "Marina", gabi: "Gabi", fabia: "Fabia" };
function Etiqueta({ q }: { q: QuemWhats }) {
  return (
    <span className={cn("shrink-0 rounded-full px-1.5 text-[10px] font-bold leading-4", q.tipo === "Cliente" ? "bg-[#E7F3FF] text-[#1E4FD8]" : "bg-[#E9EDEF] text-[#54656F]")}>
      {q.tipo}{q.carteira ? ` · ${NOME_CARTEIRA_CURTO[q.carteira] ?? q.carteira}` : ""}
    </span>
  );
}

/** Número que ainda não está na Base: salva com um toque (telefone e nome do perfil já preenchidos). */
function SalvarNaBase({ telefone, nomePerfil, aoSalvar }: { telefone: string; nomePerfil?: string | undefined; aoSalvar: () => void }) {
  const fnCriar = useServerFn(criarContato);
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState(nomePerfil ?? "");
  const [empresa, setEmpresa] = useState("");
  const [email, setEmail] = useState("");
  const salvar = useMutation({
    mutationFn: () => fnCriar({ data: { dados: { nome, empresa, email, telefone }, origem: "WhatsApp" } }),
    onSuccess: () => { toast.success("Contato salvo na Base geral."); setAberto(false); aoSalvar(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="flex w-full items-center justify-center gap-1.5 border-b bg-[#FFF8E1] px-3 py-2 text-xs font-bold text-[#8A5300]">
        <UserPlus className="size-4" /> Não está na Base · Salvar contato
      </button>
    );
  return (
    <div className="space-y-2 border-b bg-[#FFF8E1] p-3 text-sm">
      <p className="text-xs font-bold text-[#8A5300]">Salvar na Base geral · {telefoneLegivel(telefone)}</p>
      <Input placeholder="Nome completo" value={nome} onChange={(e) => setNome(e.target.value)} />
      <Input placeholder="Empresa" value={empresa} onChange={(e) => setEmpresa(e.target.value)} />
      <Input placeholder="E-mail (opcional)" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={() => setAberto(false)}>Cancelar</Button>
        <Button type="button" className="flex-1 bg-[#008069] text-white hover:bg-[#006e5a]" disabled={salvar.isPending || (!nome.trim() && !empresa.trim())} onClick={() => salvar.mutate()}>
          {salvar.isPending && <Loader2 className="animate-spin" />} Salvar
        </Button>
      </div>
    </div>
  );
}

function Conversa({ telefone, nome, quem, nomePerfil, aoSalvar, rascunho, setRascunho, enviando, aoEnviar, aoEnviarImagem }: { telefone: string; nome: string; quem?: QuemWhats | undefined; nomePerfil?: string | undefined; aoSalvar: () => void; rascunho: string; setRascunho: (v: string) => void; enviando: boolean; aoEnviar: () => void; aoEnviarImagem: (arquivo: File) => void }) {
  const [imagem, setImagem] = useState<{ arquivo: File; url: string } | null>(null);
  useEffect(() => () => { if (imagem) URL.revokeObjectURL(imagem.url); }, [imagem]);
  useEffect(() => { setImagem(null); }, [telefone]);
  const pegarImagem = (arquivos: FileList | DataTransferItemList | null | undefined): boolean => {
    if (!arquivos) return false;
    for (const item of Array.from(arquivos as ArrayLike<File | DataTransferItem>)) {
      const arquivo = item instanceof File ? item : item.kind === "file" ? item.getAsFile() : null;
      if (arquivo && arquivo.type.startsWith("image/")) {
        setImagem({ arquivo, url: URL.createObjectURL(arquivo) });
        return true;
      }
    }
    return false;
  };
  const enviarAgora = () => {
    if (imagem) {
      if (!livre) { toast.error("Sem mensagem do cliente nas últimas 24 h: envie a imagem pelo WhatsApp do celular."); return; }
      aoEnviarImagem(imagem.arquivo);
      setImagem(null);
      return;
    }
    if (livre) { aoEnviar(); return; }
    abrirNoAparelho(telefone, rascunho);
    setRascunho("");
  };
  const { data: msgs, isLoading } = useQuery({ queryKey: ["whats", "mensagens", telefone], queryFn: () => whatsappApi.mensagens(telefone), refetchInterval: 8_000 });
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [msgs?.length]);
  const livre = janelaAberta(msgs ?? []);
  let diaAnterior = "";
  return (
    <>
      {quem ? (
        <p className="flex items-center gap-1.5 border-b bg-[#F0F2F5] px-3 py-1.5 text-xs text-[#54656F]">
          <Etiqueta q={quem} /> <span className="truncate">{[quem.nome, quem.empresa].filter(Boolean).join(" · ")}</span>
        </p>
      ) : (
        <SalvarNaBase key={telefone} telefone={telefone} nomePerfil={nomePerfil} aoSalvar={aoSalvar} />
      )}
      <AnuncioOrigem telefone={telefone} quem={quem} setRascunho={setRascunho} />
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-[#EFEAE2] px-3 py-3 dark:bg-[#0B141A]">
        {isLoading && <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline size-4 animate-spin" /> Carregando…</p>}
        {(msgs ?? []).map((m) => {
          const dia = new Date(m.em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
          const novoDia = dia !== diaAnterior;
          diaAnterior = dia;
          return (
            <div key={m.id}>
              {novoDia && <p className="my-2 text-center text-[11px] font-bold"><span className="rounded-md bg-white px-2 py-0.5 text-[#54656F] shadow-sm">{quando(m.em) === hora(m.em) ? "Hoje" : dia}</span></p>}
              <div className={cn("flex", m.direcao === "saida" ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[85%] rounded-xl px-2.5 py-1.5 text-sm text-[#111B21] shadow-sm", m.direcao === "saida" ? "rounded-tr-none bg-[#D9FDD3]" : "rounded-tl-none bg-white")}>
                  <p className={cn("text-xs font-bold", m.direcao === "saida" ? "text-[#008069]" : "text-[#C2185B]")}>{m.direcao === "saida" ? `${NOME_EMPRESA} (você)` : nome}</p>
                  {m.tipo && MIDIAS.has(m.tipo) && !m.id.startsWith("tmp-") ? (
                    <Midia id={m.id} texto={m.texto} />
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{m.texto}</p>
                  )}
                  <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-[#667781]">{hora(m.em)} <Status m={m} /></p>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={fim} />
      </div>
      <div className="space-y-1.5 border-t p-2">
        {linhaAssinatura() && <p className="text-[11px] text-muted-foreground">Sai assinada: <b>{linhaAssinatura().replace(/\*/g, "")}</b></p>}
        {!livre && <p className="rounded-xl bg-muted px-2 py-1.5 text-xs text-muted-foreground">Sem mensagem do cliente nas últimas 24 h: a seta abre o seu WhatsApp com o texto pronto (sem custo). Ou envie pelo app, com o modelo aprovado pela Meta.</p>}
        {!livre && !imagem && rascunho.trim() && <EnviarPeloApp telefone={telefone} texto={rascunho} aoEnviado={() => setRascunho("")} />}
        {imagem && (
          <div className="flex items-center gap-2.5 rounded-xl border bg-white p-2 dark:bg-transparent">
            <img src={imagem.url} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Imagem colada</p>
              <p className="text-xs text-muted-foreground">Escreva uma legenda (opcional) e envie</p>
            </div>
            <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Tirar imagem" onClick={() => setImagem(null)}><X /></Button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <Textarea rows={Math.min(6, Math.max(2, rascunho.split("\n").length + Math.floor(rascunho.length / 48)))} className="min-h-0 resize-none"
            placeholder="Escreva uma mensagem" value={rascunho} onChange={(e) => setRascunho(e.target.value)}
            onPaste={(e) => { if (pegarImagem(e.clipboardData?.items)) e.preventDefault(); }}
            onDragOver={(e) => { if (Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === "file")) e.preventDefault(); }}
            onDrop={(e) => { if (pegarImagem(e.dataTransfer?.files)) e.preventDefault(); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && (livre || imagem)) { e.preventDefault(); enviarAgora(); } }} />
          <Button size="icon" className="size-11 shrink-0 rounded-full bg-[#25D366] text-white hover:bg-[#1ebe5b]" aria-label="Enviar" disabled={(!rascunho.trim() && !imagem) || enviando}
            onClick={enviarAgora}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </div>
      </div>
    </>
  );
}

/** Inicia a conversa pelo app com o modelo aprovado pela Meta (pago), sem abrir o WhatsApp do aparelho. */
function EnviarPeloApp({ telefone, texto, aoEnviado }: { telefone: string; texto: string; aoEnviado: (telefone: string) => void }) {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["whats", "modelo"], queryFn: () => whatsappApi.statusModelo(), staleTime: 5 * 60_000 });
  const enviar = useMutation({
    mutationFn: () => whatsappApi.enviarModelo(telefone, texto),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["whats"] }); toast.success("Mensagem enviada pelo app."); aoEnviado(telefone); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível enviar."),
  });
  const criar = useMutation({
    mutationFn: () => whatsappApi.criarModelo(),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["whats", "modelo"] }); toast.success("Modelo enviado para a Meta aprovar."); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível enviar o modelo."),
  });
  if (st.isLoading) return null;
  const s = (st.data?.status ?? "").toUpperCase();
  if (!st.data?.existe) {
    return (
      <Button type="button" variant="outline" className="w-full" disabled={criar.isPending} onClick={() => criar.mutate()}>
        {criar.isPending ? <Loader2 className="animate-spin" /> : <Send />} Pedir aprovação do modelo à Meta
      </Button>
    );
  }
  if (s !== "APPROVED") {
    return <p className="rounded-xl bg-muted px-2 py-1.5 text-xs text-muted-foreground">{s === "REJECTED" ? `Modelo recusado pela Meta${st.data.motivo ? `: ${st.data.motivo}` : ""}.` : "Modelo em análise na Meta: o envio pelo app libera quando for aprovado."}</p>;
  }
  return (
    <div className="space-y-1">
      <p className="whitespace-pre-wrap break-words text-[11px] text-muted-foreground">Pelo app sai assim (em um parágrafo): {textoModelo(texto).replace(/\n\n/g, " ")}</p>
      <Button type="button" className="w-full bg-[#008069] text-white hover:bg-[#006e5a]" disabled={!texto.trim() || enviar.isPending} onClick={() => enviar.mutate()}>
        {enviar.isPending ? <Loader2 className="animate-spin" /> : <Send />} Enviar pelo app (≈ R$ 0,35)
      </Button>
    </div>
  );
}

function NovaConversa({ aoAbrir, aoEnviado }: { aoAbrir: () => void; aoEnviado: (telefone: string) => void }) {
  const [telefone, setTelefone] = useState("");
  const [texto, setTexto] = useState("");
  const digitos = telefone.replace(/\D/g, "");
  const pronto = digitos.length >= 10 && !!texto.trim();
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
      <p className="text-muted-foreground">Envie pelo app (modelo aprovado pela Meta, ≈ R$ 0,35 por conversa iniciada) ou abra o WhatsApp deste aparelho com a mensagem pronta (sem custo).</p>
      <label className="block space-y-1">
        <span className="font-bold">Telefone com DDD</span>
        <Input inputMode="tel" placeholder="(19) 99999-9999" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
      </label>
      <label className="block space-y-1">
        <span className="font-bold">Mensagem</span>
        <Textarea rows={5} className="resize-none" placeholder="Escreva a mensagem" value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      {texto.trim() && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Prévia (WhatsApp do aparelho)</p>
          <p className="whitespace-pre-wrap break-words rounded-xl rounded-tr-none bg-[#D9FDD3] px-2.5 py-1.5 text-[#111B21] shadow-sm">{comAssinatura(texto)}</p>
        </div>
      )}
      {pronto && <EnviarPeloApp telefone={digitos.replace(/^(\d{10,11})$/, "55$1")} texto={texto} aoEnviado={(tel) => { setTelefone(""); setTexto(""); aoEnviado(tel); }} />}
      <Button type="button" variant="outline" className="w-full" disabled={!pronto}
        onClick={() => { abrirNoAparelho(digitos, texto); setTelefone(""); setTexto(""); aoAbrir(); }}>
        <Send /> Abrir no WhatsApp
      </Button>
    </div>
  );
}

/** Conversa que veio de um anúncio turbinado (Instagram/Facebook): mostra o post e o anúncio do site. */
function AnuncioOrigem({ telefone, quem, setRascunho }: { telefone: string; quem?: QuemWhats | undefined; setRascunho: (v: string) => void }) {
  const fn = useServerFn(anuncioDoWhats);
  const { data } = useQuery({ queryKey: ["whats", "anuncio", telefone], queryFn: () => fn({ data: { telefone } }), staleTime: 10 * 60_000 });
  if (!data) return null;
  // Nome conhecido (Base/Cliente com nome de verdade): a mensagem já sai com o nome. Senão, pergunta antes.
  const nome = quem?.nome && !/^whatsapp\b/i.test(quem.nome) ? (quem.nome.trim().split(/\s+/)[0] ?? "") : "";
  const textoLink = (link: string) =>
    `${nome ? `${nome}, segue` : "Segue"} o link do anúncio:\n${link}\n\nNele contém todos os detalhes, mas caso tenha dúvidas, estou à disposição.`;
  return (
    <div className="border-b bg-white text-[#111B21]">
      <p className="flex items-center gap-1.5 bg-[#FDF2F8] px-3 py-1 text-[11px] font-bold text-[#9D174D]">
        <Megaphone className="size-3.5" /> Veio de um anúncio {data.rede === "anúncio" ? "turbinado" : `no ${data.rede}`}
      </p>
      <div className="flex gap-2.5 px-3 py-2">
        {data.foto && <img src={data.foto} alt="" className="size-14 shrink-0 rounded-lg object-cover" />}
        <div className="min-w-0 text-xs">
          <p className="line-clamp-2 text-[13px] font-semibold">{data.titulo}</p>
          {data.resumo && <p className="line-clamp-2 text-[#667781]">{data.resumo}</p>}
          {data.postUrl && (
            <a href={data.postUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#027EB5] hover:underline">
              Ver o post ›
            </a>
          )}
        </div>
      </div>
      {data.site && (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate"><b>No site:</b> {data.site.titulo}</span>
          {!nome && (
            <button type="button" className="rounded-full border px-2.5 py-1 font-semibold" onClick={() => setRascunho("Olá! Tudo bem? Com quem eu falo?")}>
              Perguntar o nome
            </button>
          )}
          <button type="button" className="rounded-full bg-[#25D366] px-2.5 py-1 font-semibold text-white" onClick={() => setRascunho(textoLink(data.site!.link))}>
            Enviar link
          </button>
        </div>
      )}
    </div>
  );
}

const MIDIAS = new Set(["image", "video", "audio", "document", "sticker"]);

/** Foto, vídeo, áudio ou documento dentro da conversa (carrega quando aparece na tela). */
function Midia({ id, texto }: { id: string; texto: string }) {
  const fn = useServerFn(midiaWhats);
  const { data, isLoading, isError } = useQuery({ queryKey: ["whats", "midia", id], queryFn: () => fn({ data: { id } }), staleTime: 50 * 60_000, retry: 1 });
  if (isLoading) return <p className="flex items-center gap-1.5 py-1 text-xs text-[#667781]"><Loader2 className="size-3.5 animate-spin" /> carregando…</p>;
  if (isError || !data) return <p className="whitespace-pre-wrap break-words">{texto}</p>;
  return (
    <div className="space-y-1">
      {data.tipo === "image" || data.tipo === "sticker" ? (
        <a href={data.url} target="_blank" rel="noreferrer"><img src={data.url} alt="" loading="lazy" className="max-h-72 w-full rounded-lg object-cover" /></a>
      ) : data.tipo === "video" ? (
        <video src={data.url} controls preload="metadata" playsInline className="max-h-72 w-full rounded-lg bg-black" />
      ) : data.tipo === "audio" ? (
        <audio src={data.url} controls preload="none" className="w-60 max-w-full" />
      ) : (
        <a href={data.url} target="_blank" rel="noreferrer" className="block rounded-lg bg-black/5 px-2 py-1.5 text-xs font-semibold text-[#027EB5]">{data.nome ?? "Abrir documento"}</a>
      )}
      {data.legenda && <p className="whitespace-pre-wrap break-words">{data.legenda}</p>}
    </div>
  );
}

/** JPG/PNG até ~4,5 MB (limite do WhatsApp é 5 MB). Outros formatos ou maiores viram JPG reduzido. */
async function prepararImagem(arquivo: File): Promise<File> {
  if ((arquivo.type === "image/jpeg" || arquivo.type === "image/png") && arquivo.size <= 4_500_000) return arquivo;
  const bmp = await createImageBitmap(arquivo);
  const escala = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar a imagem.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
  if (!blob) throw new Error("Não foi possível preparar a imagem.");
  return new File([blob], "imagem.jpg", { type: "image/jpeg" });
}
