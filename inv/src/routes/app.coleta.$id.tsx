import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Camera, CloudOff, Mic, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useEnvioInventario } from "@/components/inventario/envio";
import { appInventarios } from "@/lib/inventario.functions";
import { guardarItem, lerCache, registrarModoOffline, salvarListaCache, sessaoGuardada } from "@/lib/inventario-offline";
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
      { rel: "manifest", href: "/manifest.webmanifest" },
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

const GUIA = ["Foto geral do equipamento", "Foto da plaqueta de identificação", "Detalhe (motor, painel, conexões)", "Outro detalhe"];

function ColetaPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const fnLista = useServerFn(appInventarios);
  const [cache, setCache] = useState<ReturnType<typeof lerCache>>(null);
  const envio = useEnvioInventario();

  useEffect(() => {
    const s = sessaoGuardada();
    if (!s) {
      void navigate({ to: "/app" });
      return;
    }
    setCache(lerCache(id));
    registrarModoOffline(["/app"]);
    // Com sinal, atualiza as áreas (podem ter sido criadas no painel).
    if (navigator.onLine)
      fnLista()
        .then((r) => {
          salvarListaCache({ userId: s.userId, nome: r.nome, papel: r.papel, atualizadoEm: Date.now(), inventarios: r.inventarios });
          setCache(lerCache(id));
        })
        .catch(() => undefined);
  }, [id, fnLista, navigate]);

  const nome = cache?.nome ?? "Inventário";
  const areas = cache?.areas ?? [];

  const [areaId, setAreaId] = useState<string | null>(null);
  useEffect(() => {
    if (areaId === null && areas[0]) setAreaId(areas[0].id);
  }, [areas, areaId]);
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

  const addFoto = async (lista: FileList | null) => {
    if (!lista) return;
    const novas = await Promise.all(
      [...lista].slice(0, 6 - fotos.length).map(async (f) => {
        const blob = await comprimir(f);
        return { blob, url: URL.createObjectURL(blob) };
      }),
    );
    setFotos((x) => [...x, ...novas]);
  };

  const iniciar = async () => {
    falaBase.current = fala ? `${fala} ` : "";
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
  };

  const proximo = async () => {
    if (gravando) {
      parar();
      await new Promise((r) => setTimeout(r, 400)); // fecha o áudio
    }
    if (!fotos.length && !fala.trim()) {
      toast.error("Tire ao menos uma foto ou fale algo sobre o item.");
      return;
    }
    try {
      await guardarItem({ inventarioId: id, areaId, fotos: fotos.map((f) => f.blob), audio: audio.current, fala, criadoEm: Date.now(), tentativas: 0 });
    } catch {
      toast.error("Não consegui guardar no celular (memória cheia?). O item não foi salvo.");
      return;
    }
    setContador((c) => c + 1);
    limpar();
    void envio.contar();
    void envio.drenar();
    toast.success(navigator.onLine ? "Item salvo." : "Item guardado no celular. Envia quando voltar a internet.");
  };

  useEffect(() => () => parar(), []);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <div className="flex items-center gap-2 bg-[#1E2533] px-4 py-3 text-white">
        <Link to="/app" aria-label="Fechar" onClick={parar}>
          <X className="h-5 w-5" />
        </Link>
        <span className="min-w-0 flex-1 truncate font-semibold">{nome}</span>
        <span className="text-xs opacity-80">{contador} nesta sessão</span>
      </div>

      {(!envio.online || envio.pendentes > 0) && (
        <div className={cn("flex items-center gap-2 px-4 py-2 text-xs", envio.online ? "bg-primary-soft text-primary-deep" : "bg-[#FFF4E0] text-[#8A5300]")}>
          {!envio.online && <CloudOff className="h-4 w-4" />}
          {envio.online
            ? `Enviando ${envio.pendentes} ${envio.pendentes === 1 ? "item" : "itens"}…`
            : `Sem internet · ${envio.pendentes} ${envio.pendentes === 1 ? "item guardado" : "itens guardados"} no celular`}
        </div>
      )}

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
          <span className="text-sm font-semibold">{fotos.length >= 6 ? "Máximo de 6 fotos" : GUIA[Math.min(fotos.length, 3)]}</span>
          <span className="text-xs opacity-70">Foto {Math.min(fotos.length + 1, 6)} · toque para fotografar</span>
        </button>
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
            className={cn("flex h-20 w-20 items-center justify-center rounded-full bg-[#E11D48] text-white shadow-lg", gravando && "animate-pulse ring-8 ring-[#E11D48]/20")}
            aria-label={gravando ? "Parar" : "Falar"}
          >
            {gravando ? <Square className="h-8 w-8" /> : <Mic className="h-9 w-9" />}
          </button>
          <span className="text-center text-xs text-metal">
            {gravando
              ? "Gravando… toque para parar"
              : envio.online
                ? "Toque e fale: tipo, tamanho, material, estado, quantidade"
                : "Sem internet: o áudio fica gravado. Para escrever, use o microfone do teclado no campo abaixo."}
          </span>
        </div>

        <label className="block text-xs text-metal">
          O que você falou (dá para corrigir ou digitar)
          <Textarea
            rows={3}
            className="mt-1 rounded-2xl"
            value={fala}
            onChange={(e) => setFala(e.target.value)}
            placeholder="Ex.: tanque inox 316, uns 5 mil litros, com agitador, funcionando, tem dois iguais"
          />
        </label>
      </div>

      <div className="sticky bottom-0 flex gap-2 border-t border-border bg-surface p-3">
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
