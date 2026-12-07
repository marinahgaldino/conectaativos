import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock } from "lucide-react";

import { EstudioEditor } from "@/components/admin/estudio/EstudioEditor";
import { EstudioNovo } from "@/components/admin/estudio/EstudioNovo";
import { getMyAccess } from "@/lib/equipments.functions";

export const Route = createFileRoute("/_authenticated/admin/estudio")({
  head: () => ({
    meta: [
      { title: "Estúdio de Posts — Conecta Ativos" },
      { name: "description", content: "Monte posts de Instagram dos equipamentos do Conecta Ativos e baixe em PNG." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Estúdio de Posts — Conecta Ativos" },
      { property: "og:description", content: "Monte posts de Instagram dos equipamentos do Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  component: EstudioPage,
});

function EstudioPage() {
  const buscarAcesso = useServerFn(getMyAccess);
  const { data: acesso, isLoading } = useQuery({ queryKey: ["me", "access"], queryFn: () => buscarAcesso() });

  if (isLoading) {
    return <div className="py-16 text-center text-sm text-muted-foreground">Carregando…</div>;
  }

  if (!acesso?.isAdmin) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <Lock className="h-8 w-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">O Estúdio de Posts é restrito à administradora.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Estúdio de Posts</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Monte a arte do post do Instagram e baixe em PNG, pronta para publicar.
        </p>
      </div>
      {/* Estúdio novo é o padrão; o antigo fica em /admin/estudio?antigo=1 por segurança. */}
      {typeof window !== "undefined" && new URLSearchParams(window.location.search).has("antigo") ? <EstudioEditor /> : <EstudioNovo />}
    </div>
  );
}
