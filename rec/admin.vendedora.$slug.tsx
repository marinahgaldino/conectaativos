import { useMemo } from "react";
import { createFileRoute, notFound, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";


import { PainelVendedora, type AnuncioVendedora } from "@/components/admin/PainelVendedora";
import { CartaoGmail } from "@/components/admin/CartaoGmail";
import { TarefasCard } from "@/components/admin/TarefasCard";
import { MeusClientesCard } from "@/components/admin/MeusClientesCard";
import { equipmentLink } from "@/lib/equipment-link";
import { getMyAccess, listAdminAnuncios } from "@/lib/equipments.functions";
import { IMPOSTO_PCT } from "@/lib/prospeccao.functions";
import { ehVendedora } from "@/lib/vendedoras";
import {
  getPainelVendedora,
  listAnunciosVendedora,
  listProjetosProspeccaoUnica,
  saveAnuncioInfoVendedora,
  saveProjetoProspeccaoUnica,
  saveVendedoraCor,
  saveVendedoraOrientacao,
} from "@/lib/vendedoras.functions";

export const Route = createFileRoute("/_authenticated/admin/vendedora/$slug")({
  head: () => ({
    meta: [
      { title: "Painel da vendedora — Conecta Ativos" },
      { name: "robots", content: "noindex" },
    ],
  }),
  beforeLoad: ({ params }) => {
    if (!ehVendedora(params.slug)) throw notFound();
  },
  component: PaginaVendedora,
});

function PaginaVendedora() {
  const { slug } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fnAnuncios = useServerFn(listAdminAnuncios);
  const fnPainel = useServerFn(getPainelVendedora);
  const fnCor = useServerFn(saveVendedoraCor);
  const fnOri = useServerFn(saveVendedoraOrientacao);
  const fnUnicos = useServerFn(listProjetosProspeccaoUnica);
  const fnUnica = useServerFn(saveProjetoProspeccaoUnica);
  const fnInfo = useServerFn(saveAnuncioInfoVendedora);
  const fnAcesso = useServerFn(getMyAccess);
  const fnMeus = useServerFn(listAnunciosVendedora);
  // Celular da vendedora: "E-mail" do menu de baixo abre só o e-mail (?email=1).
  const soEmail = useRouterState({ select: (s) => (s.location.search as { email?: unknown }).email }) != null;
  const { data: acesso } = useQuery({ queryKey: ["me", "access"], queryFn: () => fnAcesso() });
  const isAdmin = acesso?.isAdmin ?? false;
  const ehVendedoraLogada = !!acesso && !isAdmin;
  const { data: meus = [], isLoading: l3 } = useQuery({
    queryKey: ["anuncios-vendedora", slug],
    queryFn: () => fnMeus({ data: { slug } }),
    enabled: ehVendedoraLogada,
  });
  const { data: unicos = [] } = useQuery({
    queryKey: ["prospeccao-unica"],
    queryFn: () => fnUnicos(),
    enabled: isAdmin,
  });

  const chave = ["painel-vendedora", slug];
  const { data: anuncios = [], isLoading: l1 } = useQuery({
    queryKey: ["admin-anuncios"],
    queryFn: () => fnAnuncios(),
    enabled: isAdmin,
  });
  const { data: painel, isLoading: l2 } = useQuery({
    queryKey: chave,
    queryFn: () => fnPainel({ data: { slug } }),
  });

  const pctProjeto = useMemo(
    () => new Map(unicos.map((u) => [u.id, u.comissaoPrecoPct])),
    [unicos],
  );
  const itens = useMemo<AnuncioVendedora[]>(() => {
    if (!painel) return [];
    if (ehVendedoraLogada) {
      return meus
        .map((a) => {
          const proj = painel.projetos[a.id];
          const pros = painel.prospeccao[a.id] ?? { empresas: 0, contatadas: 0 };
          return {
            id: a.id,
            titulo: a.titulo,
            foto: a.foto,
            preco: a.preco,
            precoInterno: a.precoInterno,
            obs: a.obs,
            ganho: a.ganho,
            link: equipmentLink(a),
            empresas: pros.empresas,
            contatadas: pros.contatadas,
            projetoId: proj?.id ?? null,
            projeto: proj?.nome ?? null,
          };
        })
        .sort((x, y) => (x.projeto ?? "~").localeCompare(y.projeto ?? "~", "pt-BR"));
    }
    return anuncios
      .filter((a) => a.id in painel.repasses && a.status !== "vendido")
      .map((a) => {
        const precoSite = a.preco_promocional ?? a.preco_min ?? null;
        const extra = painel.extras[a.id];
        const precoInterno = precoSite == null && extra?.preco != null;
        const preco = precoSite ?? extra?.preco ?? null;
        let comissao: number | null = null;
        const pctPreco = pctProjeto.get(painel.projetos[a.id]?.id ?? "") ?? null;
        if (pctPreco != null) comissao = preco != null ? (preco * pctPreco) / 100 : null;
        else if (preco != null && a.valorCliente != null && a.valorCliente > 0)
          comissao = preco - a.valorCliente;
        else if (a.valorCliente != null && a.comissaoPct != null)
          comissao = (a.valorCliente * a.comissaoPct) / 100;
        const repasse = painel.repasses[a.id];
        const sua =
          comissao != null && comissao > 0 && repasse != null
            ? Math.round(comissao * (1 - IMPOSTO_PCT / 100) * (repasse / 100))
            : null;
        const proj = painel.projetos[a.id];
        const pros = painel.prospeccao[a.id] ?? { empresas: 0, contatadas: 0 };
        return {
          id: a.id,
          titulo: a.titulo ?? "Equipamento",
          foto: a.capaUrl,
          preco,
          precoInterno,
          obs: extra?.obs ?? null,
          ganho: sua,
          link: equipmentLink(a),
          empresas: pros.empresas,
          contatadas: pros.contatadas,
          projetoId: proj?.id ?? null,
          projeto: proj?.nome ?? null,
        };
      })
      .sort((x, y) => (x.projeto ?? "~").localeCompare(y.projeto ?? "~", "pt-BR"));
  }, [anuncios, painel, pctProjeto, ehVendedoraLogada, meus]);

  if (!acesso || (isAdmin ? l1 : l3) || l2 || !painel) {
    return (
      <div className="flex justify-center py-16 text-metal">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <>
    {soEmail && (
      <div className="mb-4 md:hidden">
        <CartaoGmail dono={slug} />
      </div>
    )}
    {/* Celular da vendedora: tarefas em cima do pipeline (no computador ficam no Início, abaixo dos números). */}
    {!soEmail && !isAdmin && (
      <div className="mb-4 md:hidden">
        <TarefasCard key={slug} dono={slug as "fabia" | "gabi"} recolher={`painel-${slug}:tarefas`} />
      </div>
    )}
    <div className={soEmail ? "max-md:hidden" : undefined}>
    <PainelVendedora
      nome={painel.vendedora.nome}
      cor={painel.vendedora.cor}
      anuncios={itens}
      vendas={painel.vendas.map((v) => ({
        id: v.id,
        equipamento: v.equipamento,
        data: v.data_venda,
        valor: v.valor_venda,
        ganho: v.comissao_vendedora,
        recebido: v.recebido,
        detalhe:
          v.tipo === "captacao"
            ? `Captação 7% · cliente que ${isAdmin ? "ela" : "você"} trouxe, vendido ${v.outra === "fabia" ? "pela Fabia" : v.outra === "gabi" ? "pela Gabi" : "pela Marina"}`
            : null,
      }))}
      orientacoes={painel.orientacoes}
      podeEditarOrientacoes={isAdmin}
      semComissao={false}
      visaoVendedora={!isAdmin}
      meio={
        <>
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <TarefasCard key={slug} dono={slug as "fabia" | "gabi"} recolher={`painel-${slug}:tarefas`} />
            <MeusClientesCard slug={slug as "fabia" | "gabi"} admin={isAdmin} recolher={`painel-${slug}:clientes`} />
          </div>
          <div id="meu-email" className="scroll-mt-20">
            <CartaoGmail dono={slug} recolher={`painel-${slug}:gmail`} />
          </div>
        </>
      }
      onSalvarCor={!isAdmin ? undefined : async (cor) => {
        try {
          await fnCor({ data: { slug, cor } });
          await Promise.all([
            qc.invalidateQueries({ queryKey: chave }),
            qc.invalidateQueries({ queryKey: ["vendedoras"] }),
          ]);
          toast.success("Cor salva");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível salvar a cor.");
        }
      }}
      onSalvarOrientacao={!isAdmin ? undefined : async (projetoId, valores) => {
        try {
          await fnOri({ data: { slug, projetoId, valores } });
          await qc.invalidateQueries({ queryKey: chave });
          toast.success("Informações salvas");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
          throw e;
        }
      }}
      onProspeccao={(id) =>
        void navigate({ to: "/admin/prospeccao", search: isAdmin ? { anuncio: id, de: slug as "fabia" | "gabi" } : { anuncio: id } })
      }
      onProspeccaoProjeto={(id) =>
        void navigate({ to: "/admin/prospeccao", search: isAdmin ? { projeto: id, de: slug as "fabia" | "gabi" } : { projeto: id } })
      }
      projetosUnicos={unicos.map((u) => u.id)}
      onEditarItem={!isAdmin ? undefined : async (equipmentId, valores) => {
        try {
          await fnInfo({ data: { equipmentId, ...valores } });
          await qc.invalidateQueries({ queryKey: chave });
          toast.success("Anúncio atualizado");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
        }
      }}
      onAlternarUnica={!isAdmin ? undefined : async (projetoId, unica) => {
        try {
          await fnUnica({ data: { projetoId, unica } });
          await qc.invalidateQueries({ queryKey: ["prospeccao-unica"] });
          toast.success(unica ? "Prospecção única ligada" : "Prospecção por anúncio");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
        }
      }}
    />
    </div>
    </>
  );
}
