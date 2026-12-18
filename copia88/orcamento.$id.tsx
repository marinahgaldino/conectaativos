import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Printer } from "lucide-react";

import logoUrl from "@/assets/estudio-logo-conecta.png";
import { Button } from "@/components/ui/button";
import { dadosOrcamento } from "@/lib/orcamento.functions";

export const Route = createFileRoute("/_authenticated/orcamento/$id")({
  head: () => ({ meta: [{ title: "Orçamento — Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: OrcamentoPage,
});

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

/** Orçamento para o comprador: página A4 pronta para "Salvar em PDF" no navegador. */
function OrcamentoPage() {
  const { id } = Route.useParams();
  const fn = useServerFn(dadosOrcamento);
  const { data, isLoading, error } = useQuery({ queryKey: ["orcamento-pdf", id], queryFn: () => fn({ data: { id } }) });

  if (isLoading) return <Loader2 className="mx-auto mt-16 h-6 w-6 animate-spin text-metal" />;
  if (error || !data) return <p className="mt-10 text-center text-sm text-destructive">{(error as Error)?.message ?? "Orçamento não encontrado."}</p>;

  const comPreco = data.linhas.filter((l) => l.preco != null);
  const total = comPreco.reduce((s, l) => s + (l.preco ?? 0), 0);
  const temPrimeiraMao = data.linhas.some((l) => l.primeiraMao);
  const emissao = new Date(data.data);

  return (
    <div className="min-h-screen bg-[#E9EDF2] py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 10mm; } @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      <div className="mx-auto mb-4 flex max-w-[210mm] justify-end print:hidden">
        <Button type="button" className="rounded-2xl" onClick={() => window.print()}>
          <Printer /> Salvar em PDF
        </Button>
      </div>

      <article className="mx-auto max-w-[210mm] bg-white text-[#0F172A] shadow-lg print:max-w-none print:shadow-none">
        <header className="flex items-center justify-between gap-6 bg-[#0F1B2D] px-8 py-6 text-white">
          <img src={logoUrl} alt="Conecta Ativos" className="h-12 w-auto" />
          <div className="text-right text-sm">
            <p className="font-semibold">Orçamento nº {data.numero}</p>
            <p className="text-white/70">
              {emissao.toLocaleDateString("pt-BR")} · validade 10 dias
            </p>
          </div>
        </header>

        <section className="px-8 pt-6">
          <p className="text-xs uppercase tracking-wide text-[#64748B]">Para</p>
          <p className="text-lg font-semibold">
            {data.para}
            {data.empresa ? ` — ${data.empresa}` : ""}
          </p>
          <p className="mt-2 text-sm text-[#475569]">
            Conectamos você às oportunidades abaixo, selecionadas a partir da sua lista de equipamentos.
          </p>
        </section>

        <section className="px-8 py-4">
          {data.linhas.map((l, i) => (
            <div key={i} className="flex gap-4 border-b border-[#E2E8F0] py-4 [break-inside:avoid]">
              <div className="h-28 w-36 shrink-0 overflow-hidden rounded-lg bg-[#E2E8F0]">
                {l.foto && <img src={l.foto} alt={l.titulo} className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wide text-[#64748B]">
                  Pedido: {l.pedido} ({l.quantidade} un.)
                </p>
                <p className="mt-0.5 font-semibold">{l.titulo}</p>
                {l.especificacoes && <p className="mt-0.5 text-sm text-[#475569]">{l.especificacoes}</p>}
                {l.primeiraMao && (
                  <p className="mt-1 text-xs font-medium text-[#B45309]">Informação de primeira mão: equipamento ainda não divulgado.</p>
                )}
              </div>
              <p className="shrink-0 text-right font-semibold">{l.preco != null ? brl(l.preco) : "Sob consulta"}</p>
            </div>
          ))}
          {data.linhas.length > 0 && (
            <div className="flex items-center justify-between pt-4">
              <p className="font-semibold">Total dos itens com valor</p>
              <p className="text-lg font-bold">{brl(total)}</p>
            </div>
          )}
        </section>

        <footer className="px-8 pb-8 text-xs leading-relaxed text-[#64748B]">
          <ul className="list-disc space-y-0.5 pl-4">
            <li>Equipamentos usados, sujeitos à disponibilidade no momento do fechamento.</li>
            <li>Valores sem frete, desmontagem e instalação.</li>
            {data.linhas.some((l) => l.preco == null) && <li>Itens "Sob consulta": valor informado mediante solicitação.</li>}
            {temPrimeiraMao && <li>Itens de primeira mão: informações preliminares, sujeitas à confirmação do equipamento.</li>}
          </ul>
          <p className="mt-6 border-t border-[#E2E8F0] pt-3 text-[#0F172A]">
            Conecta Ativos · Intermediação de ativos industriais · (19) 99224-5656 · conectaativosvendas@gmail.com · conectaativos.ind.br
          </p>
        </footer>
      </article>
    </div>
  );
}
