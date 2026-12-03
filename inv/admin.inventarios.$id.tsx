import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, Camera, Download, Loader2, Mic, Plus, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import {
  addArea,
  exportarInventario,
  getInventario,
  novoItem,
  processarItem,
  salvarColeta,
  salvarItem,
  type ItemLista,
} from "@/lib/inventario.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/inventarios/$id")({
  validateSearch: (s: Record<string, unknown>): { ver?: "itens" | "preco" } => ({ ver: s.ver === "preco" ? "preco" : undefined }),
  head: () => ({ meta: [{ title: "Inventário — Painel Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: InventarioPage,
});

const ROTULO: Record<string, { txt: string; cls: string }> = {
  processando: { txt: "IA lendo", cls: "bg-primary-soft text-primary-deep" },
  conferir: { txt: "Conferir", cls: "bg-[#FFF4E0] text-[#8A5300]" },
  pronto: { txt: "Pronto", cls: "bg-[#DCFCE7] text-[#15803D]" },
};

/** Reduz a foto para no máximo 1600 px (envio rápido no 4G e leitura da IA). */
async function comprimir(arq: File): Promise<Blob> {
  const img = await createImageBitmap(arq).catch(() => null);
  if (!img) return arq;
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob((b) => r(b ?? arq), "image/jpeg", 0.82));
}

type Reconhecedor = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

interface Pacote {
  inventarioId: string;
  areaId: string | null;
  fotos: Blob[];
  audio: Blob | null;
  fala: string;
}

/** Fila de envio: a coleta não espera o upload nem a IA. */
function useFila(aoTerminar: () => void) {
  const fnNovo = useServerFn(novoItem);
  const fnSalvar = useServerFn(salvarColeta);
  const fnIA = useServerFn(processarItem);
  const [pendentes, setPendentes] = useState(0);
  const fila = useRef<Pacote[]>([]);
  const rodando = useRef(false);

  const rodar = async () => {
    if (rodando.current) return;
    rodando.current = true;
    while (fila.current.length) {
      const p = fila.current[0]!;
      try {
        const ext = p.audio ? (p.audio.type.includes("mp4") ? "mp4" : p.audio.type.includes("ogg") ? "ogg" : "webm") : null;
        const r = await fnNovo({ data: { inventario_id: p.inventarioId, area_id: p.areaId, fotos: p.fotos.length, audio: ext } });
        const fotosOk: string[] = [];
        let audioPath: string | null = null;
        for (const [i, u] of r.uploads.entries()) {
          const arq = i < p.fotos.length ? p.fotos[i]! : p.audio!;
          const { error } = await supabase.storage.from("inventario").uploadToSignedUrl(u.path, u.token, arq);
          if (error) throw new Error(error.message);
          if (i < p.fotos.length) fotosOk.push(u.path);
          else audioPath = u.path;
        }
        await fnSalvar({ data: { id: r.id, fotos: fotosOk, audio_path: audioPath, fala: p.fala } });
        void fnIA({ data: { id: r.id } }).finally(aoTerminar);
        fila.current.shift();
        setPendentes(fila.current.length);
        aoTerminar();
      } catch (e) {
        toast.error(`Falha ao enviar um item: ${(e as Error).message}. Tentando de novo em 10 s.`);
        await new Promise((ok) => setTimeout(ok, 10_000));
      }
    }
    rodando.current = false;
  };

  return {
    pendentes,
    enviar: (p: Pacote) => {
      fila.current.push(p);
      setPendentes(fila.current.length);
      void rodar();
    },
  };
}

function Coleta({ inventarioId, areas, fechar, fila }: { inventarioId: string; areas: { id: string; nome: string }[]; fechar: () => void; fila: ReturnType<typeof useFila> }) {
  const [areaId, setAreaId] = useState<string | null>(areas[0]?.id ?? null);
  const [fotos, setFotos] = useState<{ blob: Blob; url: string }[]>([]);
  const [fala, setFala] = useState("");
  const [gravando, setGravando] = useState(false);
  const [contador, setContador] = useState(0);
  const inputFoto = useRef<HTMLInputElement>(null);
  const rec = useRef<Reconhecedor | null>(null);
  const gravador = useRef<MediaRecorder | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const audio = useRef<Blob | null>(null);
  const falaBase = useRef("");

  const guia = ["Foto geral do equipamento", "Foto da plaqueta de identificação", "Detalhe (motor, painel, conexões)", "Outro detalhe"][Math.min(fotos.length, 3)];

  const addFoto = async (lista: FileList | null) => {
    if (!lista) return;
    const novas = await Promise.all([...lista].slice(0, 6 - fotos.length).map(async (f) => {
      const blob = await comprimir(f);
      return { blob, url: URL.createObjectURL(blob) };
    }));
    setFotos((x) => [...x, ...novas]);
  };

  const iniciar = async () => {
    falaBase.current = fala ? `${fala} ` : "";
    const SR = (window as unknown as { SpeechRecognition?: new () => Reconhecedor; webkitSpeechRecognition?: new () => Reconhecedor }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => Reconhecedor }).webkitSpeechRecognition;
    if (SR) {
      const r = new SR();
      r.lang = "pt-BR";
      r.continuous = true;
      r.interimResults = true;
      let finais = "";
      r.onresult = (e) => {
        let parcial = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i]![0].transcript;
          if (e.results[i]!.isFinal) finais += `${t} `;
          else parcial += t;
        }
        setFala((falaBase.current + finais + parcial).trim());
      };
      r.onerror = () => undefined;
      r.onend = () => setGravando(false);
      rec.current = r;
      try {
        r.start();
      } catch {
        /* já iniciado */
      }
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const g = new MediaRecorder(stream);
      pedacos.current = [];
      g.ondataavailable = (ev) => ev.data.size && pedacos.current.push(ev.data);
      g.onstop = () => {
        audio.current = new Blob(pedacos.current, { type: g.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
      };
      g.start();
      gravador.current = g;
    } catch {
      if (!SR) toast.error("O celular não liberou o microfone. Use o ditado do teclado no campo de texto.");
    }
    setGravando(true);
  };

  const parar = () => {
    rec.current?.stop();
    if (gravador.current?.state === "recording") gravador.current.stop();
    setGravando(false);
  };

  const limpar = () => {
    fotos.forEach((f) => URL.revokeObjectURL(f.url));
    setFotos([]);
    setFala("");
    audio.current = null;
  };

  const proximo = async () => {
    if (gravando) parar();
    await new Promise((r) => setTimeout(r, 300)); // espera o áudio fechar
    if (!fotos.length && !fala.trim()) {
      toast.error("Tire ao menos uma foto ou fale algo sobre o item.");
      return;
    }
    fila.enviar({ inventarioId, areaId, fotos: fotos.map((f) => f.blob), audio: audio.current, fala });
    setContador((c) => c + 1);
    limpar();
    toast.success("Item salvo. Pode fotografar o próximo.");
  };

  useEffect(() => () => parar(), []);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      <div className="flex items-center gap-2 bg-[#1E2533] px-4 py-3 text-white">
        <button type="button" aria-label="Fechar" onClick={() => { parar(); fechar(); }}>
          <X className="h-5 w-5" />
        </button>
        <span className="font-semibold">Coleta</span>
        <span className="ml-auto text-xs opacity-80">
          {contador} {contador === 1 ? "item" : "itens"} nesta sessão{fila.pendentes ? ` · enviando ${fila.pendentes}` : ""}
        </span>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <label className="flex items-center gap-2 text-sm text-metal">
          Área:
          <select className="flex-1 rounded-2xl border border-input bg-surface px-3 py-2 font-semibold text-graphite" value={areaId ?? ""} onChange={(e) => setAreaId(e.target.value || null)}>
            <option value="">Sem área</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => inputFoto.current?.click()}
          disabled={fotos.length >= 6}
          className="flex h-40 w-full flex-col items-center justify-center gap-2 rounded-2xl bg-[#0B0F16] text-white"
        >
          <Camera className="h-10 w-10" />
          <span className="text-sm font-semibold">{fotos.length >= 6 ? "Máximo de 6 fotos" : guia}</span>
          <span className="text-xs opacity-70">Foto {Math.min(fotos.length + 1, 6)} · toque para fotografar</span>
        </button>
        <input ref={inputFoto} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { void addFoto(e.target.files); e.target.value = ""; }} />

        {fotos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto">
            {fotos.map((f, i) => (
              <div key={f.url} className="relative h-16 w-16 shrink-0">
                <img src={f.url} alt="" className="h-16 w-16 rounded-xl object-cover" />
                <button
                  type="button"
                  aria-label="Remover foto"
                  className="absolute -right-1 -top-1 rounded-full bg-graphite p-0.5 text-white"
                  onClick={() => setFotos((x) => x.filter((_, j) => j !== i))}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => (gravando ? parar() : void iniciar())}
            className={cn(
              "flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg",
              gravando ? "animate-pulse bg-[#E11D48] ring-8 ring-[#E11D48]/20" : "bg-[#E11D48]",
            )}
            aria-label={gravando ? "Parar" : "Falar"}
          >
            {gravando ? <Square className="h-8 w-8" /> : <Mic className="h-9 w-9" />}
          </button>
          <span className="text-xs text-metal">{gravando ? "Ouvindo… toque para parar" : "Toque e fale: tipo, tamanho, material, estado, quantidade"}</span>
        </div>

        <label className="block text-xs text-metal">
          O que você falou (dá para corrigir ou digitar)
          <Textarea rows={3} className="mt-1 rounded-2xl" value={fala} onChange={(e) => setFala(e.target.value)} placeholder="Ex.: tanque inox 316, uns 5 mil litros, com agitador, funcionando, tem dois iguais" />
        </label>
      </div>

      <div className="flex gap-2 border-t border-border bg-surface p-3">
        <Button type="button" variant="outline" className="flex-1 rounded-2xl" onClick={limpar}>
          Limpar
        </Button>
        <Button type="button" className="flex-[2] rounded-2xl" onClick={() => void proximo()}>
          Próximo item →
        </Button>
      </div>
    </div>
  );
}

function Precificacao({ itens, areas }: { itens: ItemLista[]; areas: Map<string, string> }) {
  const qc = useQueryClient();
  const fnSalvar = useServerFn(salvarItem);
  const [so, setSo] = useState<"todos" | "sem">("sem");
  const lista = itens.filter((i) => so === "todos" || i.valor_venda == null).sort((a, b) => a.numero - b.numero);
  const salvar = useMutation({
    mutationFn: (v: { id: string; campos: Record<string, unknown> }) => fnSalvar({ data: v }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["inventario"] }),
    onError: (e) => toast.error((e as Error).message),
  });
  const brl = (n: number | null) => (n == null ? "" : n.toLocaleString("pt-BR"));
  const total = (k: "valor_compra" | "valor_venda") => itens.reduce((s, i) => s + (i[k] ?? 0) * (i.quantidade || 1), 0);

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap gap-2 text-sm">
        {(["sem", "todos"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setSo(k)} className={cn("rounded-full border px-3 py-1", so === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface")}>
            {k === "sem" ? `Sem preço (${itens.filter((i) => i.valor_venda == null).length})` : `Todos (${itens.length})`}
          </button>
        ))}
        <span className="ml-auto text-xs text-metal">
          Compra total: <b className="text-graphite">R$ {total("valor_compra").toLocaleString("pt-BR")}</b> · Venda total:{" "}
          <b className="text-graphite">R$ {total("valor_venda").toLocaleString("pt-BR")}</b>
        </span>
      </div>
      <ul className="grid gap-2">
        {lista.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-3">
            {i.capa ? <img src={i.capa} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <span className="h-12 w-12 rounded-xl bg-muted" />}
            <Link to="/admin/inventarios/item/$itemId" params={{ itemId: i.id }} className="min-w-[160px] flex-1">
              <span className="block text-sm font-semibold text-graphite">{i.titulo || i.codigo}</span>
              <span className="text-xs text-metal">
                {i.codigo} · {i.quantidade} un{i.area_id && areas.get(i.area_id) ? ` · ${areas.get(i.area_id)}` : ""}
              </span>
            </Link>
            <label className="text-[11px] text-metal">
              Compra R$
              <Input
                inputMode="decimal"
                className="h-9 w-28 rounded-xl"
                defaultValue={brl(i.valor_compra)}
                onBlur={(e) => e.target.value !== brl(i.valor_compra) && salvar.mutate({ id: i.id, campos: { valor_compra: e.target.value } })}
              />
            </label>
            <label className="text-[11px] text-metal">
              Venda R$
              <Input
                inputMode="decimal"
                className="h-9 w-28 rounded-xl"
                defaultValue={brl(i.valor_venda)}
                onBlur={(e) => e.target.value !== brl(i.valor_venda) && salvar.mutate({ id: i.id, campos: { valor_venda: e.target.value } })}
              />
            </label>
          </li>
        ))}
      </ul>
      {lista.length === 0 && <p className="text-sm text-metal">Tudo precificado.</p>}
    </div>
  );
}

function InventarioPage() {
  const { id } = Route.useParams();
  const { ver = "itens" } = Route.useSearch();
  const qc = useQueryClient();
  const fnGet = useServerFn(getInventario);
  const fnArea = useServerFn(addArea);
  const fnExport = useServerFn(exportarInventario);
  const q = useQuery({
    queryKey: ["inventario", id],
    queryFn: () => fnGet({ data: { id } }),
    refetchInterval: (query) => (query.state.data?.itens.some((i) => i.status === "processando") ? 5000 : false),
  });
  const atualizar = () => void qc.invalidateQueries({ queryKey: ["inventario", id] });
  const fila = useFila(atualizar);
  const [coletando, setColetando] = useState(false);
  const [filtroArea, setFiltroArea] = useState<string>("");
  const [novaArea, setNovaArea] = useState("");

  const criarArea = useMutation({
    mutationFn: () => fnArea({ data: { inventario_id: id, nome: novaArea } }),
    onSuccess: () => {
      setNovaArea("");
      atualizar();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const exportar = useMutation({
    mutationFn: () => fnExport({ data: { id } }),
    onSuccess: (r) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
      a.download = `${r.nome.replace(/[^\wÀ-ú -]/g, "").trim() || "inventario"}.csv`;
      a.click();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const areas = useMemo(() => new Map((q.data?.areas ?? []).map((a) => [a.id, a.nome])), [q.data]);
  if (q.isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (q.error || !q.data) return <p className="mt-6 text-sm text-destructive">{(q.error as Error)?.message}</p>;
  const inv = q.data.inventario as { nome: string; cidade?: string | null; estado?: string | null; data_visita?: string | null };
  const itens = q.data.itens.filter((i) => !filtroArea || i.area_id === filtroArea);
  const n = (s: string) => q.data.itens.filter((i) => i.status === s).length;

  return (
    <div className="min-w-0 max-w-3xl pb-24">
      <Link to="/admin/inventarios" className="inline-flex items-center gap-1 text-sm text-metal hover:text-graphite">
        <ArrowLeft className="h-4 w-4" /> Inventários
      </Link>
      <h1 className="mt-2 text-2xl font-semibold text-graphite">{inv.nome}</h1>
      <p className="text-sm text-metal">
        {[inv.cidade && `${inv.cidade}${inv.estado ? `/${inv.estado}` : ""}`, inv.data_visita && `visita ${inv.data_visita.split("-").reverse().join("/")}`].filter(Boolean).join(" · ")}
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          ["itens", q.data.itens.length, "text-graphite"],
          ["prontos", n("pronto"), "text-[#15803D]"],
          ["conferir", n("conferir") + n("processando"), "text-[#8A5300]"],
        ].map(([r, v, c]) => (
          <div key={String(r)} className="rounded-2xl border border-border bg-surface p-2">
            <b className={cn("block text-lg", String(c))}>{v}</b>
            <span className="text-xs text-metal">{r}</span>
          </div>
        ))}
      </div>

      <div className="mt-4 flex gap-2 border-b border-border text-sm">
        {(["itens", "preco"] as const).map((k) => (
          <Link
            key={k}
            to="/admin/inventarios/$id"
            params={{ id }}
            search={{ ver: k === "preco" ? "preco" : undefined }}
            className={cn("-mb-px border-b-2 px-3 py-2 font-semibold", ver === k ? "border-primary text-primary" : "border-transparent text-metal")}
          >
            {k === "itens" ? "Itens" : "Precificação"}
          </Link>
        ))}
        <button type="button" className="ml-auto flex items-center gap-1 px-2 text-xs font-semibold text-primary" disabled={exportar.isPending} onClick={() => exportar.mutate()}>
          <Download className="h-4 w-4" /> Planilha
        </button>
      </div>

      {ver === "preco" ? (
        <Precificacao itens={q.data.itens} areas={areas} />
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setFiltroArea("")} className={cn("rounded-full border px-3 py-1 text-xs", !filtroArea ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface")}>
              Todas as áreas
            </button>
            {q.data.areas.map((a) => (
              <button key={a.id} type="button" onClick={() => setFiltroArea(a.id)} className={cn("rounded-full border px-3 py-1 text-xs", filtroArea === a.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface")}>
                {a.nome}
              </button>
            ))}
            <span className="flex items-center gap-1">
              <Input className="h-7 w-28 rounded-full text-xs" placeholder="+ área" value={novaArea} onChange={(e) => setNovaArea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && novaArea.trim() && criarArea.mutate()} />
              {novaArea.trim() && (
                <button type="button" aria-label="Criar área" onClick={() => criarArea.mutate()}>
                  <Plus className="h-4 w-4 text-primary" />
                </button>
              )}
            </span>
          </div>

          {fila.pendentes > 0 && <p className="mt-3 text-xs text-primary">Enviando {fila.pendentes} {fila.pendentes === 1 ? "item" : "itens"}… não feche esta tela.</p>}
          {itens.length === 0 && <p className="mt-6 rounded-2xl bg-muted p-4 text-sm text-metal">Nenhum item ainda. Toque em "+ Item" para começar.</p>}
          <ul className="mt-3 grid gap-2">
            {itens.map((i) => (
              <li key={i.id}>
                <Link to="/admin/inventarios/item/$itemId" params={{ itemId: i.id }} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 transition-colors hover:border-primary">
                  {i.capa ? <img src={i.capa} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-xl bg-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-graphite">
                      {i.codigo} · {i.titulo || (i.status === "processando" ? "lendo fotos…" : "sem nome")}
                    </span>
                    <span className="block truncate text-xs text-metal">
                      {[i.area_id && areas.get(i.area_id), i.quantidade > 1 && `${i.quantidade} unidades`, i.estado, i.ia_erro && "IA não leu"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold", ROTULO[i.status]?.cls)}>{ROTULO[i.status]?.txt ?? i.status}</span>
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setColetando(true)} className="fixed bottom-6 right-6 z-40 rounded-full bg-primary px-6 py-4 text-sm font-bold text-primary-foreground shadow-lg">
            + Item
          </button>
        </>
      )}

      {coletando && <Coleta inventarioId={id} areas={q.data.areas} fila={fila} fechar={() => { setColetando(false); atualizar(); }} />}
    </div>
  );
}
