import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, ChevronLeft, ChevronRight, ImagePlus, Loader2, RefreshCw, Star, Youtube } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { BotaoApagar } from "@/components/admin/BotaoApagar";
import { FotoBorda } from "@/components/inventario/FotoBorda";
import { anexarFotos, apagarFoto, apagarItem, ativarVideo, definirCapa, getInventario, getItem, prepararFotosExtras, processarItem, salvarItem } from "@/lib/inventario.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/inventarios/item/$itemId")({
  head: () => ({ meta: [{ title: "Item do inventário — Painel Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: ItemPage,
});

const CAMPOS: [string, string][] = [
  ["titulo", "Nome do equipamento"],
  ["tipo", "Tipo"],
  ["fabricante", "Fabricante"],
  ["modelo", "Modelo"],
  ["numero_serie", "Nº de série"],
  ["ano", "Ano"],
  ["capacidade", "Capacidade"],
  ["potencia", "Potência"],
  ["tensao", "Tensão"],
  ["material", "Material"],
];

type Dados = Record<string, string>;

/** Reduz a foto (lado maior 1600 px) mantendo a imagem inteira, sem recorte. */
async function reduzir(arq: File): Promise<Blob> {
  const img = await createImageBitmap(arq).catch(() => null);
  if (!img) return arq;
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob((b) => r(b ?? arq), "image/jpeg", 0.82));
}

function ItemPage() {
  const { itemId } = Route.useParams();
  const qc = useQueryClient();
  const fnGet = useServerFn(getItem);
  const fnSalvar = useServerFn(salvarItem);
  const fnIA = useServerFn(processarItem);
  const fnAtivar = useServerFn(ativarVideo);
  const fnPrepFotos = useServerFn(prepararFotosExtras);
  const fnAnexar = useServerFn(anexarFotos);
  const fnCapa = useServerFn(definirCapa);
  const fnApagarFoto = useServerFn(apagarFoto);
  const inputFotos = useRef<HTMLInputElement>(null);
  const q = useQuery({
    queryKey: ["inventario-item", itemId],
    queryFn: () => fnGet({ data: { id: itemId } }),
    refetchInterval: (query) => (query.state.data?.item.status === "processando" ? 4000 : false),
  });
  const [d, setD] = useState<Dados>({});
  const [orig, setOrig] = useState<Dados>({});
  const [foto, setFoto] = useState(0);
  const navigate = useNavigate();
  const fnInv = useServerFn(getInventario);
  const fnApagar = useServerFn(apagarItem);
  const invId = (q.data?.item as { inventario_id?: string } | undefined)?.inventario_id;
  // Lista do inventário (a mesma da tela anterior) para as setas anterior/próximo.
  const lista = useQuery({
    queryKey: ["inventario", invId],
    queryFn: () => fnInv({ data: { id: invId! } }),
    enabled: Boolean(invId),
    staleTime: 60_000,
  });
  const ordem = [...(lista.data?.itens ?? [])].sort((x, y) => x.numero - y.numero);
  const pos = ordem.findIndex((x) => x.id === itemId);
  const anterior = pos > 0 ? ordem[pos - 1] : undefined;
  const proximo = pos >= 0 && pos < ordem.length - 1 ? ordem[pos + 1] : undefined;
  const irPara = (alvo?: { id: string }) => {
    if (!alvo) return;
    const mudou = Object.keys(d).some((k) => (d[k] ?? "") !== (orig[k] ?? ""));
    if (mudou && !window.confirm("Você alterou campos e não salvou. Trocar de item mesmo assim?")) return;
    void navigate({ to: "/admin/inventarios/item/$itemId", params: { itemId: alvo.id } });
  };
  const toque = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => setFoto(0), [itemId]);
  // Guarda o item aberto, para a lista voltar nele (e não no início).
  useEffect(() => {
    if (!invId) return;
    try {
      sessionStorage.setItem(`inv-ultimo:${invId}`, itemId);
    } catch {
      /* navegador sem sessionStorage */
    }
  }, [invId, itemId]);

  useEffect(() => {
    const it = q.data?.item as Record<string, unknown> | undefined;
    if (!it) return;
    const novo: Dados = {};
    for (const k of [...CAMPOS.map((c) => c[0]), "medidas", "estado", "condicao", "observacoes", "area_id", "fonte_preco"]) novo[k] = String(it[k] ?? "");
    novo.quantidade = String(it.quantidade ?? 1);
    novo.valor_compra = it.valor_compra == null ? "" : Number(it.valor_compra).toLocaleString("pt-BR");
    novo.valor_venda = it.valor_venda == null ? "" : Number(it.valor_venda).toLocaleString("pt-BR");
    setD(novo);
    setOrig(novo);
  }, [q.data]);

  const salvar = useMutation({
    mutationFn: (confirmar: boolean) => fnSalvar({ data: { id: itemId, campos: d, confirmar } }),
    onSuccess: (_r, confirmar) => {
      toast.success(confirmar ? "Item confirmado." : "Salvo.");
      void qc.invalidateQueries({ queryKey: ["inventario-item", itemId] });
      void qc.invalidateQueries({ queryKey: ["inventario"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const ia = useMutation({
    mutationFn: () => fnIA({ data: { id: itemId } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.erro ?? "A IA não conseguiu ler.");
      void qc.invalidateQueries({ queryKey: ["inventario-item", itemId] });
    },
  });

  const addFotos = useMutation({
    mutationFn: async (arquivos: File[]) => {
      const blobs = await Promise.all(arquivos.slice(0, 10).map(reduzir));
      const r = await fnPrepFotos({ data: { id: itemId, qtd: blobs.length } });
      const enviadas: string[] = [];
      for (const [i, u] of r.uploads.entries()) {
        const b = blobs[i]!;
        if (u.url) {
          const resp = await fetch(u.url, { method: "PUT", body: b, headers: { "Content-Type": "image/jpeg" } });
          if (!resp.ok) throw new Error("Falha ao enviar a foto (" + resp.status + ")");
        } else {
          const { error } = await supabase.storage.from("inventario").uploadToSignedUrl(u.path, u.token!, b);
          if (error) throw new Error(error.message);
        }
        enviadas.push(u.path);
      }
      return fnAnexar({ data: { id: itemId, fotos: enviadas } });
    },
    onSuccess: () => {
      toast.success("Fotos adicionadas.");
      void qc.invalidateQueries({ queryKey: ["inventario-item", itemId] });
      void qc.invalidateQueries({ queryKey: ["inventario"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const capa = useMutation({
    mutationFn: (indice: number) => fnCapa({ data: { id: itemId, indice } }),
    onSuccess: () => {
      toast.success("Capa atualizada.");
      setFoto(0);
      void qc.invalidateQueries({ queryKey: ["inventario-item", itemId] });
      void qc.invalidateQueries({ queryKey: ["inventario"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const visibilidade = useMutation({
    mutationFn: (publico: boolean) => fnAtivar({ data: { id: itemId, publico } }),
    onSuccess: (r) => {
      toast.success(r.publico ? "Vídeo ativado no YouTube." : "Vídeo voltou a ser privado.");
      void qc.invalidateQueries({ queryKey: ["inventario-item", itemId] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (q.isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (q.error || !q.data) return <p className="mt-6 text-sm text-destructive">{(q.error as Error)?.message}</p>;
  const it = q.data.item as Record<string, unknown> & { codigo: string; status: string; conferir: string[]; inventario_id: string; fala: string | null; ia_erro: string | null; criado_por: string | null; created_at: string };
  const duvida = new Set(it.conferir ?? []);
  const set = (k: string) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  const campo = (k: string, rotulo: string) => (
    <label key={k} className={cn("block rounded-xl text-xs text-metal", duvida.has(k) && "bg-[#FFF4E0] p-2")}>
      {rotulo}
      {duvida.has(k) && <b className="ml-1 text-[#8A5300]">· conferir</b>}
      <Input className="mt-1 rounded-xl" value={d[k] ?? ""} onChange={set(k)} />
    </label>
  );

  return (
    <div
      className="min-w-0 max-w-2xl pb-10"
      onTouchStart={(e) => {
        const alvo = e.target as HTMLElement;
        const t = e.touches[0];
        toque.current = t && !alvo.closest("input, textarea, select, [data-sem-deslizar]") ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const ini = toque.current;
        toque.current = null;
        const t = e.changedTouches[0];
        if (!ini || !t) return;
        const dx = t.clientX - ini.x;
        const dy = t.clientY - ini.y;
        if (Math.abs(dx) < 80 || Math.abs(dy) > 60) return;
        irPara(dx < 0 ? proximo : anterior);
      }}
    >
      <Link to="/admin/inventarios/$id" params={{ id: it.inventario_id }} className="inline-flex items-center gap-1 text-sm text-metal hover:text-graphite">
        <ArrowLeft className="h-4 w-4" /> Inventário
      </Link>
      {ordem.length > 1 && pos >= 0 && (
        <div className="mt-2 flex items-center justify-between gap-2">
          <Button variant="outline" className="rounded-2xl" disabled={!anterior} onClick={() => irPara(anterior)}>
            <ChevronLeft className="h-4 w-4" /> {anterior?.codigo ?? "Anterior"}
          </Button>
          <span className="text-center text-xs text-metal">
            {pos + 1} de {ordem.length}
            <span className="block sm:hidden">deslize para o lado</span>
          </span>
          <Button variant="outline" className="rounded-2xl" disabled={!proximo} onClick={() => irPara(proximo)}>
            {proximo?.codigo ?? "Próximo"} <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="mt-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-graphite">{d.titulo || (it.status === "processando" ? "IA lendo…" : "sem nome")}</h1>
          <p className="text-xs font-medium text-metal">{it.codigo}</p>
        </div>
        {(q.data.papel === "admin" || q.data.papel === "equipe") && (
          <BotaoApagar
            pergunta={`Tem certeza que deseja apagar o ${it.codigo}?`}
            detalhe="O item e as fotos saem do inventário. Não dá para desfazer."
            onApagar={async () => {
              try {
                await fnApagar({ data: { id: itemId } });
                toast.success(`${it.codigo} apagado.`);
                void qc.invalidateQueries({ queryKey: ["inventario"] });
                void navigate({ to: "/admin/inventarios/$id", params: { id: it.inventario_id } });
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          />
        )}
      </div>
      <p className="text-xs text-metal">
        coletado por {it.criado_por ?? "—"} em {new Date(it.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
      </p>

      <div className="mt-3">
        {q.data.fotos.length > 0 && <FotoBorda src={q.data.fotos[Math.min(foto, q.data.fotos.length - 1)]} className="h-80 w-full rounded-2xl" />}
        {q.data.fotos.length > 0 && (
          <div className="mt-2 flex items-center justify-between gap-2">
            {q.data.papel === "admin" || q.data.papel === "equipe" ? (
              <BotaoApagar
                rotulo="Apagar foto"
                pergunta="Tem certeza que deseja apagar esta foto?"
                detalhe="Ela sai do item. Não dá para desfazer."
                onApagar={async () => {
                  try {
                    await fnApagarFoto({ data: { id: itemId, indice: Math.min(foto, q.data.fotos.length - 1) } });
                    toast.success("Foto apagada.");
                    setFoto(0);
                    void qc.invalidateQueries({ queryKey: ["inventario-item", itemId] });
                    void qc.invalidateQueries({ queryKey: ["inventario"] });
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              />
            ) : (
              <span />
            )}
            {q.data.fotos.length < 2 ? (
              <span />
            ) : Math.min(foto, q.data.fotos.length - 1) === 0 ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                <Star className="h-3.5 w-3.5 fill-current" /> Esta é a capa
              </span>
            ) : (
              <Button variant="outline" size="sm" className="rounded-2xl" disabled={capa.isPending} onClick={() => capa.mutate(foto)}>
                {capa.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />} Usar esta foto como capa
              </Button>
            )}
          </div>
        )}
        <div className="mt-2 flex gap-2 overflow-x-auto" data-sem-deslizar>
          {q.data.fotos.map((u, i) => (
            <button key={u} type="button" onClick={() => setFoto(i)} className="relative shrink-0">
              <img src={u} alt="" className={cn("h-14 w-14 rounded-xl object-cover", i === foto && "ring-2 ring-primary")} />
              {i === 0 && q.data.fotos.length > 1 && (
                <span className="absolute inset-x-0 bottom-0 rounded-b-xl bg-primary py-0.5 text-center text-[9px] font-bold tracking-wide text-primary-foreground">CAPA</span>
              )}
            </button>
          ))}
          <button
            type="button"
            aria-label="Adicionar foto"
            disabled={addFotos.isPending}
            onClick={() => inputFotos.current?.click()}
            className="grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-surface text-primary"
          >
            {addFotos.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
          </button>
        </div>
        <input
          ref={inputFotos}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const arqs = [...(e.target.files ?? [])];
            e.target.value = "";
            if (arqs.length) addFotos.mutate(arqs);
          }}
        />
      </div>

      {(it.fala || q.data.audio) && (
        <section className="mt-3 rounded-2xl border border-border bg-surface p-3 text-sm">
          <p className="text-xs text-metal">O que foi falado</p>
          {it.fala && <p className="mt-1 text-graphite">"{it.fala}"</p>}
          {q.data.audio && <audio controls src={q.data.audio} className="mt-2 w-full" />}
        </section>
      )}

      {it.video_status ? (
        <section className="mt-3 rounded-2xl border border-border bg-surface p-3 text-sm">
          <p className="flex items-center gap-2 text-xs text-metal">
            <Youtube className="h-4 w-4 text-[#FF0000]" /> Vídeo
          </p>
          {it.video_status === "youtube" && it.video_youtube_id ? (
            <>
              <p className="mt-1 font-semibold text-graphite">
                No YouTube · {it.video_publico ? "Ativo (público)" : "Privado — só você vê"}
              </p>
              <p className="text-xs text-metal">Ao ativar, o vídeo recebe o nome e os dados deste item (salve antes de ativar).</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  className="rounded-2xl"
                  variant={it.video_publico ? "outline" : "default"}
                  disabled={visibilidade.isPending}
                  onClick={() => visibilidade.mutate(!it.video_publico)}
                >
                  {visibilidade.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  {it.video_publico ? "Voltar a privado" : "Ativar vídeo"}
                </Button>
                <Button asChild variant="outline" className="rounded-2xl">
                  <a href={`https://youtu.be/${String(it.video_youtube_id)}`} target="_blank" rel="noreferrer">
                    Abrir no YouTube
                  </a>
                </Button>
              </div>
            </>
          ) : (
            <p className="mt-1 text-graphite">
              {it.video_status === "enviando" ? "Enviando para o YouTube…" : it.video_status === "erro" ? "O YouTube recusou o vídeo" : "Na fila para o YouTube"}
              {it.video_erro ? <span className="block text-xs text-metal">{String(it.video_erro)}</span> : null}
            </p>
          )}
        </section>
      ) : null}

      {it.status === "processando" && (
        <p className="mt-3 flex items-center gap-2 rounded-2xl bg-primary-soft p-3 text-sm text-primary-deep">
          <Loader2 className="h-4 w-4 animate-spin" /> A IA está lendo as fotos e a fala…
        </p>
      )}
      {it.ia_erro && (
        <p className="mt-3 rounded-2xl bg-[#FFF4E0] p-3 text-sm text-[#8A5300]">
          {it.ia_erro}{" "}
          {q.data.papel === "admin" && (
            <button type="button" className="font-semibold underline" disabled={ia.isPending} onClick={() => ia.mutate()}>
              Tentar de novo
            </button>
          )}
        </p>
      )}

      <section className="mt-3 space-y-3 rounded-2xl border border-border bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-2">{CAMPOS.map(([k, r]) => campo(k, r))}</div>
        <label className={cn("block rounded-xl text-xs text-metal", duvida.has("medidas") && "bg-[#FFF4E0] p-2")}>
          Medidas
          <Textarea rows={3} className="mt-1 rounded-xl" placeholder="Diâmetro, altura, comprimento, espessura, peso…" value={d.medidas ?? ""} onChange={set("medidas")} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={cn("block rounded-xl text-xs text-metal", duvida.has("estado") && "bg-[#FFF4E0] p-2")}>
            Situação
            <select className="mt-1 h-10 w-full rounded-xl border border-input bg-surface px-2 text-sm text-graphite" value={d.estado ?? ""} onChange={set("estado")}>
              <option value="">—</option>
              <option value="funcionando">Em operação</option>
              <option value="parado">Fora de operação</option>
              <option value="manutencao">Precisa de manutenção</option>
              <option value="sucata">Sucata</option>
            </select>
          </label>
          <label className="block text-xs text-metal">
            Novo ou usado
            <select className="mt-1 h-10 w-full rounded-xl border border-input bg-surface px-2 text-sm text-graphite" value={d.condicao ?? ""} onChange={set("condicao")}>
              <option value="">—</option>
              <option value="usado">Usado</option>
              <option value="novo">Novo</option>
            </select>
          </label>
          <label className={cn("block rounded-xl text-xs text-metal", duvida.has("quantidade") && "bg-[#FFF4E0] p-2")}>
            Quantidade
            <Input type="number" min={1} className="mt-1 rounded-xl" value={d.quantidade ?? "1"} onChange={set("quantidade")} />
          </label>
        </div>
        <label className="block text-xs text-metal">
          Área
          <select className="mt-1 h-10 w-full rounded-xl border border-input bg-surface px-2 text-sm text-graphite" value={d.area_id ?? ""} onChange={set("area_id")}>
            <option value="">Sem área</option>
            {q.data.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <label className={cn("block rounded-xl text-xs text-metal", duvida.has("observacoes") && "bg-[#FFF4E0] p-2")}>
          Observações
          <Textarea rows={3} className="mt-1 rounded-xl" value={d.observacoes ?? ""} onChange={set("observacoes")} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs text-metal">
            Valor de compra (R$)
            <Input inputMode="decimal" className="mt-1 rounded-xl" value={d.valor_compra ?? ""} onChange={set("valor_compra")} />
          </label>
          <label className="block text-xs text-metal">
            Valor de venda (R$)
            <Input inputMode="decimal" className="mt-1 rounded-xl" value={d.valor_venda ?? ""} onChange={set("valor_venda")} />
          </label>
          <label className="block text-xs text-metal">
            Fonte do preço
            <Input className="mt-1 rounded-xl" placeholder="similares, cotação…" value={d.fonte_preco ?? ""} onChange={set("fonte_preco")} />
          </label>
        </div>
      </section>

      <div className="mt-3 flex flex-wrap gap-2">
        {q.data.papel === "admin" && (
          <Button variant="outline" className="rounded-2xl" disabled={ia.isPending || it.status === "processando"} onClick={() => ia.mutate()}>
            <RefreshCw className={cn("h-4 w-4", ia.isPending && "animate-spin")} /> {it.ia ? "Ler de novo com IA" : "Ler com IA"}
          </Button>
        )}
        <Button variant="outline" className="flex-1 rounded-2xl" disabled={salvar.isPending} onClick={() => salvar.mutate(false)}>
          Salvar
        </Button>
        <Button className="flex-1 rounded-2xl" disabled={salvar.isPending} onClick={() => salvar.mutate(true)}>
          {salvar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar
        </Button>
      </div>
    </div>
  );
}
