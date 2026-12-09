import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, MessageCircle, Search, Share2 } from "lucide-react";
import { casaBusca } from "@/lib/busca";
import { Input } from "@/components/ui/input";
import { getPublicColecao } from "@/lib/colecoes.functions";
import { linkColecao, mensagemColecao } from "@/lib/colecoes";
import { equipmentLinkParam } from "@/lib/equipment-link";
import { compartilharNoApp } from "@/lib/app-nativo";
import { CONTATO } from "@/data/equipment";
import { EquipmentCard } from "@/components/site/EquipmentCard";
import { Navbar } from "@/components/site/Navbar";
import { Footer } from "@/components/site/Footer";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/projeto/$slug")({
  loader: ({ params }) => getPublicColecao({ data: { slug: params.slug } }),
  headers: () => ({ "Cache-Control": "public, max-age=0, s-maxage=60" }),
  head: ({ params, loaderData }) => {
    const c = loaderData?.colecao;
    const title = c ? `${c.nome} à venda | Conecta Ativos` : "Projeto não disponível | Conecta Ativos";
    const description = c?.descricao?.trim() || (c ? `${c.nome} à venda na Conecta Ativos. Consulte os equipamentos disponíveis deste projeto.` : "Este projeto não está disponível.");
    const image = loaderData?.capa || loaderData?.equipments.find((e) => e.imagem?.startsWith("https://"))?.imagem;
    return { meta: [
      { title }, { name: "description", content: description }, { property: "og:title", content: title },
      { property: "og:description", content: description }, { property: "og:type", content: "website" },
      { property: "og:url", content: linkColecao(params.slug) }, { name: "twitter:card", content: "summary_large_image" },
      ...(!c || loaderData?.soLink ? [{ name: "robots", content: "noindex" }] : []),
      ...(image?.startsWith("https://") ? [{ property: "og:image", content: image }, { name: "twitter:image", content: image }] : []),
    ], links: [{ rel: "canonical", href: linkColecao(params.slug) }] };
  },
  component: ProjetoPage,
  errorComponent: () => <div className="site-container py-20 text-metal">Não foi possível carregar este projeto. Atualize a página.</div>,
});

function ProjetoPage() {
  const data = Route.useLoaderData();
  const [busca, setBusca] = useState("");
  const termo = busca.trim();
  // O anúncio escolhido para a home (capa do projeto) vem primeiro na lista.
  const capaId = data?.colecao.capa_equipment_id;
  const todos = data ? [...data.equipments].sort((a, b) => Number(b.id === capaId) - Number(a.id === capaId)) : [];
  const visiveis = termo ? todos.filter((e) => casaBusca(e, termo)) : todos;
  return <div className="min-w-0 overflow-x-hidden bg-background"><Navbar /><main className="site-container min-w-0 pb-12 pt-20 md:pt-[122px] lg:pt-[138px]">
    {!data ? <><h1 className="text-2xl font-semibold text-graphite">Projeto não disponível</h1><Link to="/marketplace" className="mt-4 inline-flex text-primary">Ver equipamentos disponíveis →</Link></> : <>
      <h1 className="text-2xl font-semibold text-graphite lg:text-[34px]">{data.colecao.nome}</h1>
      {data.colecao.descricao && <p className="mt-2 max-w-2xl whitespace-pre-line text-sm leading-6 text-metal lg:text-base">{data.colecao.descricao}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-metal">{termo ? `${visiveis.length} de ${data.equipments.length}` : data.equipments.length} {data.equipments.length === 1 ? "item" : "itens"}</p><div className="flex flex-wrap items-center gap-2"><Button asChild><a href={`${CONTATO.whatsappUrl}?text=${encodeURIComponent(mensagemColecao(data.colecao.nome, data.colecao.slug))}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" />Falar sobre este projeto</a></Button><CompartilharProjeto nome={data.colecao.nome} url={linkColecao(data.colecao.slug)} /></div></div>
      {data.equipments.length > 1 && <div className="relative mt-5 w-full max-w-md"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-metal" /><Input value={busca} onChange={(ev) => setBusca(ev.target.value)} placeholder="Buscar neste projeto" aria-label="Buscar equipamento neste projeto" className="h-11 rounded-2xl bg-surface pl-9" /></div>}
      {termo && !visiveis.length && <p className="mt-8 text-sm text-metal">Nenhum equipamento encontrado para essa busca.</p>}
      {data.equipments.length ? <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4 lg:mt-8">{visiveis.map(e => <EquipmentCard key={e.id} equipment={e} />)}</div> : <p className="mt-8 text-sm text-metal">Nenhum anúncio disponível neste projeto no momento.</p>}
      <ul className="sr-only">{data.equipments.map(e => <li key={e.id}><Link to="/equipamento/$id" params={{ id: equipmentLinkParam(e) }}>{e.titulo}</Link></li>)}</ul>
    </>}
  </main><Footer /></div>;
}
/** Compartilhar o projeto: tela de compartilhar do aparelho; sem ela, WhatsApp (celular) ou copiar o link (computador). */
function CompartilharProjeto({ nome, url }: { nome: string; url: string }) {
  const [copiado, setCopiado] = useState(false);
  const compartilhar = async () => {
    const texto = `Oportunidade na Conecta Ativos: ${nome}`;
    if (await compartilharNoApp(nome, texto, url)) return;
    if (navigator.share) {
      try { await navigator.share({ title: nome, text: texto, url }); return; }
      catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    if (window.matchMedia?.("(pointer: coarse)").matches || document.documentElement.classList.contains("app-nativo")) {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}\n${url}`)}`, "_blank", "noopener"); return;
    }
    try { await navigator.clipboard.writeText(url); setCopiado(true); window.setTimeout(() => setCopiado(false), 2500); }
    catch { window.prompt("Copie o link do projeto:", url); }
  };
  return <Button type="button" variant="outline" onClick={() => void compartilhar()}>{copiado ? <><Check className="h-4 w-4" />Link copiado</> : <><Share2 className="h-4 w-4" />Compartilhar projeto</>}</Button>;
}
