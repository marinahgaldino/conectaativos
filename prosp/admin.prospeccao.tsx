import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { equipmentLink } from "@/lib/equipment-link";
import { listAdminAnuncios } from "@/lib/equipments.functions";
import { listAdminColecoes } from "@/lib/colecoes.functions";
import { linkColecao } from "@/lib/colecoes";
import {
  deleteProspect,
  listProspectHighlights,
  listProspects,
  saveProspect,
  saveProspectHighlight,
  listGanhoVendedora,
  saveProspectRepasse,
  contextoProspeccao,
  IMPOSTO_PCT,
  type Prospect,
  type ProspectInput,
} from "@/lib/prospeccao.functions";
import { cn } from "@/lib/utils";
import {
  listAnuncioVendedoras,
  listProjetosProspeccaoUnica,
  listVendedoras,
  saveProjetoDestaque,
  saveAnuncioVendedora,
} from "@/lib/vendedoras.functions";

export const Route = createFileRoute("/_authenticated/admin/prospeccao")({
  head: () => ({
    meta: [{ title: "Prospecção — Conecta Ativos" }, { name: "robots", content: "noindex" }],
  }),
  validateSearch: (
    s: Record<string, unknown>,
  ): { anuncio?: string; projeto?: string; de?: "marina" | "fabia" | "gabi" } => {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
    // "de": painel de onde a prospecção foi aberta (o nome dela vai nas mensagens).
    const de = s["de"] === "marina" || s["de"] === "fabia" || s["de"] === "gabi" ? { de: s["de"] as "marina" | "fabia" | "gabi" } : {};
    if (uuid(s["projeto"])) return { projeto: s["projeto"] as string, ...de };
    if (uuid(s["anuncio"])) return { anuncio: s["anuncio"] as string, ...de };
    return de;
  },
  component: AdminProspeccao,
});

const CHAVE = ["admin-prospeccao"];
type Filtro = "todos" | "pendentes" | "contatados";

/** Sugere o nome a partir do link do LinkedIn (linkedin.com/in/joao-silva-123 → "Joao Silva"). */
/** Aceita só endereço de perfil/empresa do LinkedIn (evita colar a mensagem no lugar do link). */
function linkValido(url: string): boolean {
  return /^(https?:\/\/)?([a-z]{2,3}\.)?(www\.)?linkedin\.com\/\S+$/i.test(url.trim());
}

function nomeDoLinkedin(url: string): string | null {
  const m = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!m?.[1]) return null;
  let slug = m[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    /* mantém como veio */
  }
  const partes = slug
    .split("-")
    .filter((p) => p && !/\d/.test(p) && p.length > 1)
    .slice(0, 4);
  if (!partes.length) return null;
  return partes.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(" ");
}

const VAZIO: ProspectInput = {
  empresa: "",
  segmento: "",
  contato_nome: "",
  cargo: "",
  linkedin_url: "",
  telefone: "",
  email: "",
};

/** Primeiro nome do contato, com inicial maiúscula ("JOÃO da Silva" → "João"). */
function primeiroNome(nome: string | null): string {
  const n = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  return n ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : "";
}

/** Quem está usando a página: o nome entra nas mensagens. Fica salvo neste navegador. */
const REMETENTES = {
  marina: { nome: "Marina", assinatura: "Marina Galdino" },
  fabia: { nome: "Fabia", assinatura: "Fabia" },
  gabi: { nome: "Gabi", assinatura: "Gabi" },
} as const;
type Remetente = keyof typeof REMETENTES;
const CHAVE_REMETENTE = "prospeccao:remetente";

function lerRemetente(): Remetente {
  try {
    const salvo = localStorage.getItem(CHAVE_REMETENTE);
    return salvo === "fabia" || salvo === "gabi" ? salvo : "marina";
  } catch {
    return "marina";
  }
}

/** Frase do equipamento nas mensagens: o destaque do anúncio ou, sem ele, "um <título> usado". */
function fraseEquipamento(destaque: string, titulo: string): string {
  const d = destaque.trim().replace(/[.\s]+$/, "");
  return d || `um ${titulo} usado`;
}

function textosContato(
  p: Prospect,
  equipamento: string,
  link: string,
  quem: Remetente,
  destaque: string,
) {
  const eu = REMETENTES[quem];
  const nome = primeiroNome(p.contato_nome);
  const empresa = p.empresa.trim();
  const item = fraseEquipamento(destaque, equipamento);
  const convite = `${nome ? `Olá, ${nome}!` : "Olá!"} Sou a ${eu.nome}, da Conecta Ativos. Temos ${item}. Acho que pode fazer sentido para vocês. Posso te mandar fotos e vídeo?`;
  const fechamento = `Está disponível para visita. Faz sentido para a ${empresa}? Se não for com você, consegue me indicar quem cuida da compra de equipamentos aí?`;
  const outros = "E se precisarem comprar ou vender outros equipamentos, contem com a gente.";
  const aceitou = [
    `Obrigada por aceitar${nome ? `, ${nome}` : ""}.`,
    "",
    `Temos ${item}.`,
    "",
    `Fotos e detalhes: ${link}`,
    "",
    fechamento,
    "",
    outros,
  ].join("\n");
  const assunto = `${equipamento} | Conecta Ativos`;
  const corpo = [
    nome ? `Olá, ${nome}, tudo bem?` : "Olá, tudo bem?",
    "",
    `Sou a ${eu.nome}, da Conecta Ativos. Temos ${item}. Acho que pode fazer sentido para vocês.`,
    "",
    `Fotos e detalhes: ${link}`,
    "",
    fechamento,
    "",
    outros,
    "",
    "Atenciosamente,",
    eu.assinatura,
    "Conecta Ativos",
    "conectaativos.ind.br",
  ].join("\n");
  const whatsapp = [
    `${nome ? `Olá, ${nome}, tudo bem?` : "Olá, tudo bem?"} Sou a ${eu.nome}, da Conecta Ativos.`,
    "",
    `Temos ${item}. Acho que pode fazer sentido para a ${empresa}.`,
    "",
    `Fotos e detalhes: ${link}`,
    "",
    fechamento,
    "",
    outros,
  ].join("\n");
  return { convite, aceitou, assunto, corpo, whatsapp };
}

/** Número para o link do WhatsApp: só dígitos, com 55 na frente quando faltar. */
function numeroWhatsapp(tel: string | null | undefined): string | null {
  const d = String(tel ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return d.startsWith("55") && d.length >= 12 ? d : `55${d}`;
}

async function copiar(texto: string, oque: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(`${oque} copiada`);
  } catch {
    toast.error("Não foi possível copiar. Selecione o texto e copie.");
  }
}

type Canal = "whatsapp" | "linkedin" | "email";

/** Mensagens prontas para o contato (LinkedIn e e-mail), editáveis antes de copiar. */
function Mensagens({
  p,
  equipamento,
  link,
  quem,
  destaque,
  aoSalvarEmail,
  aoSalvarTelefone,
  canalInicial,
}: {
  p: Prospect;
  equipamento: string;
  link: string;
  quem: Remetente;
  destaque: string;
  aoSalvarEmail: (email: string) => void;
  aoSalvarTelefone: (telefone: string) => void;
  canalInicial?: Canal | undefined;
}) {
  const base = textosContato(p, equipamento, link, quem, destaque);
  const [convite, setConvite] = useState(base.convite);
  const [aceitou, setAceitou] = useState(base.aceitou);
  const [assunto, setAssunto] = useState(base.assunto);
  const [corpo, setCorpo] = useState(base.corpo);
  const [zap, setZap] = useState(base.whatsapp);
  const [tel, setTel] = useState(p.telefone ?? "");
  const numero = numeroWhatsapp(tel);
  const [canal, setCanal] = useState<Canal>(
    canalInicial ?? (p.telefone ? "whatsapp" : p.email && !p.linkedin_url ? "email" : "linkedin"),
  );
  const area = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";
  return (
    <div className="space-y-3 border-t border-border pt-3 md:col-span-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-metal">Contato por:</span>
        {(
          [
            ["whatsapp", "WhatsApp"],
            ["linkedin", "LinkedIn"],
            ["email", "E-mail"],
          ] as const
        ).map(([v, rotulo]) => (
          <Button
            key={v}
            size="sm"
            variant={canal === v ? "default" : "outline"}
            className="rounded-full"
            onClick={() => setCanal(v)}
          >
            {rotulo}
          </Button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {canal === "whatsapp" && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-metal">WhatsApp</p>
            <Input
              placeholder="WhatsApp com DDD"
              inputMode="tel"
              value={tel}
              onChange={(e) => setTel(e.target.value)}
              onBlur={(e) => {
                if ((e.target.value.trim() || null) !== (p.telefone || null))
                  aoSalvarTelefone(e.target.value);
              }}
            />
            <textarea
              className={cn(area, "min-h-[214px]")}
              value={zap}
              onChange={(e) => setZap(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="rounded-full" disabled={!numero} asChild={!!numero}>
                {numero ? (
                  <a
                    href={`https://wa.me/${numero}?text=${encodeURIComponent(zap)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle className="h-4 w-4" /> Abrir no WhatsApp
                  </a>
                ) : (
                  <span>
                    <MessageCircle className="h-4 w-4" /> Abrir no WhatsApp
                  </span>
                )}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => void copiar(zap, "Mensagem")}
              >
                <Copy className="h-4 w-4" /> Copiar
              </Button>
            </div>
          </div>
        )}
        {canal === "linkedin" && (
          <>
            <div className="space-y-2">
              <p className="text-xs font-medium text-metal">1. Convite do LinkedIn</p>
              <textarea
                className={cn(area, "min-h-[260px]")}
                value={convite}
                onChange={(e) => setConvite(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  className="rounded-full"
                  onClick={() => void copiar(convite, "Mensagem")}
                >
                  <Copy className="h-4 w-4" /> Copiar convite
                </Button>
                <span
                  className={cn(
                    "text-xs",
                    convite.length > 300 ? "text-destructive" : "text-metal",
                  )}
                >
                  {convite.length}/300 caracteres
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-metal">2. Depois que aceitar (LinkedIn)</p>
              <textarea
                className={cn(area, "min-h-[260px]")}
                value={aceitou}
                onChange={(e) => setAceitou(e.target.value)}
              />
              <Button
                size="sm"
                className="rounded-full"
                onClick={() => void copiar(aceitou, "Mensagem")}
              >
                <Copy className="h-4 w-4" /> Copiar mensagem
              </Button>
            </div>
          </>
        )}
        {canal === "email" && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-metal">E-mail</p>
            <Input
              type="email"
              placeholder="E-mail do contato"
              defaultValue={p.email ?? ""}
              onBlur={(e) => {
                if ((e.target.value.trim() || null) !== (p.email || null))
                  aoSalvarEmail(e.target.value);
              }}
            />
            <Input
              value={assunto}
              onChange={(e) => setAssunto(e.target.value)}
              aria-label="Assunto"
            />
            <textarea
              className={cn(area, "min-h-[260px]")}
              value={corpo}
              onChange={(e) => setCorpo(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className="rounded-full"
                onClick={() => void copiar(`Assunto: ${assunto}\n\n${corpo}`, "Mensagem")}
              >
                <Copy className="h-4 w-4" /> Copiar e-mail
              </Button>
              {p.email && (
                <Button size="sm" variant="outline" className="rounded-full" asChild>
                  <a
                    href={`mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`}
                  >
                    <Mail className="h-4 w-4" /> Abrir no e-mail
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AdminProspeccao() {
  const qc = useQueryClient();
  const listar = useServerFn(listProspects);
  const listarAnuncios = useServerFn(listAdminAnuncios);
  const salvar = useServerFn(saveProspect);
  const excluir = useServerFn(deleteProspect);
  // Administradora vê tudo; cada vendedora abre só a Prospecção dos anúncios dela.
  const fnCtx = useServerFn(contextoProspeccao);
  const { data: ctx } = useQuery({ queryKey: ["prospeccao-ctx"], queryFn: () => fnCtx() });
  const admin = ctx?.admin === true;
  const vendedoraCtx = ctx && !ctx.admin ? ctx : null;
  const { data: prospects = [], isLoading } = useQuery({
    queryKey: CHAVE,
    queryFn: () => listar(),
    enabled: !!ctx,
  });
  const { data: anunciosAdmin = [] } = useQuery({
    queryKey: ["admin-anuncios"],
    queryFn: () => listarAnuncios(),
    enabled: admin,
  });
  const anuncios = (vendedoraCtx ? vendedoraCtx.anuncios : anunciosAdmin) as unknown as typeof anunciosAdmin;
  const listarDestaques = useServerFn(listProspectHighlights);
  const salvarDestaque = useServerFn(saveProspectHighlight);
  const { data: destaques = {} } = useQuery({
    queryKey: ["admin-prospeccao-destaques"],
    queryFn: () => listarDestaques(),
    enabled: !!ctx,
  });
  const busca = Route.useSearch();
  // Valor do seletor: id do anúncio, ou "p:<id do projeto>" para a Prospecção única do projeto.
  const [selecao, setAnuncio] = useState<string>(
    busca.projeto ? `p:${busca.projeto}` : (busca.anuncio ?? ""),
  );
  const projetoSel = selecao.startsWith("p:") ? selecao.slice(2) : "";
  const anuncio = projetoSel ? "" : selecao;
  const fnUnicos = useServerFn(listProjetosProspeccaoUnica);
  const { data: unicosAdmin = [] } = useQuery({
    queryKey: ["prospeccao-unica"],
    queryFn: () => fnUnicos(),
    enabled: admin,
  });
  const unicos = vendedoraCtx ? vendedoraCtx.unicos : unicosAdmin;
  const [anuncioNovo, setAnuncioNovo] = useState<string>("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [novo, setNovo] = useState<ProspectInput>(VAZIO);
  const [salvando, setSalvando] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [canalEscolhido, setCanalEscolhido] = useState<Record<string, Canal>>({});
  const [quem, setQuem] = useState<Remetente>(busca.de ?? "marina");
  useEffect(() => setQuem(vendedoraCtx ? vendedoraCtx.eu : (busca.de ?? lerRemetente())), [busca.de, vendedoraCtx]);
  const [trocarQuem, setTrocarQuem] = useState(false);
  const [ajustesAbertos, setAjustesAbertos] = useState(false);
  const [novoAberto, setNovoAberto] = useState(false);
  const fnVendedoras = useServerFn(listVendedoras);
  const { data: vendedorasLista = [] } = useQuery({
    queryKey: ["vendedoras"],
    queryFn: () => fnVendedoras(),
    enabled: admin,
  });
  const corQuem = vendedoraCtx ? (vendedoraCtx.cor ?? undefined) : vendedorasLista.find((v) => v.slug === quem)?.cor;
  const escolherQuem = (q: Remetente) => {
    setQuem(q);
    try {
      localStorage.setItem(CHAVE_REMETENTE, q);
    } catch {
      /* sem armazenamento: vale só nesta visita */
    }
  };

  const titulos = useMemo(
    () => new Map(anuncios.map((a) => [a.id, a.titulo || `${a.fabricante} ${a.modelo}`])),
    [anuncios],
  );
  const listarProjetos = useServerFn(listAdminColecoes);
  const { data: projetosAdmin = [] } = useQuery({
    queryKey: ["admin-colecoes"],
    queryFn: () => listarProjetos(),
    enabled: admin,
  });
  const projetos = (vendedoraCtx ? vendedoraCtx.projetos : projetosAdmin) as unknown as typeof projetosAdmin;
  // Anúncio fora do ar que faz parte de um projeto no site: o link da mensagem vai para a página do projeto.
  const links = useMemo(() => {
    const projetoDe = new Map<string, string>();
    for (const c of projetos)
      if (c.ativa) for (const e of c.colecao_equipments) projetoDe.set(e.equipment_id, c.slug);
    return new Map(
      anuncios.map((a) => {
        const slug = projetoDe.get(a.id);
        return [a.id, !a.publicado && slug ? linkColecao(slug) : equipmentLink(a)];
      }),
    );
  }, [anuncios, projetos]);
  // Busca do topo: só equipamentos que já têm empresas para prospectar.
  const comLista = useMemo(() => {
    const cont = new Map<string, { total: number; feitos: number }>();
    for (const p of prospects) {
      if (!p.equipment_id) continue;
      const c = cont.get(p.equipment_id) ?? { total: 0, feitos: 0 };
      c.total += 1;
      if (p.contatado) c.feitos += 1;
      cont.set(p.equipment_id, c);
    }
    return [...cont.entries()]
      .map(([id, c]) => ({ id, titulo: titulos.get(id) ?? "Anúncio", ...c }))
      .sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
  }, [prospects, titulos]);
  // Para adicionar empresa: qualquer anúncio no ar.
  const todosNoAr = useMemo(
    () =>
      anuncios
        .filter((a) => a.publicado)
        .map((a) => ({ id: a.id, titulo: titulos.get(a.id) ?? "" }))
        .sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR")),
    [anuncios, titulos],
  );
  const projetosUnicos = useMemo(
    () =>
      projetos
        .filter((c) => c.colecao_equipments.length > 1)
        .flatMap((c) => {
          const u = unicos.find((x) => x.id === c.id);
          if (!u) return [];
          const link =
            u.soLink && u.slugPublico
              ? linkColecao(u.slugPublico)
              : c.ativa
                ? linkColecao(c.slug)
                : null;
          return [
            {
              id: c.id,
              nome: c.nome,
              titulo: u.nomePublico || c.nome,
              destaque: u.destaque,
              link,
              itens: new Set(c.colecao_equipments.map((e) => e.equipment_id)),
            },
          ];
        }),
    [projetos, unicos],
  );
  const projetoAtual = projetosUnicos.find((p) => p.id === projetoSel) ?? null;
  const itensProjeto = projetoAtual?.itens ?? null;
  // Anúncio que está num projeto com Prospecção única: a mensagem oferece o projeto todo.
  const projetoDoItem = useMemo(() => {
    const m = new Map<string, (typeof projetosUnicos)[number]>();
    for (const p of projetosUnicos) for (const id of p.itens) m.set(id, p);
    return m;
  }, [projetosUnicos]);
  const salvarDestaqueProjeto = useServerFn(saveProjetoDestaque);
  async function gravarDestaqueProjeto(texto: string) {
    if (!projetoAtual || texto.trim() === projetoAtual.destaque.trim()) return;
    try {
      await salvarDestaqueProjeto({ data: { projetoId: projetoAtual.id, destaque: texto } });
      await qc.invalidateQueries({ queryKey: ["prospeccao-unica"] });
      toast.success("Destaque do projeto salvo");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }
  // Projeto: a empresa nova entra no anúncio do projeto que já tem mais empresas.
  const destinoProjeto = useMemo(() => {
    if (!itensProjeto) return "";
    const cont = new Map<string, number>();
    for (const p of prospects)
      if (p.equipment_id && itensProjeto.has(p.equipment_id))
        cont.set(p.equipment_id, (cont.get(p.equipment_id) ?? 0) + 1);
    const mais = [...cont.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return mais ?? [...itensProjeto][0] ?? "";
  }, [itensProjeto, prospects]);
  const destinoNovo = anuncioNovo || anuncio || destinoProjeto;

  async function gravarDestaque(texto: string) {
    if (!anuncio || texto.trim() === (destaques[anuncio] ?? "").trim()) return;
    try {
      await salvarDestaque({ data: { equipmentId: anuncio, destaque: texto } });
      await qc.invalidateQueries({ queryKey: ["admin-prospeccao-destaques"] });
      toast.success("Destaque salvo");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  const doAnuncio = prospects.filter((p) =>
    itensProjeto
      ? !!p.equipment_id && itensProjeto.has(p.equipment_id)
      : !anuncio || p.equipment_id === anuncio,
  );
  const visiveis = doAnuncio.filter((p) =>
    filtro === "todos" ? true : filtro === "contatados" ? p.contatado : !p.contatado,
  );
  const feitos = doAnuncio.filter((p) => p.contatado).length;

  const recarregar = () => qc.invalidateQueries({ queryKey: CHAVE });

  async function atualizar(p: Prospect, values: ProspectInput) {
    qc.setQueryData<Prospect[]>(CHAVE, (old) =>
      (old ?? []).map((x) => (x.id === p.id ? ({ ...x, ...values } as Prospect) : x)),
    );
    try {
      await salvar({ data: { id: p.id, values } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
      void recarregar();
    }
  }

  async function adicionar() {
    if (!novo.empresa?.trim()) {
      toast.error("Informe a empresa.");
      return;
    }
    if (novo.linkedin_url?.trim() && !linkValido(novo.linkedin_url)) {
      toast.error("Cole o link do perfil (linkedin.com/in/...).");
      return;
    }
    setSalvando(true);
    try {
      if (!destinoNovo) {
        toast.error("Escolha o anúncio.");
        return;
      }
      await salvar({ data: { values: { ...novo, equipment_id: destinoNovo } } });
      setNovo(VAZIO);
      await recarregar();
      toast.success("Empresa adicionada");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function remover(p: Prospect) {
    if (!window.confirm(`Remover ${p.empresa} da lista?`)) return;
    try {
      await excluir({ data: { id: p.id } });
      await recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível remover.");
    }
  }

  const campo = (k: keyof ProspectInput) => ({
    value: (novo[k] as string | undefined) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setNovo((n) => ({ ...n, [k]: e.target.value })),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Prospecção</h1>
        <p className="text-sm text-muted-foreground">
          {vendedoraCtx
            ? "Empresas e contatos para oferecer os seus anúncios. As mensagens saem com o seu nome."
            : "Empresas e contatos para oferecer cada anúncio. Só você vê."}
        </p>
        {vendedoraCtx ? null : busca.de && !trocarQuem ? (
          <div className="mt-3 inline-flex flex-wrap items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-sm">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: corQuem ?? "#94A3B8" }} />
            <span>
              Painel da <b>{REMETENTES[quem].nome}</b> · as mensagens saem assinadas por ela
            </span>
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => setTrocarQuem(true)}>
              trocar
            </button>
          </div>
        ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-metal">Quem está usando:</span>
          {(Object.keys(REMETENTES) as Remetente[]).map((q) => (
            <label
              key={q}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5",
                quem === q ? "border-primary bg-primary-soft text-graphite" : "border-border",
              )}
            >
              <Checkbox
                checked={quem === q}
                onCheckedChange={(v) => v === true && escolherQuem(q)}
                aria-label={REMETENTES[q].nome}
              />
              {REMETENTES[q].nome}
            </label>
          ))}
        </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select
          className="h-11 w-full min-w-0 rounded-2xl border border-border bg-surface px-3 text-sm sm:w-auto sm:max-w-md sm:flex-1"
          value={selecao}
          onChange={(e) => setAnuncio(e.target.value)}
          aria-label="Equipamento com empresas"
        >
          <option value="">Todos os equipamentos com empresas ({comLista.length})</option>
          {projetosUnicos.map((p) => (
            <option key={p.id} value={`p:${p.id}`}>
              Projeto {p.nome} ({p.itens.size} anúncios, prospecção única)
            </option>
          ))}
          {comLista.map((a) => (
            <option key={a.id} value={a.id}>
              {a.titulo} ({a.feitos}/{a.total} contatados)
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          {(
            [
              ["todos", "Todos"],
              ["pendentes", "A contatar"],
              ["contatados", "Contatados"],
            ] as Array<[Filtro, string]>
          ).map(([f, rotulo]) => (
            <Button
              key={f}
              size="sm"
              variant={filtro === f ? "default" : "outline"}
              className="rounded-full"
              onClick={() => setFiltro(f)}
            >
              {rotulo}
            </Button>
          ))}
        </div>
        <p className="text-sm text-metal">
          {feitos} de {doAnuncio.length} contatados
        </p>
      </div>

      {admin && (anuncio || projetoAtual) && (
        <div className="rounded-2xl border border-border bg-surface">
          <button
            type="button"
            onClick={() => setAjustesAbertos((v) => !v)}
            className="flex w-full items-center justify-between gap-3 p-4 text-left"
            aria-expanded={ajustesAbertos}
          >
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-sm font-medium text-graphite">
                <Settings2 className="h-4 w-4 text-metal" /> Ajustes {projetoAtual ? "do projeto" : "do anúncio"}
              </span>
              <span className="block text-xs text-metal">
                {projetoAtual ? "Destaque do projeto nas mensagens" : "Destaque nas mensagens · vendedora · comissão"}
              </span>
            </span>
            <ChevronDown className={cn("h-4 w-4 shrink-0 text-metal transition-transform", ajustesAbertos && "rotate-180")} />
          </button>
          {ajustesAbertos && (
            <div className="space-y-3 border-t border-border p-3">
      {anuncio && (
        <div className="rounded-2xl border border-border bg-surface p-4">
          <label className="text-sm font-medium text-graphite" htmlFor="destaque">
            Destaque do equipamento nas mensagens
          </label>
          <p className="text-xs text-metal">
            Entra depois de "Temos ...". Ex.: um misturador de 5.000 L em aço inox 316, motor de 20
            CV. Use fatos, sem promessa técnica.
          </p>
          <Input
            id="destaque"
            key={`${anuncio}-${destaques[anuncio] ?? ""}`}
            className="mt-2"
            placeholder={`um ${titulos.get(anuncio) ?? "equipamento"} usado`}
            defaultValue={destaques[anuncio] ?? ""}
            onBlur={(e) => void gravarDestaque(e.target.value)}
          />
        </div>
      )}

      {projetoAtual && (
        <div className="rounded-2xl border border-border bg-surface p-4">
          <label className="text-sm font-medium text-graphite" htmlFor="destaque-projeto">
            Destaque do projeto nas mensagens
          </label>
          <p className="text-xs text-metal">
            Entra depois de "Temos ...". Vale para todas as empresas deste projeto.
            {projetoAtual.link ? ` Link enviado: ${projetoAtual.link}` : ""}
          </p>
          <Input
            id="destaque-projeto"
            key={`${projetoAtual.id}-${projetoAtual.destaque}`}
            className="mt-2"
            placeholder="tanques e misturadores em aço inox"
            defaultValue={projetoAtual.destaque}
            onBlur={(e) => void gravarDestaqueProjeto(e.target.value)}
          />
        </div>
      )}

      {anuncio && <VendedoraDoAnuncio equipmentId={anuncio} />}

      {anuncio && <GanhoVendedora equipmentId={anuncio} />}
            </div>
          )}
        </div>
      )}

      {!novoAberto ? (
        <Button
          variant="outline"
          className="rounded-2xl border-dashed text-primary"
          onClick={() => setNovoAberto(true)}
        >
          <Plus className="h-4 w-4" /> Adicionar empresa
        </Button>
      ) : (
      <div className="rounded-2xl border border-border bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-graphite">Adicionar empresa</p>
          <button type="button" className="text-xs text-metal hover:underline" onClick={() => setNovoAberto(false)}>
            Fechar
          </button>
        </div>
        <select
          className="mb-2 h-11 w-full rounded-2xl border border-border bg-background px-3 text-sm"
          value={destinoNovo}
          onChange={(e) => setAnuncioNovo(e.target.value)}
          aria-label="Anúncio da empresa"
        >
          <option value="">Escolha o anúncio *</option>
          {todosNoAr.map((a) => (
            <option key={a.id} value={a.id}>
              {a.titulo}
            </option>
          ))}
        </select>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Input placeholder="Empresa *" {...campo("empresa")} />
          <Input placeholder="Segmento (ex.: cola de sapateiro)" {...campo("segmento")} />
          <Input
            placeholder="Link do LinkedIn"
            value={novo.linkedin_url ?? ""}
            onChange={(e) => {
              const url = e.target.value;
              setNovo((n) => ({
                ...n,
                linkedin_url: url,
                contato_nome: n.contato_nome || nomeDoLinkedin(url) || "",
              }));
            }}
          />
          <Input placeholder="Nome do contato" {...campo("contato_nome")} />
          <Input placeholder="Cargo" {...campo("cargo")} />
          <Input placeholder="WhatsApp / telefone" {...campo("telefone")} />
          <Input placeholder="E-mail" type="email" {...campo("email")} />
        </div>
        <Button className="mt-3 rounded-2xl" disabled={salvando} onClick={() => void adicionar()}>
          {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Adicionar
        </Button>
      </div>
      )}

      {isLoading || !ctx ? (
        <p className="flex items-center gap-2 text-sm text-metal">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
        </p>
      ) : visiveis.length === 0 ? (
        <p className="text-sm text-metal">Nenhuma empresa nesta lista.</p>
      ) : (
        <ul className="space-y-2">
          {visiveis.map((p) => (
            <li
              key={p.id}
              className={cn(
                "grid gap-3 rounded-2xl border border-border bg-surface p-3 md:grid-cols-[auto_minmax(0,1fr)_15rem]",
                p.contatado && "opacity-70",
              )}
            >
              <label className="flex items-start gap-2 pt-1 text-xs text-metal">
                <Checkbox
                  checked={p.contatado}
                  onCheckedChange={(v) => void atualizar(p, { contatado: v === true })}
                  aria-label="Contatado"
                />
                <span className="md:hidden">Contatado</span>
              </label>
              <div className="min-w-0">
                <p className={cn("font-semibold text-graphite", p.contatado && "line-through")}>
                  {p.empresa}
                </p>
                {p.segmento && <p className="text-xs text-metal">{p.segmento}</p>}
                {(p.contato_nome || p.cargo) && (
                  <p className="mt-1 text-sm text-graphite">
                    {[p.contato_nome, p.cargo].filter(Boolean).join(" · ")}
                  </p>
                )}
                {(p.telefone || p.email) && (
                  <p className="text-xs text-metal">
                    {[p.telefone, p.email].filter(Boolean).join(" · ")}
                  </p>
                )}
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {numeroWhatsapp(p.telefone) && (
                    <a
                      href={`https://wa.me/${numeroWhatsapp(p.telefone)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      WhatsApp <MessageCircle className="h-3 w-3" />
                    </a>
                  )}
                  {p.site_url && (
                    <a
                      href={p.site_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      Site <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {p.linkedin_url && (
                    <a
                      href={p.linkedin_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      LinkedIn <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {!anuncio && p.equipment_id && (
                    <span className="text-metal">{titulos.get(p.equipment_id)}</span>
                  )}
                  {p.contatado && p.contatado_em && (
                    <span className="text-metal">
                      Contatado em{" "}
                      {new Date(p.contatado_em).toLocaleDateString("pt-BR", {
                        timeZone: "America/Sao_Paulo",
                      })}
                    </span>
                  )}
                </div>
                <textarea
                  rows={1}
                  className="mt-2 min-h-[38px] w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
                  placeholder="Observações (retorno, próximo passo...)"
                  defaultValue={p.observacoes ?? ""}
                  onBlur={(e) => {
                    if ((e.target.value || null) !== (p.observacoes || null))
                      void atualizar(p, { observacoes: e.target.value });
                  }}
                />
              </div>
              <div className="flex flex-wrap items-start justify-end gap-1">
                <FormaContato
                  p={p}
                  salvar={(v) => void atualizar(p, v)}
                  aoEscolher={(c) => {
                    setCanalEscolhido((m) => ({ ...m, [p.id]: c }));
                    setAberto(p.id);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setAberto((a) => (a === p.id ? null : p.id))}
                >
                  Mensagens
                  <ChevronDown
                    className={cn("h-4 w-4 transition-transform", aberto === p.id && "rotate-180")}
                  />
                </Button>
                {admin && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remover ${p.empresa}`}
                    onClick={() => void remover(p)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              {aberto === p.id && (
                <Mensagens
                  key={`${p.id}-${p.contato_nome ?? ""}-${quem}-${(p.equipment_id && (projetoDoItem.get(p.equipment_id)?.destaque || destaques[p.equipment_id])) || ""}-${canalEscolhido[p.id] ?? ""}`}
                  canalInicial={canalEscolhido[p.id]}
                  p={p}
                  quem={quem}
                  destaque={
                    (p.equipment_id &&
                      (projetoDoItem.get(p.equipment_id)?.destaque || destaques[p.equipment_id])) ||
                    ""
                  }
                  equipamento={
                    (p.equipment_id &&
                      (projetoDoItem.get(p.equipment_id)?.titulo || titulos.get(p.equipment_id))) ||
                    "equipamento"
                  }
                  link={
                    (p.equipment_id &&
                      (projetoDoItem.get(p.equipment_id)?.link || links.get(p.equipment_id))) ||
                    "https://conectaativos.ind.br"
                  }
                  aoSalvarEmail={(email) => void atualizar(p, { email })}
                  aoSalvarTelefone={(telefone) => void atualizar(p, { telefone })}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const reais = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

/** Qual vendedora cuida deste anúncio (ele aparece no painel dela). */
function VendedoraDoAnuncio({ equipmentId }: { equipmentId: string }) {
  const qc = useQueryClient();
  const fnLista = useServerFn(listVendedoras);
  const fnAtrib = useServerFn(listAnuncioVendedoras);
  const fnSalvar = useServerFn(saveAnuncioVendedora);
  const { data: vendedoras = [] } = useQuery({
    queryKey: ["vendedoras"],
    queryFn: () => fnLista(),
  });
  const { data: atrib = {} } = useQuery({
    queryKey: ["anuncio-vendedoras"],
    queryFn: () => fnAtrib(),
  });
  const atual = atrib[equipmentId] ?? "";
  async function escolher(v: string) {
    try {
      await fnSalvar({ data: { equipmentId, vendedora: v || null } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["anuncio-vendedoras"] }),
        qc.invalidateQueries({ queryKey: ["painel-vendedora"] }),
      ]);
      toast.success(v ? "Anúncio no painel da vendedora" : "Anúncio sem vendedora");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4">
      <label className="text-sm font-medium text-graphite" htmlFor="vendedora-anuncio">
        Vendedora deste anúncio
      </label>
      <select
        id="vendedora-anuncio"
        className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
        value={atual}
        onChange={(e) => void escolher(e.target.value)}
      >
        <option value="">Nenhuma (só Marina)</option>
        {vendedoras.map((v) => (
          <option key={v.slug} value={v.slug}>
            {v.nome}
          </option>
        ))}
      </select>
      {atual && (
        <span
          className="h-3 w-3 rounded-full"
          style={{ background: vendedoras.find((v) => v.slug === atual)?.cor }}
          aria-hidden
        />
      )}
      <p className="text-xs text-metal">
        O anúncio aparece no painel dela, com a comissão calculada pelo repasse abaixo.
      </p>
    </div>
  );
}

/** Comissão: quanto a vendedora ganha em cada item do anúncio/projeto: comissão − imposto, vezes o repasse. */
function GanhoVendedora({ equipmentId }: { equipmentId: string }) {
  const qc = useQueryClient();
  const listar = useServerFn(listGanhoVendedora);
  const salvar = useServerFn(saveProspectRepasse);
  const chave = ["admin-prospeccao-ganho", equipmentId];
  const [aberto, setAberto] = useState(true);
  const [lido, setLido] = useState(false);
  useEffect(() => {
    try {
      setAberto(localStorage.getItem("prospeccao:comissao-aberta") !== "0");
    } catch {
      /* sem armazenamento: fica aberto */
    }
    setLido(true);
  }, []);
  useEffect(() => {
    if (!lido) return;
    try {
      localStorage.setItem("prospeccao:comissao-aberta", aberto ? "1" : "0");
    } catch {
      /* ignora */
    }
  }, [aberto, lido]);
  const { data, isLoading } = useQuery({
    queryKey: chave,
    queryFn: () => listar({ data: { equipmentId } }),
  });
  // Percentual que vale (regra 38/45% ou o ajuste manual, sempre dentro do teto de 45%).
  const repasse = data?.repassePct ?? null;
  const manual = data?.manual ?? null;
  const fator = repasse == null ? null : (1 - IMPOSTO_PCT / 100) * (repasse / 100);
  const comComissao = (data?.itens ?? []).filter((i) => i.comissao != null);
  const total = fator == null ? 0 : comComissao.reduce((s, i) => s + (i.comissao ?? 0) * fator, 0);
  const liquida = (c: number | null) => (c ?? 0) * (1 - IMPOSTO_PCT / 100);
  const totalComissao = comComissao.reduce((s, i) => s + liquida(i.comissao), 0);
  const totalCliente = comComissao.reduce((s, i) => s + (i.cliente ?? 0), 0);
  const totalBruta = comComissao.reduce((s, i) => s + (i.comissao ?? 0), 0);
  const pct = (c: number | null, cli: number | null) =>
    c != null && cli != null && cli > 0
      ? `${((c / cli) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`
      : "—";

  async function gravar(texto: string) {
    const t = texto.trim().replace("%", "").replace(",", ".");
    const v = t ? Number(t) : null;
    if (v === manual) return;
    try {
      await salvar({ data: { equipmentId, repassePct: v } });
      await qc.invalidateQueries({ queryKey: chave });
      toast.success("Repasse salvo");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <button
          type="button"
          className="flex items-start gap-2 text-left"
          onClick={() => setAberto((v) => !v)}
          aria-expanded={aberto}
        >
          <ChevronDown
            className={cn(
              "mt-0.5 h-4 w-4 text-metal transition-transform",
              !aberto && "-rotate-90",
            )}
          />
          <span>
            <span className="block text-sm font-medium text-graphite">Comissão</span>
            <span className="block text-xs text-metal">
              Comissão de cada venda, menos {IMPOSTO_PCT}% de imposto, vezes o repasse.
            </span>
            <span className="mt-0.5 block text-xs text-metal">
              Regra: 38% se só vendeu · 45% se trouxe o cliente e vendeu · 7% para quem trouxe, se outra vendeu (teto 45%).
              {data && (
                <>
                  {" "}Aqui vale <b className="text-graphite">{repasse}%</b>
                  {data.trazidoPor
                    ? data.trazidoPor === data.vendedora
                      ? " (ela trouxe o cliente)"
                      : ` (cliente trazido por ${data.trazidoPor === "fabia" ? "Fabia" : "Gabi"}: ${data.captacaoPct}% para ela)`
                    : ""}
                  {manual != null ? " · ajuste manual" : ""}.
                </>
              )}
            </span>
          </span>
        </button>
        <label className="flex items-center gap-2 text-sm text-metal">
          Ajuste
          <Input
            key={`${equipmentId}-${manual ?? ""}`}
            className="h-9 w-20 text-right"
            inputMode="decimal"
            placeholder={repasse != null ? String(repasse) : "38"}
            defaultValue={manual ?? ""}
            onBlur={(e) => void gravar(e.target.value)}
          />
          %
        </label>
      </div>
      {!aberto ? null : isLoading ? (
        <p className="mt-3 text-sm text-metal">Carregando...</p>
      ) : fator == null ? (
        <p className="mt-3 text-sm text-metal">Informe o repasse para ver os valores.</p>
      ) : !comComissao.length ? (
        <p className="mt-3 text-sm text-metal">
          Nenhum item com comissão definida (falta preço ou valor do cliente).
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-metal">
              <tr className="border-b border-border">
                <th className="py-2 pr-2 font-normal">Equipamento</th>
                <th className="py-2 pr-2 text-right font-normal">Preço</th>
                <th className="py-2 pr-2 text-right font-normal">Cliente recebe</th>
                <th className="py-2 pr-2 text-right font-normal">Comissão</th>
                <th className="py-2 pr-2 text-right font-normal">Comissão sem imposto</th>
                <th className="py-2 text-right font-normal">Ganho da vendedora</th>
              </tr>
            </thead>
            <tbody>
              {comComissao.map((i) => (
                <tr key={i.id} className="border-b border-border last:border-0">
                  <td className="py-2 pr-2">{i.titulo}</td>
                  <td className="py-2 pr-2 text-right whitespace-nowrap">
                    {i.preco != null ? reais(i.preco) : "—"}
                  </td>
                  <td className="py-2 pr-2 text-right whitespace-nowrap">
                    {i.cliente != null ? reais(i.cliente) : "—"}
                  </td>
                  <td className="py-2 pr-2 text-right whitespace-nowrap">
                    {pct(i.comissao, i.cliente)}
                  </td>
                  <td className="py-2 pr-2 text-right whitespace-nowrap">
                    {reais(liquida(i.comissao))}
                  </td>
                  <td className="py-2 text-right font-medium whitespace-nowrap text-graphite">
                    {reais((i.comissao ?? 0) * fator)}
                  </td>
                </tr>
              ))}
            </tbody>
            {comComissao.length > 1 && (
              <tfoot>
                <tr>
                  <td className="pt-3 font-medium text-graphite" colSpan={2}>
                    Vendendo tudo
                  </td>
                  <td className="pt-3 pr-2 text-right font-medium whitespace-nowrap text-graphite">
                    {reais(totalCliente)}
                  </td>
                  <td className="pt-3 pr-2 text-right font-medium whitespace-nowrap text-graphite">
                    {pct(totalBruta, totalCliente)}
                  </td>
                  <td className="pt-3 pr-2 text-right font-medium whitespace-nowrap text-graphite">
                    {reais(totalComissao)}
                  </td>
                  <td className="pt-3 text-right text-base font-semibold whitespace-nowrap text-graphite">
                    {reais(total)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

/** "Forma de contato": escolhe LinkedIn, WhatsApp ou e-mail e cola o link/número/endereço. */
function FormaContato({
  p,
  salvar,
  aoEscolher,
}: {
  p: Prospect;
  salvar: (v: Partial<ProspectInput>) => void;
  aoEscolher: (canal: Canal) => void;
}) {
  const [tipo, setTipo] = useState<"" | "linkedin" | "whatsapp" | "email" | "site">("");
  const [texto, setTexto] = useState("");
  const dica = {
    linkedin: "Cole o link do LinkedIn",
    whatsapp: "WhatsApp com DDD",
    email: "E-mail do contato",
    site: "Site da empresa",
  } as const;
  function gravar() {
    const v = texto.trim();
    if (!v || !tipo) return;
    if (tipo === "linkedin") {
      if (!linkValido(v)) {
        toast.error("Cole o link do perfil (linkedin.com/in/...).");
        return;
      }
      salvar({
        linkedin_url: v,
        ...(p.contato_nome ? {} : { contato_nome: nomeDoLinkedin(v) ?? "" }),
      });
    } else if (tipo === "whatsapp") {
      if (!numeroWhatsapp(v)) {
        toast.error("Informe o número com DDD.");
        return;
      }
      salvar({ telefone: v });
    } else if (tipo === "site") {
      if (!/^(https?:\/\/)?[\w-]+(\.[\w-]+)+\S*$/i.test(v)) {
        toast.error("Site inválido.");
        return;
      }
      salvar({ site_url: v });
    } else {
      if (!/^\S+@\S+\.\S+$/.test(v)) {
        toast.error("E-mail inválido.");
        return;
      }
      salvar({ email: v });
    }
    setTexto("");
    setTipo("");
  }
  return (
    <div className="flex flex-col gap-1">
      <select
        className="h-9 w-44 rounded-2xl border border-border bg-background px-3 text-xs"
        value={tipo}
        onChange={(e) => {
          const t = e.target.value as typeof tipo;
          setTipo(t);
          if (t === "linkedin" || t === "whatsapp" || t === "email") aoEscolher(t);
          setTexto("");
        }}
        aria-label="Forma de contato"
      >
        <option value="">Forma de contato</option>
        <option value="linkedin">LinkedIn{p.linkedin_url ? " (trocar)" : ""}</option>
        <option value="whatsapp">WhatsApp{p.telefone ? " (trocar)" : ""}</option>
        <option value="email">E-mail{p.email ? " (trocar)" : ""}</option>
        <option value="site">Site{p.site_url ? " (trocar)" : ""}</option>
      </select>
      {tipo && (
        <Input
          autoFocus
          className="h-9 w-44 text-xs"
          placeholder={dica[tipo]}
          inputMode={tipo === "whatsapp" ? "tel" : tipo === "email" ? "email" : "url"}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={gravar}
          onKeyDown={(e) => e.key === "Enter" && gravar()}
        />
      )}
    </div>
  );
}
