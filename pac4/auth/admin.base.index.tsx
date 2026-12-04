import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Loader2, Mail, MessageCircle, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listContatos, type ContatoLista } from "@/lib/base.functions";
import { CARTEIRAS, COR_CARTEIRA, NOME_CARTEIRA, normalizar, SETORES, type Carteira } from "@/lib/base";
import { abrirConversaWhats } from "@/whatsapp/WhatsAppLateral";
import { cn } from "@/lib/utils";

const VISTAS = ["geral", "vendem", "leads", "procuras"] as const;
type Vista = (typeof VISTAS)[number];
const TITULO: Record<Vista, string> = {
  geral: "Base geral",
  vendem: "Vendem no site",
  leads: "Leads",
  procuras: "Procuras em aberto",
};

export const Route = createFileRoute("/_authenticated/admin/base/")({
  validateSearch: (s: Record<string, unknown>): { ver?: Vista; carteira?: Carteira } => ({
    ver: VISTAS.includes(s.ver as Vista) ? (s.ver as Vista) : undefined,
    carteira: CARTEIRAS.includes(s.carteira as Carteira) ? (s.carteira as Carteira) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Base Conecta — Painel Conecta Ativos" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BasePage,
});

function Carteirinha({ c }: { c: Carteira }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-graphite">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_CARTEIRA[c] }} />
      {NOME_CARTEIRA[c]}
    </span>
  );
}

function quando(iso: string) {
  const d = new Date(iso);
  const dia = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const hoje = new Date();
  if (dia(d) === dia(hoje)) return "hoje";
  if (dia(d) === dia(new Date(hoje.getTime() - 86400000))) return "ontem";
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Contato salvo: pessoa com nome e pelo menos telefone ou e-mail. */
const ehKeyContact = (c: ContatoLista) => Boolean(c.nome?.trim() && (c.telefone?.trim() || c.email?.trim()));
/** Ordem alfabética pelo nome da pessoa ou pela empresa (sem empresa vai pelo nome). */
const chaveOrdem = (c: ContatoLista, ordem: "nome" | "empresa" | "recentes") =>
  normalizar((ordem === "empresa" ? c.empresa || c.nome : c.nome || c.empresa) || "");

function BasePage() {
  const { ver = "geral", carteira: carteiraUrl } = Route.useSearch();
  const buscar = useServerFn(listContatos);
  const { data, isLoading, error } = useQuery({ queryKey: ["base-contatos"], queryFn: () => buscar() });
  const [termo, setTermo] = useState("");
  const [setor, setSetor] = useState<string>("");
  const [carteiraSel, setCarteiraSel] = useState<string>("");
  const [ordem, setOrdem] = useState<"nome" | "empresa" | "recentes">("nome");
  const [soChave, setSoChave] = useState(false);
  // Vendedora: abre sempre na carteira dela; "Base geral" mostra todas.
  const padrao = data && !data.admin && data.carteira ? data.carteira : "";
  const carteira = carteiraSel === "__todas" ? "" : carteiraSel || carteiraUrl || padrao;
  const minhaCarteira = !!data && !data.admin && !!data.carteira && carteira === data.carteira;

  const lista = useMemo(() => {
    const t = normalizar(termo);
    const filtrados = (data?.contatos ?? []).filter((c) => {
      // Base geral: só contatos salvos de verdade (empresas sem contato ficam na Prospecção). Cliente que vende no site sempre aparece.
      // Na carteira aparecem também as empresas ainda sem contato (para a vendedora adicionar).
      if (ver === "geral" && !carteira && !ehKeyContact(c) && !c.vendeNoSite) return false;
      if (ver === "vendem" && !c.vendeNoSite) return false;
      if (ver === "leads" && !c.leadsAbertos) return false;
      if (ver === "procuras" && !c.procuras.length) return false;
      if (setor && c.setor !== setor) return false;
      if (carteira && c.carteira !== carteira) return false;
      if (soChave && !c.contatoChave) return false;
      if (!t) return true;
      return normalizar(
        [c.nome, c.empresa, c.cargo, c.cidade, c.estado, c.telefone, c.email, c.setor, c.perfil, ...c.procuras].filter(Boolean).join(" "),
      ).includes(t);
    });
    return filtrados.sort((a, b) =>
      ordem === "recentes"
        ? (b.ultimo?.em ?? "").localeCompare(a.ultimo?.em ?? "")
        : chaveOrdem(a, ordem).localeCompare(chaveOrdem(b, ordem), "pt-BR"),
    );
  }, [data, termo, setor, carteira, ver, ordem, soChave]);

  // Contagem por tipo de produção só do que esta vista mostra (Base geral = contatos salvos).
  const daVista = useMemo(
    () => (data?.contatos ?? []).filter((c) => ver !== "geral" || !!carteira || ehKeyContact(c) || c.vendeNoSite),
    [data, ver, carteira],
  );
  const porSetor = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of daVista) if (c.setor) m.set(c.setor, (m.get(c.setor) ?? 0) + 1);
    return m;
  }, [daVista]);

  let letraAnterior = "";
  const admin = data?.admin ?? false;
  const nChave = lista.filter((c) => c.contatoChave).length;
  const nLeads = lista.filter((c) => c.leadsAbertos > 0).length;

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-metal">
            Clientes › <b className="text-graphite">{TITULO[ver]}</b>
          </p>
          <h1 className="text-2xl font-semibold text-graphite">
            {minhaCarteira ? "Minha carteira" : "Base Conecta"}
          </h1>
          {data && !admin && !minhaCarteira && (
            <p className="text-xs text-metal">
              Contatos de toda a Conecta. Você abre qualquer ficha; edita, anota e manda mensagem nos da sua carteira.
            </p>
          )}
        </div>
        <Button asChild className="rounded-2xl">
          <Link to="/admin/base/$id" params={{ id: "novo" }}>
            <Plus className="h-4 w-4" /> Novo contato
          </Link>
        </Button>
      </div>

      {data && !data.admin && data.carteira && (
        <div className="mt-4 flex rounded-xl border border-border p-0.5 md:hidden">
          <button
            type="button"
            onClick={() => setCarteiraSel(data.carteira ?? "")}
            className={cn("flex-1 rounded-lg py-1.5 text-xs font-semibold", minhaCarteira ? "bg-primary text-primary-foreground" : "text-metal")}
          >
            Minha carteira
          </button>
          <button
            type="button"
            onClick={() => setCarteiraSel("__todas")}
            className={cn("flex-1 rounded-lg py-1.5 text-xs font-semibold", !carteira ? "bg-primary text-primary-foreground" : "text-metal")}
          >
            Base geral
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
          <Input
            className="h-11 rounded-2xl pl-10 pr-10"
            placeholder="Buscar por nome, empresa, cidade, telefone ou o que procura"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
          />
          {termo && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => setTermo("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-metal hover:text-graphite"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <label className={cn("flex h-11 items-center gap-2 rounded-2xl border border-input bg-surface px-3 text-sm", !admin && "max-md:hidden")}>
          <span className="text-metal">Tipo de produção:</span>
          <select className="bg-transparent font-semibold text-graphite outline-none" value={setor} onChange={(e) => setSetor(e.target.value)}>
            <option value="">Todos ({daVista.length})</option>
            {SETORES.map((s) => (
              <option key={s} value={s}>
                {s} ({porSetor.get(s) ?? 0})
              </option>
            ))}
          </select>
        </label>
        {data && (
          <label className={cn("flex h-11 items-center gap-2 rounded-2xl border border-input bg-surface px-3 text-sm", !admin && "max-md:hidden")}>
            <span className="text-metal">Carteira:</span>
            <select
              className="bg-transparent font-semibold text-graphite outline-none"
              value={carteira}
              onChange={(e) => setCarteiraSel(e.target.value || "__todas")}
            >
              <option value="">Todas</option>
              {CARTEIRAS.map((c) => (
                <option key={c} value={c}>
                  {NOME_CARTEIRA[c]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={cn("flex h-11 items-center gap-2 rounded-2xl border border-input bg-surface px-3 text-sm", !admin && "max-md:hidden")}>
          <span className="text-metal">Ordem:</span>
          <select
            className="bg-transparent font-semibold text-graphite outline-none"
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as "nome" | "empresa" | "recentes")}
          >
            <option value="nome">Nome A–Z</option>
            <option value="empresa">Empresa A–Z</option>
            <option value="recentes">Último contato</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => setSoChave(!soChave)}
          className={cn(
            "flex h-11 items-center gap-2 rounded-2xl border px-3 text-sm font-semibold",
            soChave ? "border-primary bg-primary-soft text-primary-deep" : "border-input bg-surface text-graphite",
            !admin && "max-md:hidden",
          )}
        >
          <KeyRound className="h-4 w-4" /> Só contatos-chave
        </button>
      </div>

      {isLoading && <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />}
      {error && <p className="mt-6 text-sm text-destructive">{(error as Error).message}</p>}
      {data && (
        <p className="mt-3 text-xs text-metal">
          {lista.length} {lista.length === 1 ? "contato" : "contatos"} · {nChave} {nChave === 1 ? "contato-chave" : "contatos-chave"} · {nLeads}{" "}
          {nLeads === 1 ? "com lead aberto" : "com lead aberto"}
        </p>
      )}
      {data && lista.length === 0 && <p className="mt-10 text-center text-sm text-metal">Nenhum contato encontrado.</p>}

      {lista.length > 0 && (
        <div className="mt-3 hidden items-center gap-4 px-4 text-xs font-semibold uppercase tracking-wide text-metal lg:flex">
          <span className="w-[200px] shrink-0">Contato</span>
          <span className="min-w-0 flex-1">Empresa</span>
          <span className="w-[160px] shrink-0">Tipo de produção</span>
          <span className="w-[95px] shrink-0">Carteira</span>
          <span className="w-[250px] shrink-0">Marcações</span>
          <span className="w-[130px] shrink-0">Último contato</span>
          <span className="w-8 shrink-0" />
        </div>
      )}

      <ul className="mt-1 grid gap-2">
        {lista.map((c) => {
          const letra = ordem !== "recentes" ? chaveOrdem(c, ordem).charAt(0).toUpperCase() || "#" : "";
          const podeMexer = admin || c.carteira === data?.carteira;
          const mostrarLetra = letra && letra !== letraAnterior;
          letraAnterior = letra || letraAnterior;
          return (
            <li key={c.id} className="min-w-0">
              {mostrarLetra && <p className="px-4 pb-1 pt-3 text-xs font-bold text-primary">{letra}</p>}
              <div className={cn("flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface px-4 py-3 transition-colors hover:border-primary lg:flex-row lg:items-center lg:gap-4", !admin && "max-md:flex-row max-md:items-center")}>
                <Link to="/admin/base/$id" params={{ id: c.id }} className="flex min-w-0 flex-1 flex-col gap-1 lg:flex-row lg:items-center lg:gap-4">
                  <span className="flex min-w-0 shrink-0 flex-col lg:w-[200px]">
                    <span className="truncate font-semibold text-graphite">{c.nome || c.empresa || "Sem nome"}</span>
                    {c.cargo && <span className="truncate text-xs text-metal">{c.cargo}</span>}
                  </span>
                  <span className={cn("min-w-0 flex-1 truncate text-sm text-graphite", ordem === "empresa" && "font-semibold")}>
                    {c.nome ? c.empresa : ""}
                    {(c.cidade || c.estado) && <span className="text-metal"> · {[c.cidade, c.estado].filter(Boolean).join("/")}</span>}
                  </span>
                  <span className={cn("shrink-0 lg:w-[160px]", !admin && "max-md:hidden")}>
                    {c.setor && (
                      <span className="inline-flex rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary-deep">{c.setor}</span>
                    )}
                  </span>
                  <span className={cn("shrink-0 lg:w-[95px]", !admin && "max-md:hidden")}>
                    <Carteirinha c={c.carteira} />
                  </span>
                  <span className={cn("flex min-w-0 shrink-0 flex-wrap gap-1 lg:w-[250px]", !admin && "max-md:hidden")}>
                    {c.contatoChave && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-graphite px-2.5 py-0.5 text-xs font-medium text-white">
                        <KeyRound className="h-3 w-3" /> Contato-chave
                      </span>
                    )}
                    {c.vendeNoSite && (
                      <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">Vende no site</span>
                    )}
                    {c.leadsAbertos > 0 && (
                      <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: "#DCFCE7", color: "#15803D" }}>
                        Lead
                      </span>
                    )}
                    {!ehKeyContact(c) && (
                      <span className="rounded-full border border-dashed border-metal px-2.5 py-0.5 text-xs font-medium text-metal">
                        {c.nome ? "Completar contato" : "Empresa · falta contato"}
                      </span>
                    )}
                    {c.perfil === "Dealer/revendedor" && (
                      <span className="rounded-full border border-graphite px-2.5 py-0.5 text-xs font-medium text-graphite">Dealer</span>
                    )}
                    {c.procuras.slice(0, 1).map((p) => (
                      <span
                        key={p}
                        className="max-w-[240px] truncate rounded-full px-2.5 py-0.5 text-xs font-medium"
                        style={{ background: "#FFF4E0", color: "#B26A00" }}
                      >
                        Procura: {p}
                      </span>
                    ))}
                  </span>
                  {!admin && c.leadsAbertos > 0 && (
                    <span className="w-fit rounded-full px-2 py-0.5 text-[10px] font-bold md:hidden" style={{ background: "#DCFCE7", color: "#15803D" }}>
                      Lead
                    </span>
                  )}
                  <span className={cn("w-[130px] shrink-0 text-xs text-metal", !admin && "max-md:hidden")}>
                    {c.ultimo ? `${quando(c.ultimo.em)}${c.ultimo.autor ? ` · ${c.ultimo.autor}` : ""}` : "—"}
                  </span>
                </Link>
                {!admin && c.email && podeMexer && (
                  <a
                    href={`mailto:${c.email}`}
                    aria-label="E-mail"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-metal md:hidden"
                  >
                    <Mail className="h-4 w-4" />
                  </a>
                )}
                <button
                  type="button"
                  aria-label="WhatsApp"
                  title={podeMexer ? "WhatsApp" : `Contato da carteira de ${NOME_CARTEIRA[c.carteira]}`}
                  disabled={!c.telefone || !podeMexer}
                  onClick={() => c.telefone && podeMexer && abrirConversaWhats(c.telefone, "")}
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white",
                    c.telefone && podeMexer ? "bg-[#25D366]" : "bg-muted text-metal",
                  )}
                >
                  <MessageCircle className="h-4 w-4" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
