import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Loader2, Send, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  desfazerVendidoDono,
  setLembreteDisponibilidade,
  statusDisponibilidade,
} from "@/lib/disponibilidade.functions";

interface Equip {
  id: string;
  titulo: string | null;
  publicado: boolean | null;
  rascunho?: boolean | null;
  capaUrl: string | null;
}

const fmt = (iso: string, hora = true) => {
  const d = new Date(iso);
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  const h = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  if (mesmoDia && hora) return `hoje, ${h}`;
  const dia = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
  return hora ? `${dia}, ${h}` : dia;
};

const MODELO_TXT: Record<string, string> = {
  APPROVED: "aprovado pela Meta",
  PENDING: "em análise pela Meta",
  IN_APPEAL: "em análise pela Meta",
  REJECTED: "recusado pela Meta",
  PAUSED: "pausado pela Meta",
  DISABLED: "desativado pela Meta",
};

/** Ficha do cliente: confirmação de disponibilidade pelo dono (WhatsApp a cada 15 dias). */
export function DisponibilidadeCard({ clienteId, equipamentos }: { clienteId: string; equipamentos: Equip[] }) {
  const qc = useQueryClient();
  const statusFn = useServerFn(statusDisponibilidade);
  const lembreteFn = useServerFn(setLembreteDisponibilidade);
  const desfazerFn = useServerFn(desfazerVendidoDono);
  const chave = ["disponibilidade", clienteId];
  const st = useQuery({ queryKey: chave, queryFn: () => statusFn({ data: { clienteId } }) });
  const modelo = useQuery({
    queryKey: ["disponibilidade-modelo"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("disponibilidade-lembrete", { body: { acao: "ver_modelo" } });
      if (error) return { status: "NAO_CADASTRADO" as string };
      return { status: String((data as { status?: string })?.status ?? "NAO_CADASTRADO"), motivo: (data as { reason?: string })?.reason };
    },
  });
  const [ocupado, setOcupado] = useState<string | null>(null);

  const noSite = equipamentos.filter((e) => e.publicado && !e.rascunho);
  const atualizar = () => {
    void qc.invalidateQueries({ queryKey: chave });
    void qc.invalidateQueries({ queryKey: ["admin-cliente", clienteId] });
    void qc.invalidateQueries({ queryKey: ["admin-anuncios"] });
  };

  async function pedirAgora() {
    setOcupado("enviar");
    try {
      const { data, error } = await supabase.functions.invoke("disponibilidade-lembrete", {
        body: { acao: "enviar", cliente_id: clienteId },
      });
      const r = data as { ok?: boolean; erro?: string } | null;
      if (error || !r?.ok) {
        let msg = r?.erro;
        if (!msg && error && "context" in error) {
          const corpo = await (error as { context: Response }).context.json().catch(() => null);
          msg = corpo?.erro;
        }
        throw new Error(msg || "Não foi possível enviar.");
      }
      toast.success("Pedido de confirmação enviado no WhatsApp.");
      atualizar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  async function cadastrarModelo() {
    setOcupado("modelo");
    try {
      const { data, error } = await supabase.functions.invoke("disponibilidade-lembrete", { body: { acao: "criar_modelo" } });
      if (error) throw new Error("Não foi possível cadastrar o modelo.");
      toast.success(`Modelo enviado para a Meta (${String((data as { status?: string })?.status ?? "em análise").toLowerCase()}).`);
      void qc.invalidateQueries({ queryKey: ["disponibilidade-modelo"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  async function alternarLembrete(ativo: boolean) {
    setOcupado("lembrete");
    try {
      await lembreteFn({ data: { clienteId, ativo } });
      atualizar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  async function desfazer(respostaId: string) {
    setOcupado(respostaId);
    try {
      await desfazerFn({ data: { respostaId } });
      toast.success("Desfeito: o anúncio voltou para o site.");
      atualizar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  const d = st.data;
  const modeloStatus = modelo.data?.status;
  const aprovado = modeloStatus === "APPROVED";

  return (
    <section className="rounded-3xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-graphite">Confirmação de disponibilidade</h2>
        <Button className="rounded-2xl" disabled={!!ocupado || !aprovado || !noSite.length || !d?.temTelefone} onClick={() => void pedirAgora()}>
          {ocupado === "enviar" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Pedir confirmação agora
        </Button>
      </div>

      {st.isLoading ? (
        <Loader2 className="mt-4 h-5 w-5 animate-spin text-metal" />
      ) : !d ? (
        <p className="mt-3 text-sm text-destructive">Não foi possível carregar.</p>
      ) : (
        <>
          {d.vendidosRecentes.map((v) => (
            <div key={v.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm">
              <p className="min-w-0 flex-1 text-graphite">
                <b>{v.titulo}</b> foi marcado como <b>vendido</b> pelo dono {fmt(v.em)}. Já saiu do site.
              </p>
              <Button variant="outline" size="sm" className="rounded-xl" disabled={!!ocupado} onClick={() => void desfazer(v.id)}>
                {ocupado === v.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Desfazer
              </Button>
            </div>
          ))}

          <dl className="mt-3 grid gap-1.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-metal">Último pedido</dt>
              <dd className="font-medium text-graphite">
                {d.ultimo ? `${fmt(d.ultimo.enviado_em)}${d.ultimo.envio_status === "falhou" ? " · não entregue" : ""}` : "nenhum ainda"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-metal">Respondeu</dt>
              <dd className="font-medium text-graphite">{d.ultimo?.respondido_em ? fmt(d.ultimo.respondido_em) : "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-metal">Próximo automático</dt>
              <dd className="font-medium text-graphite">{d.proximo ? fmt(d.proximo, false) : "desligado"}</dd>
            </div>
          </dl>
          {d.ultimo?.envio_status === "falhou" && d.ultimo.envio_erro && (
            <p className="mt-1 text-xs text-destructive">Erro do WhatsApp: {d.ultimo.envio_erro}</p>
          )}

          <button
            type="button"
            disabled={ocupado === "lembrete"}
            onClick={() => void alternarLembrete(!d.lembrete)}
            className="mt-3 flex w-full items-center justify-between gap-3 text-sm"
            aria-pressed={d.lembrete}
          >
            <span className="flex items-center gap-2 text-graphite">
              <CalendarClock className="h-4 w-4 text-metal" /> Lembrete automático a cada 15 dias
            </span>
            <span className={`relative h-6 w-11 rounded-full transition ${d.lembrete ? "bg-green-600" : "bg-slate-300"}`}>
              <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${d.lembrete ? "right-1" : "left-1"}`} />
            </span>
          </button>

          <p className="mt-2 text-xs text-metal">
            {!d.temTelefone
              ? "Cadastre o telefone do cliente para enviar."
              : !noSite.length
                ? "Nenhum equipamento deste cliente está no site agora."
                : modelo.isLoading
                  ? "Verificando o modelo de mensagem…"
                  : aprovado
                    ? "Mensagem do WhatsApp aprovada pela Meta. Cada envio é cobrado pela Meta (centavos)."
                    : `Mensagem do WhatsApp: ${MODELO_TXT[modeloStatus ?? ""] ?? "ainda não cadastrada"}.${modelo.data && "motivo" in modelo.data && modelo.data.motivo ? ` Motivo: ${modelo.data.motivo}` : ""}`}
            {!aprovado && !modelo.isLoading && (!modeloStatus || modeloStatus === "NAO_CADASTRADO") && (
              <button type="button" className="ml-1 font-semibold text-primary hover:underline" disabled={!!ocupado} onClick={() => void cadastrarModelo()}>
                {ocupado === "modelo" ? "Enviando…" : "Cadastrar na Meta"}
              </button>
            )}
          </p>

          {noSite.length > 0 && (
            <ul className="mt-4 divide-y divide-border rounded-2xl border border-border">
              {noSite.map((e) => {
                const r = d.porEquip[e.id];
                const tag = !r
                  ? { t: "aguardando", c: "bg-amber-100 text-amber-800" }
                  : r.resposta === "vendido"
                    ? { t: "vendido", c: "bg-red-100 text-red-800" }
                    : d.ultimo && new Date(r.em) < new Date(d.ultimo.enviado_em)
                      ? { t: `aguardando · últ. ${fmt(r.em, false)}`, c: "bg-amber-100 text-amber-800" }
                      : { t: `confirmado ${fmt(r.em, false)}`, c: "bg-green-100 text-green-800" };
                return (
                  <li key={e.id} className="flex items-center gap-3 p-2.5">
                    {e.capaUrl ? (
                      <img src={e.capaUrl} alt="" className="h-9 w-12 flex-none rounded-lg object-cover" />
                    ) : (
                      <span className="h-9 w-12 flex-none rounded-lg bg-muted" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm text-graphite">{e.titulo || "Equipamento"}</span>
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${tag.c}`}>{tag.t}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
