import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, Building2, Camera, CheckCircle2, ChevronRight, CloudOff, Loader2, Mic, Plus, Square, Video, X, Youtube } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useEnvioInventario } from "@/components/inventario/envio";
import { addArea, appInventarios, getInventario, getItem, salvarDadosEmpresa, salvarItem, type ItemLista } from "@/lib/inventario.functions";
import { guardarItem, lerCache, registrarModoOffline, salvarCache, salvarListaCache, sessaoGuardada, type DadosEmpresa } from "@/lib/inventario-offline";
import { cn } from "@/lib/utils";

/**
 * Tela de coleta do app (fora do painel, para abrir rápido e sem internet):
 * fotografa, fala, "Próximo item". Cada item fica guardado no celular e é enviado quando houver sinal.
 */
export const Route = createFileRoute("/app/coleta/$id")({
  head: () => ({
    meta: [
      { title: "Coleta — Conecta Ativos" },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#1E2533" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Conecta Ativos" },
    ],
    links: [
      { rel: "manifest", href: "/manifest-inventario.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  component: ColetaPage,
});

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

/** Fotos por item (o servidor aceita o mesmo número). */
const MAX_FOTOS = 10;

const GUIA = ["Foto geral do equipamento", "Foto da plaqueta de identificação", "Detalhe (motor, painel, conexões)", "Outro detalhe"];

function ColetaPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const fnLista = useServerFn(appInventarios);
  const [cache, setCache] = useState<ReturnType<typeof lerCache>>(null);
  const envio = useEnvioInventario();
  const fnEmpresa = useServerFn(salvarDadosEmpresa);
  const fnArea = useServerFn(addArea);
  // Abre sempre na lista de itens. Os dados da empresa ficam no ícone do prédio, no topo.
  const [etapa, setEtapa] = useState<"empresa" | "itens" | "coleta">("itens");
  const [aviso, setAviso] = useState<string | null>(null);
  const avisoTimer = useRef<number | null>(null);
  const mostrarAviso = (texto: string) => {
    setAviso(texto);
    if (avisoTimer.current) window.clearTimeout(avisoTimer.current);
    avisoTimer.current = window.setTimeout(() => setAviso(null), 3000);
  };

  useEffect(() => {
    const s = sessaoGuardada();
    if (!s) {
      void navigate({ to: "/app" });
      return;
    }
    setCache(lerCache(id));
    registrarModoOffline(["/app"]);
    // Dados da empresa preenchidos sem internet: envia agora.
    if (navigator.onLine) {
      try {
        const pend = localStorage.getItem(`conecta-empresa-pendente-${id}`);
        if (pend)
          void fnEmpresa({ data: { inventario_id: id, ...(JSON.parse(pend) as DadosEmpresa) } as Parameters<typeof fnEmpresa>[0]["data"] })
            .then(() => localStorage.removeItem(`conecta-empresa-pendente-${id}`))
            .catch(() => undefined);
      } catch {
        /* ignora */
      }
    }
    // Com sinal, atualiza as áreas (podem ter sido criadas no painel).
    if (navigator.onLine)
      fnLista()
        .then((r) => {
          salvarListaCache({ userId: s.userId, nome: r.nome, papel: r.papel, atualizadoEm: Date.now(), inventarios: r.inventarios });
          setCache(lerCache(id));
        })
        .catch(() => undefined);
  }, [id, fnLista, navigate, fnEmpresa]);

  const nome = cache?.nome ?? "Inventário";
  const areas = cache?.areas ?? [];

  const [areaId, setAreaId] = useState<string | null>(null);
  const [novaArea, setNovaArea] = useState<string | null>(null);
  const [criandoArea, setCriandoArea] = useState(false);
  const criarArea = async () => {
    const nomeArea = (novaArea ?? "").trim();
    if (!nomeArea) return;
    if (!navigator.onLine) {
      toast.error("Para criar uma área é preciso internet.");
      return;
    }
    setCriandoArea(true);
    try {
      const area = await fnArea({ data: { inventario_id: id, nome: nomeArea } });
      const atual = lerCache(id);
      if (atual) {
        salvarCache({ ...atual, areas: [...atual.areas, area] });
        setCache(lerCache(id));
      }
      setAreaId(area.id);
      setNovaArea(null);
      mostrarAviso(`Área "${area.nome}" criada`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCriandoArea(false);
    }
  };
  useEffect(() => {
    if (areaId === null && areas[0]) setAreaId(areas[0].id);
  }, [areas, areaId]);
  const [fotos, setFotos] = useState<{ blob: Blob; url: string }[]>([]);
  const [fala, setFala] = useState("");
  const [gravando, setGravando] = useState(false);
  const [contador, setContador] = useState(0);
  const inputFoto = useRef<HTMLInputElement>(null);
  const inputGaleria = useRef<HTMLInputElement>(null);
  const inputVideo = useRef<HTMLInputElement>(null);
  // Um vídeo por item; vai para o canal do YouTube da Conecta Ativos depois que o item sobe.
  const [video, setVideo] = useState<{ blob: Blob; url: string; segundos: number | null; qualidade?: string } | null>(null);
  const [gravadorVideo, setGravadorVideo] = useState(false);
  const [camera, setCamera] = useState(false);
  const rec = useRef<Reconhecedor | null>(null);
  const gravador = useRef<MediaRecorder | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const audio = useRef<Blob | null>(null);
  const falaBase = useRef("");
  // App do celular: reconhecimento de voz do próprio aparelho (texto aparece enquanto fala).
  const vozNativa = useRef<string | null>(null);

  const addFoto = async (lista: FileList | null) => {
    if (!lista) return;
    const novas = await Promise.all(
      [...lista].slice(0, MAX_FOTOS - fotos.length).map(async (f) => {
        const blob = await comprimir(f);
        return { blob, url: URL.createObjectURL(blob) };
      }),
    );
    setFotos((x) => [...x, ...novas]);
  };

  const iniciar = async () => {
    falaBase.current = fala ? `${fala} ` : "";
    type Cap = {
      isNativePlatform?: () => boolean;
      nativePromise?: (p: string, m: string, o?: object) => Promise<unknown>;
      nativeCallback?: (p: string, m: string, o: object, cb: (r: { matches?: string[] }) => void) => string;
    };
    const cap = (window as unknown as { Capacitor?: Cap }).Capacitor;
    if (cap?.isNativePlatform?.() && cap.nativePromise && cap.nativeCallback) {
      try {
        await cap.nativePromise("SpeechRecognition", "requestPermissions", {});
        vozNativa.current = cap.nativeCallback("SpeechRecognition", "addListener", { eventName: "partialResults" }, (r) => {
          const t = r?.matches?.[0];
          if (t) setFala((falaBase.current + t).trim());
        });
        await cap.nativePromise("SpeechRecognition", "start", { language: "pt-BR", partialResults: true, popup: false, maxResults: 1 });
        setGravando(true);
        return;
      } catch {
        vozNativa.current = null;
        /* versão do app sem voz: segue com a gravação comum */
      }
    }
    const w = window as unknown as { SpeechRecognition?: new () => Reconhecedor; webkitSpeechRecognition?: new () => Reconhecedor };
    const SR = navigator.onLine ? (w.SpeechRecognition ?? w.webkitSpeechRecognition) : undefined;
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
      r.onend = () => undefined;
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
      g.ondataavailable = (ev) => {
        if (ev.data.size) pedacos.current.push(ev.data);
      };
      g.onstop = () => {
        audio.current = new Blob(pedacos.current, { type: g.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
      };
      g.start();
      gravador.current = g;
    } catch {
      toast.error("O celular não liberou o microfone. Use o ditado do teclado no campo de texto.");
    }
    setGravando(true);
  };

  const parar = () => {
    if (vozNativa.current) {
      const cap = (window as unknown as { Capacitor?: { nativePromise?: (p: string, m: string, o?: object) => Promise<unknown> } }).Capacitor;
      void cap?.nativePromise?.("SpeechRecognition", "stop", {}).catch(() => undefined);
      void cap?.nativePromise?.("SpeechRecognition", "removeAllListeners", {}).catch(() => undefined);
      vozNativa.current = null;
    }
    rec.current?.stop();
    rec.current = null;
    if (gravador.current?.state === "recording") gravador.current.stop();
    setGravando(false);
  };

  const limpar = () => {
    fotos.forEach((f) => URL.revokeObjectURL(f.url));
    setFotos([]);
    setFala("");
    audio.current = null;
    setVideo((v) => {
      if (v) URL.revokeObjectURL(v.url);
      return null;
    });
  };

  const proximo = async (): Promise<boolean> => {
    if (gravando) {
      parar();
      await new Promise((r) => setTimeout(r, 400)); // fecha o áudio
    }
    if (!fotos.length && !fala.trim() && !video) {
      toast.error("Tire ao menos uma foto ou fale algo sobre o item.");
      return false;
    }
    try {
      await guardarItem({ inventarioId: id, areaId, fotos: fotos.map((f) => f.blob), audio: audio.current, fala, video: video?.blob ?? null, criadoEm: Date.now(), tentativas: 0 });
    } catch {
      toast.error("Não consegui guardar no celular (memória cheia?). O item não foi salvo.");
      return false;
    }
    setContador((c) => c + 1);
    limpar();
    void envio.contar();
    void envio.drenar();
    mostrarAviso(navigator.onLine ? "Item salvo · enviando" : "Item guardado no celular · envia quando voltar a internet");
    return true;
  };

  // "Próximo item": salva e já abre a câmera para o item seguinte.
  const proximoComCamera = async () => {
    const ok = await proximo();
    if (ok && navigator.mediaDevices?.getUserMedia) setCamera(true);
  };

  const finalizar = async () => {
    if (fotos.length || fala.trim() || video) {
      const ok = await proximo();
      if (!ok) return;
    }
    parar();
    void navigate({ to: "/app" });
  };

  useEffect(() => () => parar(), []);

  if (etapa === "empresa")
    return (
      <TelaEmpresa
        nome={nome}
        inicial={cache}
        onPular={() => {
          try {
            localStorage.setItem(`conecta-empresa-vista-${id}`, "1");
          } catch {
            /* ignora */
          }
          setEtapa("itens");
        }}
        onSalvar={async (dados) => {
          const atual = lerCache(id);
          if (atual) {
            salvarCache({ ...atual, ...dados });
            setCache(lerCache(id));
          }
          try {
            localStorage.setItem(`conecta-empresa-vista-${id}`, "1");
          } catch {
            /* ignora */
          }
          if (navigator.onLine) {
            try {
              await fnEmpresa({ data: { inventario_id: id, ...dados } as Parameters<typeof fnEmpresa>[0]["data"] });
            } catch (e) {
              toast.error((e as Error).message);
              return;
            }
          } else {
            try {
              localStorage.setItem(`conecta-empresa-pendente-${id}`, JSON.stringify(dados));
            } catch {
              /* ignora */
            }
          }
          setEtapa("itens");
        }}
      />
    );

  if (etapa === "itens")
    return (
      <TelaItens
        id={id}
        nome={nome}
        sub={[cache?.empresa, cache?.cidade && `${cache.cidade}${cache.estado ? `/${cache.estado}` : ""}`].filter(Boolean).join(" · ")}
        online={envio.online}
        pendentes={envio.pendentes}
        onNovo={() => {
          setEtapa("coleta");
          // Novo item já abre na câmera.
          if (navigator.mediaDevices?.getUserMedia) setCamera(true);
        }}
        onEmpresa={() => setEtapa("empresa")}
      />
    );

  const abrirCamera = () => {
    // Câmera própria (várias fotos seguidas, já no enquadramento do site); sem suporte, usa a câmera do celular.
    if (navigator.mediaDevices?.getUserMedia) setCamera(true);
    else inputFoto.current?.click();
  };
  const abrirVideo = () => {
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") setGravadorVideo(true);
    else inputVideo.current?.click();
  };

  return (
    // Coleta em modo escuro (tela de câmera), como um estúdio.
    <div className="dark flex min-h-[100dvh] flex-col bg-[#0B0F16] text-white">
      <div className="flex items-center gap-2 px-4 py-3 text-white">
        <button
          type="button"
          aria-label="Voltar para os itens"
          onClick={() => {
            parar();
            setEtapa("itens");
          }}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="min-w-0 flex-1 truncate font-semibold">{nome}</span>
        <span className="text-xs opacity-80">{contador} nesta sessão</span>
        <button type="button" aria-label="Dados da empresa" className="rounded-full p-1 opacity-80" onClick={() => setEtapa("empresa")}>
          <Building2 className="h-5 w-5" />
        </button>
      </div>

      {aviso && (
        <div className="flex items-center gap-2 bg-[#DCFCE7] px-4 py-2 text-[13px] font-semibold text-[#166534]">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {aviso}
        </div>
      )}

      {(!envio.online || envio.pendentes > 0) && (
        <div className={cn("flex items-center gap-2 px-4 py-2 text-xs", envio.online ? "bg-primary-soft text-primary-deep" : "bg-[#FFF4E0] text-[#8A5300]")}>
          {!envio.online && <CloudOff className="h-4 w-4" />}
          {envio.online
            ? `Enviando ${envio.pendentes} ${envio.pendentes === 1 ? "item" : "itens"}…`
            : `Sem internet · ${envio.pendentes} ${envio.pendentes === 1 ? "item guardado" : "itens guardados"} no celular`}
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Área:
          <select
            className="flex-1 rounded-2xl border border-input bg-card px-3 py-2 font-semibold text-foreground"
            value={novaArea !== null ? "__nova" : (areaId ?? "")}
            onChange={(e) => {
              if (e.target.value === "__nova") {
                setNovaArea("");
                return;
              }
              setNovaArea(null);
              setAreaId(e.target.value || null);
            }}
          >
            <option value="">Sem área</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
            <option value="__nova">+ Criar nova área…</option>
          </select>
        </label>
        {novaArea !== null && (
          <div className="flex gap-2">
            <Input
              autoFocus
              className="h-10 min-w-0 flex-1 rounded-2xl"
              placeholder="Nome da nova área (ex.: Galpão 2)"
              value={novaArea}
              onChange={(e) => setNovaArea(e.target.value)}
            />
            <Button type="button" className="h-10 rounded-2xl px-4" disabled={criandoArea || !novaArea.trim()} onClick={() => void criarArea()}>
              {criandoArea && <Loader2 className="h-4 w-4 animate-spin" />} Criar
            </Button>
          </div>
        )}

        {/* Última foto grande (4:3, como no site) + botões Vídeo · Foto · Falar */}
        <button
          type="button"
          onClick={abrirCamera}
          disabled={fotos.length >= MAX_FOTOS}
          className="relative block aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black text-white"
        >
          {fotos.length ? (
            <img src={fotos[fotos.length - 1]!.url} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-2">
              <Camera className="h-10 w-10" />
              <span className="text-sm font-semibold">{GUIA[0]}</span>
              <span className="text-xs opacity-70">Toque para abrir a câmera</span>
            </span>
          )}
          {fotos.length > 0 && (
            <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs">
              {fotos.length >= MAX_FOTOS ? `${MAX_FOTOS} fotos (máximo)` : `Próxima: foto ${fotos.length + 1} de ${MAX_FOTOS} · ${GUIA[Math.min(fotos.length, 3)]}`}
            </span>
          )}
        </button>
        <div className="flex items-center justify-around py-1">
          <button type="button" onClick={abrirVideo} className="flex flex-col items-center gap-1 text-[11px] text-white/80">
            <span className={cn("grid h-12 w-12 place-items-center rounded-full", video ? "bg-primary" : "bg-white/10")}>
              <Video className="h-5 w-5" />
            </span>
            {video ? "Trocar vídeo" : "Vídeo"}
          </button>
          <button type="button" aria-label="Tirar fotos" onClick={abrirCamera} disabled={fotos.length >= MAX_FOTOS} className="grid h-[76px] w-[76px] place-items-center rounded-full border-4 border-white disabled:opacity-40">
            <span className="h-[60px] w-[60px] rounded-full bg-white" />
          </button>
          <button type="button" onClick={() => (gravando ? parar() : void iniciar())} className="flex flex-col items-center gap-1 text-[11px] text-white/80">
            <span className={cn("grid h-12 w-12 place-items-center rounded-full bg-[#E11D48]", gravando && "animate-pulse ring-4 ring-[#E11D48]/30")}>
              {gravando ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
            </span>
            {gravando ? "Parar" : "Falar"}
          </button>
        </div>
        <input
          ref={inputFoto}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="hidden"
          onChange={(e) => {
            void addFoto(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={inputGaleria}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void addFoto(e.target.files);
            e.target.value = "";
          }}
        />
        {camera && (
          <CameraRapida
            fotos={fotos}
            max={MAX_FOTOS}
            onFoto={(blob) => setFotos((x) => (x.length >= MAX_FOTOS ? x : [...x, { blob, url: URL.createObjectURL(blob) }]))}
            onRemover={(i) => setFotos((x) => x.filter((_, j) => j !== i))}
            onGaleria={() => inputGaleria.current?.click()}
            onCameraDoCelular={() => {
              setCamera(false);
              inputFoto.current?.click();
            }}
            onFechar={() => setCamera(false)}
          />
        )}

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

        <input
          ref={inputVideo}
          type="file"
          accept="video/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const arq = e.target.files?.[0];
            e.target.value = "";
            if (!arq) return;
            const url = URL.createObjectURL(arq);
            setVideo((v) => {
              if (v) URL.revokeObjectURL(v.url);
              return { blob: arq, url, segundos: null };
            });
            // Duração só para mostrar; se o celular não informar, segue sem.
            const el = document.createElement("video");
            el.preload = "metadata";
            el.onloadedmetadata = () => setVideo((v) => (v && v.url === url && Number.isFinite(el.duration) ? { ...v, segundos: Math.round(el.duration) } : v));
            el.src = url;
          }}
        />
        {gravadorVideo && (
          <GravadorVideo
            onPronto={(blob, segundos, qualidade) => {
              setGravadorVideo(false);
              const url = URL.createObjectURL(blob);
              setVideo((v) => {
                if (v) URL.revokeObjectURL(v.url);
                return { blob, url, segundos, qualidade };
              });
            }}
            onCameraDoCelular={() => {
              setGravadorVideo(false);
              inputVideo.current?.click();
            }}
            onFechar={() => setGravadorVideo(false)}
          />
        )}
        {video ? (
          <div className="flex items-center gap-3 rounded-2xl border border-border bg-background p-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FF0000]/10 text-[#FF0000]">
              <Youtube className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Vídeo gravado
                {video.segundos != null && ` · ${Math.floor(video.segundos / 60)}:${String(video.segundos % 60).padStart(2, "0")}`}
                {video.qualidade ? ` · ${video.qualidade}` : ""}
                {` · ${(video.blob.size / 1_048_576).toFixed(0)} MB`}
              </span>
              <span className="block text-xs text-muted-foreground">Na fila para o YouTube · sobe depois das fotos</span>
            </span>
            <button
              type="button"
              aria-label="Remover vídeo"
              className="rounded-full p-1 text-muted-foreground"
              onClick={() =>
                setVideo((v) => {
                  if (v) URL.revokeObjectURL(v.url);
                  return null;
                })
              }
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <div className="block text-xs text-muted-foreground">
          Descrição do item (fale ou digite)
          <div className="relative mt-1">
            <Textarea
              rows={3}
              className="rounded-2xl"
              value={fala}
              onChange={(e) => setFala(e.target.value)}
              placeholder="Ex.: tanque inox 316, uns 5 mil litros, com agitador, funcionando, tem dois iguais"
            />
          </div>
          {gravando && <span className="mt-1 block text-[#E11D48]">Gravando… toque no botão para parar</span>}
        </div>
      </div>

      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-border bg-card p-3 pb-[calc(0.75rem+var(--sa-bottom))]">
        <Button type="button" variant="outline" className="flex-1 rounded-2xl" onClick={limpar}>
          Limpar
        </Button>
        <Button type="button" className="flex-[2] rounded-2xl" onClick={() => void proximoComCamera()}>
          Próximo item →
        </Button>
        <button type="button" className="w-full pt-1 text-sm font-semibold text-primary" onClick={() => void finalizar()}>
          Finalizar inventário
        </button>
      </div>
    </div>
  );
}

/** Câmera dentro do app: fica aberta e cada toque no botão branco é uma foto, na hora. */
/** Moldura 4:3 deitada, centralizada, com 8 px de margem: é o recorte que vai para o site. */
function moldura(cw: number, ch: number) {
  const w = Math.max(1, Math.min(cw - 16, ((ch - 16) * 4) / 3));
  const h = (w * 3) / 4;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

function MolduraSite() {
  const ref = useRef<HTMLDivElement>(null);
  const [m, setM] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setM(moldura(el.clientWidth, el.clientHeight));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      {m && (
        <>
          <div className="absolute inset-x-0 top-0 bg-black/65" style={{ height: m.y }} />
          <div className="absolute inset-x-0 bottom-0 bg-black/65" style={{ height: m.y }} />
          <div className="absolute rounded-md border-2 border-white/90" style={{ left: m.x, top: m.y, width: m.w, height: m.h }} />
          <p className="absolute inset-x-0 text-center text-xs text-white/85" style={{ top: m.y + m.h + 10 }}>
            O que está no quadro é o que aparece no site
          </p>
        </>
      )}
    </div>
  );
}

function CameraRapida({
  fotos,
  max,
  onFoto,
  onRemover,
  onGaleria,
  onCameraDoCelular,
  onFechar,
}: {
  fotos: { url: string }[];
  max: number;
  onFoto: (b: Blob) => void;
  onRemover: (i: number) => void;
  onGaleria: () => void;
  onCameraDoCelular: () => void;
  onFechar: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [falhou, setFalhou] = useState(false);
  const [flash, setFlash] = useState(false);
  const cheio = fotos.length >= max;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let vivo = true;
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      .then((s) => {
        if (!vivo) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => undefined);
        }
      })
      .catch(() => setFalhou(true));
    return () => {
      vivo = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const bater = () => {
    const v = video.current;
    if (!v || !v.videoWidth || cheio) return;
    // Recorta exatamente a moldura 4:3 (o que aparece no site). O vídeo está em "cover":
    // converte o retângulo da tela para os pixels da câmera.
    const cw = v.clientWidth, ch = v.clientHeight;
    const s = Math.max(cw / v.videoWidth, ch / v.videoHeight);
    const offX = (v.videoWidth * s - cw) / 2, offY = (v.videoHeight * s - ch) / 2;
    const m = moldura(cw, ch);
    const sx = (m.x + offX) / s, sy = (m.y + offY) / s, sw = m.w / s, sh = m.h / s;
    // Congela o quadro na hora; a compressão roda em seguida, sem travar o próximo toque.
    const k = Math.min(1, 1600 / sw);
    const c = document.createElement("canvas");
    c.width = Math.round(sw * k);
    c.height = Math.round(sh * k);
    c.getContext("2d")!.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 120);
    navigator.vibrate?.(30);
    c.toBlob((b) => b && onFoto(b), "image/jpeg", 0.82);
  };

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 px-4 pb-3 pt-[calc(0.75rem+var(--sa-top))]">
        <button type="button" aria-label="Fechar câmera" onClick={onFechar} className="p-1">
          <X className="h-7 w-7" />
        </button>
        <span className="min-w-0 flex-1 text-center">
          <span className="block font-semibold">{cheio ? `${max} fotos (máximo)` : `Foto ${fotos.length + 1} de ${max}`}</span>
          <span className="block text-xs opacity-80">{cheio ? "Toque em Pronto" : GUIA[Math.min(fotos.length, 3)]}</span>
        </span>
        <span className="w-9" />
      </div>

      <div className="relative min-h-0 flex-1">
        {falhou ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            <p>Não foi possível abrir a câmera aqui.</p>
            <Button type="button" className="rounded-2xl" onClick={onCameraDoCelular}>
              <Camera className="h-4 w-4" /> Usar a câmera do celular
            </Button>
          </div>
        ) : (
          <video ref={video} playsInline muted autoPlay className="h-full w-full object-cover" />
        )}
        {!falhou && <MolduraSite />}
        {flash && <div className="pointer-events-none absolute inset-0 bg-white/70" />}
      </div>

      <div className="space-y-3 px-4 pb-[calc(1rem+var(--sa-bottom))] pt-3">
        <div className="flex h-16 gap-2 overflow-x-auto">
          {fotos.map((f, i) => (
            <div key={f.url} className="relative h-16 w-16 shrink-0">
              <img src={f.url} alt="" className="h-16 w-16 rounded-xl object-cover" />
              <button
                type="button"
                aria-label="Apagar foto"
                className="absolute -right-1 -top-1 rounded-full bg-black/80 p-0.5"
                onClick={() => onRemover(i)}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <button type="button" onClick={onGaleria} disabled={cheio} className="w-24 text-sm font-medium disabled:opacity-40">
            Galeria
          </button>
          <button
            type="button"
            aria-label="Tirar foto"
            onPointerDown={bater}
            disabled={cheio || falhou}
            className="grid h-20 w-20 place-items-center rounded-full border-4 border-white disabled:opacity-40"
          >
            <span className="h-16 w-16 rounded-full bg-white active:scale-90" />
          </button>
          <Button type="button" className="w-24 rounded-full" onClick={onFechar}>
            Pronto ({fotos.length})
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Gravador de vídeo próprio: pede a melhor resolução que a câmera traseira der (até 4K) e grava
 * com taxa alta. A câmera do sistema, chamada pelo app, reduz a qualidade — por isso este gravador.
 */
function GravadorVideo({
  onPronto,
  onCameraDoCelular,
  onFechar,
}: {
  onPronto: (b: Blob, segundos: number, qualidade: string) => void;
  onCameraDoCelular: () => void;
  onFechar: () => void;
}) {
  const tela = useRef<HTMLVideoElement>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const gravador = useRef<MediaRecorder | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const inicio = useRef(0);
  const [falhou, setFalhou] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [qualidade, setQualidade] = useState("");

  useEffect(() => {
    let vivo = true;
    navigator.mediaDevices
      .getUserMedia({
        audio: true,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } },
      })
      .then((s) => {
        if (!vivo) return s.getTracks().forEach((t) => t.stop());
        fluxo.current = s;
        const cfg = s.getVideoTracks()[0]?.getSettings();
        const lado = Math.min(cfg?.width ?? 0, cfg?.height ?? 0);
        setQualidade(lado >= 2000 ? "4K" : lado >= 1000 ? "Full HD" : lado >= 700 ? "HD" : lado ? `${lado}p` : "");
        if (tela.current) {
          tela.current.srcObject = s;
          void tela.current.play().catch(() => undefined);
        }
      })
      .catch(() => setFalhou(true));
    return () => {
      vivo = false;
      gravador.current?.state === "recording" && gravador.current.stop();
      fluxo.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!gravando) return;
    const t = window.setInterval(() => setSegundos(Math.round((Date.now() - inicio.current) / 1000)), 250);
    return () => window.clearInterval(t);
  }, [gravando]);

  const iniciar = () => {
    const s = fluxo.current;
    if (!s) return;
    const tipo = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=h264", "video/webm"].find((t) => MediaRecorder.isTypeSupported?.(t));
    const cfg = s.getVideoTracks()[0]?.getSettings();
    const lado = Math.min(cfg?.width ?? 0, cfg?.height ?? 0);
    // Taxa alta para não perder detalhe (plaquetas, soldas): 4K 35 Mbps, Full HD 16 Mbps, abaixo 8 Mbps.
    const bps = lado >= 2000 ? 35_000_000 : lado >= 1000 ? 16_000_000 : 8_000_000;
    let g: MediaRecorder;
    try {
      g = new MediaRecorder(s, { ...(tipo ? { mimeType: tipo } : {}), videoBitsPerSecond: bps, audioBitsPerSecond: 128_000 });
    } catch {
      g = new MediaRecorder(s);
    }
    pedacos.current = [];
    g.ondataavailable = (e) => e.data.size && pedacos.current.push(e.data);
    g.onstop = () => {
      const blob = new Blob(pedacos.current, { type: (g.mimeType || tipo || "video/mp4").split(";")[0] });
      if (blob.size) onPronto(blob, Math.round((Date.now() - inicio.current) / 1000), qualidade);
    };
    g.start(1000);
    gravador.current = g;
    inicio.current = Date.now();
    setSegundos(0);
    setGravando(true);
    navigator.vibrate?.(30);
  };

  const parar = () => {
    setGravando(false);
    navigator.vibrate?.(30);
    gravador.current?.stop();
  };

  const tempo = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 px-4 pb-3 pt-[calc(0.75rem+var(--sa-top))]">
        <button type="button" aria-label="Fechar câmera" onClick={onFechar} disabled={gravando} className="p-1 disabled:opacity-40">
          <X className="h-7 w-7" />
        </button>
        <span className="min-w-0 flex-1 text-center">
          {gravando ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-[#E11D48] px-3 py-1 font-semibold tabular-nums">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> {tempo}
            </span>
          ) : (
            <>
              <span className="block font-semibold">Vídeo do item</span>
              <span className="block text-xs opacity-80">Recomendado: até 1 min · mostre o equipamento em volta e a plaqueta</span>
            </>
          )}
        </span>
        <span className="w-9 text-right text-xs font-semibold opacity-80">{qualidade}</span>
      </div>

      <div className="relative min-h-0 flex-1">
        {falhou ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            <p>Não foi possível abrir a câmera aqui.</p>
            <Button type="button" className="rounded-2xl" onClick={onCameraDoCelular}>
              <Video className="h-4 w-4" /> Usar a câmera do celular
            </Button>
          </div>
        ) : (
          <video ref={tela} playsInline muted autoPlay className="h-full w-full object-cover" />
        )}
        {gravando && segundos >= 60 && (
          <p className="absolute inset-x-0 bottom-3 text-center text-xs">
            <span className="rounded-full bg-black/60 px-3 py-1">Passou de 1 min · pode continuar se precisar</span>
          </p>
        )}
      </div>

      <div className="flex items-center justify-center px-4 pb-[calc(1.5rem+var(--sa-bottom))] pt-5">
        <button
          type="button"
          aria-label={gravando ? "Parar gravação" : "Gravar"}
          onClick={() => (gravando ? parar() : iniciar())}
          disabled={falhou}
          className="grid h-20 w-20 place-items-center rounded-full border-4 border-white disabled:opacity-40"
        >
          <span className={cn("bg-[#E11D48] transition-all", gravando ? "h-8 w-8 rounded-lg" : "h-16 w-16 rounded-full")} />
        </button>
      </div>
    </div>
  );
}

const STATUS_ITEM: Record<string, { rotulo: string; classe: string }> = {
  pronto: { rotulo: "Pronto", classe: "bg-[#DCFCE7] text-[#1F7A4D]" },
  conferir: { rotulo: "Conferir", classe: "bg-[#FFF4E0] text-[#8A5300]" },
  processando: { rotulo: "IA lendo…", classe: "bg-primary-soft text-primary-deep" },
};

const CAMPOS_IA: [string, string][] = [
  ["titulo", "Título"],
  ["tipo", "Tipo"],
  ["fabricante", "Fabricante"],
  ["modelo", "Modelo"],
  ["numero_serie", "Nº de série"],
  ["ano", "Ano"],
  ["capacidade", "Capacidade"],
  ["potencia", "Potência"],
  ["tensao", "Tensão"],
  ["material", "Material"],
  ["estado", "Estado"],
  ["condicao", "Condição"],
  ["observacoes", "Observações"],
];

type DetalheItem = { item: Record<string, unknown>; fotos: string[]; areas: { id: string; nome: string }[] };

/** Itens já coletados neste inventário (só visualização; editar e precificar fica no painel). */
/** Onde está o vídeo do item: na fila, subindo ou já no YouTube (com link). */
function StatusVideo({ item }: { item: Record<string, unknown> }) {
  const st = String(item.video_status);
  const id = item.video_youtube_id ? String(item.video_youtube_id) : null;
  if (st === "youtube" && id)
    return (
      <a
        href={`https://youtu.be/${id}`}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-3 text-sm font-semibold text-graphite"
      >
        <Youtube className="h-5 w-5 text-[#FF0000]" /> Vídeo no YouTube · abrir
      </a>
    );
  const texto = st === "enviando" ? "Enviando o vídeo para o YouTube…" : st === "erro" ? "O YouTube recusou o vídeo" : "Vídeo na fila para o YouTube";
  return (
    <p className="flex items-start gap-2 rounded-2xl border border-border bg-surface p-3 text-sm text-metal">
      <Youtube className="mt-0.5 h-5 w-5 shrink-0 text-[#FF0000]" />
      <span>
        {texto}
        {item.video_erro ? <span className="block text-xs">{String(item.video_erro)}</span> : null}
      </span>
    </p>
  );
}

/** Ficha do item no app: dá para corrigir o que a IA leu e confirmar, sem ir ao painel (preços ficam no painel). */
function FichaEditavel({ item, onSalvo }: { item: Record<string, unknown>; onSalvo: (confirmou: boolean) => void }) {
  const fnSalvar = useServerFn(salvarItem);
  const duvida = new Set((item.conferir as string[] | null) ?? []);
  const [d, setD] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const [k] of CAMPOS_IA) o[k] = item[k] == null ? "" : String(item[k]);
    o.quantidade = String(item.quantidade ?? 1);
    return o;
  });
  const [salvando, setSalvando] = useState<false | "salvar" | "confirmar">(false);
  const salvar = async (confirmar: boolean) => {
    setSalvando(confirmar ? "confirmar" : "salvar");
    try {
      await fnSalvar({ data: { id: String(item.id), campos: d, confirmar } });
      toast.success(confirmar ? "Item confirmado." : "Salvo.");
      onSalvo(confirmar);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };
  const opcoes: Record<string, [string, string][]> = {
    estado: [["", "—"], ["funcionando", "Funcionando"], ["parado", "Parado"], ["sucata", "Sucata"]],
    condicao: [["", "—"], ["usado", "Usado"], ["novo", "Novo"]],
  };
  return (
    <div>
      <p className="mb-2 font-semibold text-graphite">Ficha do item</p>
      <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        {[...CAMPOS_IA, ["quantidade", "Quantidade"] as [string, string]].map(([k, rotulo]) => (
          <label key={k} className={cn("block rounded-xl text-xs text-metal", duvida.has(k) && "bg-[#FFF4E0] p-2")}>
            {rotulo}
            {duvida.has(k) && <b className="ml-1 text-[#8A5300]">· conferir</b>}
            {opcoes[k] ? (
              <select
                className="mt-1 h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-graphite"
                value={d[k] ?? ""}
                onChange={(e) => setD({ ...d, [k]: e.target.value })}
              >
                {opcoes[k]!.map(([v, r]) => (
                  <option key={v} value={v}>
                    {r}
                  </option>
                ))}
              </select>
            ) : k === "observacoes" ? (
              <Textarea rows={3} className="mt-1 rounded-xl" value={d[k] ?? ""} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
            ) : (
              <Input
                className="mt-1 rounded-xl"
                inputMode={k === "quantidade" || k === "ano" ? "numeric" : undefined}
                value={d[k] ?? ""}
                onChange={(e) => setD({ ...d, [k]: e.target.value })}
              />
            )}
          </label>
        ))}
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="outline" className="flex-1 rounded-2xl" disabled={!!salvando} onClick={() => void salvar(false)}>
            {salvando === "salvar" && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
          </Button>
          <Button type="button" className="flex-1 rounded-2xl" disabled={!!salvando} onClick={() => void salvar(true)}>
            {salvando === "confirmar" && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar item
          </Button>
        </div>
      </div>
    </div>
  );
}

function TelaItens({
  id,
  nome,
  sub,
  online,
  pendentes,
  onNovo,
  onEmpresa,
}: {
  id: string;
  nome: string;
  sub: string;
  online: boolean;
  pendentes: number;
  onNovo: () => void;
  onEmpresa: () => void;
}) {
  const fnInv = useServerFn(getInventario);
  const fnItem = useServerFn(getItem);
  const [dados, setDados] = useState<{ itens: ItemLista[]; areas: { id: string; nome: string }[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState<ItemLista | null>(null);
  const [detalhe, setDetalhe] = useState<DetalheItem | null>(null);

  const carregar = useCallback(async () => {
    if (!navigator.onLine) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await fnInv({ data: { id } });
      setDados({ itens: r.itens, areas: r.areas });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }, [fnInv, id]);

  // Atualiza ao abrir, quando termina de subir um item e enquanto a IA estiver lendo.
  useEffect(() => {
    void carregar();
  }, [carregar, pendentes, online]);
  const lendo = dados?.itens.some((i) => i.status === "processando") ?? false;
  useEffect(() => {
    if (!lendo) return;
    const t = window.setInterval(() => void carregar(), 8000);
    return () => window.clearInterval(t);
  }, [lendo, carregar]);

  const abrir = (it: ItemLista) => {
    setAberto(it);
    setDetalhe(null);
    fnItem({ data: { id: it.id } })
      .then((r) => setDetalhe(r as unknown as DetalheItem))
      .catch((e) => toast.error((e as Error).message));
  };

  const nomeArea = (areaId: string | null) => dados?.areas.find((a) => a.id === areaId)?.nome ?? "Sem área";

  if (aberto) {
    const st = STATUS_ITEM[aberto.status] ?? STATUS_ITEM.conferir!;
    const it = detalhe?.item;
    const campos = it ? CAMPOS_IA.filter(([k]) => it[k] != null && String(it[k]).trim() !== "") : [];
    return (
      <div className="flex min-h-[100dvh] flex-col bg-background">
        <div className="flex items-center gap-3 bg-[#1E2533] px-4 py-3 text-white">
          <button type="button" aria-label="Voltar" onClick={() => setAberto(null)}>
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{aberto.codigo}</span>
            <span className="block truncate text-xs opacity-80">
              {nomeArea(aberto.area_id)} · {st.rotulo}
            </span>
          </span>
        </div>
        <div className="flex-1 space-y-4 p-4">
          {!detalhe ? (
            <Loader2 className="mx-auto mt-8 h-6 w-6 animate-spin text-metal" />
          ) : (
            <>
              {detalhe.fotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {detalhe.fotos.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer">
                      <img src={u} alt="" className="aspect-square w-full rounded-2xl object-cover" />
                    </a>
                  ))}
                </div>
              )}
              {it?.video_status ? <StatusVideo item={it} /> : null}
              {aberto.status === "processando" && (
                <p className="rounded-2xl bg-primary-soft p-3 text-sm text-primary-deep">A IA ainda está lendo este item. Volte em alguns segundos.</p>
              )}
              {aberto.status === "conferir" && !campos.length && (
                <p className="rounded-2xl bg-[#FFF4E0] p-3 text-sm text-[#8A5300]">
                  {it?.ia
                    ? `A IA não conseguiu ler este item${it.ia_erro ? ` (${String(it.ia_erro)})` : ""}. Confira no painel.`
                    : "A IA ainda não leu este item. A leitura é feita pela administradora no painel; você pode preencher a ficha abaixo."}
                </p>
              )}
              {it && (
                <FichaEditavel
                  key={String(it.id) + String(it.updated_at ?? "")}
                  item={it}
                  onSalvo={(confirmou) => {
                    if (confirmou) setAberto((a) => (a ? { ...a, status: "pronto" } : a));
                    void carregar();
                    abrir(aberto);
                  }}
                />
              )}
              {it?.fala ? (
                <div>
                  <p className="mb-2 font-semibold text-graphite">Sua descrição falada</p>
                  <p className="rounded-2xl border border-border bg-surface p-3 text-sm text-metal">“{String(it.fala)}”</p>
                </div>
              ) : null}
              <p className="pt-2 text-center text-xs text-metal">Preços continuam no painel.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const itens = dados?.itens ?? [];
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <div className="flex items-center gap-3 bg-[#1E2533] px-4 py-3 text-white">
        <Link to="/app" aria-label="Voltar para os inventários">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{nome}</span>
          {sub && <span className="block truncate text-xs opacity-80">{sub}</span>}
        </span>
        <button type="button" aria-label="Dados da empresa" className="rounded-full p-1 opacity-80" onClick={onEmpresa}>
          <Building2 className="h-5 w-5" />
        </button>
      </div>

      {(!online || pendentes > 0) && (
        <div className={cn("flex items-center gap-2 px-4 py-2 text-xs", online ? "bg-primary-soft text-primary-deep" : "bg-[#FFF4E0] text-[#8A5300]")}>
          {!online && <CloudOff className="h-4 w-4" />}
          {online
            ? `Enviando ${pendentes} ${pendentes === 1 ? "item" : "itens"} do celular…`
            : `Sem internet${pendentes ? ` · ${pendentes} ${pendentes === 1 ? "item guardado" : "itens guardados"} no celular` : ""} · a lista aparece quando voltar o sinal`}
        </div>
      )}

      <div className="flex-1 space-y-3 p-4">
        <div>
          <p className="text-xl font-semibold text-graphite">
            {dados ? `${itens.length} ${itens.length === 1 ? "item" : "itens"}` : "Itens"}
          </p>
          {dados && itens.length > 0 ? (
            <>
              <p className="text-xs text-metal">
                {itens.filter((i) => i.status === "pronto").length} de {itens.length} prontos · toque num item para ver e editar
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(100 * itens.filter((i) => i.status === "pronto").length) / itens.length}%` }} />
              </div>
            </>
          ) : (
            <p className="text-xs text-metal">Toque num item para ver as fotos e editar.</p>
          )}
        </div>
        {erro && <p className="rounded-2xl bg-muted p-3 text-sm text-destructive">{erro}</p>}
        {!dados && carregando && <Loader2 className="mx-auto h-6 w-6 animate-spin text-metal" />}
        {dados && itens.length === 0 && (
          <p className="rounded-2xl bg-muted p-4 text-sm text-metal">Nenhum item ainda. Toque em "+ Novo item" para começar.</p>
        )}
        {/* Galeria 2 por linha; foto em 4:3, igual aparece no site */}
        <ul className="grid grid-cols-2 gap-2.5">
          {itens.map((it) => {
            const st = STATUS_ITEM[it.status] ?? STATUS_ITEM.conferir!;
            return (
              <li key={it.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => abrir(it)}
                  className="block w-full overflow-hidden rounded-2xl border border-border bg-surface text-left active:border-primary"
                >
                  <span className="relative block aspect-[4/3] bg-muted">
                    {it.capa ? (
                      <img src={it.capa} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full place-items-center">
                        <Camera className="h-6 w-6 text-metal" />
                      </span>
                    )}
                    <span className={cn("absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold", st.classe)}>{st.rotulo}</span>
                  </span>
                  <span className="block px-2.5 py-2">
                    <span className="block truncate text-[11px] text-metal">
                      {it.codigo} · {nomeArea(it.area_id)}
                    </span>
                    <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-graphite">
                      {it.titulo || (it.status === "processando" ? "IA lendo…" : "Sem nome")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="sticky bottom-0 space-y-1 border-t border-border bg-surface p-3 pb-[calc(0.75rem+var(--sa-bottom))]">
        <Button type="button" className="h-12 w-full rounded-2xl text-base" onClick={onNovo}>
          <Plus className="h-5 w-5" /> Novo item
        </Button>
        <Link to="/app" className="block w-full pt-1 text-center text-sm font-semibold text-primary">
          Finalizar inventário
        </Link>
      </div>
    </div>
  );
}

const hojeIso = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

/** Primeira tela do inventário: dados da empresa (nada obrigatório). O CEP preenche o endereço. */
function TelaEmpresa({
  nome,
  inicial,
  onPular,
  onSalvar,
}: {
  nome: string;
  inicial: DadosEmpresa | null;
  onPular: () => void;
  onSalvar: (dados: DadosEmpresa) => Promise<void>;
}) {
  const [d, setD] = useState({
    empresa: inicial?.empresa ?? "",
    cep: (inicial?.cep ?? "").replace(/^(\d{5})(\d{3})$/, "$1-$2"),
    numero: "",
    endereco: inicial?.endereco ?? "",
    cidade: inicial?.cidade ?? "",
    estado: inicial?.estado ?? "",
    responsavel: inicial?.responsavel ?? "",
    telefone: inicial?.telefone ?? "",
    data_visita: inicial?.data_visita ?? hojeIso(),
  });
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const muda = (k: keyof typeof d) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));

  const buscarCep = async (valor: string) => {
    const digitos = valor.replace(/\D/g, "");
    if (digitos.length !== 8 || !navigator.onLine) return;
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${digitos}/json/`);
      const j = (await r.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
      if (j.erro) {
        toast.error("CEP não encontrado.");
        return;
      }
      setD((x) => ({
        ...x,
        endereco: [j.logradouro, j.bairro].filter(Boolean).join(" – "),
        cidade: j.localidade ?? x.cidade,
        estado: j.uf ?? x.estado,
      }));
    } catch {
      /* sem resposta: preenche à mão */
    } finally {
      setBuscandoCep(false);
    }
  };

  const salvar = async () => {
    setSalvando(true);
    const numero = d.numero.trim();
    const endereco = numero
      ? d.endereco.includes(" – ")
        ? d.endereco.replace(" – ", `, ${numero} – `)
        : `${d.endereco}, ${numero}`
      : d.endereco;
    await onSalvar({
      empresa: d.empresa.trim() || null,
      cep: d.cep.replace(/\D/g, "") || null,
      endereco: endereco.trim() || null,
      cidade: d.cidade.trim() || null,
      estado: d.estado.trim().toUpperCase() || null,
      responsavel: d.responsavel.trim() || null,
      telefone: d.telefone.trim() || null,
      data_visita: d.data_visita || null,
    });
    setSalvando(false);
  };

  const campo = (rotulo: string, conteudo: ReactNode, largo = false) => (
    <label className={cn("block text-xs text-metal", largo && "col-span-2")}>
      {rotulo}
      <div className="mt-1">{conteudo}</div>
    </label>
  );

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <div className="flex items-center gap-2 bg-[#1E2533] px-4 py-3 text-white">
        <Link to="/app" aria-label="Fechar">
          <X className="h-5 w-5" />
        </Link>
        <span className="min-w-0 flex-1 truncate font-semibold">{nome}</span>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <h1 className="mb-3 text-lg font-semibold text-graphite">Dados da empresa</h1>
        <div className="grid grid-cols-2 gap-2">
          {campo("Empresa", <Input className="h-10 rounded-2xl" placeholder="Ex.: Indústria XYZ Ltda" value={d.empresa} onChange={muda("empresa")} />, true)}
          {campo(
            "CEP",
            <Input
              className="h-10 rounded-2xl"
              inputMode="numeric"
              placeholder="00000-000"
              value={d.cep}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 8);
                const f = v.length > 5 ? `${v.slice(0, 5)}-${v.slice(5)}` : v;
                setD((x) => ({ ...x, cep: f }));
                if (v.length === 8) void buscarCep(v);
              }}
            />,
          )}
          {campo("Número", <Input className="h-10 rounded-2xl" placeholder="Nº" value={d.numero} onChange={muda("numero")} />)}
          {campo(
            "Endereço",
            <div className="relative">
              <Input className="h-10 rounded-2xl" placeholder="Preenchido pelo CEP" value={d.endereco} onChange={muda("endereco")} />
              {buscandoCep && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-metal" />}
            </div>,
            true,
          )}
          {campo("Cidade", <Input className="h-10 rounded-2xl" value={d.cidade} onChange={muda("cidade")} />)}
          {campo("UF", <Input className="h-10 rounded-2xl" maxLength={2} value={d.estado} onChange={muda("estado")} />)}
          {campo("Responsável no local", <Input className="h-10 rounded-2xl" placeholder="Nome" value={d.responsavel} onChange={muda("responsavel")} />)}
          {campo("Telefone", <Input className="h-10 rounded-2xl" inputMode="tel" placeholder="(00) 00000-0000" value={d.telefone} onChange={muda("telefone")} />)}
          {campo("Data da visita", <Input className="h-10 rounded-2xl" type="date" value={d.data_visita} onChange={muda("data_visita")} />, true)}
        </div>
      </div>
      <div className="sticky bottom-0 flex gap-2 border-t border-border bg-surface p-3 pb-[calc(0.75rem+var(--sa-bottom))]">
        <Button type="button" variant="outline" className="flex-1 rounded-2xl" onClick={onPular}>
          Pular
        </Button>
        <Button type="button" className="flex-[2] rounded-2xl" disabled={salvando} onClick={() => void salvar()}>
          {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Começar coleta →
        </Button>
      </div>
    </div>
  );
}
