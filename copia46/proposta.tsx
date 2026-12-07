import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";

import { Logo } from "@/components/site/Logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { getClientePlanilha, type ItemPlanilha } from "@/lib/cliente-planilha.functions";
import {
  baixarArquivo,
  gerarPdfProposta,
  ordenarPorValor,
  TEXTOS_SEM_VALORES,
} from "@/lib/pdf-proposta";
import { formatarPreco } from "@/lib/preco";
import { precoAtualAnuncio } from "@/lib/cliente-planilha";
import { lerModoProjeto, TEXTOS_MODO } from "@/lib/modo-projeto";
import markUrl from "@/assets/conecta-ativos-mark-optimized.webp";
import { cn } from "@/lib/utils";

/**
 * Documento para enviar ao CLIENTE (dono dos equipamentos): fotos, descrição e o
 * valor que ele recebe em mãos. Não mostra preço do site, comissão nem similares.
 * "Salvar como PDF" é feito pela janela de impressão do navegador.
 */
export const Route = createFileRoute("/_authenticated/proposta/$id")({
  head: () => ({
    meta: [
      { title: "Proposta ao cliente — Conecta Ativos" },
      { name: "robots", content: "noindex" },
    ],
  }),
  // ?modo=consulta: relatório de sugestão de preço (sem venda).
  // ?valores=nao: lista para compartilhar, sem valores e sem o nome do cliente.
  validateSearch: (s: Record<string, unknown>): { modo?: "consulta"; valores?: "nao" } => ({
    ...(lerModoProjeto(s["modo"]) === "consulta" ? { modo: "consulta" as const } : {}),
    ...(s["valores"] === "nao" ? { valores: "nao" as const } : {}),
  }),
  component: PropostaCliente,
});

const MAX_FOTOS = 4;

function linhaTecnica(item: ItemPlanilha): string[] {
  return Object.entries(item.tecnicos ?? {})
    .filter(([k, v]) => typeof v === "string" && v.trim() && !/negoci/i.test(k))
    .map(([k, v]) => `${k}: ${v}`);
}

function subtituloDe(item: ItemPlanilha): string {
  return [
    item.fabricante && !/n[aã]o informado/i.test(item.fabricante) ? item.fabricante : null,
    item.modelo && !/n[aã]o informado/i.test(item.modelo) ? item.modelo : null,
    item.ano ? String(item.ano) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function dominio(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "anúncio";
  }
}

function linksReferencia(item: ItemPlanilha) {
  return item.referencias
    .filter((r): r is typeof r & { url: string } => !!r.url)
    .map((r) => ({ url: r.url, titulo: r.titulo, preco: r.preco }));
}

function PropostaCliente() {
  const { id } = Route.useParams();
  const busca = Route.useSearch();
  const modo = lerModoProjeto(busca.modo);
  const tx = TEXTOS_MODO[modo];
  const [semValores, setSemValores] = useState(busca.valores === "nao");
  const buscar = useServerFn(getClientePlanilha);
  const { data, isLoading, error } = useQuery({
    queryKey: ["cliente-proposta", id],
    queryFn: () => buscar({ data: { id } }),
  });
  const [fora, setFora] = useState<Set<string>>(new Set());
  // Vendidos já começam desmarcados (fora do PDF); dá para marcar de novo se quiser.
  const vendidosAplicados = useRef(false);
  useEffect(() => {
    if (!data || vendidosAplicados.current) return;
    vendidosAplicados.current = true;
    const vendidos = data.itens.filter((i) => i.status === "vendido").map((i) => i.id);
    if (vendidos.length) setFora((s) => new Set([...s, ...vendidos]));
  }, [data]);

  const [gerando, setGerando] = useState<number | null>(null);
  // Venda: valor que o cliente recebe. Consulta: a sugestão de preço de venda (preço do anúncio).
  // Sempre do maior para o menor; sem valor vai para o fim.
  const ordenados = useMemo(
    () =>
      ordenarPorValor(
        (data?.itens ?? []).map((item) => ({
          item,
          valorCliente: modo === "consulta" ? precoAtualAnuncio(item) : item.valorCliente,
        })),
      ).map(({ item, valorCliente }) => ({ ...item, valor: valorCliente })),
    [data, modo],
  );
  const incluidos = useMemo(() => ordenados.filter((i) => !fora.has(i.id)), [ordenados, fora]);
  const total = incluidos.reduce((s, i) => s + (i.valor ?? 0), 0);
  const semValor = incluidos.filter((i) => i.valor == null).length;
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

  if (isLoading)
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-metal">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
      </p>
    );
  if (error || !data)
    return <p className="p-6 text-sm text-destructive">Não foi possível carregar este cliente.</p>;

  const alternar = (eid: string, incluir: boolean) =>
    setFora((s) => {
      const n = new Set(s);
      if (incluir) n.delete(eid);
      else n.add(eid);
      return n;
    });

  async function baixarPdf() {
    if (!data || !incluidos.length) {
      toast.error("Marque pelo menos um equipamento.");
      return;
    }
    setGerando(0);
    try {
      const bytes = await gerarPdfProposta(
        {
          cliente: data.cliente.nome,
          data: hoje,
          total,
          semValor,
          logoUrl: markUrl,
          modo,
          semValores,
          itens: incluidos.map((item) => ({
            tecnicos: linhaTecnica(item),
            titulo: item.titulo || "Equipamento",
            subtitulo: subtituloDe(item),
            descricao: item.descricao ?? "",
            tecnica: linhaTecnica(item).join(" · "),
            inclui: item.itens_inclusos ?? "",
            valor: item.valor != null ? Number(item.valor) : null,
            fotos: item.fotosUrls.slice(0, MAX_FOTOS),
            // Consulta de preço: os anúncios de referência viram links no PDF.
            referencias: modo === "consulta" ? linksReferencia(item) : [],
          })),
        },
        (p) => setGerando(p),
      );
      const nome = data.cliente.nome
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      baixarArquivo(
        bytes,
        semValores
          ? "Conecta-Ativos-Equipamentos.pdf"
          : `Conecta-Ativos-${modo === "consulta" ? "Consulta-" : ""}${nome || "proposta"}.pdf`,
      );
      toast.success("PDF baixado");
    } catch (e) {
      console.error("[pdf proposta]", e);
      toast.error("Não foi possível gerar o PDF. Tente “Imprimir” e salve como PDF.");
    } finally {
      setGerando(null);
    }
  }

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white">
      <style>{`@page { size: A4; margin: 12mm; } @media print { html, body { background: #fff !important; } }`}</style>

      {/* Barra de ações: some na impressão. */}
      <div className="sticky top-0 z-10 border-b border-border bg-surface/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-[860px] flex-wrap items-center gap-3 px-4 py-3">
          <Link
            to="/admin/clientes/$id"
            params={{ id }}
            className="text-sm text-primary hover:underline"
          >
            ← Voltar
          </Link>
          <p className="text-sm text-metal">
            Desmarque o que não quer enviar e clique em “Baixar PDF”. Ordem: {tx.ordem}.
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-2xl border border-border px-3 py-2 text-sm">
              <Checkbox checked={semValores} onCheckedChange={(v) => setSemValores(v === true)} />
              Sem valores (para compartilhar)
            </label>
            <Button
              variant="outline"
              className="rounded-2xl"
              disabled={gerando != null}
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" /> Imprimir
            </Button>
            <Button
              className="rounded-2xl"
              disabled={gerando != null}
              onClick={() => void baixarPdf()}
            >
              {gerando != null ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Gerando {Math.round(gerando * 100)}%
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" /> Baixar PDF
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      <article className="mx-auto my-6 max-w-[860px] bg-white p-8 text-graphite shadow-sm print:my-0 print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b border-border pb-3">
          <Logo variant="row" tone="dark" />
          <div className="text-right text-sm text-metal">
            <p>{hoje}</p>
          </div>
        </header>

        {semValores ? (
          <section className="mt-4">
            <h1 className="text-xl font-semibold">{TEXTOS_SEM_VALORES.titulo}</h1>
            <p className="mt-1 text-sm text-metal">
              {incluidos.length} equipamento(s) · Valores sob consulta
            </p>
          </section>
        ) : (
          <section className="mt-4">
            <h1 className="text-xl font-semibold">{tx.titulo}</h1>
            <p className="mt-1 text-sm text-metal">
              Preparado para <span className="font-medium text-graphite">{data.cliente.nome}</span>
            </p>
          </section>
        )}

        {!semValores && (
        <section className="mt-4 grid gap-3 sm:grid-cols-2 print:grid-cols-2">
          <div className="rounded-2xl border border-border px-4 py-3">
            <p className="text-xs text-metal">Equipamentos</p>
            <p className="mt-1 text-xl font-semibold">{incluidos.length}</p>
          </div>
          <div className="rounded-2xl border border-primary/40 bg-primary-soft/40 px-4 py-3">
            <p className="text-xs text-metal">{tx.total}</p>
            <p className="mt-1 text-xl font-semibold text-primary-deep">{formatarPreco(total)}</p>
            {semValor > 0 && (
              <p className="mt-0.5 text-xs text-metal">{semValor} item(ns) com valor a definir</p>
            )}
          </div>
        </section>
        )}

        <ol className="mt-5 space-y-3">
          {ordenados.map((item, n) => {
            const incluido = !fora.has(item.id);
            const fotos = item.fotosUrls.slice(0, MAX_FOTOS);
            const subtitulo = subtituloDe(item);
            const tecnica = linhaTecnica(item);
            return (
              <li
                key={item.id}
                className={cn(
                  "break-inside-avoid rounded-xl border border-border p-3",
                  !incluido && "opacity-40 print:hidden",
                )}
              >
                <label className="mb-2 flex items-center gap-2 text-xs text-metal print:hidden">
                  <Checkbox
                    checked={incluido}
                    onCheckedChange={(v) => alternar(item.id, v === true)}
                  />
                  Incluir no PDF
                  {item.status === "vendido" && (
                    <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-graphite">
                      Vendido
                    </span>
                  )}
                </label>
                {/* Compacto: cabem 4 por página A4. Textos longos são cortados. */}
                <div
                  className={cn(
                    "grid gap-3",
                    semValores
                      ? "sm:grid-cols-[150px_minmax(0,1fr)] print:grid-cols-[150px_minmax(0,1fr)]"
                      : "sm:grid-cols-[150px_minmax(0,1fr)_140px] print:grid-cols-[150px_minmax(0,1fr)_140px]",
                  )}
                >
                  <div className="space-y-1">
                    {fotos[0] ? (
                      <img
                        src={fotos[0]}
                        alt=""
                        className="aspect-[4/3] w-full rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg bg-muted text-xs text-metal">
                        Sem foto
                      </div>
                    )}
                    {fotos.length > 1 && (
                      <div className="grid grid-cols-3 gap-1">
                        {fotos.slice(1).map((u) => (
                          <img
                            key={u}
                            src={u}
                            alt=""
                            className="aspect-square w-full rounded object-cover"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-metal">Item {n + 1}</p>
                    <h2 className="line-clamp-2 text-base font-semibold leading-snug">
                      {item.titulo || "Equipamento"}
                    </h2>
                    {subtitulo && <p className="truncate text-xs text-metal">{subtitulo}</p>}
                    {item.descricao && (
                      <p
                        className={cn(
                          "mt-1 text-xs leading-snug",
                          semValores ? "line-clamp-6" : "line-clamp-3",
                        )}
                      >
                        {item.descricao}
                      </p>
                    )}
                    {tecnica.length > 0 &&
                      (semValores ? (
                        <div className="mt-1.5 text-xs leading-snug text-metal">
                          <p className="font-semibold">Dados técnicos</p>
                          <ul className="mt-0.5 space-y-0.5">
                            {tecnica.map((t) => (
                              <li key={t}>• {t}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <p className="mt-1 line-clamp-2 text-xs leading-snug text-metal">
                          {tecnica.join(" · ")}
                        </p>
                      ))}
                    {item.itens_inclusos && (
                      <p className="mt-1 line-clamp-1 text-xs">
                        <span className="text-metal">Inclui: </span>
                        {item.itens_inclusos}
                      </p>
                    )}
                  </div>
                  {!semValores && (
                  <div className="self-start rounded-lg bg-primary-soft/50 px-3 py-2 sm:text-right print:text-right">
                    <p className="text-[11px] text-metal">{tx.valorItem}</p>
                    <p className="whitespace-nowrap text-base font-semibold text-primary-deep">
                      {item.valor != null ? formatarPreco(item.valor) : "A definir"}
                    </p>
                    {modo === "consulta" && linksReferencia(item).length > 0 && (
                      <div className="mt-2 text-left text-[11px]">
                        <p className="font-medium text-metal">Anúncios de referência</p>
                        <ol className="mt-0.5 space-y-0.5">
                          {linksReferencia(item).map((r, i) => (
                            <li key={r.url} className="truncate">
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline"
                              >
                                {i + 1}. {dominio(r.url)}
                                {r.preco != null ? ` · ${formatarPreco(r.preco)}` : ""}
                              </a>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <footer className="mt-5 border-t border-border pt-4 text-xs text-metal">
          {semValores ? TEXTOS_SEM_VALORES.rodape : tx.rodape}
        </footer>
      </article>
    </div>
  );
}
