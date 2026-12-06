import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { listAdminAnuncios, markEquipmentSold } from "@/lib/equipments.functions";
import { deleteVenda, listVendas, saveVenda, trazidoPorAnuncio, type Venda } from "@/lib/vendas.functions";
import { partesVenda } from "@/lib/comissao-regra";
import { IMPOSTO_PCT } from "@/lib/prospeccao.functions";
import { listAnuncioVendedoras, listVendedoras } from "@/lib/vendedoras.functions";

export const Route = createFileRoute("/_authenticated/admin/vendas")({
  head: () => ({
    meta: [{ title: "Vendas — Conecta Ativos" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminVendas,
});

const CHAVE = ["admin-vendas"];

const brl = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

const hoje = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const dataBR = (s: string | null) => (s ? s.split("-").reverse().join("/") : "—");

/** "10.000,50" ou "10000.5" → 10000.5 */
function lerValor(t: string): number | null {
  const limpo = t.replace(/[^\d,.-]/g, "");
  if (!limpo) return null;
  const n = limpo.includes(",") ? Number(limpo.replace(/\./g, "").replace(",", ".")) : Number(limpo);
  return Number.isFinite(n) ? n : null;
}

interface Form {
  equipment_id: string;
  equipamento: string;
  data_venda: string;
  valor: string;
  pct: string;
  ganho: string;
  recebido: boolean;
  marcarVendido: boolean;
  observacoes: string;
  vendedora: string;
  comissaoVendedora: string;
  trazido: string;
}

const novoForm = (): Form => ({
  equipment_id: "",
  equipamento: "",
  data_venda: hoje(),
  valor: "",
  pct: "",
  ganho: "",
  recebido: true,
  marcarVendido: true,
  observacoes: "",
  vendedora: "",
  comissaoVendedora: "",
  trazido: "",
});

function AdminVendas() {
  const [pin, setPin] = useState<string | null>(null);
  return pin ? <Vendas pin={pin} /> : <Trava onOk={setPin} />;
}

/** Tela de senha da aba Vendas (a senha é conferida no servidor). */
function Trava({ onOk }: { onOk: (pin: string) => void }) {
  const fnList = useServerFn(listVendas);
  const qc = useQueryClient();
  const [texto, setTexto] = useState("");
  const [entrando, setEntrando] = useState(false);
  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setEntrando(true);
    try {
      const vendas = await fnList({ data: { pin: texto } });
      qc.setQueryData(CHAVE, vendas);
      onOk(texto);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível entrar.");
    } finally {
      setEntrando(false);
    }
  }
  return (
    <form onSubmit={entrar} className="mx-auto mt-16 max-w-xs space-y-3 rounded-2xl border border-border bg-surface p-6 text-center shadow-sm">
      <Lock className="mx-auto h-6 w-6 text-metal" />
      <h1 className="text-lg font-semibold text-graphite">Vendas</h1>
      <p className="text-sm text-metal">Digite a senha para ver.</p>
      <Input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        aria-label="Senha"
      />
      <Button type="submit" className="w-full" disabled={entrando || !texto.trim()}>
        {entrando ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Entrar
      </Button>
    </form>
  );
}

function Vendas({ pin }: { pin: string }) {
  const qc = useQueryClient();
  const fnList = useServerFn(listVendas);
  const fnSave = useServerFn(saveVenda);
  const fnDelete = useServerFn(deleteVenda);
  const fnAnuncios = useServerFn(listAdminAnuncios);
  const fnVendido = useServerFn(markEquipmentSold);
  const fnTrazido = useServerFn(trazidoPorAnuncio);

  const { data: vendas = [], isLoading } = useQuery({ queryKey: CHAVE, queryFn: () => fnList({ data: { pin } }) });
  const { data: anuncios = [] } = useQuery({ queryKey: ["admin-anuncios"], queryFn: () => fnAnuncios() });
  const fnVendedoras = useServerFn(listVendedoras);
  const fnAtrib = useServerFn(listAnuncioVendedoras);
  const { data: vendedoras = [] } = useQuery({ queryKey: ["vendedoras"], queryFn: () => fnVendedoras() });
  const { data: atrib = {} } = useQuery({ queryKey: ["anuncio-vendedoras"], queryFn: () => fnAtrib() });

  const [form, setForm] = useState<Form>(novoForm);
  const [salvando, setSalvando] = useState(false);

  const valorNum = lerValor(form.valor);
  const pctNum = lerValor(form.pct);
  const ganhoCalc = valorNum != null && pctNum != null ? Math.round(valorNum * pctNum) / 100 : null;
  const ganhoNum = form.ganho.trim() ? lerValor(form.ganho) : ganhoCalc;
  // Regra 38/45/7 calculada sozinha (dá para mudar a comissão da vendedora à mão).
  const partes = partesVenda(ganhoNum, form.vendedora || null, form.trazido || null, IMPOSTO_PCT);
  const nomeDe = (slug: string | null) => vendedoras.find((x) => x.slug === slug)?.nome ?? slug ?? "";
  const aConfirmar = vendas.filter((v) => v.status === "a_confirmar");
  const confirmadas = vendas.filter((v) => v.status !== "a_confirmar");

  const totais = useMemo(() => {
    const ok = vendas.filter((v) => v.status !== "a_confirmar");
    const total = ok.reduce((s, v) => s + v.valor_venda, 0);
    const ganho = ok.reduce((s, v) => s + (v.ganho ?? 0), 0);
    const aReceber = ok.filter((v) => !v.recebido).reduce((s, v) => s + (v.ganho ?? 0), 0);
    return { total, ganho, aReceber, n: ok.length };
  }, [vendas]);

  const atualizar = () => void qc.invalidateQueries({ queryKey: CHAVE });

  async function registrar() {
    if (!form.equipamento.trim()) {
      toast.error("Informe o equipamento.");
      return;
    }
    if (valorNum == null) {
      toast.error("Informe o valor da venda.");
      return;
    }
    setSalvando(true);
    try {
      await fnSave({
        data: {
          pin,
          values: {
            equipment_id: form.equipment_id || null,
            equipamento: form.equipamento,
            data_venda: form.data_venda,
            valor_venda: valorNum,
            comissao_pct: pctNum,
            ganho: ganhoNum,
            recebido: form.recebido,
            recebido_em: form.recebido ? form.data_venda : null,
            observacoes: form.observacoes,
            vendedora: form.vendedora || null,
            comissao_vendedora: form.vendedora
              ? form.comissaoVendedora.trim()
                ? lerValor(form.comissaoVendedora)
                : (partes?.vend ?? null)
              : null,
            trazido_por: form.trazido || null,
            comissao_captacao: partes && partes.capt > 0 ? partes.capt : null,
            status: "confirmada",
          },
        },
      });
      if (form.marcarVendido && form.equipment_id) {
        await fnVendido({ data: { id: form.equipment_id } });
        void qc.invalidateQueries({ queryKey: ["admin-anuncios"] });
      }
      toast.success("Venda registrada.");
      setForm(novoForm());
      atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível registrar.");
    } finally {
      setSalvando(false);
    }
  }

  async function alternarRecebido(v: Venda, recebido: boolean) {
    try {
      await fnSave({ data: { pin, id: v.id, values: { recebido, recebido_em: recebido ? hoje() : null } } });
      atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  async function excluir(v: Venda) {
    if (!window.confirm(`Excluir o registro da venda de ${v.equipamento}?`)) return;
    try {
      await fnDelete({ data: { pin, id: v.id } });
      atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir.");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-graphite">Vendas</h1>
        <p className="text-sm text-metal">Só você vê. Nada daqui aparece no site.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Resumo titulo="Total vendido" valor={brl(totais.total)} sub={`${totais.n} ${totais.n === 1 ? "venda" : "vendas"}`} />
        <Resumo titulo="Seu ganho" valor={brl(totais.ganho)} />
        <Resumo titulo="A receber" valor={brl(totais.aReceber)} />
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <h2 className="mb-3 font-semibold text-graphite">Registrar venda</h2>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-sm md:col-span-2 lg:col-span-3">
            <span className="text-metal">Anúncio (opcional)</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={form.equipment_id}
              onChange={(e) => {
                const a = anuncios.find((x) => x.id === e.target.value);
                const id = e.target.value;
                setForm((f) => ({
                  ...f,
                  equipment_id: id,
                  equipamento: a?.titulo ?? f.equipamento,
                  vendedora: atrib[id] ?? f.vendedora,
                }));
                if (id)
                  void fnTrazido({ data: { equipmentId: id } })
                    .then((r) => setForm((f) => (f.equipment_id === id ? { ...f, trazido: r.trazidoPor ?? "" } : f)))
                    .catch(() => undefined);
              }}
            >
              <option value="">Sem anúncio no site</option>
              {anuncios.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.titulo}
                </option>
              ))}
            </select>
          </label>
          <Campo rotulo="Equipamento" valor={form.equipamento} onChange={(v) => setForm((f) => ({ ...f, equipamento: v }))} />
          <label className="space-y-1 text-sm">
            <span className="text-metal">Data da venda</span>
            <Input type="date" value={form.data_venda} onChange={(e) => setForm((f) => ({ ...f, data_venda: e.target.value }))} />
          </label>
          <Campo rotulo="Valor da venda (R$)" valor={form.valor} placeholder="10.000" onChange={(v) => setForm((f) => ({ ...f, valor: v }))} />
          <Campo rotulo="Comissão (%)" valor={form.pct} placeholder="8" onChange={(v) => setForm((f) => ({ ...f, pct: v }))} />
          <Campo
            rotulo="Seu ganho (R$)"
            valor={form.ganho}
            placeholder={ganhoCalc != null ? ganhoCalc.toLocaleString("pt-BR") : "calculado pela comissão"}
            onChange={(v) => setForm((f) => ({ ...f, ganho: v }))}
          />
          <label className="space-y-1 text-sm">
            <span className="text-metal">Vendedora</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={form.vendedora}
              onChange={(e) => setForm((f) => ({ ...f, vendedora: e.target.value }))}
            >
              <option value="">Nenhuma (venda sua)</option>
              {vendedoras.map((v) => (
                <option key={v.slug} value={v.slug}>
                  {v.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-metal">Trazido por (cliente)</span>
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={form.trazido}
              onChange={(e) => setForm((f) => ({ ...f, trazido: e.target.value }))}
            >
              <option value="">Ninguém / Marina</option>
              {vendedoras.map((v) => (
                <option key={v.slug} value={v.slug}>
                  {v.nome}
                </option>
              ))}
            </select>
          </label>
          {form.vendedora && (
            <Campo
              rotulo={`Comissão da ${nomeDe(form.vendedora)} (R$)`}
              valor={form.comissaoVendedora}
              placeholder={partes ? `${partes.vend.toLocaleString("pt-BR")} · ${partes.pctVend}% (calculado)` : "aparece no painel dela"}
              onChange={(v) => setForm((f) => ({ ...f, comissaoVendedora: v }))}
            />
          )}
          {partes && (
            <p className="rounded-xl border border-dashed border-border bg-background p-3 text-xs leading-5 text-metal md:col-span-2 lg:col-span-3">
              Ganho líquido (menos {IMPOSTO_PCT}% de imposto): <b className="text-graphite">{brl(partes.liquido)}</b>
              {form.vendedora && (
                <>
                  {" "}· {nomeDe(form.vendedora)} vendeu: {partes.pctVend}% = <b className="text-graphite">{brl(partes.vend)}</b>
                </>
              )}
              {partes.capt > 0 && (
                <>
                  {" "}· {nomeDe(form.trazido)} trouxe o cliente: {partes.pctCapt}% = <b className="text-graphite">{brl(partes.capt)}</b>
                </>
              )}
              {" "}· Conecta: <b className="text-graphite">{brl(partes.conecta)}</b>
            </p>
          )}
          <Campo rotulo="Observações" valor={form.observacoes} onChange={(v) => setForm((f) => ({ ...f, observacoes: v }))} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <Checkbox checked={form.recebido} onCheckedChange={(c) => setForm((f) => ({ ...f, recebido: c === true }))} />
            Pagamento recebido
          </label>
          {form.equipment_id && (
            <label className="flex items-center gap-2">
              <Checkbox checked={form.marcarVendido} onCheckedChange={(c) => setForm((f) => ({ ...f, marcarVendido: c === true }))} />
              Marcar o anúncio como vendido
            </label>
          )}
          <Button className="ml-auto" onClick={registrar} disabled={salvando}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Registrar venda
          </Button>
        </div>
      </div>

      {aConfirmar.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-semibold text-graphite">
            A confirmar · {aConfirmar.length} {aConfirmar.length === 1 ? "venda criada" : "vendas criadas"} pela Negociação
          </h2>
          <p className="text-xs text-metal">Confira o valor real da venda e confirme. Só depois de confirmada entra nas comissões das vendedoras.</p>
          {aConfirmar.map((v) => (
            <ConfirmarVenda key={v.id} v={v} pin={pin} nomeDe={nomeDe} onFeito={atualizar} onExcluir={() => void excluir(v)} />
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
        {isLoading ? (
          <p className="p-6 text-sm text-metal">Carregando...</p>
        ) : !confirmadas.length ? (
          <p className="p-6 text-sm text-metal">Nenhuma venda registrada ainda.</p>
        ) : (
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs uppercase text-metal">
              <tr className="border-b border-border">
                <th className="p-3">Data</th>
                <th className="p-3">Equipamento</th>
                <th className="p-3 text-right">Valor</th>
                <th className="p-3 text-right">Comissão</th>
                <th className="p-3 text-right">Seu ganho</th>
                <th className="p-3">Recebido</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {confirmadas.map((v) => (
                <tr key={v.id} className="border-b border-border last:border-0">
                  <td className="p-3 whitespace-nowrap">{dataBR(v.data_venda)}</td>
                  <td className="p-3">
                    <div className="font-medium text-graphite">{v.equipamento}</div>
                    {v.observacoes && <div className="text-xs text-metal">{v.observacoes}</div>}
                    {v.vendedora && (
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-metal">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ background: vendedoras.find((x) => x.slug === v.vendedora)?.cor }}
                        />
                        {vendedoras.find((x) => x.slug === v.vendedora)?.nome ?? v.vendedora}
                        {v.comissao_vendedora != null && ` · comissão ${brl(v.comissao_vendedora)}`}
                      </div>
                    )}
                    {v.trazido_por && v.comissao_captacao != null && (
                      <div className="text-xs text-metal">
                        Trouxe o cliente: {nomeDe(v.trazido_por)} · captação {brl(v.comissao_captacao)}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">{brl(v.valor_venda)}</td>
                  <td className="p-3 text-right whitespace-nowrap">{v.comissao_pct != null ? `${v.comissao_pct.toLocaleString("pt-BR")}%` : "—"}</td>
                  <td className="p-3 text-right font-medium whitespace-nowrap">{brl(v.ganho)}</td>
                  <td className="p-3">
                    <label className="flex items-center gap-2 whitespace-nowrap">
                      <Checkbox checked={v.recebido} onCheckedChange={(c) => void alternarRecebido(v, c === true)} />
                      {v.recebido ? dataBR(v.recebido_em) : "Pendente"}
                    </label>
                  </td>
                  <td className="p-3 text-right">
                    <button type="button" className="text-metal hover:text-destructive" aria-label="Excluir venda" onClick={() => void excluir(v)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Resumo({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <p className="text-xs text-metal">{titulo}</p>
      <p className="mt-1 text-xl font-semibold text-graphite">{valor}</p>
      {sub && <p className="text-xs text-metal">{sub}</p>}
    </div>
  );
}

function Campo({
  rotulo,
  valor,
  onChange,
  placeholder,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="text-metal">{rotulo}</span>
      <Input value={valor} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Venda criada sozinha pela Negociação: confere o valor e confirma (recalcula as comissões). */
function ConfirmarVenda({
  v,
  pin,
  nomeDe,
  onFeito,
  onExcluir,
}: {
  v: Venda;
  pin: string;
  nomeDe: (slug: string | null) => string;
  onFeito: () => void;
  onExcluir: () => void;
}) {
  const fnSave = useServerFn(saveVenda);
  const [valor, setValor] = useState(v.valor_venda ? v.valor_venda.toLocaleString("pt-BR") : "");
  const [pct, setPct] = useState(v.comissao_pct != null ? v.comissao_pct.toLocaleString("pt-BR") : "");
  const [salvando, setSalvando] = useState(false);
  const valorNum = lerValor(valor);
  const pctNum = lerValor(pct);
  const ganho = valorNum != null && pctNum != null ? Math.round(valorNum * pctNum) / 100 : null;
  const p = partesVenda(ganho, v.vendedora, v.trazido_por, IMPOSTO_PCT);
  async function confirmar() {
    if (valorNum == null || valorNum <= 0) {
      toast.error("Informe o valor da venda.");
      return;
    }
    setSalvando(true);
    try {
      await fnSave({
        data: {
          pin,
          id: v.id,
          values: {
            valor_venda: valorNum,
            comissao_pct: pctNum,
            ganho,
            comissao_vendedora: v.vendedora ? (p?.vend ?? null) : null,
            comissao_captacao: p && p.capt > 0 ? p.capt : null,
            status: "confirmada",
            observacoes: null,
          },
        },
      });
      toast.success("Venda confirmada.");
      onFeito();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível confirmar.");
    } finally {
      setSalvando(false);
    }
  }
  return (
    <div className="grid gap-3 rounded-xl border border-border bg-surface p-3 text-sm md:grid-cols-[minmax(0,1fr)_9rem_6rem_auto] md:items-end">
      <div className="min-w-0">
        <p className="font-semibold text-graphite">{v.equipamento}</p>
        <p className="text-xs text-metal">
          {dataBR(v.data_venda)} · {v.vendedora ? `vendeu: ${nomeDe(v.vendedora)}` : "venda sua"}
          {v.trazido_por ? ` · trouxe: ${nomeDe(v.trazido_por)}` : ""}
        </p>
        {p && (
          <p className="mt-1 text-xs text-metal">
            Líquido {brl(p.liquido)}
            {v.vendedora ? ` · ${nomeDe(v.vendedora)} ${p.pctVend}% = ${brl(p.vend)}` : ""}
            {p.capt > 0 ? ` · ${nomeDe(v.trazido_por)} ${p.pctCapt}% = ${brl(p.capt)}` : ""} · Conecta {brl(p.conecta)}
          </p>
        )}
      </div>
      <label className="space-y-1">
        <span className="text-xs text-metal">Valor real (R$)</span>
        <Input value={valor} onChange={(e) => setValor(e.target.value)} />
      </label>
      <label className="space-y-1">
        <span className="text-xs text-metal">Comissão (%)</span>
        <Input value={pct} onChange={(e) => setPct(e.target.value)} />
      </label>
      <div className="flex items-center gap-2">
        <Button onClick={() => void confirmar()} disabled={salvando}>
          {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Confirmar
        </Button>
        <button type="button" className="text-metal hover:text-destructive" aria-label="Descartar" onClick={onExcluir}>
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
