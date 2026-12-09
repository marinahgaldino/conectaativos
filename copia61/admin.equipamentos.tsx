import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { EquipmentWizard } from "@/components/admin/EquipmentWizard";
import { InternalNotes } from "@/components/admin/InternalNotes";
import { ReferenciasPreco } from "@/components/admin/ReferenciasPreco";
import { getEquipmentCliente } from "@/lib/clientes.functions";
import { deleteEquipment, getMyAccess } from "@/lib/equipments.functions";
import { BotaoApagar } from "@/components/admin/BotaoApagar";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin/equipamentos")({
  head: () => ({
    meta: [
      { title: "Cadastro de anúncio — Conecta Ativos" },
      { name: "description", content: "Cadastre e edite anúncios de equipamentos no painel Conecta Ativos." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Cadastro de anúncio — Conecta Ativos" },
      { property: "og:description", content: "Cadastro e edição de equipamentos no painel Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { draft?: string; id?: string; rascunho?: string; projeto?: string; estado?: string; visao?: string; voltarProjeto?: string } => ({
    // Projeto de onde o anúncio foi aberto: ao salvar, volta para dentro dele.
    ...(typeof search["voltarProjeto"] === "string" && /^[0-9a-f-]{36}$/i.test(search["voltarProjeto"])
      ? { voltarProjeto: search["voltarProjeto"] }
      : {}),
    // Cliente cuja "visão do projeto" abriu o editor: ao salvar, volta para lá.
    ...(typeof search["visao"] === "string" && /^[0-9a-f-]{36}$/i.test(search["visao"])
      ? { visao: search["visao"] }
      : {}),
    ...(typeof search["projeto"] === "string" ? { projeto: search["projeto"] } : {}),
    ...(typeof search["estado"] === "string" ? { estado: search["estado"] } : {}),
    ...(typeof search["rascunho"] === "string" ? { rascunho: search["rascunho"] } : {}),
    ...(typeof search["draft"] === "string" ? { draft: search["draft"] } : {}),
    ...(typeof search["id"] === "string" ? { id: search["id"] } : {}),
  }),
  component: AdminEditor,
});

function AdminEditor() {
  const { draft, id, rascunho, projeto, estado, visao, voltarProjeto } = Route.useSearch();
  const navigate = useNavigate();
  const voltarVisao = visao
    ? () => void navigate({ to: "/admin/clientes/$id/visao", params: { id: visao } })
    : voltarProjeto
      ? () => void navigate({ to: "/admin/colecoes", search: { abrir: voltarProjeto } })
      : undefined;
  const buscarCliente = useServerFn(getEquipmentCliente);
  const alvo = id ?? rascunho;
  const buscarAcesso = useServerFn(getMyAccess);
  const fnApagar = useServerFn(deleteEquipment);
  const { data: acesso } = useQuery({ queryKey: ["me", "access"], queryFn: () => buscarAcesso() });
  const isAdmin = acesso?.isAdmin ?? false;
  const { data: cliente } = useQuery({
    queryKey: ["equipment-cliente", alvo],
    queryFn: () => buscarCliente({ data: { equipmentId: alvo as string } }),
    enabled: !!alvo,
  });

  return (
    <div className="min-w-0">
      <div className="flex items-start gap-2">
        <h1 className="min-w-0 flex-1 text-2xl font-semibold text-graphite">
          {id ? "Editar anúncio publicado" : "Editor de anúncio"}
        </h1>
        {isAdmin && alvo && (
          <BotaoApagar
            rotulo="Apagar anúncio"
            pergunta="Tem certeza que deseja apagar este anúncio?"
            detalhe="Ele será removido do site e do painel. Não dá para desfazer."
            onApagar={async () => {
              try {
                await fnApagar({ data: { id: alvo } });
                toast.success("Anúncio apagado.");
                if (voltarVisao) voltarVisao();
                else void navigate({ to: "/admin" });
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          />
        )}
      </div>
      <p className="mt-1 text-sm text-metal">
        {id
          ? "Ajuste as informações e salve — as alterações vão direto para o site."
          : "Uma página só, com salvamento automático — o rascunho abre igual no celular e no computador."}
      </p>
      {visao ? (
        <Link
          to="/admin/clientes/$id/visao"
          params={{ id: visao }}
          className="mt-2 inline-block text-sm text-primary hover:underline"
        >
          ← Voltar à visão do projeto
        </Link>
      ) : voltarProjeto ? (
        <Link
          to="/admin/colecoes"
          search={{ abrir: voltarProjeto }}
          className="mt-2 inline-block text-sm text-primary hover:underline"
        >
          ← Voltar ao projeto
        </Link>
      ) : null}
      {cliente ? <ClienteVinculado cliente={cliente} /> : null}
      <div className="mt-6">
        <EquipmentWizard
          {...(draft ? { draftId: draft } : {})}
          {...(id ? { equipmentId: id } : {})}
          {...(rascunho ? { rascunhoId: rascunho } : {})}
          {...(projeto ? { projetoId: projeto, estadoInicial: estado ?? "" } : {})}
          clienteVinculado={!!cliente}
          {...(voltarVisao ? { aoConcluir: voltarVisao } : {})}
        />
      </div>
      {id ? <InternalNotes equipmentId={id} /> : null}
      {alvo && isAdmin ? <ReferenciasPreco equipmentId={alvo} /> : null}
    </div>
  );
}

/** Só admin: mostra o cliente dono do anúncio, com link para a página dele. */
function ClienteVinculado({ cliente }: { cliente: { id: string; nome: string } }) {
  return (
    <p className="mt-2 text-xs text-metal">
      Cliente:{" "}
      <Link
        to="/admin/clientes/$id"
        params={{ id: cliente.id }}
        className="font-medium text-primary hover:underline"
      >
        {cliente.nome}
      </Link>
    </p>
  );
}
