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
import { ArrowLeft, Check, CheckCheck, Clock, Loader2, MessageCircle, Plus, Search, Send, Settings, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { abrirNoAparelho, comAssinatura, definirAssinatura, janelaAberta, linhaAssinatura, telefoneLegivel, whatsappApi, type WhatsMensagem } from "./whatsapp";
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
  const atualizar = () => void qc.invalidateQueries({ queryKey: ["whats"] });

  const enviar = useMutation({
    mutationFn: (x: { telefone: string; texto: string }) => whatsappApi.enviar(x.telefone, x.texto),
    onSuccess: () => { setRascunho(""); atualizar(); },
    onError: (e, x) => {
      // Trava de custo do servidor: fora das 24 h, manda grátis pelo WhatsApp do aparelho.
      if ((e as { codigo?: string }).codigo === "janela_fechada") { abrirNoAparelho(x.telefone, x.texto); setRascunho(""); return; }
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
    },
  });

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
    return (conversas.data ?? []).filter((c) => !termo || [c.telefone, c.nomePerfil].some((x) => (x ?? "").toLowerCase().includes(termo)));
  }, [conversas.data, busca]);
  const nomeDe = (tel: string) => conversas.data?.find((c) => c.telefone === tel)?.nomePerfil ?? telefoneLegivel(tel);

  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-label="WhatsApp"
        className={cn("fixed bottom-4 left-4 z-40 flex items-center gap-1.5 rounded-full bg-[#25D366] p-3 font-bold text-white shadow-lg", aberto && "hidden", semBotaoNoCelular && "max-md:hidden")}>
        <MessageCircle className="size-5" />
        {naoLidas > 0 && <span className="rounded-full bg-white px-1.5 text-xs leading-5 text-[#128C7E]">{naoLidas}</span>}
      </button>

      <aside className={cn("fixed inset-y-0 right-0 z-50 flex flex-col border-l bg-background shadow-xl", !aberto && "hidden")}
        style={{ width: `min(${LARGURA}px, 100vw)` }} aria-label={`WhatsApp ${NOME_EMPRESA}`}>
        <div className="flex items-center gap-2 bg-[#008069] px-3 py-2.5 text-white">
          {aberta || config || nova
            ? <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Voltar" onClick={() => { setAberta(null); setConfig(false); setNova(false); }}><ArrowLeft /></Button>
            : <MessageCircle className="ml-1 size-5" />}
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{config ? "Conexão do número" : nova ? "Nova conversa" : aberta ? nomeDe(aberta) : "WhatsApp"}</p>
            <p className="truncate text-xs text-white/80">{aberta ? telefoneLegivel(aberta) : conectado ? `${NOME_EMPRESA} · ${status.data?.numero ?? ""}` : "Aguardando conectar o número"}</p>
          </div>
          {!config && !aberta && !nova && <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Nova conversa" onClick={() => setNova(true)}><Plus /></Button>}
        {podeConfigurar && !config && !aberta && !nova && <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Conexão do número" onClick={() => setConfig(true)}><Settings /></Button>}
          <Button size="icon" variant="ghost" className="text-white hover:bg-white/10" aria-label="Fechar" onClick={() => setAberto(false)}><X /></Button>
        </div>

        {config ? (
          <WhatsAppConectar />
        ) : nova ? (
        <NovaConversa aoAbrir={() => setNova(false)} />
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
          <Conversa telefone={aberta} nome={nomeDe(aberta).split(" ")[0] ?? ""} rascunho={rascunho} setRascunho={setRascunho}
            enviando={enviar.isPending} aoEnviar={() => rascunho.trim() && enviar.mutate({ telefone: aberta, texto: rascunho })} />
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
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#DFE5E7] font-bold text-[#54656F]">{(c.nomePerfil ?? "?").slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-bold">{c.nomePerfil ?? telefoneLegivel(c.telefone)}</span>
                        <span className={cn("shrink-0 text-xs", c.naoLidas ? "font-bold text-[#128C7E]" : "text-muted-foreground")}>{quando(c.ultima.em)}</span>
                      </span>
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

function Conversa({ telefone, nome, rascunho, setRascunho, enviando, aoEnviar }: { telefone: string; nome: string; rascunho: string; setRascunho: (v: string) => void; enviando: boolean; aoEnviar: () => void }) {
  const { data: msgs, isLoading } = useQuery({ queryKey: ["whats", "mensagens", telefone], queryFn: () => whatsappApi.mensagens(telefone), refetchInterval: 8_000 });
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [msgs?.length]);
  const livre = janelaAberta(msgs ?? []);
  let diaAnterior = "";
  return (
    <>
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
                  <p className="whitespace-pre-wrap break-words">{m.texto}</p>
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
        {!livre && <p className="rounded-xl bg-muted px-2 py-1.5 text-xs text-muted-foreground">Sem mensagem do cliente nas últimas 24 h: ao enviar, abre o seu WhatsApp com o texto pronto (sem custo). A mensagem aparece aqui depois.</p>}
        <div className="flex items-end gap-2">
          <Textarea rows={Math.min(6, Math.max(2, rascunho.split("\n").length + Math.floor(rascunho.length / 48)))} className="min-h-0 resize-none"
            placeholder="Escreva uma mensagem" value={rascunho} onChange={(e) => setRascunho(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && livre) { e.preventDefault(); aoEnviar(); } }} />
          <Button size="icon" className="size-11 shrink-0 rounded-full bg-[#25D366] text-white hover:bg-[#1ebe5b]" aria-label="Enviar" disabled={!rascunho.trim() || enviando}
            onClick={() => { if (livre) { aoEnviar(); return; } abrirNoAparelho(telefone, rascunho); setRascunho(""); }}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </div>
      </div>
    </>
  );
}

function NovaConversa({ aoAbrir }: { aoAbrir: () => void }) {
  const [telefone, setTelefone] = useState("");
  const [texto, setTexto] = useState("");
  const digitos = telefone.replace(/\D/g, "");
  const pronto = digitos.length >= 10 && !!texto.trim();
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
      <p className="text-muted-foreground">Abre o WhatsApp deste aparelho com a mensagem pronta (sem custo). A mensagem sai com o seu nome na primeira linha.</p>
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
          <p className="text-xs text-muted-foreground">Prévia</p>
          <p className="whitespace-pre-wrap break-words rounded-xl rounded-tr-none bg-[#D9FDD3] px-2.5 py-1.5 text-[#111B21] shadow-sm">{comAssinatura(texto)}</p>
        </div>
      )}
      <Button type="button" className="w-full bg-[#25D366] text-white hover:bg-[#1ebe5b]" disabled={!pronto}
        onClick={() => { abrirNoAparelho(digitos, texto); setTelefone(""); setTexto(""); aoAbrir(); }}>
        <Send /> Abrir no WhatsApp
      </Button>
    </div>
  );
}
