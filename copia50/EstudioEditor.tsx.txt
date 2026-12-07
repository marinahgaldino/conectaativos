import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { salvarArquivo } from "@/lib/salvar-arquivo";
import {
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Download,
  GripVertical,
  ImagePlus,
  Loader2,
  Lock,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import {
  getEquipmentById,
  getEquipmentPhotoUrls,
  listAdminEquipments,
} from "@/lib/equipments.functions";
import {
  FORMATOS,
  mapFormatos,
  MARGEM,
  desenharArte,
  dividirTitulo,
  estadoPadrao,
  nomeArquivo,
  textosDeslocamentoValido,
  type EstudioImagens,
  type EstudioState,
  type FormatoId,
  type FormatoState,
  type Enquadramento,
  FUNDO_PADRAO,
} from "@/lib/estudio";
import { FORMATOS_INDUSTRIAL, composicaoIndustrial, type PaletaIndustrial } from "@/lib/estudio-industrial";
import logoPadraoUrl from "@/assets/estudio-logo-conecta.png";
import marcaPadraoUrl from "@/assets/conecta-ativos-logo-central.png";
import { photoMayHaveBakedWatermark } from "@/lib/photo-watermark";
import { valorPreenchido } from "@/data/equipment";

const MODELO_KEY = "conecta-estudio-modelo-v1";

type AnuncioResumo = {
  id: string;
  titulo: string | null;
  fabricante: string | null;
  modelo: string | null;
  publicado: boolean;
};

interface ModeloSalvo {
  estado: EstudioState;
  logoDataUrl: string | null;
}

function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Falha ao carregar imagem"));
    img.src = src;
  });
}

async function aguardarFontes() {
  try {
    await Promise.all([
      document.fonts.load('400 26px Montserrat'),
      document.fonts.load('600 26px Montserrat'),
      document.fonts.load('500 25px Montserrat'),
      document.fonts.load('700 22px Montserrat'),
      document.fonts.load('800 58px Montserrat'),
    ]);
    await document.fonts.ready;
  } catch {
    // segue com as fontes disponíveis
  }
}

interface SecaoProps {
  titulo: string;
  aberta: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

function Secao({ titulo, aberta, onToggle, children }: SecaoProps) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card">
      <Button
        type="button"
        variant="ghost"
        onClick={onToggle}
        aria-expanded={aberta}
        className="h-auto min-h-12 w-full justify-between whitespace-normal rounded-xl px-4 py-3 text-left text-sm font-semibold text-foreground"
      >
        {titulo}
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${aberta ? "rotate-180" : ""}`} />
      </Button>
      {aberta && <div className="space-y-4 border-t border-border px-4 py-4">{children}</div>}
    </div>
  );
}

function Rotulo({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium text-muted-foreground">{children}</p>;
}

function ControleSlider({
  rotulo,
  valor,
  min,
  max,
  passo = 1,
  onChange,
  sufixo = "",
}: {
  rotulo: string;
  valor: number;
  min: number;
  max: number;
  passo?: number;
  onChange: (v: number) => void;
  sufixo?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Rotulo>{rotulo}</Rotulo>
        <span className="text-xs tabular-nums text-foreground">
          {valor}
          {sufixo}
        </span>
      </div>
      <Slider aria-label={rotulo} value={[valor]} min={min} max={max} step={passo} onValueChange={([v]) => onChange(v ?? min)} />
    </div>
  );
}

function AjusteFino({
  rotulo,
  valor,
  min,
  max,
  onChange,
}: {
  rotulo: string;
  valor: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <Rotulo>{rotulo}</Rotulo>
      <div className="flex items-center gap-1">
        <Button type="button" aria-label={`Diminuir ${rotulo.toLowerCase()}`} variant="outline" size="icon" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => onChange(Math.max(min, valor - 1))}>
          −
        </Button>
        <span className="w-10 text-center text-xs tabular-nums">{valor}px</span>
        <Button type="button" aria-label={`Aumentar ${rotulo.toLowerCase()}`} variant="outline" size="icon" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => onChange(Math.min(max, valor + 1))}>
          +
        </Button>
      </div>
    </div>
  );
}

function PosicaoVertical({ nome, valor, onChange, rotulo = "Posição vertical", max = 0.5 }: {
  max?: number | undefined;
  nome: string;
  valor: number;
  onChange: (valor: number) => void;
  rotulo?: string;
}) {
  return (
    <div className="space-y-2">
      <Rotulo>{rotulo}</Rotulo>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Subir ${nome}`} title={`Subir ${nome}`} disabled={valor <= -0.5} onClick={() => onChange(Math.max(-0.5, valor - 0.01))}>
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Slider aria-label={`Posição vertical — ${nome}`} value={[Math.round(valor * 100)]} min={-50} max={Math.round(max * 100)} step={1} onValueChange={([v]) => onChange((v ?? 0) / 100)} />
        <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Descer ${nome}`} title={`Descer ${nome}`} disabled={valor >= max} onClick={() => onChange(Math.min(max, valor + 0.01))}>
          <ArrowDown className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export function EstudioEditor() {
  const [estado, setEstado] = useState<EstudioState>(() => estadoPadrao());
  const [imagens, setImagens] = useState<EstudioImagens>({ foto: null, logo: null, marca: null });
  const [recortando, setRecortando] = useState(false);
  const recortes = useRef(new WeakMap<HTMLImageElement, Promise<HTMLImageElement>>());
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [fontesProntas, setFontesProntas] = useState(false);
  const [anuncios, setAnuncios] = useState<AnuncioResumo[]>([]);
  const [buscaAnuncio, setBuscaAnuncio] = useState("");
  const [anuncioId, setAnuncioId] = useState<string>("");
  const [carregandoAnuncio, setCarregandoAnuncio] = useState(false);
  const [fotosAnuncio, setFotosAnuncio] = useState<{ path: string; url: string }[]>([]);
  const [fotoAnuncioAtiva, setFotoAnuncioAtiva] = useState<string | null>(null);
  const [carregandoFotoAnuncio, setCarregandoFotoAnuncio] = useState<string | null>(null);
  const [exportando, setExportando] = useState<FormatoId | null>(null);
  const [temModelo, setTemModelo] = useState(false);
  const [secoes, setSecoes] = useState<Record<string, boolean>>({
    anuncio: true,
    foto: true,
    logos: false,
    titulo: true,
    itens: false,
    local: false,
    cores: false,
    modelos: false,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [blocoTopo, setBlocoTopo] = useState(0.7);

  const listarAnuncios = useServerFn(listAdminEquipments);
  const buscarAnuncio = useServerFn(getEquipmentById);
  const buscarFotos = useServerFn(getEquipmentPhotoUrls);

  const formato = estado.formato;
  const f = estado.formatos[formato];
  const dims = FORMATOS[formato];
  const industrial = estado.estilo === "industrial";
  const formatosDisponiveis = industrial ? FORMATOS_INDUSTRIAL : Object.keys(FORMATOS) as FormatoId[];
  const rotuloFormato = (id: FormatoId) => (industrial && id === "stories" ? "Story" : FORMATOS[id].rotulo);

  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const token = (nome: string) => css.getPropertyValue(`--studio-industrial-${nome}`).trim();
    const paletaIndustrial: PaletaIndustrial = {
      azul: token("blue"), cantoneira: token("corner"), texto: token("text"),
      escuro: token("dark"), fundoTopo: token("top"), fundoBase: token("base"),
      metal: token("metal"), azulComplementar: token("blue-secondary"), transparente: token("transparent"), sombra: token("shadow"),
    };
    setImagens((prev) => ({ ...prev, paletaIndustrial }));
  }, []);

  useEffect(() => {
    let vivo = true;
    setImagens((prev) => ({ ...prev, recorte: null }));
    const foto = imagens.foto;
    if (!industrial || !estado.recortarEquipamento || !foto || imagens.video) {
      setRecortando(false);
      return;
    }
    setRecortando(true);
    let trabalho = recortes.current.get(foto);
    if (!trabalho) {
      trabalho = (async () => {
        // Only called after hydration, on request; never evaluates ONNX during SSR.
        const { removeBackground } = await import("@imgly/background-removal");
        const canvas = document.createElement("canvas");
        const escala = Math.min(1, 1600 / Math.max(foto.naturalWidth, foto.naturalHeight));
        canvas.width = Math.round(foto.naturalWidth * escala);
        canvas.height = Math.round(foto.naturalHeight * escala);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Não foi possível preparar a foto.");
        ctx.drawImage(foto, 0, 0, canvas.width, canvas.height);
        const original = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!original) throw new Error("Não foi possível ler a foto.");
        const blob = await removeBackground(original, {
          device: "cpu", model: "isnet_quint8", proxyToWorker: false,
          output: { format: "image/png" },
        });
        const url = URL.createObjectURL(blob);
        try { return await carregarImagem(url); }
        finally { URL.revokeObjectURL(url); }
      })();
      recortes.current.set(foto, trabalho);
    }
    trabalho.then((recorte) => {
      if (vivo) setImagens((prev) => ({ ...prev, recorte }));
    }).catch((erro) => {
      recortes.current.delete(foto);
      console.error("[estudio] Falha ao recortar equipamento", erro);
      if (!vivo) return;
      toast.error("Não foi possível recortar o equipamento. A foto inteira foi mantida.");
      setEstado((prev) => ({ ...prev, recortarEquipamento: false }));
    }).finally(() => { if (vivo) setRecortando(false); });
    return () => { vivo = false; };
  }, [industrial, estado.recortarEquipamento, imagens.foto, imagens.video]);

  const atualizar = useCallback(
    (patch: Partial<FormatoState>) => {
      setEstado((prev) => ({
        ...prev,
        formatos: { ...prev.formatos, [prev.formato]: { ...prev.formatos[prev.formato], ...patch } },
      }));
    },
    [],
  );

  const modo: Enquadramento = f.foto.enquadramento ?? "preencher";
  const modoInteira = modo !== "preencher";
  // Troca só o modo; zoom/posição de cada modo ficam guardados separadamente.
  const definirEnquadramento = (novo: Enquadramento) => {
    setEstado((prev) => {
      const atual = prev.formatos[prev.formato];
      return {
        ...prev,
        formatos: { ...prev.formatos, [prev.formato]: { ...atual, foto: { ...atual.foto, enquadramento: novo } } },
      };
    });
  };

  // Fontes + logos padrão + modelo salvo
  useEffect(() => {
    let vivo = true;
    (async () => {
      await aguardarFontes();
      const [logo, marca] = await Promise.all([carregarImagem(logoPadraoUrl), carregarImagem(marcaPadraoUrl)]);
      if (!vivo) return;
      setImagens((prev) => ({ ...prev, logo, logoOriginal: logo, marca }));
      setFontesProntas(true);
      try {
        const bruto = localStorage.getItem(MODELO_KEY);
        if (bruto) setTemModelo(true);
      } catch {
        // sem armazenamento
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  // Lista de anúncios publicados
  useEffect(() => {
    listarAnuncios()
      .then((rows) => setAnuncios((rows as AnuncioResumo[]).filter((r) => r.publicado)))
      .catch(() => toast.error("Não foi possível carregar os anúncios."));
  }, [listarAnuncios]);

  // Redesenho
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !fontesProntas) return;
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    setBlocoTopo(desenharArte(ctx, estado, formato, imagens).blocoTopo);
    if (!imagens.video) return;
    let raf = 0;
    const loop = () => {
      desenharArte(ctx, estado, formato, imagens);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [estado, formato, imagens, fontesProntas, dims]);

  const trocarFormato = (novo: FormatoId) => {
    if (novo === formato || (industrial && !FORMATOS_INDUSTRIAL.includes(novo))) return;
    setEstado((prev) => {
      const de = prev.formatos[prev.formato];
      const para = prev.formatos[novo];
      const razaoH = FORMATOS[novo].h / FORMATOS[prev.formato].h;
      return {
        ...prev,
        formato: novo,
        formatos: {
          ...prev.formatos,
          [novo]: {
            ...para,
            // leva os textos e ajusta posições proporcionalmente
            titulo: de.titulo,
            itens: de.itens,
            local: de.local,
            faixa: de.faixa,
            foto: { ...de.foto, y: de.foto.y * razaoH },
            logo: { ...para.logo, largura: de.logo.largura },
            marca: de.marca,
          },
        },
      };
    });
  };

  const definirFoto = useCallback(async (src: string, fotoComMarca = false) => {
    const img = await carregarImagem(src);
    setImagens((prev) => {
      prev.video?.pause();
      return { ...prev, foto: img, video: null, fotoComMarca };
    });
    setEstado((prev) => ({
      ...prev,
      formatos: mapFormatos(prev.formatos, (f) => ({ ...f, marca: { ...f.marca, ativa: !fotoComMarca }, foto: { ...f.foto, zoom: 1, x: 0, y: 0 } })),
    }));
  }, []);

  const uploadFoto = async (arquivo: File) => {
    const url = URL.createObjectURL(arquivo);
    if (arquivo.type.startsWith("video/")) {
      const video = document.createElement("video");
      video.src = url;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error("Vídeo não suportado"));
      }).catch(() => toast.error("Não foi possível abrir este vídeo. Use MP4, MOV ou WebM."));
      if (!video.videoWidth) return;
      void video.play().catch(() => undefined);
      setImagens((prev) => ({ ...prev, video, fotoComMarca: false }));
      setEstado((prev) => ({
        ...prev,
        formatos: mapFormatos(prev.formatos, (f) => ({ ...f, marca: { ...f.marca, ativa: true }, foto: { ...f.foto, zoom: 1, x: 0, y: 0 } })),
      }));
      setFotoAnuncioAtiva(null);
      return;
    }
    imagens.video?.pause();
    setImagens((prev) => ({ ...prev, video: null }));
    await definirFoto(url);
    setFotoAnuncioAtiva(null);
  };

  const baixarFotoAnuncio = async (path: string): Promise<string | null> => {
    const { data: blob, error } = await supabase.storage.from("equipamentos").download(path);
    if (!error && blob) return URL.createObjectURL(blob);
    const mapa = await buscarFotos({ data: { paths: [path] } });
    const assinada = mapa[path];
    if (!assinada) return null;
    const resp = await fetch(assinada);
    return URL.createObjectURL(await resp.blob());
  };

  const usarFotoAnuncio = async (path: string) => {
    if (carregandoFotoAnuncio) return;
    setCarregandoFotoAnuncio(path);
    try {
      const blobUrl = await baixarFotoAnuncio(path);
      if (blobUrl) {
        await definirFoto(blobUrl, photoMayHaveBakedWatermark(path));
        setFotoAnuncioAtiva(path);
      } else {
        toast.error("Não foi possível carregar essa foto.");
      }
    } catch {
      toast.error("Não foi possível carregar essa foto.");
    } finally {
      setCarregandoFotoAnuncio(null);
    }
  };

  const puxarAnuncio = async (id: string) => {
    setAnuncioId(id);
    if (!id) return;
    setCarregandoAnuncio(true);
    setFotosAnuncio([]);
    setFotoAnuncioAtiva(null);
    try {
      const eq = await buscarAnuncio({ data: { id } });
      const titulo =
        [valorPreenchido(eq.fabricante), valorPreenchido(eq.modelo)].filter(Boolean).join(" ") || eq.titulo || "";
      // No estilo Industrial o fabricante já sai em azul embaixo do título: não repete no título.
      const fabricante = valorPreenchido(eq.fabricante).trim();
      const tituloBase = eq.titulo || titulo;
      const semFabricante = fabricante
        ? tituloBase
            .split(/\s+/)
            .filter((p) => p.toLowerCase() !== fabricante.toLowerCase())
            .join(" ")
            .trim()
        : tituloBase;
      const tecnicos = (eq.tecnicos ?? {}) as Record<string, string>;
      const itens = Object.entries(tecnicos)
        .filter(([k, v]) => v?.trim() && k !== "Preço negociável" && k !== "Itens inclusos")
        .slice(0, 9)
        .map(([k, v]) => `${k}: ${v}`);
      const cidade = [eq.cidade, eq.estado].filter(Boolean).join(" - ");

      setEstado((prev) => {
        const linhas = dividirTitulo(prev.estilo === "industrial" && semFabricante ? semFabricante : tituloBase);
        const patch = {
          titulo: { ...prev.formatos[prev.formato].titulo, linhas, azuis: [] },
          itens: { ...prev.formatos[prev.formato].itens, lista: itens.length ? itens : prev.formatos[prev.formato].itens.lista },
          local: { ...prev.formatos[prev.formato].local, cidade },
        };
        return {
          ...prev,
          // "Não informado" no anúncio não vira texto no post.
          anuncioIndustrial: { fabricante: valorPreenchido(eq.fabricante).trim(), tema: eq.setores?.[0] ?? "" },
          formatos: mapFormatos(prev.formatos, (f) => ({ ...f, ...patch })),
        };
      });

      // Fotos do anúncio (capa entra na prévia; todas ficam disponíveis para escolher)
      const fotos = (eq.fotos ?? []) as string[];
      const capa = (eq.imagem as string | null) || fotos[0];
      if (fotos.length > 0) {
        const mapa = await buscarFotos({ data: { paths: fotos } });
        setFotosAnuncio(
          fotos
            .map((path) => ({ path, url: mapa[path] }))
            .filter((f): f is { path: string; url: string } => Boolean(f.url)),
        );
      }
      if (capa) {
        const blobUrl = await baixarFotoAnuncio(capa);
        if (blobUrl) {
          await definirFoto(blobUrl, photoMayHaveBakedWatermark(capa));
          setFotoAnuncioAtiva(capa);
        }
      }
      toast.success("Anúncio carregado no estúdio.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível carregar o anúncio.");
    } finally {
      setCarregandoAnuncio(false);
    }
  };

  const ajustarTextos = (passo: number) =>
    atualizar({ textosDeslocamentoY: textosDeslocamentoValido((f.textosDeslocamentoY ?? 0) + passo, industrial ? 0.5 : 0) });

  // ------- título -------
  const definirLinha = (i: number, valor: string) => {
    const linhas = [...f.titulo.linhas];
    linhas[i] = valor;
    atualizar({ titulo: { ...f.titulo, linhas } });
  };

  const alternarAzul = (linha: number, palavra: number) => {
    const chave = `${linha}:${palavra}`;
    const azuis = f.titulo.azuis.includes(chave)
      ? f.titulo.azuis.filter((c) => c !== chave)
      : [...f.titulo.azuis, chave];
    atualizar({ titulo: { ...f.titulo, azuis } });
  };

  // ------- itens -------
  const [itemArrasto, setItemArrasto] = useState<number | null>(null);
  const definirItem = (i: number, valor: string) => {
    const lista = [...f.itens.lista];
    lista[i] = valor;
    atualizar({ itens: { ...f.itens, lista } });
  };
  const removerItem = (i: number) => {
    atualizar({ itens: { ...f.itens, lista: f.itens.lista.filter((_, idx) => idx !== i) } });
  };
  const moverItem = (de: number, para: number) => {
    if (de === para) return;
    const lista = [...f.itens.lista];
    const [item] = lista.splice(de, 1);
    if (item === undefined) return;
    lista.splice(para, 0, item);
    atualizar({ itens: { ...f.itens, lista } });
  };

  // ------- logos personalizados -------
  const uploadLogo = async (arquivo: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(leitor.result as string);
      leitor.onerror = () => reject(new Error("Falha ao ler arquivo"));
      leitor.readAsDataURL(arquivo);
    });
    const img = await carregarImagem(dataUrl);
    setImagens((prev) => ({ ...prev, logo: img }));
    setLogoDataUrl(dataUrl);
  };

  // ------- modelos -------
  const salvarModelo = () => {
    const modelo: ModeloSalvo = { estado, logoDataUrl };
    try {
      localStorage.setItem(MODELO_KEY, JSON.stringify(modelo));
      setTemModelo(true);
      toast.success("Modelo salvo neste navegador.");
    } catch {
      toast.error("Não foi possível salvar o modelo (armazenamento cheio?).");
    }
  };

  const aplicarModelo = async () => {
    try {
      const bruto = localStorage.getItem(MODELO_KEY);
      if (!bruto) return;
      const modelo = JSON.parse(bruto) as ModeloSalvo;
      const normalizarMarca = (marca: FormatoState["marca"]): FormatoState["marca"] => ({
        ativa: marca.ativa !== false,
        opacidade: Number.isFinite(marca.opacidade) ? marca.opacidade : 85,
        largura: marca.largura > 80 ? 40 : Math.min(80, Math.max(15, marca.largura || 40)),
      });
      const base = modelo.estado;
      // novo post a partir do modelo: mantém layout e cores, limpa foto e textos
      const limpo: EstudioState = {
        ...base,
        anuncioIndustrial: { fabricante: "", tema: "" },
        formato: base.formato,
        formatos: mapFormatos(base.formatos, (f) => ({
          ...f,
          marca: normalizarMarca(f.marca),
          titulo: { ...f.titulo, linhas: [""], azuis: [] },
          itens: { ...f.itens, lista: [] },
          local: { ...f.local, cidade: "" },
        })),
      };
      setEstado(limpo);
      if (modelo.logoDataUrl) {
        const img = await carregarImagem(modelo.logoDataUrl);
        setImagens((prev) => ({ ...prev, logo: img }));
        setLogoDataUrl(modelo.logoDataUrl);
      }
      setImagens((prev) => ({ ...prev, foto: null, fotoComMarca: false }));
      setFotoAnuncioAtiva(null);
      toast.success("Modelo aplicado. Adicione a foto e os textos do novo post.");
    } catch {
      toast.error("Não foi possível aplicar o modelo.");
    }
  };

  // ------- exportação -------
  const exportar = async (qual: FormatoId) => {
    if (recortando || (industrial && !FORMATOS_INDUSTRIAL.includes(qual))) return;
    setExportando(qual);
    try {
      await aguardarFontes();
      // Ao baixar outro formato, usa os textos, faixa e logo central do formato atual (como trocarFormato).
      const atual = estado.formatos[formato];
      const estadoExport: EstudioState =
        qual === formato
          ? estado
          : {
              ...estado,
              formatos: {
                ...estado.formatos,
                [qual]: {
                  ...estado.formatos[qual],
                  titulo: atual.titulo,
                  itens: atual.itens,
                  local: atual.local,
                  faixa: atual.faixa,
                  marca: atual.marca,
                },
              },
            };
      const canvas = document.createElement("canvas");
      canvas.width = FORMATOS[qual].w;
      canvas.height = FORMATOS[qual].h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Não foi possível preparar a imagem.");
      desenharArte(ctx, estadoExport, qual, imagens);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Falha ao gerar o PNG.");
      const r = await salvarArquivo(blob, nomeArquivo(estadoExport, qual));
      if (r === "baixado") toast.success(`PNG ${FORMATOS[qual].w}×${FORMATOS[qual].h} baixado.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível exportar.");
    } finally {
      setExportando(null);
    }
  };

  const exportarVideo = async (qual: FormatoId) => {
    const video = imagens.video;
    if (!video) return;
    setExportando(qual);
    try {
      await aguardarFontes();
      const canvas = document.createElement("canvas");
      canvas.width = FORMATOS[qual].w;
      canvas.height = FORMATOS[qual].h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Não foi possível preparar o vídeo.");
      const tipos = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
      const mime = tipos.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t));
      if (!mime) throw new Error("Este navegador não grava vídeo. Use o Chrome ou o Safari atualizado.");
      const stream = canvas.captureStream(30);
      // Áudio original do vídeo, quando houver
      try {
        const cap = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
        cap?.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch {
        // sem áudio
      }
      const partes: Blob[] = [];
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      rec.ondataavailable = (e) => e.data.size && partes.push(e.data);
      const fim = new Promise<void>((r) => (rec.onstop = () => r()));
      const duracao = Math.min(60, video.duration || 15);
      video.loop = false;
      video.muted = false;
      video.currentTime = 0;
      await video.play();
      rec.start(250);
      await new Promise<void>((resolve) => {
        const passo = () => {
          desenharArte(ctx, estado, qual, imagens);
          if (video.ended || video.currentTime >= duracao) return resolve();
          requestAnimationFrame(passo);
        };
        passo();
      });
      rec.stop();
      await fim;
      video.muted = true;
      video.loop = true;
      void video.play().catch(() => undefined);
      const ext = mime.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(partes, { type: mime.split(";")[0] ?? mime });
      const r = await salvarArquivo(blob, nomeArquivo(estado, qual).replace(/\.png$/, `.${ext}`));
      if (r === "baixado") toast.success(`Vídeo ${FORMATOS[qual].w}×${FORMATOS[qual].h} baixado (${ext.toUpperCase()}).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o vídeo.");
    } finally {
      setExportando(null);
    }
  };

  const toggleSecao = (id: string) => setSecoes((prev) => ({ ...prev, [id]: !prev[id] }));

  const palavrasPorLinha = useMemo(
    () => f.titulo.linhas.map((l) => l.toUpperCase().split(/\s+/).filter(Boolean)),
    [f.titulo.linhas],
  );

  return (
    <div className="flex min-w-0 flex-col gap-4 pb-[env(safe-area-inset-bottom)] sm:gap-6 lg:grid lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] [&_input:not([type=color])]:min-w-0 [&_input:not([type=color])]:text-base sm:[&_input:not([type=color])]:text-sm [&_input:not([type=color])]:min-h-11 sm:[&_input:not([type=color])]:min-h-9">
      {/* Prévia — em cima no celular, à direita no desktop */}
      <div className="contents lg:order-last lg:block lg:min-w-0">
        <div className="contents lg:sticky lg:top-6 lg:block">
          <div className="sticky top-16 z-20 -mx-1 bg-background px-1 py-2 lg:static lg:m-0 lg:bg-transparent lg:p-0">
          <div
            className="relative mx-auto w-full min-w-0 max-w-[min(520px,calc(38svh*var(--proporcao)))] overflow-hidden rounded-xl border border-border bg-graphite shadow-sm lg:max-w-[520px]"
            style={{ "--proporcao": dims.w / dims.h } as React.CSSProperties}
          >
            {fontesProntas ? (
              <canvas
                ref={canvasRef}
                className="block h-auto w-full min-w-0 max-w-full touch-pan-y"
              />
            ) : (
              <div className="flex aspect-[4/5] items-center justify-center text-sm text-graphite-foreground/70">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparando o estúdio…
              </div>
            )}
            {fontesProntas && (
              <div
                className="absolute right-2 flex -translate-y-1/2 flex-col gap-1"
                style={{ top: `${Math.min(92, Math.max(8, blocoTopo * 100))}%` }}
              >
                <button type="button" aria-label="Subir título e itens" title="Subir título e itens" disabled={(f.textosDeslocamentoY ?? 0) <= -0.5} onClick={() => ajustarTextos(-0.01)} className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background/90 text-foreground shadow-sm disabled:opacity-40">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" aria-label="Descer título e itens" title="Descer título e itens" disabled={(f.textosDeslocamentoY ?? 0) >= (industrial ? 0.5 : 0)} onClick={() => ajustarTextos(0.01)} className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background/90 text-foreground shadow-sm disabled:opacity-40">
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
          </div>
          {!industrial && <div className="mt-2 flex justify-center">
            <Button
              size="sm"
              variant={modoInteira ? "default" : "outline"}
              className="h-11 rounded-full text-xs sm:h-8"
              onClick={() => definirEnquadramento(modoInteira ? "preencher" : "inteira-desfoque")}
            >
              {modoInteira ? "Preencher o quadro" : "Mostrar equipamento inteiro"}
            </Button>
          </div>}
          {industrial && recortando && <p role="status" className="mt-2 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Recortando...</p>}
           <div className="mt-4 hidden flex-col gap-2 lg:flex xl:flex-row xl:justify-center">
            {imagens.video && !industrial && (
              <Button className="min-h-11" onClick={() => void exportarVideo(formato)} disabled={exportando !== null}>
                {exportando === formato ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Baixar vídeo ({dims.w}×{dims.h})
              </Button>
            )}
             <Button className="min-h-11" variant={imagens.video && !industrial ? "outline" : "default"} onClick={() => exportar(formato)} disabled={exportando !== null || recortando}>
              {exportando === formato ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Baixar PNG ({dims.w}×{dims.h})
            </Button>
            {formatosDisponiveis.filter((id) => id !== formato).map((id) => (
              <Button key={id} className="min-h-11" variant="outline" onClick={() => exportar(id)} disabled={exportando !== null || recortando}>
                {exportando === id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Baixar {rotuloFormato(id)} {FORMATOS[id].w}×{FORMATOS[id].h}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Painel */}
      <div className="min-w-0 space-y-3">
        {/* Formato */}
        <div className="rounded-xl border border-border bg-card p-4">
          <Rotulo>Estilo visual</Rotulo>
          <Select value={estado.estilo ?? "atual"} onValueChange={(estilo: "atual" | "industrial") => {
            setEstado((prev) => ({ ...prev, estilo }));
          }}>
            <SelectTrigger aria-label="Estilo visual" className="mb-4 mt-2"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="atual">Atual</SelectItem><SelectItem value="industrial">Industrial</SelectItem></SelectContent>
          </Select>
          <Rotulo>Formato do post</Rotulo>
          <div className={`mt-2 grid grid-cols-2 gap-2`}>
            {formatosDisponiveis.map((id) => (
              <Button
                key={id}
                type="button"
                variant="outline"
                onClick={() => trocarFormato(id)}
                className={`h-auto flex-col gap-0 whitespace-normal rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                  formato === id
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-background text-foreground hover:border-primary/40"
                }`}
              >
                {rotuloFormato(id)}
                <span className="block text-[11px] font-normal text-muted-foreground">
                  {FORMATOS[id].w} × {FORMATOS[id].h}
                </span>
              </Button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label htmlFor="estudio-cantoneiras" className="text-sm font-medium">Riscos nos cantos</label>
            <Switch id="estudio-cantoneiras" checked={estado.cantoneiras !== false} onCheckedChange={(cantoneiras) => setEstado((prev) => ({ ...prev, cantoneiras }))} />
          </div>
        </div>

        {industrial && <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <Rotulo>Composição</Rotulo>
          <Select value={estado.composicaoIndustrial ?? "auto"} onValueChange={(composicaoIndustrial: "auto" | "maquinas" | "individual") => setEstado((prev) => ({ ...prev, composicaoIndustrial }))}>
            <SelectTrigger aria-label="Composição Industrial"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Automática — {composicaoIndustrial({ ...estado, composicaoIndustrial: "auto" }) === "maquinas" ? "Máquinas e linhas" : "Equipamentos individuais"}</SelectItem>
              <SelectItem value="maquinas">Máquinas e linhas</SelectItem>
              <SelectItem value="individual">Equipamentos individuais</SelectItem>
            </SelectContent>
          </Select>
          <Rotulo>Dados técnicos</Rotulo>
          <Select value={estado.dadosIndustrial ?? "topicos"} onValueChange={(dadosIndustrial: "topicos" | "texto") => setEstado((prev) => ({ ...prev, dadosIndustrial }))}>
            <SelectTrigger aria-label="Dados técnicos"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="topicos">Em tópicos (um embaixo do outro)</SelectItem>
              <SelectItem value="texto">Texto corrido (separado por |)</SelectItem>
            </SelectContent>
          </Select>
        </div>}

        <div className="rounded-xl border border-border bg-card p-4">
          <PosicaoVertical nome="textos" rotulo="Posição dos textos" valor={textosDeslocamentoValido(f.textosDeslocamentoY, industrial ? 0.5 : 0)} max={industrial ? 0.5 : 0} onChange={(v) => atualizar({ textosDeslocamentoY: textosDeslocamentoValido(v, industrial ? 0.5 : 0) })} />
        </div>

        <Secao titulo="Puxar de um anúncio" aberta={secoes["anuncio"] ?? false} onToggle={() => toggleSecao("anuncio")}>
          <Input
            value={buscaAnuncio}
            onChange={(e) => setBuscaAnuncio(e.target.value)}
            placeholder="Buscar anúncio (nome, marca, modelo)…"
            aria-label="Buscar anúncio"
            className="h-11 text-base sm:h-9 sm:text-sm"
          />
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <Select value={anuncioId} onValueChange={puxarAnuncio}>
              <SelectTrigger className="h-11 w-full min-w-0 text-base sm:h-9 sm:text-sm [&>span]:truncate">
                <SelectValue placeholder="Escolha um anúncio publicado…" />
              </SelectTrigger>
              <SelectContent className="max-w-[calc(100vw-32px)]">
                {anunciosFiltrados(anuncios, buscaAnuncio, anuncioId).map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.titulo || [a.fabricante, a.modelo].filter(Boolean).join(" ") || "Sem título"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {carregandoAnuncio && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>
          {buscaAnuncio.trim() !== "" && anunciosFiltrados(anuncios, buscaAnuncio, anuncioId).length === 0 && (
            <p className="text-xs text-muted-foreground">Nenhum anúncio encontrado para essa busca.</p>
          )}
          {fotosAnuncio.length > 0 && (
            <div className="space-y-1.5">
              <Rotulo>Foto do anúncio</Rotulo>
              <div className="grid grid-cols-4 gap-2">
                {fotosAnuncio.map((foto) => (
                  <button
                    key={foto.path}
                    type="button"
                    onClick={() => void usarFotoAnuncio(foto.path)}
                    className={`relative aspect-square overflow-hidden rounded-md border-2 transition-colors ${
                      fotoAnuncioAtiva === foto.path
                        ? "border-primary"
                        : "border-transparent hover:border-primary/40"
                    }`}
                    title="Usar esta foto no post"
                  >
                    <img src={foto.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                    {carregandoFotoAnuncio === foto.path && (
                      <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Toque numa foto para usá-la no post.</p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Preenche título, itens técnicos, localização e a foto de capa automaticamente.
          </p>
        </Secao>

        <Secao titulo="Foto" aberta={secoes["foto"] ?? false} onToggle={() => toggleSecao("foto")}>
          {imagens.fotoComMarca && <p role="status" className="text-sm text-muted-foreground">Foto com marca antiga gravada — reenvie a original no anúncio</p>}
          {!imagens.video && imagens.foto && imagens.foto.naturalWidth < 1080 && <p role="status" className="text-sm text-muted-foreground">Foto pequena ({imagens.foto.naturalWidth} px): o post vai ficar borrado. Envie a original em maior resolução.</p>}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background px-3 py-3 text-sm text-foreground hover:border-primary/40">
            <ImagePlus className="h-4 w-4 text-primary" />
            {industrial ? (imagens.foto ? "Trocar foto" : "Enviar foto") : (imagens.foto || imagens.video ? "Trocar foto ou vídeo" : "Enviar foto ou vídeo")}
            <input
              type="file"
              accept={industrial ? "image/*" : "image/*,video/*"}
              className="hidden"
              onChange={(e) => {
                const arquivo = e.target.files?.[0];
                if (arquivo) void uploadFoto(arquivo);
                e.target.value = "";
              }}
            />
          </label>
          {industrial && <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label htmlFor="estudio-recorte" className="text-sm font-medium">Recortar equipamento</label>
            <Switch id="estudio-recorte" checked={estado.recortarEquipamento === true} disabled={!imagens.foto || Boolean(imagens.video)} onCheckedChange={(recortarEquipamento) => setEstado((prev) => ({ ...prev, recortarEquipamento }))} />
          </div>}
          {!industrial && <><div className="space-y-1.5">
            <Rotulo>Enquadramento</Rotulo>
            <select
              aria-label="Enquadramento"
              value={modo}
              onChange={(e) => definirEnquadramento(e.target.value as Enquadramento)}
               className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base sm:h-9 sm:text-sm"
            >
              <option value="preencher">Preencher</option>
              <option value="inteira-desfoque">Foto inteira + fundo desfocado</option>
              <option value="inteira-solido">Foto inteira + fundo sólido</option>
            </select>
          </div>
          {modoInteira ? (
            <>
              <ControleSlider rotulo="Zoom" valor={Math.round((f.foto.inteira?.zoom ?? 1) * 100)} min={60} max={200} onChange={(v) => atualizar({ foto: { ...f.foto, inteira: { y: f.foto.inteira?.y ?? 0, zoom: v / 100 } } })} sufixo="%" />
              <PosicaoVertical nome="foto" valor={f.foto.inteira?.y ?? 0} onChange={(y) => atualizar({ foto: { ...f.foto, inteira: { zoom: f.foto.inteira?.zoom ?? 1, y } } })} />
              {modo === "inteira-desfoque" && (
                <ControleSlider rotulo="Desfoque do fundo" valor={f.foto.desfoque ?? 40} min={0} max={60} onChange={(v) => atualizar({ foto: { ...f.foto, desfoque: v } })} sufixo="px" />
              )}
            </>
          ) : (
            <>
            <ControleSlider rotulo="Zoom" valor={Math.round(f.foto.zoom * 100)} min={100} max={300} onChange={(v) => atualizar({ foto: { ...f.foto, zoom: v / 100 } })} sufixo="%" />
            <PosicaoVertical nome="foto (horizontal)" rotulo="Posição horizontal" valor={f.foto.x} onChange={(x) => atualizar({ foto: { ...f.foto, x } })} />
            <PosicaoVertical nome="foto" valor={f.foto.y} onChange={(y) => atualizar({ foto: { ...f.foto, y } })} />
            </>
          )}
          </>}
          <ControleSlider rotulo="Brilho" valor={f.foto.brilho} min={40} max={180} onChange={(v) => atualizar({ foto: { ...f.foto, brilho: v } })} sufixo="%" />
          <ControleSlider rotulo="Contraste" valor={f.foto.contraste} min={40} max={180} onChange={(v) => atualizar({ foto: { ...f.foto, contraste: v } })} sufixo="%" />
          <ControleSlider rotulo="Saturação" valor={f.foto.saturacao} min={0} max={200} onChange={(v) => atualizar({ foto: { ...f.foto, saturacao: v } })} sufixo="%" />
          <div className="space-y-1.5 border-t border-border pt-3">
            <ControleSlider rotulo="Faixa escura — intensidade" valor={f.faixa.intensidade} min={0} max={100} onChange={(v) => atualizar({ faixa: { ...f.faixa, intensidade: v } })} sufixo="%" />
            <ControleSlider rotulo="Faixa escura — altura" valor={Math.round(f.faixa.altura * 100)} min={20} max={90} onChange={(v) => atualizar({ faixa: { ...f.faixa, altura: v / 100 } })} sufixo="%" />
          </div>
        </Secao>

        {!industrial && <Secao titulo="Logos" aberta={secoes["logos"] ?? false} onToggle={() => toggleSecao("logos")}>
          <div className="space-y-2">
            <Rotulo>Logo principal (canto superior esquerdo)</Rotulo>
            {imagens.logo && imagens.logo.naturalWidth < 1040 && <p role="status" className="text-xs text-muted-foreground">Logo do canto: {imagens.logo.naturalWidth} px. Envie um PNG transparente com pelo menos 1040 px; o arquivo não foi ampliado.</p>}
            <ControleSlider rotulo="Tamanho" valor={f.logo.largura} min={120} max={520} onChange={(v) => atualizar({ logo: { ...f.logo, largura: v } })} sufixo="px" />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-primary hover:underline">
              <Upload className="h-3.5 w-3.5" /> Usar outro logo
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const a = e.target.files?.[0]; if (a) void uploadLogo(a); e.target.value = ""; }} />
            </label>
          </div>
          <div className="space-y-2 border-t border-border pt-3">
            <Rotulo>Logo central</Rotulo>
            {imagens.fotoComMarca ? (
              <p role="status" className="text-sm text-muted-foreground">Foto com marca antiga gravada — reenvie a original no anúncio</p>
            ) : (
              <>
                <ControleSlider rotulo="Transparência" valor={100 - f.marca.opacidade} min={0} max={100} onChange={(v) => atualizar({ marca: { ...f.marca, opacidade: 100 - v } })} sufixo="%" />
                <ControleSlider rotulo="Tamanho" valor={f.marca.largura} min={15} max={80} onChange={(v) => atualizar({ marca: { ...f.marca, largura: v } })} sufixo="%" />
              </>
            )}
          </div>
        </Secao>}

        <Secao titulo="Título" aberta={secoes["titulo"] ?? false} onToggle={() => toggleSecao("titulo")}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label htmlFor="estudio-titulo-visivel" className="text-sm font-medium">Mostrar título</label>
            <Switch id="estudio-titulo-visivel" checked={f.titulo.visivel !== false} onCheckedChange={(visivel) => atualizar({ titulo: { ...f.titulo, visivel } })} />
          </div>
          {f.titulo.linhas.map((linha, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Input value={linha} maxLength={40} placeholder={`Linha ${i + 1}`} onChange={(e) => definirLinha(i, e.target.value)} />
                {f.titulo.linhas.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                     className="h-11 w-11 shrink-0 sm:h-8 sm:w-8"
                     aria-label={`Excluir linha ${i + 1}`}
                    onClick={() =>
                      atualizar({
                        titulo: {
                          ...f.titulo,
                          linhas: f.titulo.linhas.filter((_, idx) => idx !== i),
                          azuis: [],
                        },
                      })
                    }
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
              {!industrial && (palavrasPorLinha[i]?.length ?? 0) > 0 && (
                <div className="flex flex-wrap gap-1">
                  {(palavrasPorLinha[i] ?? []).map((p, pi) => {
                    const azulAtivo = f.titulo.azuis.includes(`${i}:${pi}`);
                    return (
                      <button
                        key={pi}
                        type="button"
                        onClick={() => alternarAzul(i, pi)}
                         className={`min-h-11 max-w-full break-all rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors sm:min-h-0 ${
                          azulAtivo ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:border-primary/40"
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {f.titulo.linhas.length < 3 && (
            <Button type="button" variant="outline" size="sm" onClick={() => atualizar({ titulo: { ...f.titulo, linhas: [...f.titulo.linhas, ""] } })}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar linha
            </Button>
          )}
          {industrial && (
            <div className="space-y-1.5">
              <Rotulo>Linha azul (fabricante)</Rotulo>
              <Input
                value={estado.anuncioIndustrial?.fabricante ?? ""}
                maxLength={60}
                placeholder="Deixe vazio para não mostrar"
                onChange={(e) =>
                  setEstado((prev) => ({
                    ...prev,
                    anuncioIndustrial: { fabricante: e.target.value, tema: prev.anuncioIndustrial?.tema ?? "" },
                  }))
                }
              />
            </div>
          )}
          {!industrial && <p className="text-xs text-muted-foreground">Toque numa palavra para pintá-la de azul.</p>}
          <AjusteFino rotulo="Tamanho do título" valor={f.titulo.tamanho} min={36} max={90} onChange={(v) => atualizar({ titulo: { ...f.titulo, tamanho: v } })} />
          <div className="flex items-center justify-between">
            <Rotulo>{industrial ? "Linha divisória azul" : "Linha divisória branca"}</Rotulo>
            <Switch checked={f.titulo.divisor} onCheckedChange={(v) => atualizar({ titulo: { ...f.titulo, divisor: v } })} />
          </div>
        </Secao>

        <Secao titulo="Itens técnicos" aberta={secoes["itens"] ?? false} onToggle={() => toggleSecao("itens")}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label htmlFor="estudio-itens-visiveis" className="text-sm font-medium">Mostrar itens técnicos</label>
            <Switch id="estudio-itens-visiveis" checked={f.itens.visivel !== false} onCheckedChange={(visivel) => atualizar({ itens: { ...f.itens, visivel } })} />
          </div>
          <div className="space-y-1.5">
            {f.itens.lista.map((item, i) => (
              <div
                key={i}
                draggable
                onDragStart={() => setItemArrasto(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (itemArrasto !== null) moverItem(itemArrasto, i); setItemArrasto(null); }}
                className="flex items-center gap-1.5"
              >
                <GripVertical className="hidden h-4 w-4 shrink-0 cursor-grab text-muted-foreground sm:block" />
                <Input value={item} placeholder="Ex.: Ano: 2012" onChange={(e) => definirItem(i, e.target.value)} />
                 <Button type="button" aria-label={`Subir item ${i + 1}`} variant="ghost" size="icon" className="h-11 w-11 shrink-0 sm:h-8 sm:w-8" disabled={i === 0} onClick={() => moverItem(i, i - 1)}>
                   <ArrowUp className="h-4 w-4" />
                 </Button>
                 <Button type="button" aria-label={`Descer item ${i + 1}`} variant="ghost" size="icon" className="h-11 w-11 shrink-0 sm:h-8 sm:w-8" disabled={i === f.itens.lista.length - 1} onClick={() => moverItem(i, i + 1)}>
                   <ArrowDown className="h-4 w-4" />
                 </Button>
                 <Button type="button" aria-label={`Excluir item ${i + 1}`} variant="ghost" size="icon" className="h-11 w-11 shrink-0 sm:h-8 sm:w-8" onClick={() => removerItem(i)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => atualizar({ itens: { ...f.itens, lista: [...f.itens.lista, ""] } })}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar item
          </Button>
          <AjusteFino rotulo="Tamanho dos itens" valor={f.itens.tamanho} min={16} max={40} onChange={(v) => atualizar({ itens: { ...f.itens, tamanho: v } })} />
        </Secao>

        <Secao titulo="Localização" aberta={secoes["local"] ?? false} onToggle={() => toggleSecao("local")}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label htmlFor="estudio-local-visivel" className="text-sm font-medium">Mostrar localização</label>
            <Switch id="estudio-local-visivel" checked={f.local.visivel !== false} onCheckedChange={(visivel) => atualizar({ local: { ...f.local, visivel } })} />
          </div>
          <div className="space-y-1.5">
            <Rotulo>Rótulo</Rotulo>
            <Input value={f.local.rotulo} onChange={(e) => atualizar({ local: { ...f.local, rotulo: e.target.value } })} />
          </div>
          <div className="space-y-1.5">
            <Rotulo>Cidade e estado</Rotulo>
            <Input value={f.local.cidade} placeholder="Ex.: São Paulo - SP" onChange={(e) => atualizar({ local: { ...f.local, cidade: e.target.value } })} />
          </div>
          <AjusteFino rotulo="Tamanho do rótulo" valor={f.local.tamanhoRotulo} min={14} max={36} onChange={(v) => atualizar({ local: { ...f.local, tamanhoRotulo: v } })} />
          <AjusteFino rotulo="Tamanho da cidade" valor={f.local.tamanhoCidade} min={16} max={40} onChange={(v) => atualizar({ local: { ...f.local, tamanhoCidade: v } })} />
        </Secao>

        {!industrial && <Secao titulo="Cores da marca" aberta={secoes["cores"] ?? false} onToggle={() => toggleSecao("cores")}>
          <div className="flex items-center justify-between gap-3">
            <Rotulo>Azul de destaque</Rotulo>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={estado.cores.azul}
                onChange={(e) => setEstado((prev) => ({ ...prev, cores: { ...prev.cores, azul: e.target.value } }))}
                className="h-8 w-10 cursor-pointer rounded border border-border"
              />
              <span className="text-xs tabular-nums text-muted-foreground">{estado.cores.azul}</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Rotulo>Cor do texto</Rotulo>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={estado.cores.texto}
                onChange={(e) => setEstado((prev) => ({ ...prev, cores: { ...prev.cores, texto: e.target.value } }))}
                className="h-8 w-10 cursor-pointer rounded border border-border"
              />
              <span className="text-xs tabular-nums text-muted-foreground">{estado.cores.texto}</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Rotulo>Fundo sólido (foto inteira)</Rotulo>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Cor do fundo sólido"
                value={estado.cores.fundo ?? FUNDO_PADRAO}
                onChange={(e) => setEstado((prev) => ({ ...prev, cores: { ...prev.cores, fundo: e.target.value } }))}
                className="h-8 w-10 cursor-pointer rounded border border-border"
              />
              <span className="text-xs tabular-nums text-muted-foreground">{estado.cores.fundo ?? FUNDO_PADRAO}</span>
            </div>
          </div>
        </Secao>

        }

        <Secao titulo="Modelos" aberta={secoes["modelos"] ?? false} onToggle={() => toggleSecao("modelos")}>
          <div className="flex flex-col gap-2">
            <Button type="button" variant="outline" onClick={salvarModelo}>
              <Save className="mr-2 h-4 w-4" /> Salvar como modelo
            </Button>
            <Button type="button" variant="outline" onClick={() => void aplicarModelo()} disabled={!temModelo}>
              <Sparkles className="mr-2 h-4 w-4" /> Novo post a partir do modelo
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            O modelo guarda layout, cores e logos neste navegador. Ao aplicar, a foto e os textos são limpos.
          </p>
        </Secao>

        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          O Estúdio de Posts é visível só para você, dentro do painel.
        </div>
        {/* Celular: baixar depois de editar (no computador os botões ficam embaixo da prévia) */}
           <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 lg:hidden">
            {imagens.video && !industrial && (
              <Button className="min-h-11" onClick={() => void exportarVideo(formato)} disabled={exportando !== null}>
                {exportando === formato ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Baixar vídeo ({dims.w}×{dims.h})
              </Button>
            )}
             <Button className="min-h-11" variant={imagens.video && !industrial ? "outline" : "default"} onClick={() => exportar(formato)} disabled={exportando !== null || recortando}>
              {exportando === formato ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Baixar PNG ({dims.w}×{dims.h})
            </Button>
            {formatosDisponiveis.filter((id) => id !== formato).map((id) => (
              <Button key={id} className="min-h-11" variant="outline" onClick={() => exportar(id)} disabled={exportando !== null || recortando}>
                {exportando === id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Baixar {rotuloFormato(id)} {FORMATOS[id].w}×{FORMATOS[id].h}
              </Button>
            ))}
          </div>
      </div>
    </div>
  );
}

/** Busca sem acento e sem diferenciar maiúsculas, por título, fabricante e modelo. O anúncio já escolhido continua na lista. */
function normalizarBusca(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function anunciosFiltrados(lista: AnuncioResumo[], busca: string, selecionado?: string): AnuncioResumo[] {
  const termos = normalizarBusca(busca).split(/\s+/).filter(Boolean);
  if (!termos.length) return lista;
  return lista.filter((a) => {
    if (selecionado && a.id === selecionado) return true;
    const texto = normalizarBusca([a.titulo, a.fabricante, a.modelo].filter(Boolean).join(" "));
    return termos.every((termo) => texto.includes(termo));
  });
}
