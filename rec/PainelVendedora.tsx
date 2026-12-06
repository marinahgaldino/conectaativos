import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";
import { BotaoCompartilharWhats, textoAnuncio } from "@/components/admin/CompartilharWhats";
import { BotaoRecolher, useRecolhidos } from "@/components/admin/Recolher";
import {
  BadgeDollarSign,
  ExternalLink,
  LayoutGrid,
  Lightbulb,
  List,
  MapPin,
  Package,
  Palette,
  Pencil,
  Search,
  StickyNote,
  Tag,
  Target,
  UserRound,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { CORES_SUGERIDAS, tonsDaCor } from "@/lib/vendedoras";
import { PCT_TROUXE, PCT_TROUXE_E_VENDEU, PCT_VENDEU } from "@/lib/comissao-regra";
import { cn } from "@/lib/utils";

export interface AnuncioVendedora {
  id: string;
  titulo: string;
  foto: string | null;
  preco: number | null;
  /** O preço não está no site: foi informado só para a vendedora calcular a comissão. */
  precoInterno?: boolean;
  /** Observação da Marina sobre este anúncio, para a vendedora. */
  obs?: string | null;
  /** Quanto a vendedora ganha se vender este item (já descontado imposto e aplicado o repasse). */
  ganho: number | null;
  link: string;
  empresas: number;
  contatadas: number;
  /** Projeto (cliente) a que o anúncio pertence; anúncios sem projeto ficam em "Outros anúncios". */
  projetoId: string | null;
  projeto: string | null;
}

/** Informações que a administradora deixa para a vendedora sobre cada projeto. */
export interface OrientacaoProjeto {
  sobre: string;
  local: string;
  condicoes: string;
  dicas: string;
}

export const ORIENTACAO_VAZIA: OrientacaoProjeto = {
  sobre: "",
  local: "",
  condicoes: "",
  dicas: "",
};

export interface VendaVendedora {
  id: string;
  equipamento: string;
  data: string;
  valor: number;
  ganho: number | null;
  recebido: boolean;
  /** Linha de baixo (ex.: "Captação 7% · vendida pela Gabi"). */
  detalhe?: string | null;
}

const CAMPOS: {
  chave: keyof OrientacaoProjeto;
  rotulo: string;
  dica: string;
  icon: typeof UserRound;
}[] = [
  {
    chave: "sobre",
    rotulo: "Sobre o cliente",
    dica: "Quem é o cliente, como é a relação, o que ele espera.",
    icon: UserRound,
  },
  {
    chave: "local",
    rotulo: "Onde estão os equipamentos",
    dica: "Cidade, galpão, como agendar visita.",
    icon: MapPin,
  },
  {
    chave: "condicoes",
    rotulo: "Condições de venda",
    dica: "Vende o lote completo? Por quanto? Aceita proposta? Nota fiscal?",
    icon: Tag,
  },
  {
    chave: "dicas",
    rotulo: "Dicas e orientações",
    dica: "Para quem oferecer, o que destacar, o que não falar.",
    icon: Lightbulb,
  },
];

const brl = (v: number | null | undefined) =>
  v == null
    ? "—"
    : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

const dataBR = (s: string) => s.split("-").reverse().join("/");

/** "Bom dia" / "Boa tarde" / "Boa noite" no horário de Brasília. */
function saudacao(): string {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
const hojeExtenso = () =>
  new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" });

export function PainelVendedora({
  nome,
  cor,
  anuncios,
  vendas,
  orientacoes,
  podeEditarOrientacoes,
  onSalvarOrientacao,
  onSalvarCor,
  onProspeccao,
  onProspeccaoProjeto,
  projetosUnicos = [],
  onAlternarUnica,
  onEditarItem,
  semComissao = false,
  visaoVendedora = false,
  meio,
}: {
  nome: string;
  cor: string;
  anuncios: AnuncioVendedora[];
  vendas: VendaVendedora[];
  /** Orientações por projeto (chave = id do projeto, ou "geral" para os anúncios sem projeto). */
  orientacoes: Record<string, OrientacaoProjeto>;
  podeEditarOrientacoes: boolean;
  onSalvarOrientacao?: (projetoId: string, valores: OrientacaoProjeto) => Promise<void> | void;
  onSalvarCor?: (cor: string) => Promise<void> | void;
  onProspeccao?: (equipmentId: string) => void;
  /** Projeto com mais de um anúncio: uma Prospecção só, para oferecer todos de uma vez. */
  onProspeccaoProjeto?: (projetoId: string) => void;
  /** Projetos em que a Prospecção é única (um botão para o projeto todo). */
  projetosUnicos?: string[];
  /** Só a administradora: liga/desliga a Prospecção única de um projeto. */
  onAlternarUnica?: ((projetoId: string, unica: boolean) => void) | undefined;
  /** Só a administradora: preço só para a vendedora e observação do anúncio. */
  onEditarItem?: OnEditarItem | undefined;
  /** Visão da própria vendedora: sem valores de comissão. */
  semComissao?: boolean;
  /** Conta da vendedora: título "Pipeline" e, no celular, uma tela simples (cartões). */
  visaoVendedora?: boolean;
  /** Início (CRM): conteúdo entre os números e a lista de anúncios (tarefas, clientes). */
  meio?: ReactNode;
}) {
  const tons = tonsDaCor(cor);
  const estilo = {
    "--vd": tons.cor,
    "--vd-suave": tons.suave,
    "--vd-texto": tons.texto,
  } as CSSProperties;
  // O popover abre fora do painel (portal), então leva as cores junto.

  const empresas = anuncios.reduce((s, a) => s + a.empresas, 0);
  const contatadas = anuncios.reduce((s, a) => s + a.contatadas, 0);
  const ganhoPossivel = anuncios.reduce((s, a) => s + (a.ganho ?? 0), 0);
  const recebido = vendas.filter((v) => v.recebido).reduce((s, v) => s + (v.ganho ?? 0), 0);
  const aReceber = vendas.filter((v) => !v.recebido).reduce((s, v) => s + (v.ganho ?? 0), 0);

  const [modo, setModo] = useState<"lista" | "cartoes">("lista");
  // Blocos recolhidos (projetos e vendas), lembrados neste aparelho.
  const recolhidos = useRecolhidos(`painel-${nome.toLowerCase()}`);
  const [busca, setBusca] = useState("");
  const [projetoFiltro, setProjetoFiltro] = useState("todos");
  const termo = busca.trim().toLowerCase();

  // Agrupa por projeto, mantendo a ordem em que aparecem.
  const grupos: { id: string; nome: string; itens: AnuncioVendedora[] }[] = [];
  const projetos: { id: string; nome: string; total: number }[] = [];
  for (const a of anuncios) {
    const pid = a.projetoId ?? "geral";
    const p = projetos.find((x) => x.id === pid);
    if (p) p.total++;
    else projetos.push({ id: pid, nome: a.projeto ?? "Outros anúncios", total: 1 });
  }
  for (const a of anuncios) {
    if (projetoFiltro !== "todos" && (a.projetoId ?? "geral") !== projetoFiltro) continue;
    if (termo && !a.titulo.toLowerCase().includes(termo)) continue;
    const id = a.projetoId ?? "geral";
    let g = grupos.find((x) => x.id === id);
    if (!g) {
      g = { id, nome: a.projeto ?? "Outros anúncios", itens: [] };
      grupos.push(g);
    }
    g.itens.push(a);
  }

  return (
    <EstiloCtx.Provider value={estilo}>
      {visaoVendedora && (
        <PipelineCelular
          nome={nome}
          anuncios={anuncios}
          projetos={projetos}
          contatadas={contatadas}
          empresas={empresas}
          ganhoPossivel={ganhoPossivel}
          fechadas={recebido + aReceber}
          vendas={vendas}
          orientacoes={orientacoes}
          estilo={estilo}
        />
      )}
      <div className={cn("space-y-6", visaoVendedora && "max-md:hidden")} style={estilo}>
        <header className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-semibold text-white"
            style={{ background: "var(--vd)" }}
          >
            {nome.charAt(0)}
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-graphite">{visaoVendedora ? `${saudacao()}, ${nome}` : `Painel da ${nome}`}</h1>
            <p className="text-sm text-metal">
              {visaoVendedora && <span className="first-letter:uppercase">{hojeExtenso()} · </span>}
              {anuncios.length} {anuncios.length === 1 ? "anúncio" : "anúncios"} para {visaoVendedora ? "você" : "ela"} vender
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <div className="rounded-2xl border border-border bg-primary-soft/60 px-4 py-2 text-xs text-graphite">
              <p className="font-semibold">{visaoVendedora ? "Sua comissão" : "Comissão"}</p>
              <p>
                Vende: <b>{PCT_VENDEU}%</b> · Trouxe e vendeu: <b>{PCT_TROUXE_E_VENDEU}%</b> · Trouxe, outra vendeu: <b>{PCT_TROUXE}%</b>
              </p>
            </div>
            {onSalvarCor && <EscolherCor cor={tons.cor} onSalvar={onSalvarCor} />}
          </div>
        </header>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            icon={<Package className="h-4 w-4" />}
            rotulo="Seus anúncios"
            valor={String(anuncios.length)}
          />
          <Kpi
            icon={<Target className="h-4 w-4" />}
            rotulo="Empresas contatadas"
            valor={`${contatadas} de ${empresas}`}
            detalhe={`${empresas - contatadas} ainda para contatar`}
          />
          {!semComissao && (<Kpi
            icon={<Wallet className="h-4 w-4" />}
            rotulo="Sua comissão possível"
            valor={brl(ganhoPossivel)}
            detalhe="Se você vender todos os anúncios"
          />)}
          {!semComissao && (<Kpi
            icon={<BadgeDollarSign className="h-4 w-4" />}
            rotulo="Suas vendas fechadas"
            valor={brl(recebido + aReceber)}
            detalhe={`${brl(recebido)} recebido · ${brl(aReceber)} a receber`}
          />)}
        </div>

        {meio}

        <div id="meus-anuncios" className="flex scroll-mt-20 flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface p-3 shadow-sm">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" />
            <Input
              className="pl-9"
              placeholder="Buscar anúncio"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <select
            className="h-10 min-w-0 max-w-full rounded-xl border border-input bg-background px-3 text-sm text-graphite"
            value={projetoFiltro}
            onChange={(e) => setProjetoFiltro(e.target.value)}
            aria-label="Projeto"
          >
            <option value="todos">Todos os projetos ({anuncios.length})</option>
            {projetos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome} ({p.total})
              </option>
            ))}
          </select>
          <div className="flex rounded-xl border border-border p-0.5">
            {(
              [
                ["lista", List, "Lista"],
                ["cartoes", LayoutGrid, "Cartões"],
              ] as const
            ).map(([m, Icone, rotulo]) => (
              <button
                key={m}
                type="button"
                onClick={() => setModo(m)}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm",
                  modo === m ? "text-white" : "text-metal",
                )}
                style={modo === m ? { background: "var(--vd)" } : undefined}
              >
                <Icone className="h-4 w-4" /> {rotulo}
              </button>
            ))}
          </div>
        </div>

        {grupos.length === 0 && <p className="text-sm text-metal">Nenhum anúncio encontrado.</p>}

        {grupos.map((g) => {
          // Projeto: um botão só de Prospecção para o projeto todo (sem botão em cada equipamento).
          const podeUnica = g.id !== "geral";
          const umItem = g.itens.length === 1;
          const unica = podeUnica && (umItem ? !!onProspeccao : !!onProspeccaoProjeto);
          const porItem = podeUnica ? undefined : onProspeccao;
          const abrirProspeccao = () =>
            umItem ? onProspeccao?.(g.itens[0]!.id) : onProspeccaoProjeto?.(g.id);
          const empresasG = g.itens.reduce((s, a) => s + a.empresas, 0);
          const contatadasG = g.itens.reduce((s, a) => s + a.contatadas, 0);
          const fechado = recolhidos.esta(`projeto-${g.id}`);
          return (
            <section key={g.id} className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Titulo>
                  {g.nome}
                  <span className="text-sm font-normal text-metal">
                    · {g.itens.length} {g.itens.length === 1 ? "anúncio" : "anúncios"}
                  </span>
                </Titulo>
                {unica && (
                  <div className="ml-auto flex flex-wrap items-center gap-3">
                    {unica && (
                      <>
                        <span className="text-xs text-metal">
                          {contatadasG} de {empresasG} empresas contatadas
                        </span>
                        <Button
                          size="sm"
                          className="text-white hover:opacity-90"
                          style={{ background: "var(--vd)" }}
                          onClick={abrirProspeccao}
                        >
                          <Target className="h-3.5 w-3.5" /> Prospecção
                        </Button>
                      </>
                    )}
                  </div>
                )}
                <BotaoRecolher
                  recolhido={fechado}
                  onClick={() => recolhidos.alternar(`projeto-${g.id}`)}
                  nome={g.nome}
                  className={unica ? undefined : "ml-auto"}
                />
              </div>
              {!fechado && (<>
              <Orientacoes
                valores={orientacoes[g.id] ?? ORIENTACAO_VAZIA}
                podeEditar={podeEditarOrientacoes}
                onSalvar={(v) => onSalvarOrientacao?.(g.id, v)}
              />
              {modo === "cartoes" ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {g.itens.map((a) => (
                    <CartaoAnuncio
                      key={a.id}
                      a={a}
                      onProspeccao={porItem}
                      onEditarItem={onEditarItem} semComissao={semComissao}
                    />
                  ))}
                </div>
              ) : (
                <ListaAnuncios itens={g.itens} onProspeccao={porItem} onEditarItem={onEditarItem} semComissao={semComissao} />
              )}
              </>)}
            </section>
          );
        })}

        <section id="minhas-vendas" className="scroll-mt-20 space-y-3">
          <div className="flex items-center gap-3">
            <Titulo>{visaoVendedora ? "Minhas vendas e comissões" : "Vendas e comissões dela"}</Titulo>
            <BotaoRecolher
              recolhido={recolhidos.esta("vendas")}
              onClick={() => recolhidos.alternar("vendas")}
              nome="vendas"
              className="ml-auto"
            />
          </div>
          {!recolhidos.esta("vendas") && (
          <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
            {vendas.length === 0 ? (
              <p className="p-5 text-sm text-metal">Você ainda não tem vendas fechadas.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-metal">
                  <tr className="border-b border-border">
                    <th className="px-4 py-3 font-normal">Equipamento</th>
                    <th className="px-4 py-3 font-normal">Data</th>
                    <th className="px-4 py-3 text-right font-normal">Valor da venda</th>
                    {!semComissao && <th className="px-4 py-3 text-right font-normal">{visaoVendedora ? "Sua comissão" : "Comissão dela"}</th>}
                    <th className="px-4 py-3 font-normal">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {vendas.map((v) => (
                    <tr key={v.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 font-medium text-graphite">
                        {v.equipamento}
                        {v.detalhe && <span className="block text-xs font-normal text-metal">{v.detalhe}</span>}
                      </td>
                      <td className="px-4 py-3 text-metal">{dataBR(v.data)}</td>
                      <td className="px-4 py-3 text-right text-graphite">{brl(v.valor)}</td>
                      {!semComissao && (<td
                        className="px-4 py-3 text-right font-semibold"
                        style={{ color: "var(--vd-texto)" }}
                      >
                        {brl(v.ganho)}
                      </td>)}
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-medium",
                            v.recebido ? "" : "bg-muted text-metal",
                          )}
                          style={
                            v.recebido
                              ? { background: "var(--vd-suave)", color: "var(--vd-texto)" }
                              : undefined
                          }
                        >
                          {v.recebido ? "Recebido" : "A receber"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          )}
        </section>
      </div>
    </EstiloCtx.Provider>
  );
}

/** Botão "Cor do painel": cores sugeridas + qualquer outra cor. */
function EscolherCor({
  cor,
  onSalvar,
}: {
  cor: string;
  onSalvar?: ((cor: string) => Promise<void> | void) | undefined;
}) {
  const [aberto, setAberto] = useState(false);
  const [escolhida, setEscolhida] = useState(cor);
  return (
    <Popover
      open={aberto}
      onOpenChange={(o) => {
        setAberto(o);
        if (o) setEscolhida(cor);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Palette className="h-4 w-4" style={{ color: "var(--vd)" }} /> Cor do painel
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <p className="text-sm font-medium text-graphite">Cor do painel</p>
        <div className="grid grid-cols-6 gap-2">
          {CORES_SUGERIDAS.map((c) => (
            <button
              key={c.cor}
              type="button"
              title={c.nome}
              aria-label={c.nome}
              onClick={() => setEscolhida(c.cor)}
              className={cn(
                "h-9 w-9 rounded-full border-2 transition",
                escolhida.toLowerCase() === c.cor.toLowerCase()
                  ? "border-graphite"
                  : "border-transparent",
              )}
              style={{ background: c.cor }}
            />
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-metal">
          <input
            type="color"
            value={escolhida}
            onChange={(e) => setEscolhida(e.target.value)}
            className="h-9 w-12 cursor-pointer rounded border border-border bg-transparent"
          />
          Outra cor
        </label>
        <div
          className="flex items-center gap-2 rounded-xl p-2 text-sm"
          style={{ background: tonsDaCor(escolhida).suave }}
        >
          <span className="h-5 w-5 rounded-full" style={{ background: escolhida }} />
          <span style={{ color: tonsDaCor(escolhida).texto }}>Assim fica o destaque</span>
        </div>
        <Button
          className="w-full text-white"
          style={{ background: escolhida }}
          onClick={async () => {
            await onSalvar?.(escolhida);
            setAberto(false);
          }}
        >
          Salvar cor
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** Quadro "Informações da Marina para você" de um projeto: sobre o cliente, local, condições e dicas. */
function Orientacoes({
  valores,
  podeEditar,
  onSalvar,
}: {
  valores: OrientacaoProjeto;
  podeEditar: boolean;
  onSalvar: (v: OrientacaoProjeto) => Promise<void> | void;
}) {
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState(valores);
  const vazio = CAMPOS.every((c) => !valores[c.chave].trim());

  if (editando) {
    return (
      <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-2">
          {CAMPOS.map((c) => (
            <label key={c.chave} className="space-y-1">
              <span className="flex items-center gap-1.5 text-sm font-medium text-graphite">
                <c.icon className="h-4 w-4" style={{ color: "var(--vd)" }} /> {c.rotulo}
              </span>
              <Textarea
                rows={3}
                placeholder={c.dica}
                value={form[c.chave]}
                onChange={(e) => setForm({ ...form, [c.chave]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditando(false)}>
            Cancelar
          </Button>
          <Button
            size="sm"
            className="text-white"
            style={{ background: "var(--vd)" }}
            onClick={async () => {
              await onSalvar(form);
              setEditando(false);
            }}
          >
            Salvar informações
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-2xl border border-border p-4 shadow-sm"
      style={{ background: "var(--vd-suave)" }}
    >
      <div className="mb-2 flex items-center gap-2">
        <p className="text-sm font-semibold" style={{ color: "var(--vd-texto)" }}>
          Informações da Marina para você
        </p>
        {podeEditar && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-7"
            onClick={() => {
              setForm(valores);
              setEditando(true);
            }}
          >
            <Pencil className="h-3.5 w-3.5" /> Editar
          </Button>
        )}
      </div>
      {vazio ? (
        <p className="text-sm text-metal">Nenhuma informação ainda.</p>
      ) : (
        <dl className="grid gap-3 md:grid-cols-2">
          {CAMPOS.filter((c) => valores[c.chave].trim()).map((c) => (
            <div key={c.chave} className="rounded-xl bg-surface/80 p-3">
              <dt
                className="flex items-center gap-1.5 text-xs font-medium"
                style={{ color: "var(--vd-texto)" }}
              >
                <c.icon className="h-3.5 w-3.5" /> {c.rotulo}
              </dt>
              <dd className="mt-1 whitespace-pre-line text-sm text-graphite">{valores[c.chave]}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Lista compacta: uma linha por anúncio (para projetos com muitos itens). */
function ListaAnuncios({
  itens,
  onProspeccao,
  onEditarItem,
  semComissao = false,
}: {
  itens: AnuncioVendedora[];
  onProspeccao?: ((id: string) => void) | undefined;
  onEditarItem?: OnEditarItem | undefined;
  semComissao?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="text-left text-xs text-metal">
          <tr className="border-b border-border">
            <th className="px-4 py-2.5 font-normal">Anúncio</th>
            <th className="px-4 py-2.5 text-right font-normal">Preço</th>
            {!semComissao && <th className="px-4 py-2.5 text-right font-normal">Sua comissão</th>}
            {onProspeccao && <th className="px-4 py-2.5 font-normal">Prospecção</th>}
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody>
          {itens.map((a) => {
            const pct = a.empresas ? Math.round((a.contatadas / a.empresas) * 100) : 0;
            return (
              <tr key={a.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                      {a.foto ? (
                        <img src={a.foto} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-metal/50">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="font-medium leading-snug text-graphite">{a.titulo}</span>
                      {a.obs && (
                        <p className="mt-0.5 flex items-start gap-1 text-xs text-metal">
                          <StickyNote
                            className="mt-0.5 h-3 w-3 shrink-0"
                            style={{ color: "var(--vd)" }}
                          />
                          <span className="whitespace-pre-line">{a.obs}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-right text-graphite">
                  <PrecoCelula a={a} />
                </td>
                {!semComissao && (<td
                  className="whitespace-nowrap px-4 py-2 text-right font-semibold"
                  style={{ color: "var(--vd-texto)" }}
                >
                  {brl(a.ganho)}
                </td>)}
                {onProspeccao && (
                  <td className="px-4 py-2">
                    <div className="w-32">
                      <div className="mb-1 text-xs text-metal">
                        {a.contatadas} de {a.empresas}
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, background: "var(--vd)" }}
                        />
                      </div>
                    </div>
                  </td>
                )}
                <td className="px-4 py-2">
                  <div className="flex justify-end gap-1.5">
                    {onEditarItem && <EditarItem a={a} onSalvar={onEditarItem} />}
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      asChild
                      title="Ver anúncio"
                    >
                      <a href={a.link} target="_blank" rel="noreferrer" aria-label="Ver anúncio">
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                    <BotaoCompartilharWhats icone titulo={a.titulo} texto={textoAnuncio(a.titulo, a.link, a.precoInterno ? null : a.preco)} />
                    {onProspeccao && (
                      <Button
                        size="sm"
                        className="h-8 text-white hover:opacity-90"
                        style={{ background: "var(--vd)" }}
                        onClick={() => onProspeccao(a.id)}
                      >
                        <Target className="h-3.5 w-3.5" /> Prospecção
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CartaoAnuncio({
  a,
  onProspeccao,
  onEditarItem,
  semComissao = false,
}: {
  a: AnuncioVendedora;
  onProspeccao?: ((id: string) => void) | undefined;
  onEditarItem?: OnEditarItem | undefined;
  semComissao?: boolean;
}) {
  const pct = a.empresas ? Math.round((a.contatadas / a.empresas) * 100) : 0;
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
      <div className="aspect-[16/10] bg-muted">
        {a.foto ? (
          <img src={a.foto} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-metal/50">
            <Package className="h-10 w-10" />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-2">
          <h3 className="flex-1 font-semibold leading-snug text-graphite">{a.titulo}</h3>
          {onEditarItem && <EditarItem a={a} onSalvar={onEditarItem} />}
        </div>
        {a.obs && (
          <p className="flex items-start gap-1 text-xs text-metal">
            <StickyNote className="mt-0.5 h-3 w-3 shrink-0" style={{ color: "var(--vd)" }} />
            <span className="whitespace-pre-line">{a.obs}</span>
          </p>
        )}
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <dt className="text-xs text-metal">Preço</dt>
            <dd className="font-medium text-graphite">
              <PrecoCelula a={a} />
            </dd>
          </div>
          {!semComissao && (<div className="rounded-lg px-2 py-1" style={{ background: "var(--vd-suave)" }}>
            <dt className="text-xs" style={{ color: "var(--vd-texto)" }}>
              Sua comissão
            </dt>
            <dd className="font-semibold" style={{ color: "var(--vd-texto)" }}>
              {brl(a.ganho)}
            </dd>
          </div>)}
        </dl>
        {onProspeccao && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-metal">
              <span>Prospecção</span>
              <span>
                {a.contatadas} de {a.empresas} contatadas
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{ width: `${pct}%`, background: "var(--vd)" }}
              />
            </div>
          </div>
        )}
        <div className="mt-auto flex gap-2">
          <Button size="sm" variant="outline" className="flex-1" asChild>
            <a href={a.link} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3.5 w-3.5" /> Ver anúncio
            </a>
          </Button>
          <BotaoCompartilharWhats titulo={a.titulo} texto={textoAnuncio(a.titulo, a.link, a.precoInterno ? null : a.preco)} />
          {onProspeccao && (
            <Button
              size="sm"
              className="flex-1 text-white hover:opacity-90"
              style={{ background: "var(--vd)" }}
              onClick={() => onProspeccao(a.id)}
            >
              <Target className="h-3.5 w-3.5" /> Prospecção
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

function Titulo({ children }: { children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-lg font-semibold text-graphite">
      <span className="h-4 w-1 rounded-full" style={{ background: "var(--vd)" }} />
      {children}
    </h2>
  );
}

function Kpi({
  icon,
  rotulo,
  valor,
  detalhe,
}: {
  icon: ReactNode;
  rotulo: string;
  valor: string;
  detalhe?: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-surface p-4 pl-5 shadow-sm">
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: "var(--vd)" }} />
      <div className="flex items-center gap-2 text-xs text-metal">
        <span style={{ color: "var(--vd)" }}>{icon}</span>
        {rotulo}
      </div>
      <p className="mt-1 text-xl font-semibold text-graphite">{valor}</p>
      {detalhe && <p className="mt-0.5 text-xs text-metal">{detalhe}</p>}
    </div>
  );
}

const EstiloCtx = createContext<CSSProperties>({});

export type OnEditarItem = (
  equipmentId: string,
  valores: { preco: number | null; obs: string },
) => Promise<void> | void;

/** Preço do site, ou o preço informado só para a vendedora (marcado como fora do site). */
function PrecoCelula({ a }: { a: AnuncioVendedora }) {
  if (a.preco == null) return <>—</>;
  return (
    <span className="inline-flex flex-col items-end">
      <span>{brl(a.preco)}</span>
      {a.precoInterno && (
        <span
          className="mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-medium"
          style={{ background: "var(--vd-suave)", color: "var(--vd-texto)" }}
          title="Preço só para você calcular a comissão. Não aparece no site."
        >
          Não aparece no site
        </span>
      )}
    </span>
  );
}

/** Lápis da administradora: preço para a vendedora (fora do site) e observação. */
function EditarItem({ a, onSalvar }: { a: AnuncioVendedora; onSalvar: OnEditarItem }) {
  const [aberto, setAberto] = useState(false);
  const [preco, setPreco] = useState("");
  const [obs, setObs] = useState("");
  const temPrecoSite = a.preco != null && !a.precoInterno;
  return (
    <Popover
      open={aberto}
      onOpenChange={(o) => {
        setAberto(o);
        if (o) {
          setPreco(a.precoInterno && a.preco != null ? String(a.preco) : "");
          setObs(a.obs ?? "");
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button size="icon" variant="outline" className="h-8 w-8" title="Preço e observação">
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3" style={useContext(EstiloCtx)}>
        <p className="text-sm font-medium text-graphite">{a.titulo}</p>
        {temPrecoSite ? (
          <p className="text-xs text-metal">
            Preço no site: {brl(a.preco)}. A comissão usa esse preço.
          </p>
        ) : (
          <label className="block space-y-1">
            <span className="text-xs text-metal">
              Preço para a vendedora (R$) — não aparece no site
            </span>
            <Input
              inputMode="decimal"
              placeholder="ex.: 45.000"
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
            />
          </label>
        )}
        <label className="block space-y-1">
          <span className="text-xs text-metal">Observação para a vendedora</span>
          <Textarea
            rows={3}
            placeholder="ex.: aceita proposta; sai junto com o tanque de 5.000 L"
            value={obs}
            onChange={(e) => setObs(e.target.value)}
          />
        </label>
        <Button
          className="w-full text-white"
          style={{ background: "var(--vd)" }}
          onClick={async () => {
            const n = Number(
              preco
                .replace(/\./g, "")
                .replace(",", ".")
                .replace(/[^\d.]/g, ""),
            );
            await onSalvar(a.id, {
              preco: temPrecoSite || !preco.trim() || !Number.isFinite(n) || n <= 0 ? null : n,
              obs,
            });
            setAberto(false);
          }}
        >
          Salvar
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Celular da vendedora: tela simples. Projetos em lista, anúncios em cartões com foto,
 * título, valor para o cliente e a comissão dela; toque abre o anúncio e o botão verde
 * manda no WhatsApp. Nada de tabela para arrastar para o lado.
 */
function PipelineCelular({
  nome,
  anuncios,
  projetos,
  contatadas,
  empresas,
  ganhoPossivel,
  fechadas,
  vendas,
  orientacoes,
  estilo,
}: {
  nome: string;
  anuncios: AnuncioVendedora[];
  projetos: { id: string; nome: string; total: number }[];
  contatadas: number;
  empresas: number;
  ganhoPossivel: number;
  fechadas: number;
  vendas: VendaVendedora[];
  orientacoes: Record<string, OrientacaoProjeto>;
  estilo: CSSProperties;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const recolhidosCel = useRecolhidos(`pipeline-${nome.toLowerCase()}`);
  const projeto = projetos.find((p) => p.id === aberto) ?? null;
  const anunciosFechados = !projeto && recolhidosCel.esta("anuncios");
  const lista = projeto ? anuncios.filter((a) => (a.projetoId ?? "geral") === projeto.id) : anuncios;
  const ori = projeto ? orientacoes[projeto.id] : undefined;
  const temOri = !!ori && Object.values(ori).some((v) => v.trim());
  const kpi = (rotulo: string, valor: string, detalhe?: string) => (
    <div className="rounded-2xl border border-border bg-surface p-3">
      <p className="text-[11px] text-metal">{rotulo}</p>
      <p className="text-lg font-semibold text-graphite">{valor}</p>
      {detalhe && <p className="text-[11px] text-metal">{detalhe}</p>}
    </div>
  );
  return (
    <div className="space-y-4 md:hidden" style={estilo}>
      {projeto ? (
        <div>
          <button type="button" className="text-sm text-metal" onClick={() => setAberto(null)}>
            ← Pipeline
          </button>
          <h1 className="mt-1 text-lg font-semibold text-graphite">
            {projeto.nome} · {projeto.total} {projeto.total === 1 ? "anúncio" : "anúncios"}
          </h1>
        </div>
      ) : (
        <>
          <div>
            <p className="text-xs text-metal">Olá, {nome}</p>
            <h1 className="text-xl font-semibold text-graphite">Pipeline</h1>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {kpi("Seus anúncios", String(anuncios.length))}
            {kpi("Empresas contatadas", `${contatadas} de ${empresas}`)}
            {kpi("Sua comissão possível", brl(ganhoPossivel), "se vender todos")}
            {kpi("Vendas fechadas", brl(fechadas))}
          </div>
          {projetos.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">Projetos</p>
                <BotaoRecolher
                  recolhido={recolhidosCel.esta("projetos")}
                  onClick={() => recolhidosCel.alternar("projetos")}
                  nome="projetos"
                  className="h-7 w-7"
                />
              </div>
              {!recolhidosCel.esta("projetos") && (
              <div className="space-y-1.5">
                {projetos.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAberto(p.id)}
                    className="flex w-full items-center justify-between rounded-2xl border border-border bg-surface px-3 py-3 text-left text-sm font-medium text-graphite"
                  >
                    <span className="min-w-0 truncate">
                      {p.nome} · {p.total} {p.total === 1 ? "anúncio" : "anúncios"}
                    </span>
                    <span className="text-metal">›</span>
                  </button>
                ))}
              </div>
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">Anúncios</p>
            <BotaoRecolher
              recolhido={anunciosFechados}
              onClick={() => recolhidosCel.alternar("anuncios")}
              nome="anúncios"
              className="h-7 w-7"
            />
          </div>
        </>
      )}

      {projeto && temOri && ori && (
        <div className="space-y-1 rounded-2xl border border-border bg-surface p-3 text-xs text-graphite">
          <p className="font-semibold" style={{ color: "var(--vd-texto)" }}>
            Informações da Marina
          </p>
          {ori.sobre.trim() && <p className="whitespace-pre-line">{ori.sobre}</p>}
          {ori.local.trim() && <p className="whitespace-pre-line">Local: {ori.local}</p>}
          {ori.condicoes.trim() && <p className="whitespace-pre-line">Condições: {ori.condicoes}</p>}
          {ori.dicas.trim() && <p className="whitespace-pre-line">Dicas: {ori.dicas}</p>}
        </div>
      )}

      {!anunciosFechados && (
      <div className="space-y-2">
        {lista.map((a) => (
          <div key={a.id} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2">
            <a href={a.link} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
                {a.foto ? (
                  <img src={a.foto} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-metal/50">
                    <Package className="h-6 w-6" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-[13px] font-semibold leading-tight text-graphite">{a.titulo}</p>
                <p className="text-sm font-bold text-primary">{a.preco != null ? brl(a.preco) : "Sob consulta"}</p>
                {a.ganho != null && <p className="text-[11px] font-medium text-success">Sua comissão: {brl(a.ganho)}</p>}
              </div>
            </a>
            <BotaoCompartilharWhats icone titulo={a.titulo} texto={textoAnuncio(a.titulo, a.link, a.precoInterno ? null : a.preco)} />
          </div>
        ))}
        {lista.length === 0 && <p className="text-sm text-metal">Nenhum anúncio ainda.</p>}
      </div>
      )}

      {!projeto && vendas.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-primary">Vendas fechadas</p>
          <div className="space-y-1.5">
            {vendas.map((v) => (
              <div key={v.id} className="rounded-2xl border border-border bg-surface p-3 text-sm">
                <p className="font-semibold text-graphite">{v.equipamento}</p>
                <p className="text-xs text-metal">
                  {dataBR(v.data)} · {brl(v.valor)} · Sua comissão {brl(v.ganho)} · {v.recebido ? "Recebido" : "A receber"}
                  {v.detalhe ? ` · ${v.detalhe}` : ""}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
