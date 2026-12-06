import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Users } from "lucide-react";

import { BotaoRecolher, useRecolhido } from "@/components/admin/Recolher";
import { PCT_TROUXE_E_VENDEU } from "@/lib/comissao-regra";
import { getInicioVendedora } from "@/lib/vendedoras.functions";

/** Início da vendedora: clientes que ela trouxe para a Conecta. */
export function MeusClientesCard({ slug, admin = false, recolher }: { slug: "fabia" | "gabi"; admin?: boolean; recolher?: string | undefined }) {
  const [recolhido, alternarRecolhido] = useRecolhido(recolher);
  const fn = useServerFn(getInicioVendedora);
  const { data, isLoading } = useQuery({ queryKey: ["inicio-vendedora", slug], queryFn: () => fn({ data: { slug } }) });
  const trazidos = data?.trazidos ?? [];
  return (
    <section className="rounded-3xl border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-graphite">
          <Users className="h-5 w-5 text-metal" /> {admin ? "Clientes que ela trouxe" : "Clientes que você trouxe"}
        </h2>
        {recolher && <BotaoRecolher recolhido={recolhido} onClick={alternarRecolhido} nome="clientes" />}
      </div>
      {!recolhido && (<>
      {isLoading ? (
        <Loader2 className="mt-4 h-5 w-5 animate-spin text-metal" />
      ) : trazidos.length === 0 ? (
        <p className="mt-3 text-sm text-metal">
          Nenhum ainda. Cliente que {admin ? "ela trouxer" : "você trouxer"} e vender: {PCT_TROUXE_E_VENDEU}% de comissão.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {trazidos.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-graphite">{c.nome}</p>
                <p className="truncate text-xs text-metal">
                  {[c.contato, `${c.anuncios} ${c.anuncios === 1 ? "anúncio" : "anúncios"}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-deep">
                trouxe · {PCT_TROUXE_E_VENDEU}%
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link
        to="/admin/base"
        search={{ carteira: slug } as never}
        className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
      >
        {admin ? "Ver a carteira dela →" : "Ver minha carteira →"}
      </Link>
      </>)}
    </section>
  );
}
