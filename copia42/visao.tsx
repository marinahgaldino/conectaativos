import { createFileRoute } from "@tanstack/react-router";

import { VisaoProjeto } from "@/components/admin/VisaoProjeto";

export const Route = createFileRoute("/_authenticated/admin/clientes/$id_/visao")({
  head: () => ({
    meta: [
      { title: "Visão do projeto — Painel Conecta Ativos" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Pagina,
});

function Pagina() {
  const { id } = Route.useParams();
  return <VisaoProjeto id={id} />;
}
