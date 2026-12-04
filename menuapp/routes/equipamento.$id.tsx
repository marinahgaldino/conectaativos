import { createFileRoute, Link, notFound, redirect, useNavigate, useRouter } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";

import { EquipmentDetailsContent } from "@/components/site/EquipmentDetailsDialog";
import { Footer } from "@/components/site/Footer";
import { Navbar } from "@/components/site/Navbar";
import { fabricanteInformado, formatLocation, tituloAnuncio } from "@/data/equipment";
import { temaDoAnuncio } from "@/lib/themes";
import { precoEmPromocao } from "@/lib/promocao";
import { equipmentLink, equipmentLinkParam } from "@/lib/equipment-link";
import { getProjetoDoEquipamento } from "@/lib/colecoes.functions";
import { buscarEquipamento } from "@/lib/equipamento-cache";
import { useQuery } from "@tanstack/react-query";

const SITE_URL = "https://conectaativos.ind.br";

function truncar(texto: string, max = 155) {
  const t = texto.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

const disponibilidade = {
  disponivel: "https://schema.org/InStock",
  reservado: "https://schema.org/LimitedAvailability",
  vendido: "https://schema.org/SoldOut",
} as const;

export const Route = createFileRoute("/equipamento/$id")({
  loader: async ({ params }) => {
    const result = await buscarEquipamento(params.id);
    if (!result) throw notFound();
    const canonical = equipmentLinkParam(result.equipment);
    if (params.id !== canonical) throw redirect({ to: "/equipamento/$id", params: { id: canonical }, statusCode: 301 });
    return result;
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: "Anúncio não encontrado | Conecta Ativos" },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    const { equipment: e, descricao } = loaderData;
    const nome = e.titulo?.trim() || tituloAnuncio(e.fabricante, e.modelo);
    const tema = temaDoAnuncio(e.setores) || "Equipamento industrial";
    const local = formatLocation(e.cidade, e.estado);
    // "usado à venda" é como as pessoas procuram no Google.
    const title = `${nome}${/usad[oa]/i.test(nome) ? "" : " usado"} à venda – ${local} | Conecta Ativos`;
    const fabricante = fabricanteInformado(e.fabricante) ? e.fabricante.trim() : "";
    const description = descricao.trim()
      ? truncar(descricao)
      : truncar(
          `${nome}${fabricante && !nome.includes(fabricante) ? ` ${fabricante}` : ""} à venda em ${local}. ${tema} usado na Conecta Ativos.`,
        );
    const url = equipmentLink(e);
    const imagens = (e.galeria ?? []).filter((m) => m.tipo === "foto").map((m) => m.url);
    const imagem = imagens[0] ?? e.imagem;

    const product: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: nome,
      description,
      category: tema,
      url,
      ...(imagens.length ? { image: imagens } : imagem ? { image: [imagem] } : {}),
      ...(fabricante ? { brand: { "@type": "Brand", name: fabricante } } : {}),
      offers: {
        "@type": "Offer",
        priceCurrency: "BRL",
        availability: disponibilidade[e.status] ?? disponibilidade.disponivel,
        url,
        ...(e.modoPreco === "oferta" || e.modoPreco === "consulta" ? {} : precoEmPromocao({ preco_min: e.preco?.min, preco_promocional: e.precoPromocional }) != null ? { price: e.precoPromocional } : e.preco
          ? e.preco.min === e.preco.max
            ? { price: e.preco.min }
            : {
                priceSpecification: {
                  "@type": "PriceSpecification",
                  priceCurrency: "BRL",
                  minPrice: e.preco.min,
                  maxPrice: e.preco.max,
                },
              }
          : {}),
      },
    };

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Conecta Ativos" },
        { property: "og:locale", content: "pt_BR" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        ...(imagem
          ? [
              { property: "og:image", content: imagem },
              { name: "twitter:image", content: imagem },
            ]
          : []),
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [{ type: "application/ld+json", children: JSON.stringify(product) }],
    };
  },
  component: EquipamentoPage,
  notFoundComponent: EquipamentoNaoEncontrado,
  errorComponent: () => (
    <div className="grid min-h-screen place-items-center px-5 text-center text-sm text-metal">
      Não foi possível carregar este anúncio agora. Atualize a página.
    </div>
  ),
});

function EquipamentoPage() {
  const { equipment, descricao } = Route.useLoaderData();
  // Projeto do anúncio: busca depois que a página já apareceu (não atrasa a abertura).
  const { data: projeto } = useQuery({
    queryKey: ["projeto-do-equipamento", equipment.id],
    queryFn: () => getProjetoDoEquipamento({ data: { id: equipment.id } }),
    staleTime: 5 * 60 * 1000,
  });
  return (
    <div className="min-w-0 overflow-x-hidden bg-background">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl px-5 pb-8 pt-20 md:px-8 md:pt-[122px] lg:pb-12 lg:pt-[138px]">
        <BotaoVoltar />
        <div className="mt-4 rounded-3xl bg-card p-5 shadow-sm sm:p-6 md:p-8 lg:p-10">
          <h1 className="break-words text-xl font-semibold text-graphite md:text-2xl">{equipment.titulo}</h1>
          {equipment.setores && equipment.setores.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {equipment.setores.map((s) => (
                <span key={s} className="rounded-full border border-border px-2.5 py-0.5 text-xs text-metal">
                  {s}
                </span>
              ))}
            </div>
          )}
          <div className="mt-5">
            <EquipmentDetailsContent equipment={equipment} />
          </div>
          {descricao.trim() && (
            <section className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-metal">Descrição</h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-graphite">{descricao}</p>
            </section>
          )}
        </div>
        <div className="mt-6 flex items-center justify-between gap-3">
          <BotaoVoltar />
          {projeto && (
            <Button asChild variant="outline" className={ESTILO_BOTAO}>
              <Link to="/projeto/$slug" params={{ slug: projeto.slug }}>
                Mais itens do projeto →
              </Link>
            </Button>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}

const ESTILO_BOTAO =
  "h-11 rounded-full border-border px-4 text-sm font-semibold text-graphite transition-colors duration-200 hover:bg-primary-soft active:scale-[0.98]";

/** Volta para onde o cliente estava (mesma posição da lista); sem histórico, vai ao marketplace. */
function BotaoVoltar() {
  const router = useRouter();
  const navigate = useNavigate();
  const voltar = () => {
    const indice = (window.history.state as { __TSR_index?: number } | null)?.__TSR_index ?? 0;
    if (indice > 0) router.history.back();
    else void navigate({ to: "/marketplace" });
  };
  return (
    <Button type="button" variant="outline" onClick={voltar} className={ESTILO_BOTAO}>
      ← Voltar
    </Button>
  );
}

function EquipamentoNaoEncontrado() {
  return (
    <div className="grid min-h-screen place-items-center px-5 text-center">
      <div>
        <p className="text-sm text-metal">Este anúncio não está mais disponível.</p>
        <Link to="/" className="mt-3 inline-block text-sm font-medium text-primary">
          Ver equipamentos publicados
        </Link>
      </div>
    </div>
  );
}
