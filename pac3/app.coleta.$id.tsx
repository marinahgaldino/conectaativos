import { useEffect, useRef, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Building2, Camera, CheckCircle2, CloudOff, Loader2, Mic, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useEnvioInventario } from "@/components/inventario/envio";
import { addArea, appInventarios, salvarDadosEmpresa } from "@/lib/inventario.functions";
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

const GUIA = ["Foto geral do equipamento", "Foto da plaqueta de identificação", "Detalhe (motor, painel, conexões)", "Outro detalhe"];

function ColetaPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const fnLista = useServerFn(appInventarios);
  const [cache, setCache] = useState<ReturnType<typeof lerCache>>(null);
  const envio = useEnvioInventario();
  const fnEmpresa = useServerFn(salvarDadosEmpresa);
  const fnArea = useServerFn(addArea);
  // Primeira tela: dados da empresa (uma vez por abertura do inventário).
  const [etapa, setEtapa] = useState<"empresa" | "coleta">(() => {
    try {
      return sessionStorage.getItem(`conecta-empresa-vista-${id}`) ? "coleta" : "empresa";
    } catch {
      return "coleta";
    }
  });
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
      [...lista].slice(0, 6 - fotos.length).map(async (f) => {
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
  };

  const proximo = async (): Promise<boolean> => {
    if (gravando) {
      parar();
      await new Promise((r) => setTimeout(r, 400)); // fecha o áudio
    }
    if (!fotos.length && !fala.trim()) {
      toast.error("Tire ao menos uma foto ou fale algo sobre o item.");
      return false;
    }
    try {
      await guardarItem({ inventarioId: id, areaId, fotos: fotos.map((f) => f.blob), audio: audio.current, fala, criadoEm: Date.now(), tentativas: 0 });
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

  const finalizar = async () => {
    if (fotos.length || fala.trim()) {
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
            sessionStorage.setItem(`conecta-empresa-vista-${id}`, "1");
          } catch {
            /* ignora */
          }
          setEtapa("coleta");
        }}
        onSalvar={async (dados) => {
          const atual = lerCache(id);
          if (atual) {
            salvarCache({ ...atual, ...dados });
            setCache(lerCache(id));
          }
          try {
            sessionStorage.setItem(`conecta-empresa-vista-${id}`, "1");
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
          setEtapa("coleta");
        }}
      />
    );

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <div className="flex items-center gap-2 bg-[#1E2533] px-4 py-3 text-white">
        <Link to="/app" aria-label="Fechar" onClick={parar}>
          <X className="h-5 w-5" />
        </Link>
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
        <label className="flex items-center gap-2 text-sm text-metal">
          Área:
          <select
            className="flex-1 rounded-2xl border border-input bg-surface px-3 py-2 font-semibold text-graphite"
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

        <div className="block text-xs text-metal">
          Descrição do item (fale ou digite)
          <div className="relative mt-1">
            <Textarea
              rows={3}
              className="rounded-2xl pr-14"
              value={fala}
              onChange={(e) => setFala(e.target.value)}
              placeholder="Ex.: tanque inox 316, uns 5 mil litros, com agitador, funcionando, tem dois iguais"
            />
            <button
              type="button"
              onClick={() => (gravando ? parar() : void iniciar())}
              className={cn("absolute bottom-2 right-2 grid h-10 w-10 place-items-center rounded-full bg-[#E11D48] text-white", gravando && "animate-pulse ring-4 ring-[#E11D48]/25")}
              aria-label={gravando ? "Parar" : "Falar"}
            >
              {gravando ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
            </button>
          </div>
          {gravando && <span className="mt-1 block text-[#E11D48]">Gravando… toque no botão para parar</span>}
        </div>
      </div>

      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-border bg-surface p-3">
        <Button type="button" variant="outline" className="flex-1 rounded-2xl" onClick={limpar}>
          Limpar
        </Button>
        <Button type="button" className="flex-[2] rounded-2xl" onClick={() => void proximo()}>
          Próximo item →
        </Button>
        <button type="button" className="w-full pt-1 text-sm font-semibold text-primary" onClick={() => void finalizar()}>
          Finalizar inventário
        </button>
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
      <div className="sticky bottom-0 flex gap-2 border-t border-border bg-surface p-3">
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
