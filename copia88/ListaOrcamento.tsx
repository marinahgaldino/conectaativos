import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { FileText, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { colarLista, listasDoContato, marcarOrcamento, type Candidato, type ProcuraLista } from "@/lib/orcamento.functions";
import { cn } from "@/lib/utils";

const brl = (v: number | null) => (v == null ? "a definir" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }));

/**
 * Listas do comprador na ficha (só a administradora): cola a lista, vê o que serve de cada item
 * (anúncios do site e itens de inventário), marca o que entra no orçamento e gera o PDF.
 */
export function ListaOrcamento({ contatoId, aoMudar, cancelar }: { contatoId: string; aoMudar: () => void; cancelar: (procuraId: string) => Promise<unknown> }) {
  const qc = useQueryClient();
  const fnListas = useServerFn(listasDoContato);
  const fnColar = useServerFn(colarLista);
  const fnMarcar = useServerFn(marcarOrcamento);
  const chave = ["orcamento-listas", contatoId];
  const { data, isLoading } = useQuery({ queryKey: chave, queryFn: () => fnListas({ data: { id: contatoId } }) });
  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: chave });
    aoMudar();
  };

  const [colando, setColando] = useState(false);
  const [nome, setNome] = useState("");
  const [texto, setTexto] = useState("");
  const colar = useMutation({
    mutationFn: () => fnColar({ data: { id: contatoId, nome, texto } }),
    onSuccess: (r) => {
      toast.success(`${r.itens} itens adicionados.`);
      setColando(false);
      setNome("");
      setTexto("");
      recarregar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível adicionar."),
  });
  const marcar = useMutation({
    mutationFn: (x: { procuraId: string; c: Candidato; marcado: boolean; preco: number | null }) =>
      fnMarcar({ data: { procuraId: x.procuraId, tipo: x.c.tipo, itemId: x.c.id, marcado: x.marcado, preco: x.preco } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: chave }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });
  const remover = useMutation({ mutationFn: (id: string) => cancelar(id), onSuccess: recarregar });

  const grupos = useMemo(() => {
    const m = new Map<string, ProcuraLista[]>();
    for (const p of (data ?? []).filter((x) => x.status !== "cancelada")) m.set(p.lista, [...(m.get(p.lista) ?? []), p]);
    return [...m.entries()];
  }, [data]);
  const noOrcamento = (data ?? []).reduce((n, p) => n + p.candidatos.filter((c) => c.marcado).length, 0);

  return (
    <div className="mb-3 space-y-3">
      <div className="flex flex-wrap justify-end gap-2" data-acao>
        <Button type="button" size="sm" variant="outline" className="rounded-2xl" onClick={() => setColando((v) => !v)}>
          Colar lista
        </Button>
        <Button type="button" size="sm" className="rounded-2xl" disabled={!noOrcamento} asChild={noOrcamento > 0}>
          {noOrcamento > 0 ? (
            <a href={`/orcamento/${contatoId}`} target="_blank" rel="noreferrer">
              <FileText /> Gerar orçamento (PDF)
            </a>
          ) : (
            <span>
              <FileText /> Gerar orçamento (PDF)
            </span>
          )}
        </Button>
      </div>

      {colando && (
        <div className="space-y-2 rounded-2xl border border-border p-3" data-acao>
          <Input className="rounded-2xl" placeholder="Nome da lista (ex.: empresa do comprador)" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Textarea
            className="min-h-40 rounded-2xl"
            placeholder={"Cole a lista: um equipamento por linha, com a quantidade no fim.\nEx.: Tanque pulmão inox de 3.000 litros 2 unidades"}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" className="rounded-2xl" onClick={() => setColando(false)}>
              Cancelar
            </Button>
            <Button type="button" size="sm" className="rounded-2xl" disabled={!nome.trim() || !texto.trim() || colar.isPending} onClick={() => colar.mutate()}>
              {colar.isPending && <Loader2 className="animate-spin" />} Adicionar itens
            </Button>
          </div>
        </div>
      )}

      {isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin text-metal" />}

      {grupos.map(([lista, itens]) => (
        <div key={lista} className="space-y-2">
          <p className="rounded-xl bg-[#E7F0FD] px-3 py-1.5 text-sm font-semibold text-[#1675E8]">
            Lista: {lista} · {itens.length} itens · {itens.reduce((n, p) => n + p.candidatos.filter((c) => c.marcado).length, 0)} no orçamento
          </p>
          {itens.map((p) => (
            <div key={p.id} className="rounded-2xl border border-border p-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-graphite">{p.descricao}</p>
                <span className="shrink-0 text-xs text-metal">
                  {p.quantidade} {p.quantidade === 1 ? "unidade" : "unidades"}
                </span>
              </div>
              {p.candidatos.length === 0 ? (
                <p className="mt-1 text-xs text-metal">Nada compatível no site nem nos inventários.</p>
              ) : (
                <div className="mt-2 space-y-1.5" data-acao>
                  {p.candidatos.map((c) => (
                    <LinhaCandidato key={`${c.tipo}:${c.id}`} c={c} aoMarcar={(marcado, preco) => marcar.mutate({ procuraId: p.id, c, marcado, preco })} />
                  ))}
                </div>
              )}
              <button type="button" className="mt-2 text-xs text-metal underline" data-acao onClick={() => remover.mutate(p.id)}>
                Tirar da lista
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function LinhaCandidato({ c, aoMarcar }: { c: Candidato; aoMarcar: (marcado: boolean, preco: number | null) => void }) {
  const [valor, setValor] = useState(c.precoEnvio != null ? String(c.precoEnvio) : "");
  useEffect(() => setValor(c.precoEnvio != null ? String(c.precoEnvio) : ""), [c.precoEnvio]);
  const lerValor = () => {
    const n = Number(valor.replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, ""));
    return valor.trim() && Number.isFinite(n) ? n : null;
  };
  const href = c.tipo === "anuncio" ? `/equipamento/${c.id}` : `/admin/inventarios/item/${c.id}`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={c.marcado} onChange={(e) => aoMarcar(e.target.checked, lerValor())} aria-label={`Incluir ${c.titulo} no orçamento`} />
      <span
        className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", c.tipo === "anuncio" ? "bg-[#EAF8EF] text-[#0B6B3A]" : "bg-[#FFF4E0] text-[#B26A00]")}
      >
        {c.tipo === "anuncio" ? "Site" : "Inventário"}
      </span>
      <a href={href} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-graphite hover:underline">
        {c.titulo}
        {c.detalhe && <span className="text-metal"> · {c.detalhe}</span>}
      </a>
      <span className="shrink-0 text-xs text-metal">{brl(c.preco)}</span>
      {c.marcado && (
        <Input
          className="h-8 w-32 rounded-xl text-xs"
          inputMode="numeric"
          placeholder="Valor p/ envio"
          title="Valor só para este orçamento (não muda o anúncio nem o inventário)"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onBlur={() => {
            const n = lerValor();
            if (n !== c.precoEnvio) aoMarcar(true, n);
          }}
        />
      )}
    </div>
  );
}
