import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, CheckCircle2, Loader2, MessageCircle } from "lucide-react";

import { abrirConfirmacao, responderConfirmacao } from "@/lib/disponibilidade.functions";
import { CONTATO } from "@/data/equipment";

/** Página do dono (sem login): marca só os vendidos; o resto fica confirmado como disponível. */
export const Route = createFileRoute("/confirmar/$token")({
  loader: ({ params }) => abrirConfirmacao({ data: { token: params.token } }),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({
    meta: [{ title: "Seus equipamentos | Conecta Ativos" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: ConfirmarPage,
  errorComponent: () => (
    <Casca titulo="Seus equipamentos">
      <p className="p-5 text-sm text-[#4B5563]">Não foi possível abrir agora. Atualize a página.</p>
    </Casca>
  ),
});

function Casca({ titulo, sub, children }: { titulo: string; sub?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh justify-center bg-[#DDE1E7]">
      <div className="flex min-h-dvh w-full max-w-md flex-col bg-[#F3F5F8] text-[#1F2937]">
        <header className="flex items-center gap-3 bg-[#1E2533] px-4 py-4 text-white">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-[#2F5BEA] text-sm font-extrabold">CA</div>
          <div>
            <p className="text-base font-bold leading-tight">{titulo}</p>
            <p className="text-xs opacity-75">{sub ?? "Conecta Ativos · confirmação"}</p>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

const dataBR = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

function ConfirmarPage() {
  const dados = Route.useLoaderData();
  const { token } = Route.useParams();
  const responder = useServerFn(responderConfirmacao);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [perguntar, setPerguntar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState<{ vendidos: number; disponiveis: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (dados.estado !== "ok") {
    return (
      <Casca titulo="Seus equipamentos">
        <div className="p-6 text-sm leading-6 text-[#4B5563]">
          {dados.estado === "vencido" ? "Este link venceu." : "Link inválido ou já substituído."} Fale com a Conecta Ativos
          pelo WhatsApp para receber um novo.
          <a href={CONTATO.whatsappUrl} className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-4 py-3 font-bold text-white">
            <MessageCircle className="h-4 w-4" /> Falar no WhatsApp
          </a>
        </div>
      </Casca>
    );
  }

  const itens = dados.itens;
  const vendidos = itens.filter((i) => marcados.has(i.id));
  const alternar = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function enviar() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await responder({ data: { token, vendidos: [...marcados] } });
      setFeito(r);
      setPerguntar(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível enviar. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  if (feito) {
    return (
      <Casca titulo="Obrigado!">
        <div className="flex flex-1 flex-col items-center px-6 pt-14 text-center">
          <CheckCircle2 className="h-14 w-14 text-[#16A34A]" />
          <p className="mt-4 text-lg font-bold">Confirmação recebida</p>
          <p className="mt-2 text-sm leading-6 text-[#4B5563]">
            {feito.disponiveis > 0 && <>{feito.disponiveis} {feito.disponiveis === 1 ? "equipamento continua" : "equipamentos continuam"} no site.<br /></>}
            {feito.vendidos > 0 && <>{feito.vendidos} {feito.vendidos === 1 ? "saiu" : "saíram"} do site como vendido{feito.vendidos === 1 ? "" : "s"}.</>}
          </p>
          <p className="mt-6 text-xs text-[#6B7280]">Marcou algo errado? Fale com a gente no WhatsApp.</p>
          <a href={CONTATO.whatsappUrl} className="mt-3 flex items-center gap-2 rounded-xl border border-[#D9DEE6] bg-white px-4 py-2.5 text-sm font-bold">
            <MessageCircle className="h-4 w-4" /> WhatsApp da Conecta Ativos
          </a>
        </div>
      </Casca>
    );
  }

  return (
    <Casca titulo="Seus equipamentos" sub={`Conecta Ativos · ${itens.length} no site`}>
      <main className="flex-1 px-4 pb-40 pt-4">
        <p className="mb-3 text-sm leading-5 text-[#4B5563]">
          {dados.nome ? `Olá, ${dados.nome}! ` : ""}Marque <b>só os que já foram vendidos</b>. Os demais ficam confirmados como disponíveis.
        </p>
        {dados.respondidoEm && (
          <p className="mb-3 rounded-xl bg-[#E0E8FF] px-3 py-2 text-xs text-[#1E3A8A]">Você já respondeu este pedido em {dataBR(dados.respondidoEm)}. Pode enviar de novo se algo mudou.</p>
        )}
        {!itens.length && <p className="rounded-2xl bg-white p-4 text-sm text-[#4B5563]">Nenhum equipamento seu está no site agora.</p>}
        <ul className="space-y-2.5">
          {itens.map((i) => {
            const on = marcados.has(i.id);
            return (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => alternar(i.id)}
                  aria-pressed={on}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${on ? "border-[#FCA5A5] bg-[#FFF7F7]" : "border-[#E3E7ED] bg-white"}`}
                >
                  <span className={`grid h-6 w-6 flex-none place-items-center rounded-md border-2 ${on ? "border-[#B91C1C] bg-[#B91C1C] text-white" : "border-[#C5CCD6] bg-white"}`}>
                    {on && <Check className="h-4 w-4" strokeWidth={3} />}
                  </span>
                  {i.capa ? (
                    <img src={i.capa} alt="" loading="lazy" className="h-14 w-[72px] flex-none rounded-lg object-cover" />
                  ) : (
                    <span className="h-14 w-[72px] flex-none rounded-lg bg-[#E3E7ED]" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{i.titulo}</span>
                    <span className="block text-xs text-[#6B7280]">no site desde {dataBR(i.desde)}</span>
                    {on && <span className="block text-xs font-bold text-[#B91C1C]">marcado como vendido</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </main>

      {itens.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 flex justify-center">
          <div className="w-full max-w-md border-t border-[#E3E7ED] bg-white px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3">
            <div className="mb-2 flex justify-between text-xs text-[#4B5563]">
              <span>{vendidos.length} vendido{vendidos.length === 1 ? "" : "s"}</span>
              <span>
                {itens.length - vendidos.length} {itens.length - vendidos.length === 1 ? "continua disponível" : "continuam disponíveis"}
              </span>
            </div>
            {erro && <p className="mb-2 text-xs font-semibold text-[#B91C1C]">{erro}</p>}
            <button
              type="button"
              disabled={enviando}
              onClick={() => (vendidos.length ? setPerguntar(true) : enviar())}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2F5BEA] py-3 text-sm font-bold text-white disabled:opacity-60"
            >
              {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Enviar confirmação
            </button>
          </div>
        </div>
      )}

      {perguntar && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,.55)]" onClick={() => !enviando && setPerguntar(false)}>
          <div className="w-full max-w-md rounded-t-3xl bg-white px-4 pb-[calc(22px+env(safe-area-inset-bottom))] pt-5" onClick={(e) => e.stopPropagation()}>
            <p className="text-lg font-bold">Tem certeza que vendeu?</p>
            <p className="mt-1 text-sm text-[#4B5563]">{vendidos.length === 1 ? "Este anúncio vai sair do site agora:" : "Estes anúncios vão sair do site agora:"}</p>
            <ul className="my-3 ml-5 list-disc text-sm font-semibold">
              {vendidos.map((v) => (
                <li key={v.id}>{v.titulo}</li>
              ))}
            </ul>
            {erro && <p className="mb-2 text-xs font-semibold text-[#B91C1C]">{erro}</p>}
            <button type="button" disabled={enviando} onClick={enviar} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#B91C1C] py-3 text-sm font-bold text-white disabled:opacity-60">
              {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Sim, vendi. Pode remover
            </button>
            <button type="button" disabled={enviando} onClick={() => setPerguntar(false)} className="mt-2 w-full rounded-xl border border-[#D9DEE6] py-3 text-sm font-bold">
              Voltar e revisar
            </button>
          </div>
        </div>
      )}
    </Casca>
  );
}
