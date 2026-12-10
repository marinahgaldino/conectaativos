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
  ArrowLeft,
  Type,
  Image as ImageIcon,
  List,
  MapPin,
  SlidersHorizontal,
  Bookmark,
  Search,
  Tag,
  Stamp, ChevronLeft } from "lucide-react";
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
import { fotoPublica, podeSerPublica, SITE_ORIGEM } from "@/lib/foto-publica";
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
import {
  areasPreco,
  destaquesDoAnuncio,
  formatarReais,
  precoPadrao,
  tituloSemMarca,
  type FotoAjuste,
  type PrecoReduzidoState,
} from "@/lib/estudio-preco";
import logoPadraoUrl from "@/assets/estudio-logo-conecta.png";
import marcaPadraoUrl from "@/assets/conecta-ativos-logo-central.png";
import { photoMayHaveBakedWatermark } from "@/lib/photo-watermark";
import { valorPreenchido } from "@/data/equipment";
import { listAdminColecoes } from "@/lib/colecoes.functions";
import { listClientes } from "@/lib/clientes.functions";

const MODELO_KEY = "conecta-estudio-modelo-v1";

/** Projeto (coleção) para filtrar a lista de anúncios: nome do cliente, se houver, e os anúncios dele. */
type ProjetoEstudio = { id: string; titulo: string; ids: Set<string> };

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

export function EstudioNovo() {
  const [estado, setEstado] = useState<EstudioState>(() => estadoPadrao());
  const [imagens, setImagens] = useState<EstudioImagens>({ foto: null, logo: null, marca: null });
  const [recortando, setRecortando] = useState(false);
  const recortes = useRef(new WeakMap<HTMLImageElement, Promise<HTMLImageElement>>());
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [fontesProntas, setFontesProntas] = useState(false);
  const [anuncios, setAnuncios] = useState<AnuncioResumo[]>([]);
  const [buscaAnuncio, setBuscaAnuncio] = useState("");
  const [projetos, setProjetos] = useState<ProjetoEstudio[]>([]);
  const [projetoFiltro, setProjetoFiltro] = useState("todos");
  const [anuncioId, setAnuncioId] = useState<string>("");
  const [carregandoAnuncio, setCarregandoAnuncio] = useState(false);
  const [fotosAnuncio, setFotosAnuncio] = useState<{ path: string; url: string }[]>([]);
  const [fotoAnuncioAtiva, setFotoAnuncioAtiva] = useState<string | null>(null);
  const [carregandoFotoAnuncio, setCarregandoFotoAnuncio] = useState<string | null>(null);
  const [exportando, setExportando] = useState<FormatoId | null>(null);
  // Ferramenta aberta ao lado da arte (como no Instagram: um botão por coisa a editar).
  const [ferramenta, setFerramenta] = useState<string | null>(null);
  const [fotoBaixoAtiva, setFotoBaixoAtiva] = useState<string | null>(null);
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
  const listarProjetos = useServerFn(listAdminColecoes);
  const listarClientes = useServerFn(listClientes);
  const buscarAnuncio = useServerFn(getEquipmentById);
  const buscarFotos = useServerFn(getEquipmentPhotoUrls);

  const formato = estado.formato;
  const f = estado.formatos[formato];
  const dims = FORMATOS[formato];
  const industrial = estado.estilo === "industrial";
  const precoModelo = estado.estilo === "preco";
  const pr: PrecoReduzidoState = estado.precoReduzido ?? precoPadrao();
  const atualizarPreco = useCallback((patch: Partial<PrecoReduzidoState>) => {
    setEstado((prev) => ({ ...prev, precoReduzido: { ...(prev.precoReduzido ?? precoPadrao()), ...patch } }));
  }, []);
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

  // Projetos, para filtrar a lista de anúncios (igual ao filtro da tela de Anúncios).
  useEffect(() => {
    Promise.all([listarProjetos(), listarClientes()])
      .then(([cols, clis]) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const nomeCliente = new Map(((clis ?? []) as any[]).map((c) => [c.id as string, c.nome as string]));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setProjetos(((cols ?? []) as any[]).map((c) => {
          const cli = c.cliente_colecoes?.[0]?.cliente_id as string | undefined;
          return {
            id: c.id as string,
            titulo: (cli && nomeCliente.get(cli)) || (c.nome as string),
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ids: new Set(((c.colecao_equipments ?? []) as any[]).map((x) => x.equipment_id as string)),
          };
        }));
      })
      .catch(() => undefined);
  }, [listarProjetos, listarClientes]);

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
    // Primeiro pelo endereço do site (R2 + cache): não gasta o tráfego do Supabase.
    if (podeSerPublica(path)) {
      try {
        const r = await fetch(fotoPublica(path).replace(SITE_ORIGEM, ""));
        if (r.ok) return URL.createObjectURL(await r.blob());
      } catch {
        /* cai no Supabase abaixo */
      }
    }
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

  const usarFotoBaixo = async (path: string) => {
    try {
      const blobUrl = await baixarFotoAnuncio(path);
      if (!blobUrl) return;
      const img = await carregarImagem(blobUrl);
      setImagens((prev) => ({ ...prev, foto2: img }));
      setFotoBaixoAtiva(path);
      atualizarPreco({ fotoBaixo: { zoom: 1, x: 0, y: 0 } });
    } catch {
      toast.error("Não foi possível carregar essa foto.");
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
      // Modelo "Preço reduzido": só dados do anúncio (nada inventado).
      const fab = valorPreenchido(eq.fabricante).trim();
      const mod = valorPreenchido(eq.modelo).trim();
      const precoAtual = (eq.preco_promocional as number | null) || (eq.preco_min as number | null);
      setEstado((prev) => ({
        ...prev,
        precoReduzido: {
          ...(prev.precoReduzido ?? precoPadrao()),
          titulo: tituloSemMarca(eq.titulo || "", fab, mod),
          modelo: [fab, mod].filter(Boolean).join(" "),
          preco: formatarReais(precoAtual),
          precoAnterior: formatarReais(eq.preco_anterior as number | null),
          destaques: destaquesDoAnuncio(tecnicos),
          disponibilidade: eq.status === "disponivel" ? "Disponível" : "",
          local: (eq.estado as string | null) || (eq.cidade as string | null) || "",
          fotoCima: { zoom: 1, x: 0, y: 0 },
          fotoBaixo: { zoom: 1, x: 0, y: 0 },
        },
      }));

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
      // Segunda foto (a de baixo no "Preço reduzido"): a primeira que não é a capa.
      const segunda = fotos.find((p) => p !== capa);
      setImagens((prev) => ({ ...prev, foto2: null }));
      setFotoBaixoAtiva(null);
      if (segunda) void usarFotoBaixo(segunda);
      toast.success("Anúncio carregado no estúdio.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível carregar o anúncio.");
    } finally {
      setCarregandoAnuncio(false);
    }
  };

  // Vindo do botão "Post" da lista de anúncios: /admin/estudio?anuncio=<id> já abre com o anúncio.
  const anuncioDaUrl = useRef(false);
  useEffect(() => {
    if (anuncioDaUrl.current) return;
    anuncioDaUrl.current = true;
    const id = new URLSearchParams(window.location.search).get("anuncio");
    if (id) void puxarAnuncio(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Industrial: o texto também desce (até a metade); no modelo Atual ele já nasce embaixo.
  const limiteTextos = 0; // o texto já nasce embaixo nos dois modelos: dali só sobe
  const ajustarTextos = (passo: number) =>
    atualizar({ textosDeslocamentoY: textosDeslocamentoValido((f.textosDeslocamentoY ?? 0) + passo, limiteTextos) });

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

  // ------- edição direto na arte: arrastar = enquadrar a foto; rolar = zoom; tocar = abrir a ferramenta -------
  type Alvo = "foto" | "cima" | "baixo";
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const arrasto = useRef<{ px: number; py: number; alvo: Alvo | null; orig: { x: number; y: number }; moveu: boolean } | null>(null);
  const pontoCanvas = (e: { clientX: number; clientY: number }) => {
    const c = canvasRef.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * dims.w, y: ((e.clientY - r.top) / r.height) * dims.h, r };
  };
  const alvoEm = (x: number, y: number): Alvo | null => {
    if (!precoModelo) return !industrial && modo === "preencher" && (imagens.foto || imagens.video) ? "foto" : null;
    const A = areasPreco(dims.w, dims.h);
    if (y >= A.baixo.y && imagens.foto2) return "baixo";
    if (y >= A.cima.y && y < A.cima.y + A.cima.h && x < A.cima.w && imagens.foto) return "cima";
    return null;
  };
  const ferramentaEm = (x: number, y: number): string => {
    if (!precoModelo) return y / dims.h >= blocoTopo ? "texto" : "fotos";
    const A = areasPreco(dims.w, dims.h);
    if (y < A.texto.y1) return "texto";
    if (y >= A.preco.y0 && y <= A.preco.y1) return "preco";
    if (y >= A.rodape.y0) return "local";
    if (x >= A.destaques.x0 && y >= A.destaques.y0 && y <= A.destaques.y1) return "itens";
    return "fotos";
  };
  const areaDoAlvo = (alvo: Alvo) => {
    if (alvo === "foto") return { w: dims.w, h: dims.h };
    const A = areasPreco(dims.w, dims.h);
    return alvo === "cima" ? A.cima : A.baixo;
  };
  const ajusteDe = (e: EstudioState, alvo: Alvo): FotoAjuste => {
    if (alvo === "foto") return e.formatos[e.formato].foto;
    const p = e.precoReduzido ?? precoPadrao();
    return alvo === "cima" ? p.fotoCima : p.fotoBaixo;
  };
  const aplicarAjuste = useCallback((alvo: Alvo, patch: Partial<FotoAjuste>) => {
    setEstado((prev) => {
      if (alvo === "foto") {
        const fa = prev.formatos[prev.formato];
        return { ...prev, formatos: { ...prev.formatos, [prev.formato]: { ...fa, foto: { ...fa.foto, ...patch } } } };
      }
      const p = prev.precoReduzido ?? precoPadrao();
      const chave = alvo === "cima" ? "fotoCima" : "fotoBaixo";
      return { ...prev, precoReduzido: { ...p, [chave]: { ...p[chave], ...patch } } };
    });
  }, []);
  const limitar = (v: number) => Math.min(0.5, Math.max(-0.5, v));

  const aoApertar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = pontoCanvas(e);
    if (!pt) return;
    const alvo = alvoEm(pt.x, pt.y);
    const a = alvo ? ajusteDe(estadoRef.current, alvo) : { x: 0, y: 0 };
    arrasto.current = { px: e.clientX, py: e.clientY, alvo, orig: { x: a.x, y: a.y }, moveu: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const aoMover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = arrasto.current;
    const c = canvasRef.current;
    if (!d || !c) return;
    const dx = e.clientX - d.px;
    const dy = e.clientY - d.py;
    if (Math.abs(dx) + Math.abs(dy) > 5) d.moveu = true;
    if (!d.alvo || !d.moveu) return;
    const r = c.getBoundingClientRect();
    const area = areaDoAlvo(d.alvo);
    aplicarAjuste(d.alvo, {
      x: limitar(d.orig.x + ((dx / r.width) * dims.w) / area.w),
      y: limitar(d.orig.y + ((dy / r.height) * dims.h) / area.h),
    });
  };
  const aoSoltar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = arrasto.current;
    arrasto.current = null;
    if (d && !d.moveu) {
      const pt = pontoCanvas(e);
      if (pt) {
        const alvo = ferramentaEm(pt.x, pt.y);
        setFerramenta((atual) => (atual === alvo ? null : alvo));
      }
    }
  };
  // Zoom com a rodinha do mouse (ou pinça no trackpad) em cima da foto.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !fontesProntas) return;
    const aoRolar = (ev: WheelEvent) => {
      const pt = pontoCanvas(ev);
      if (!pt) return;
      const alvo = alvoEm(pt.x, pt.y);
      if (!alvo) return;
      ev.preventDefault();
      const atual = ajusteDe(estadoRef.current, alvo).zoom;
      aplicarAjuste(alvo, { zoom: Math.min(3, Math.max(1, atual * (1 - ev.deltaY * 0.0015))) });
    };
    c.addEventListener("wheel", aoRolar, { passive: false });
    return () => c.removeEventListener("wheel", aoRolar);
  });

  const ferramentas: { id: string; rotulo: string; icone: typeof Type }[] = precoModelo
    ? [
        { id: "fotos", rotulo: "Fotos", icone: ImageIcon },
        { id: "texto", rotulo: "Texto", icone: Type },
        { id: "preco", rotulo: "Preço", icone: Tag },
        { id: "itens", rotulo: "Números", icone: List },
        { id: "local", rotulo: "Rodapé", icone: MapPin },
      ]
    : [
        { id: "fotos", rotulo: "Fotos", icone: ImageIcon },
        { id: "texto", rotulo: "Título", icone: Type },
        { id: "itens", rotulo: "Itens", icone: List },
        { id: "local", rotulo: "Local", icone: MapPin },
        ...(!industrial ? [{ id: "logo", rotulo: "Logo", icone: Stamp }] : []),
        { id: "ajustes", rotulo: "Ajustes", icone: SlidersHorizontal },
        { id: "modelos", rotulo: "Salvos", icone: Bookmark },
      ];
  const ferramentaAtiva = ferramenta;
  const MODELOS_VISUAIS: { id: "atual" | "industrial" | "preco"; rotulo: string; fundo: string }[] = [
    { id: "atual", rotulo: "Atual", fundo: "linear-gradient(180deg,#334155 0%,#111827 100%)" },
    { id: "industrial", rotulo: "Industrial", fundo: "linear-gradient(180deg,#475569 0%,#1E2533 100%)" },
    { id: "preco", rotulo: "Preço reduzido", fundo: "linear-gradient(180deg,#1E2533 0%,#0C2350 60%,#11161F 100%)" },
  ];

  const miniFotos = (ativa: string | null, aoEscolher: (path: string) => void) =>
    fotosAnuncio.length > 0 ? (
      <div className="grid grid-cols-4 gap-2">
        {fotosAnuncio.map((foto) => (
          <button
            key={foto.path}
            type="button"
            onClick={() => aoEscolher(foto.path)}
            className={`relative aspect-square overflow-hidden rounded-md border-2 transition-colors ${ativa === foto.path ? "border-primary" : "border-transparent hover:border-primary/40"}`}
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
    ) : (
      <p className="text-xs text-muted-foreground">Escolha um anúncio no topo para ver as fotos dele.</p>
    );

  const painelPreco = () => {
    switch (ferramentaAtiva) {
      case "fotos":
        return (
          <>
            <div className="space-y-2">
              <Rotulo>Foto de cima (principal)</Rotulo>
              {miniFotos(fotoAnuncioAtiva, (p) => void usarFotoAnuncio(p))}
              <ControleSlider rotulo="Zoom" valor={Math.round(pr.fotoCima.zoom * 100)} min={100} max={300} onChange={(v) => aplicarAjuste("cima", { zoom: v / 100 })} sufixo="%" />
            </div>
            <div className="space-y-2 border-t border-border pt-3">
              <Rotulo>Foto de baixo</Rotulo>
              {miniFotos(fotoBaixoAtiva, (p) => void usarFotoBaixo(p))}
              <ControleSlider rotulo="Zoom" valor={Math.round(pr.fotoBaixo.zoom * 100)} min={100} max={300} onChange={(v) => aplicarAjuste("baixo", { zoom: v / 100 })} sufixo="%" />
            </div>
            <p className="text-xs text-muted-foreground">Arraste a foto na arte para enquadrar. Use a rolagem do mouse em cima dela para dar zoom.</p>
          </>
        );
      case "texto":
        return (
          <>
            <div className="space-y-1.5">
              <Rotulo>Nome do equipamento (topo)</Rotulo>
              <Input value={pr.titulo} maxLength={60} onChange={(e) => atualizarPreco({ titulo: e.target.value })} placeholder="Ex.: Empacotadora e dosadora automática" />
            </div>
            <div className="space-y-1.5">
              <Rotulo>Fabricante e modelo (faixa prata)</Rotulo>
              <Input value={pr.modelo} maxLength={40} onChange={(e) => atualizarPreco({ modelo: e.target.value })} placeholder="Ex.: Masipack MXCP-16" />
            </div>
          </>
        );
      case "preco":
        return (
          <>
            <div className="space-y-1.5">
              <Rotulo>Chamada</Rotulo>
              <Input value={pr.chamada} maxLength={30} onChange={(e) => atualizarPreco({ chamada: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Rotulo>Preço</Rotulo>
              <Input value={pr.preco} maxLength={24} onChange={(e) => atualizarPreco({ preco: e.target.value })} placeholder="R$ 0,00" />
            </div>
            <div className="space-y-1.5">
              <Rotulo>Preço anterior</Rotulo>
              <Input value={pr.precoAnterior} maxLength={24} onChange={(e) => atualizarPreco({ precoAnterior: e.target.value })} placeholder="Vem do anúncio quando houver" />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <label htmlFor="estudio-anterior" className="text-sm font-medium">Mostrar preço anterior riscado</label>
              <Switch id="estudio-anterior" checked={pr.mostrarAnterior} onCheckedChange={(mostrarAnterior) => atualizarPreco({ mostrarAnterior })} />
            </div>
            <p className="text-xs text-muted-foreground">O preço vem do anúncio. Se mudar aqui, muda só na arte.</p>
          </>
        );
      case "itens":
        return (
          <>
            {pr.destaques.map((d, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-border p-2">
                <div className="flex items-center justify-between">
                  <Rotulo>Número {i + 1}</Rotulo>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Excluir número ${i + 1}`} onClick={() => atualizarPreco({ destaques: pr.destaques.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <Input value={d.valor} maxLength={10} placeholder="Ex.: 150" onChange={(e) => atualizarPreco({ destaques: pr.destaques.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)) })} />
                <Input value={d.legenda} maxLength={30} placeholder="Ex.: unidades/minuto" onChange={(e) => atualizarPreco({ destaques: pr.destaques.map((x, j) => (j === i ? { ...x, legenda: e.target.value } : x)) })} />
              </div>
            ))}
            {pr.destaques.length < 2 && (
              <Button type="button" variant="outline" size="sm" onClick={() => atualizarPreco({ destaques: [...pr.destaques, { valor: "", legenda: "" }] })}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar número
              </Button>
            )}
            <p className="text-xs text-muted-foreground">Use só dados do anúncio ou da placa do equipamento.</p>
          </>
        );
      case "local":
        return (
          <>
            <div className="space-y-1.5">
              <Rotulo>Disponibilidade</Rotulo>
              <Input value={pr.disponibilidade} maxLength={24} onChange={(e) => atualizarPreco({ disponibilidade: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Rotulo>Local</Rotulo>
              <Input value={pr.local} maxLength={30} onChange={(e) => atualizarPreco({ local: e.target.value })} placeholder="Ex.: SP" />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <label htmlFor="estudio-pr-logo" className="text-sm font-medium">Logo no rodapé</label>
              <Switch id="estudio-pr-logo" checked={pr.mostrarLogo} onCheckedChange={(mostrarLogo) => atualizarPreco({ mostrarLogo })} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <label htmlFor="estudio-pr-site" className="text-sm font-medium">Site no rodapé</label>
              <Switch id="estudio-pr-site" checked={pr.mostrarSite} onCheckedChange={(mostrarSite) => atualizarPreco({ mostrarSite })} />
            </div>
          </>
        );
      default:
        return null;
    }
  };

  const painelPadrao = () => {
    switch (ferramentaAtiva) {
      case "fotos":
        return (
          <>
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
            {/* No Industrial a faixa acompanha o texto sozinha; a altura só vale no modelo Atual. */}
            {!industrial && <ControleSlider rotulo="Faixa escura — altura" valor={Math.round(f.faixa.altura * 100)} min={20} max={90} onChange={(v) => atualizar({ faixa: { ...f.faixa, altura: v / 100 } })} sufixo="%" />}
          </div>
          </>
        );
      case "texto":
        return <>          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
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
              {(palavrasPorLinha[i]?.length ?? 0) > 0 && (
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
          <p className="text-xs text-muted-foreground">Toque numa palavra para pintá-la de azul.</p>
          <AjusteFino rotulo="Tamanho do título" valor={f.titulo.tamanho} min={36} max={90} onChange={(v) => atualizar({ titulo: { ...f.titulo, tamanho: v } })} />
          <div className="flex items-center justify-between">
            <Rotulo>{industrial ? "Linha divisória azul" : "Linha divisória branca"}</Rotulo>
            <Switch checked={f.titulo.divisor} onCheckedChange={(v) => atualizar({ titulo: { ...f.titulo, divisor: v } })} />
          </div></>;
      case "itens":
        return <>          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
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
          <AjusteFino rotulo="Tamanho dos itens" valor={f.itens.tamanho} min={16} max={40} onChange={(v) => atualizar({ itens: { ...f.itens, tamanho: v } })} /></>;
      case "local":
        return <>          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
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
          <AjusteFino rotulo="Tamanho da cidade" valor={f.local.tamanhoCidade} min={16} max={40} onChange={(v) => atualizar({ local: { ...f.local, tamanhoCidade: v } })} /></>;
      case "logo":
        return <>          <div className="space-y-2">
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
          </div></>;
      case "ajustes":
        return (
          <>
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
          <PosicaoVertical nome="textos" rotulo="Posição dos textos" valor={textosDeslocamentoValido(f.textosDeslocamentoY, limiteTextos)} max={limiteTextos} onChange={(v) => atualizar({ textosDeslocamentoY: textosDeslocamentoValido(v, limiteTextos) })} />
        </div>
            {!industrial && (
              <div className="space-y-4 rounded-xl border border-border bg-card p-4">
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
              </div>
            )}
          </>
        );
      case "modelos":
        return <>          <div className="flex flex-col gap-2">
            <Button type="button" variant="outline" onClick={salvarModelo}>
              <Save className="mr-2 h-4 w-4" /> Salvar como modelo
            </Button>
            <Button type="button" variant="outline" onClick={() => void aplicarModelo()} disabled={!temModelo}>
              <Sparkles className="mr-2 h-4 w-4" /> Novo post a partir do modelo
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            O modelo guarda layout, cores e logos neste navegador. Ao aplicar, a foto e os textos são limpos.
          </p></>;
      default:
        return null;
    }
  };

  // Tamanho da arte: o maior possível dentro do espaço livre, sem distorcer.
  const areaRef = useRef<HTMLDivElement>(null);
  const [tamArte, setTamArte] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const medir = () => {
      const esc = Math.min(el.clientWidth / dims.w, el.clientHeight / dims.h);
      setTamArte({ w: Math.max(0, Math.floor(dims.w * esc)), h: Math.max(0, Math.floor(dims.h * esc)) });
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dims.w, dims.h]);

  const CURTO: Record<FormatoId, string> = { stories: "Stories 9:16", retrato: "Feed 4:5", feed: "Quadrado", alto: "Feed 3:4" };
  const tituloAnuncio = anuncios.find((a) => a.id === anuncioId);
  const nomeAnuncio = tituloAnuncio ? tituloAnuncio.titulo || [tituloAnuncio.fabricante, tituloAnuncio.modelo].filter(Boolean).join(" ") : "";
  const abrir = (id: string) => setFerramenta((atual) => (atual === id ? null : id));
  const barra = [{ id: "modelos", rotulo: "Modelos", icone: Sparkles }, ...ferramentas];
  const tituloFolha =
    ferramentaAtiva === "anuncio" ? "Anúncio" : ferramentaAtiva === "baixar" ? "Baixar" : ferramentaAtiva === "modelos" ? "Modelos" : ferramentas.find((t) => t.id === ferramentaAtiva)?.rotulo;

  const conteudoFolha = () => {
    if (ferramentaAtiva === "anuncio")
      return (
        <div className="space-y-2">
          {projetos.length > 0 && (
            <Select value={projetoFiltro} onValueChange={setProjetoFiltro}>
              <SelectTrigger aria-label="Projeto">
                <span className="truncate">Projeto: <b>{projetoFiltro === "todos" ? "Todos" : projetoFiltro === "sem" ? "Sem projeto" : (projetos.find((p) => p.id === projetoFiltro)?.titulo ?? "…")}</b></span>
              </SelectTrigger>
              <SelectContent className="z-[300]">
                <SelectItem value="todos">Todos os projetos</SelectItem>
                {projetos
                  .map((p) => ({ p, n: anuncios.filter((a) => p.ids.has(a.id)).length }))
                  .filter(({ n }) => n > 0)
                  .map(({ p, n }) => (
                    <SelectItem key={p.id} value={p.id}>{p.titulo} ({n})</SelectItem>
                  ))}
                <SelectItem value="sem">Sem projeto</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Input value={buscaAnuncio} onChange={(e) => setBuscaAnuncio(e.target.value)} placeholder="Buscar por nome, marca, modelo ou projeto…" aria-label="Buscar anúncio" autoFocus />
          <div className="max-h-[32svh] space-y-1 overflow-y-auto">
            {anunciosFiltrados(anuncios, buscaAnuncio, anuncioId, projetos, projetoFiltro).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  void puxarAnuncio(a.id);
                  setFerramenta(null);
                }}
                className={`block w-full truncate rounded-xl px-3 py-2.5 text-left text-sm ${a.id === anuncioId ? "bg-primary text-primary-foreground" : "hover:bg-white/5"}`}
              >
                {a.titulo || [a.fabricante, a.modelo].filter(Boolean).join(" ") || "Sem título"}
              </button>
            ))}
          </div>
        </div>
      );
    if (ferramentaAtiva === "baixar")
      return (
        <div className="grid gap-2">
          {imagens.video && !industrial && !precoModelo && (
            <Button className="min-h-11 rounded-2xl" onClick={() => void exportarVideo(formato)} disabled={exportando !== null}>
              {exportando === formato ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Vídeo {rotuloFormato(formato)}
            </Button>
          )}
          {[formato, ...formatosDisponiveis.filter((id) => id !== formato)].map((id, k) => (
            <Button key={id} className="min-h-11 justify-between rounded-2xl" variant={k === 0 ? "default" : "outline"} onClick={() => exportar(id)} disabled={exportando !== null || recortando}>
              <span className="flex items-center">
                {exportando === id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {rotuloFormato(id)}
              </span>
              <span className="text-xs opacity-70">{FORMATOS[id].w}×{FORMATOS[id].h}</span>
            </Button>
          ))}
        </div>
      );
    if (ferramentaAtiva === "modelos")
      return (
        <div className="flex gap-4 overflow-x-auto pb-1">
          {MODELOS_VISUAIS.map((m) => {
            const ativo = (estado.estilo ?? "atual") === m.id;
            return (
              <button key={m.id} type="button" onClick={() => setEstado((prev) => ({ ...prev, estilo: m.id }))} className="flex shrink-0 flex-col items-center gap-1.5">
                <span className={`block h-24 w-16 rounded-xl ${ativo ? "ring-[3px] ring-primary ring-offset-2 ring-offset-[#151B26]" : "opacity-80"}`} style={{ background: m.fundo }} />
                <span className={`text-xs ${ativo ? "font-semibold text-white" : "text-white/70"}`}>{m.rotulo}</span>
              </button>
            );
          })}
        </div>
      );
    return precoModelo ? painelPreco() : painelPadrao();
  };

  return (
    // Estúdio em tela cheia, escuro, pensado primeiro para o celular: arte no meio, menu embaixo.
    <div className="dark fixed inset-0 z-[200] flex flex-col bg-[#0B0F16] text-white [&_input:not([type=color])]:min-h-11 [&_input:not([type=color])]:min-w-0 [&_input:not([type=color])]:text-base">
      {/* Topo */}
      <div className="flex items-center gap-2 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <a href="/admin" aria-label="Voltar ao painel" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/10">
          <ArrowLeft className="h-5 w-5" />
        </a>
        <button type="button" onClick={() => abrir("anuncio")} className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-white/10 px-3.5 py-2 text-left text-sm">
          <Search className="h-4 w-4 shrink-0 opacity-70" />
          <span className="min-w-0 flex-1 truncate">{nomeAnuncio || "Escolher anúncio"}</span>
          {carregandoAnuncio ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />}
        </button>
        <Button type="button" size="sm" className="h-10 shrink-0 rounded-full px-4" onClick={() => abrir("baixar")}>
          <Download className="mr-1.5 h-4 w-4" /> Baixar
        </Button>
      </div>

      {/* Corpo: no celular, tudo empilhado; no computador, arte à esquerda e painel + menu na lateral direita. */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Formatos */}
      <div className="flex justify-center gap-1.5 overflow-x-auto px-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {formatosDisponiveis.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => trocarFormato(id)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${formato === id ? "bg-white text-[#0B0F16]" : "bg-white/10 text-white/80"}`}
          >
            {CURTO[id]}
          </button>
        ))}
      </div>

      {/* Arte */}
      <div className="relative min-h-0 flex-1 px-3">
        <div ref={areaRef} className="flex h-full w-full items-center justify-center">
        <div
          className="relative overflow-hidden rounded-xl bg-black shadow-2xl"
          style={{ width: tamArte.w || undefined, height: tamArte.h || undefined }}
        >
          {fontesProntas ? (
            <canvas
              ref={canvasRef}
              onPointerDown={aoApertar}
              onPointerMove={aoMover}
              onPointerUp={aoSoltar}
              onPointerCancel={() => (arrasto.current = null)}
              className="block h-full w-full touch-none"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-white/70">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparando o estúdio…
            </div>
          )}
          {fontesProntas && !precoModelo && (
            <div className="absolute right-2 flex -translate-y-1/2 flex-col gap-1" style={{ top: `${Math.min(92, Math.max(8, blocoTopo * 100))}%` }}>
              <button type="button" aria-label="Subir título e itens" disabled={(f.textosDeslocamentoY ?? 0) <= -0.5} onClick={() => ajustarTextos(-0.01)} className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 disabled:opacity-40">
                <ArrowUp className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Descer título e itens" disabled={(f.textosDeslocamentoY ?? 0) >= limiteTextos} onClick={() => ajustarTextos(0.01)} className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 disabled:opacity-40">
                <ArrowDown className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        </div>
        {industrial && recortando && (
          <p role="status" className="absolute bottom-2 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-xs"><Loader2 className="h-3.5 w-3.5 animate-spin" />Recortando...</p>
        )}
      </div>
      {!ferramentaAtiva && <p className="px-3 pt-1.5 text-center text-[11px] text-white/50 lg:pb-2">Toque num texto para editar · arraste a foto para enquadrar</p>}
      </div>

      {/* Folha da ferramenta (abre por cima do menu) */}
      {ferramentaAtiva && (
        <div className="mx-2 mt-2 max-h-[38svh] overflow-y-auto rounded-2xl bg-[#151B26] p-4 text-foreground shadow-2xl lg:my-2 lg:ml-0 lg:mr-0 lg:max-h-none lg:w-[380px] lg:shrink-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="flex-1 font-semibold text-white">{tituloFolha}</p>
            <button
              type="button"
              onClick={() => setFerramenta(null)}
              className="hidden items-center gap-1 rounded-full border border-white/20 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10 lg:inline-flex"
            >
              <ChevronLeft className="h-3.5 w-3.5 rotate-180" /> Minimizar
            </button>
            <button type="button" aria-label="Fechar" onClick={() => setFerramenta(null)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/10">
              <X className="h-4 w-4 text-white" />
            </button>
          </div>
          <div className="space-y-4">{conteudoFolha()}</div>
        </div>
      )}

      {/* Menu embaixo */}
      <div className="mt-2 flex justify-around gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-white/10 px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 lg:mt-0 lg:w-[84px] lg:shrink-0 lg:flex-col lg:justify-start lg:gap-2 lg:overflow-y-auto lg:overflow-x-hidden lg:border-l lg:border-t-0 lg:px-1 lg:py-3">
        {barra.map((t) => {
          const Icone = t.icone;
          const ativo = ferramentaAtiva === t.id;
          return (
            <button key={t.id} type="button" onClick={() => abrir(t.id)} className={`flex min-w-[56px] shrink-0 flex-col items-center gap-1 rounded-xl px-1.5 py-1 ${ativo ? "text-white" : "text-white/60"}`}>
              <span className={`grid h-9 w-9 place-items-center rounded-full ${ativo ? "bg-primary" : ""}`}>
                <Icone className="h-5 w-5" />
              </span>
              <span className="text-[11px] font-medium">{t.rotulo}</span>
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
}

/** Busca sem acento e sem diferenciar maiúsculas, por título, fabricante e modelo. O anúncio já escolhido continua na lista. */
function normalizarBusca(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function anunciosFiltrados(lista: AnuncioResumo[], busca: string, selecionado?: string, projetos: ProjetoEstudio[] = [], projeto = "todos"): AnuncioResumo[] {
  const emAlgum = (id: string) => projetos.some((p) => p.ids.has(id));
  const doProjeto = projeto === "todos" ? lista
    : projeto === "sem" ? lista.filter((a) => !emAlgum(a.id))
    : lista.filter((a) => projetos.find((p) => p.id === projeto)?.ids.has(a.id));
  const termos = normalizarBusca(busca).split(/\s+/).filter(Boolean);
  if (!termos.length) return doProjeto;
  return doProjeto.filter((a) => {
    if (selecionado && a.id === selecionado) return true;
    const nomesProjeto = projetos.filter((p) => p.ids.has(a.id)).map((p) => p.titulo);
    const texto = normalizarBusca([a.titulo, a.fabricante, a.modelo, ...nomesProjeto].filter(Boolean).join(" "));
    return termos.every((termo) => texto.includes(termo));
  });
}
