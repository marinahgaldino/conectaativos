import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Mail } from "lucide-react";

import { BotaoRecolher, useRecolhido } from "@/components/admin/Recolher";
import { statusEmail } from "@/lib/email.functions";

/**
 * Quadro "Meu Gmail": mostra se o Gmail da pessoa está ligado ao painel e leva para a página
 * de conexão. Aparece só para a dona (no painel da vendedora, só ela vê o dela).
 * Com `todas`, a administradora vê também a situação de cada vendedora.
 */
export function CartaoGmail({ dono, todas = false, recolher }: { dono: string; todas?: boolean; recolher?: string | undefined }) {
  const [recolhido, alternarRecolhido] = useRecolhido(recolher);
  const fn = useServerFn(statusEmail);
  const q = useQuery({ queryKey: ["email-status"], queryFn: () => fn(), retry: 0 });
  if (!q.data || q.data.eu.dono !== dono) return null;
  const linhas = todas && q.data.todas.length ? q.data.todas : [q.data.eu];
  const quando = (t: string | null) =>
    t ? new Date(t).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <section className="rounded-3xl border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-graphite">
          <Mail className="h-5 w-5 text-primary" /> {todas ? "Gmail da equipe" : "Meu Gmail"}
        </h2>
        {recolher && <BotaoRecolher recolhido={recolhido} onClick={alternarRecolhido} nome="Gmail" />}
      </div>
      {!recolhido && (<>
      <p className="mt-1 text-sm text-metal">
        Liga o Gmail ao painel: os e-mails saem com a assinatura e o histórico aparece na ficha de cada contato.
      </p>
      <ul className="mt-3 divide-y divide-border">
        {linhas.map((l) => (
          <li key={l.dono} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <b className="text-graphite">{l.nome}</b>
              {l.email && <span className="block truncate text-xs text-metal">{l.email}</span>}
            </span>
            {l.ligado ? (
              <span className="flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                <CheckCircle2 className="h-4 w-4" /> Conectado{quando(l.ultimaSync) ? ` · sincronizou ${quando(l.ultimaSync)}` : ""}
              </span>
            ) : (
              <span className="text-xs font-semibold text-[#8A5300]">Não conectado</span>
            )}
          </li>
        ))}
      </ul>
      <Link to="/admin/email" className="mt-3 inline-block text-sm font-semibold text-primary">
        {q.data.eu.ligado ? "Ver conexão do meu Gmail →" : "Conectar meu Gmail →"}
      </Link>
      </>)}
    </section>
  );
}
