import { createFileRoute } from "@tanstack/react-router";


import { FeaturedEquipment } from "@/components/site/FeaturedEquipment";
import { Footer } from "@/components/site/Footer";
import { Hero } from "@/components/site/Hero";
import { Navbar } from "@/components/site/Navbar";
import { SearchBar } from "@/components/site/SearchBar";
import { MobileThemeNavigation } from "@/components/site/ThemeNavigation";
import { ThemeEquipment } from "@/components/site/ThemeEquipment";
import { SellerCTA } from "@/components/site/SellerCTA";
import heroBgUrl from "@/assets/hero-industrial-ai.webp";
import { CONTATO, formatLocation } from "@/data/equipment";
import { getHomeColecoes } from "@/lib/colecoes.functions";
import { Button } from "@/components/ui/button";
import { getHomeSeoLinks } from "@/lib/seo-links.functions";
import { Link } from "@tanstack/react-router";
import { equipmentLinkParam } from "@/lib/equipment-link";

const SITE_URL = "https://conectaativos.ind.br";
const title =
  "Conecta Ativos | Máquinas e equipamentos industriais usados — Envase e Embalagem, Equipamentos para Doces, Tanques e Equipamentos de Processo";
const description =
  "Compre e venda máquinas industriais usadas: envasadoras, linhas de envase, equipamentos para doces, tanques inox e equipamentos de processo em todo o Brasil.";
// Imagem de prévia dos links (WhatsApp, Facebook, LinkedIn): fica em /public, com endereço fixo.
const ogImage = `${SITE_URL}/og-conecta.jpg`;


export const Route = createFileRoute("/")({
  // A Home não busca dados no SSR: o HTML é idêntico para todos os visitantes.
  // Cacheando na borda, visitas repetidas não pagam mais o render no servidor
  // (que media 0,3–2,9 s de TTFB), e a revalidação acontece em background.
  headers: () => ({
    "cache-control": "public, max-age=0, s-maxage=60",
  }),
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "keywords", content: "máquinas industriais usadas, envasadoras, linhas de envase, equipamentos para doces, tanques inox, equipamentos de processo" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/` },
      { property: "og:site_name", content: "Conecta Ativos" },
      { property: "og:locale", content: "pt_BR" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { property: "og:image", content: ogImage },
      { name: "twitter:image", content: ogImage },
    ],
    links: [
      { rel: "canonical", href: `${SITE_URL}/` },
      { rel: "preload", as: "image", href: heroBgUrl, fetchPriority: "high" },
      // Começa a baixar os anúncios junto com a página, antes do JavaScript.
      { rel: "preload", as: "fetch", href: "/api/public/equipments", crossOrigin: "anonymous" },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Conecta Ativos",
          url: SITE_URL,
          logo: ogImage,
          image: ogImage,
          description,
          areaServed: "BR",
          sameAs: [CONTATO.instagramUrl],
          contactPoint: [
            {
              "@type": "ContactPoint",
              contactType: "sales",
              telephone: "+5519992245656",
              areaServed: "BR",
              availableLanguage: ["pt-BR"],
            },
          ],
        }),
      },
    ],
  }),
  loader: async () => {
    const [links, colecoes] = await Promise.all([getHomeSeoLinks(), getHomeColecoes()]);
    return { ...links, colecoes };
  },
  component: Home,
  errorComponent: () => (
    <div className="grid min-h-screen place-items-center px-5 text-center text-sm text-metal">
      Não foi possível carregar os equipamentos agora. Atualize a página.
    </div>
  ),
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-5 text-center text-sm text-metal">
      Página não encontrada.
    </div>
  ),
});

function Home() {
  return (
    <div className="min-w-0 overflow-x-hidden bg-background">
      <Navbar />
      <main>
        <Hero />
        <SearchBar />
        <MobileThemeNavigation />
        <FeaturedEquipment />
        <HomeColecoes />
        <ThemeEquipment />
        <SellerCTA />
        <SeoLinks />
      </main>
      <Footer />
    </div>
  );
}

// Links dos destaques e dos temas no HTML do servidor, para buscadores (invisível na tela).
function SeoLinks() {
  const { destaques, temas } = Route.useLoaderData();
  return (
    <nav aria-label="Anúncios" className="sr-only">
      <ul>
        {destaques.map((l) => <li key={l.id}><Link to="/equipamento/$id" params={{ id: equipmentLinkParam(l) }}>{l.titulo}</Link></li>)}
      </ul>
      {temas.map((t) => (
        <ul key={t.tema} aria-label={t.tema}>
          {t.links.map((l) => <li key={l.id}><Link to="/equipamento/$id" params={{ id: equipmentLinkParam(l) }}>{l.titulo}</Link></li>)}
        </ul>
      ))}
    </nav>
  );
}

function HomeColecoes() {
  const { colecoes } = Route.useLoaderData();
  if (!colecoes.length) return null;
  return <section className="site-container py-6"><h2 className="mb-4 text-lg font-semibold text-graphite lg:text-2xl">Projetos</h2><div className="grid grid-cols-1 gap-4 app:grid-cols-2 app:gap-3 md:grid-cols-2 lg:grid-cols-3">{colecoes.map(c => <article key={c.id} className="group flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-soft transition-all duration-200 md:hover:-translate-y-1 md:hover:shadow-lift"><Link to="/projeto/$slug" params={{ slug: c.slug }} className="relative block aspect-[4/3] w-full overflow-hidden bg-background">{c.capa ? <img src={c.capa} alt={c.nome} loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" /> : null}</Link><div className="flex flex-1 flex-col gap-1 p-4 app:p-2.5"><h3 className="font-semibold text-graphite app:line-clamp-2 app:text-[13px] app:leading-[1.25]">{c.nome}</h3>{c.estado && <p className="text-sm text-metal app:text-xs">{formatLocation("", c.estado)}</p>}<p className="text-sm text-metal app:text-xs">{c.total} {c.total === 1 ? "item" : "itens"}</p><Button asChild variant="outline" className="mt-3 w-full app:mt-auto app:h-[30px] app:rounded-xl app:text-xs app:shadow-none"><Link to="/projeto/$slug" params={{ slug: c.slug }}>Ver projeto</Link></Button></div></article>)}</div></section>;
}
