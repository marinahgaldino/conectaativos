import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { caminhoMiniatura, gerarMiniatura } from "@/lib/miniatura";
import { CapaDoVideo } from "@/components/admin/CapaDoVideo";
import { optimizePhoto } from "@/lib/watermark";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Cloud, Loader2, Lock, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { ExistingPhotos } from "@/components/admin/ExistingPhotos";
import { SimilarAnunciosWarning } from "@/components/admin/SimilarAnunciosWarning";
import { PhotoUploader, type UploadedPhoto } from "@/components/admin/PhotoUploader";
import { VideoUploader, type UploadedVideo } from "@/components/admin/VideoUploader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { listAdminColecoes } from "@/lib/colecoes.functions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CONTATO, regioes, ufs, type EquipmentStatus } from "@/data/equipment";
import { supabase } from "@/integrations/supabase/client";
import {
  MAX_DESTAQUES,
  countFeaturedEquipments,
  createEquipment,
  getEquipmentById,
  getEquipmentNotes,
  getEquipmentPhotoUrls,
  getMyAccess,
  saveEquipmentDraft,
  saveEquipmentNotes,
  setEquipmentCover,
  updateEquipment,
} from "@/lib/equipments.functions";
import {
  deleteDraft,
  emptyForm,
  formatSavedAt,
  getDraft,
  makeThumb,
  saveDraft,
  setActiveDraft,
  type Draft,
  type DraftForm,
} from "@/lib/admin-drafts";
import { THEMES, THEME_TECNICOS, type Tema } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { lerPrecoBrasileiro, formatarPreco, formatarCampoPreco } from "@/lib/preco";
import {
  formatarPercentual,
  ganhoComissao,
  lerPercentual,
  precoComComissao,
  sugestoesArredondamento,
} from "@/lib/comissao";
import {
  precisaConfirmarReducao,
  type DecisaoReducao,
  type ReducaoAtual,
} from "@/lib/preco-reduzido";

import { faltasParaPublicar, type CampoPublicacao } from "@/lib/publicacao";

/** Campos obrigatórios: regra compartilhada em src/lib/publicacao.ts. */
type CampoObrigatorio = CampoPublicacao;

/** Campos que ajudam muito na venda, mas não bloqueiam a publicação. */
const camposRecomendados = [
  { key: "fabricante", label: "Fabricante" },
  { key: "modelo", label: "Modelo" },
] as const;

type Origem = "novo" | "banco" | "local" | "edicao";
type Extra = { nome: string; valor: string };

const PASSOS = ["Fotos", "Essencial", "Detalhes", "Preço"] as const;

function temaDe(form: DraftForm): Tema | "" {
  return THEMES.find((t) => (form.setores ?? []).includes(t)) ?? "";
}

function nomesDoTema(tema: Tema | ""): string[] {
  return tema ? THEME_TECNICOS[tema].map((c) => c.nome) : [];
}

function camposFaltantes(form: DraftForm) {
  return faltasParaPublicar(form);
}

/** Separa os itens técnicos salvos entre os campos do tema e os "outros itens". */
function separarTecnicos(tecnicos: Record<string, string>, tema: Tema | "") {
  const nomes = nomesDoTema(tema);
  const doTema: Record<string, string> = {};
  const extras: Extra[] = [];
  for (const [nome, valor] of Object.entries(tecnicos)) {
    if (nome === "Preço negociável") continue; // agora é coluna própria
    if (nomes.includes(nome)) doTema[nome] = valor;
    else extras.push({ nome, valor });
  }
  return { doTema, extras };
}

interface LinhaAnuncio {
  titulo?: string | null;
  fabricante?: string | null;
  modelo?: string | null;
  categoria?: string | null;
  empresa?: string | null;
  cidade?: string | null;
  estado?: string | null;
  ano?: number | null;
  descricao?: string | null;
  preco_promocional?: number | null;
  modo_preco?: string | null;
  colecaoIds?: string[];
  preco_min?: number | null;
  preco_max?: number | null;
  sob_consulta?: boolean | null;
  status?: string | null;
  destaque?: boolean | null;
  novo?: boolean | null;
  tecnicos?: unknown;
  video_url?: string | null;
  setores?: string[] | null;
  watermark_opacity?: number | null;
  watermark_size?: number | null;
  itens_inclusos?: string | null;
  negociavel?: boolean | null;
  precificacao?: { valor_cliente: number | null; comissao_pct: number | null } | null;
}

function formDaLinha(row: LinhaAnuncio): DraftForm {
  const fabricante = row.fabricante === "Não informado" ? "" : (row.fabricante ?? "");
  const modelo = row.modelo === "Não informado" ? "" : (row.modelo ?? "");
  const setores = (row.setores ?? []) as string[];
  const tema = THEMES.find((t) => setores.includes(t)) ?? "";
  const { doTema, extras } = separarTecnicos((row.tecnicos ?? {}) as Record<string, string>, tema);
  return {
    ...emptyForm,
    fabricante,
    modelo,
    titulo: row.titulo ?? "",
    videoUrl: row.video_url ?? "",
    empresa: row.empresa ?? "",
    cidade: row.cidade ?? "",
    estado: row.estado ?? "",
    ano: row.ano ? String(row.ano) : "",
    tecnicos: doTema,
    itensExtras: extras,
    descricao: row.descricao ?? "",
    inclusos: [],
    inclusosText: row.itens_inclusos ?? "",
    precoPromocional: row.preco_promocional == null ? "" : formatarPreco(row.preco_promocional),
    modoPreco: row.modo_preco === "oferta" ? "oferta" : row.sob_consulta ? "consulta" : "preco",
    colecaoIds: row.colecaoIds ?? [],
    valorCliente:
      row.precificacao?.valor_cliente == null ? "" : formatarPreco(row.precificacao.valor_cliente),
    comissaoPct:
      row.precificacao?.comissao_pct == null
        ? ""
        : formatarPercentual(row.precificacao.comissao_pct),
    precoMin: row.preco_min == null ? "" : formatarPreco(row.preco_min),
    precoMax: row.preco_max == null ? "" : formatarPreco(row.preco_max),
    negociavel: row.negociavel ?? true,
    sobConsulta: Boolean(row.sob_consulta),
    status: (row.status ?? "disponivel") as EquipmentStatus,
    verificado: false,
    destaque: Boolean(row.destaque),
    novo: Boolean(row.novo),
    setores,
    watermarkOpacity: Number(row.watermark_opacity ?? 70),
    watermarkSize: Number(row.watermark_size ?? 25),
  };
}

/** Rascunhos antigos do navegador: converte os campos que mudaram de lugar. */
function normalizarLocal(d: Draft): Draft {
  const f = d.form;
  const tema = temaDe(f);
  const base = f.itensExtras
    ? { doTema: f.tecnicos, extras: f.itensExtras }
    : separarTecnicos(f.tecnicos ?? {}, tema);
  const extras = [...base.extras];
  if (!f.itensExtras && f.observacoes?.trim())
    extras.push({ nome: "Observações", valor: f.observacoes.trim() });
  return {
    ...d,
    form: {
      ...emptyForm,
      ...f,
      tecnicos: base.doTema,
      itensExtras: extras,
      inclusosText: f.inclusosText || (f.inclusos ?? []).join(", "),
    },
  };
}

function novoRascunho(): Draft {
  const agora = Date.now();
  return {
    id: `novo-${crypto.randomUUID()}`,
    form: { ...emptyForm, tecnicos: {}, inclusos: [], itensExtras: [], setores: [] },
    photos: [],
    coverId: null,
    step: 0,
    scroll: 0,
    criadoEm: agora,
    atualizadoEm: agora,
  };
}

function temConteudo(d: Draft, extrasMidia: number) {
  const f = d.form;
  return Boolean(
    f.titulo.trim() ||
    f.fabricante.trim() ||
    f.modelo.trim() ||
    f.estado ||
    temaDe(f) ||
    f.descricao.trim() ||
    d.photos.length ||
    extrasMidia,
  );
}

export function EquipmentWizard({
  draftId,
  equipmentId,
  rascunhoId,
  projetoId,
  estadoInicial,
  clienteVinculado = false,
  aoConcluir,
}: {
  draftId?: string;
  equipmentId?: string;
  rascunhoId?: string;
  projetoId?: string;
  estadoInicial?: string;
  /** Anúncio de cliente: rascunho só salva; publicar é feito na página do cliente. */
  clienteVinculado?: boolean;
  /** Se veio de outra tela (ex.: visão do projeto), volta para ela depois de salvar/publicar. */
  aoConcluir?: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [origem, setOrigem] = useState<Origem>("novo");
  const [salvando, setSalvando] = useState(false);
  const [salvoEm, setSalvoEm] = useState<number | null>(null);
  const [publicando, setPublicando] = useState(false);
  const [categoriaBanco, setCategoriaBanco] = useState("outro");
  const [fotosExistentes, setFotosExistentes] = useState<string[]>([]);
  const [capaExistente, setCapaExistente] = useState<string | null>(null);
  const [fotosComMarcaAntiga, setFotosComMarcaAntiga] = useState<string[]>([]);
  const [urlsExistentes, setUrlsExistentes] = useState<Record<string, string>>({});
  const [videosExistentes, setVideosExistentes] = useState<string[]>([]);
  const [videos, setVideos] = useState<UploadedVideo[]>([]);
  const [erros, setErros] = useState<CampoObrigatorio[]>([]);
  // Celular e tablet: o formulário vira 4 etapas (no computador continua tudo numa página).
  const [passo, setPasso] = useState(0);
  const [marcaAberta, setMarcaAberta] = useState(false);
  function irParaPasso(n: number) {
    setPasso(Math.max(0, Math.min(PASSOS.length - 1, n)));
    requestAnimationFrame(() => document.getElementById("topo-wizard")?.scrollIntoView({ block: "start" }));
  }
  const [enviadoParaAnalise, setEnviadoParaAnalise] = useState<string | null>(null);
  const [confirmarRecomendados, setConfirmarRecomendados] = useState<string[] | null>(null);
  const precoAtualRef = useRef<ReducaoAtual | null>(null);
  const [confirmarReducao, setConfirmarReducao] = useState(false);
  const [removerReducao, setRemoverReducao] = useState(false);

  const editando = origem === "edicao";
  const noBanco = origem === "novo" || origem === "banco";

  const filesRef = useRef(new Map<string, File>());
  const pastaRef = useRef(crypto.randomUUID());
  const dbIdRef = useRef<string | null>(rascunhoId ?? null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const salvandoRef = useRef<Promise<void> | null>(null);
  const pendenteRef = useRef(false);
  const carregadoRef = useRef(false);
  const estadoRef = useRef({
    draft,
    fotosExistentes,
    capaExistente,
    videosExistentes,
    videos,
    categoriaBanco,
  });
  estadoRef.current = {
    draft,
    fotosExistentes,
    capaExistente,
    videosExistentes,
    videos,
    categoriaBanco,
  };

  const publicar = useServerFn(createEquipment);
  const salvarEdicao = useServerFn(updateEquipment);
  const buscarAnuncio = useServerFn(getEquipmentById);
  const buscarAcesso = useServerFn(getMyAccess);
  const buscarFotos = useServerFn(getEquipmentPhotoUrls);
  const salvarCapa = useServerFn(setEquipmentCover);
  const contarDestaques = useServerFn(countFeaturedEquipments);
  const salvarRascunhoFn = useServerFn(saveEquipmentDraft);
  const buscarNotas = useServerFn(getEquipmentNotes);
  const salvarNotas = useServerFn(saveEquipmentNotes);
  const { data: acesso } = useQuery({ queryKey: ["me", "access"], queryFn: () => buscarAcesso() });
  const isAdmin = acesso?.isAdmin ?? false;
  const buscarColecoes = useServerFn(listAdminColecoes);
  const colecoes = useQuery({
    queryKey: ["admin-colecoes"],
    queryFn: () => buscarColecoes(),
    enabled: isAdmin,
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Abertura: anúncio publicado, rascunho do banco, rascunho antigo do navegador ou novo.
  useEffect(() => {
    if (draft) return undefined;
    const remotoId = equipmentId ?? rascunhoId;
    if (remotoId) {
      let ativo = true;
      void (async () => {
        try {
          const row = await buscarAnuncio({ data: { id: remotoId } });
          if (!ativo || !row) return;
          setCategoriaBanco(row.categoria || "outro");
          precoAtualRef.current = row;
          setFotosExistentes((row.fotos ?? []) as string[]);
          setFotosComMarcaAntiga((row.legacy_watermark_photos ?? []) as string[]);
          setCapaExistente((row.imagem ?? null) as string | null);
          setVideosExistentes((row.videos ?? []) as string[]);
          const agora = Date.now();
          setOrigem(equipmentId ? "edicao" : "banco");
          setDraft({
            id: remotoId,
            form: formDaLinha(row as LinhaAnuncio),
            photos: [],
            coverId: null,
            step: 0,
            scroll: 0,
            criadoEm: agora,
            atualizadoEm: agora,
          });
          if (!equipmentId) {
            try {
              const { notas } = await buscarNotas({ data: { id: remotoId } });
              if (ativo && notas)
                setDraft((d) => (d ? { ...d, form: { ...d.form, notasInternas: notas } } : d));
            } catch {
              // Só a administradora tem anotações.
            }
          }
        } catch (error) {
          toast.error(
            error instanceof Error ? error.message : "Não foi possível carregar o anúncio.",
          );
        }
      })();
      return () => {
        ativo = false;
      };
    }

    const local = draftId ? getDraft(draftId) : undefined;
    if (local) {
      setActiveDraft(local.id);
      setOrigem("local");
      setDraft(normalizarLocal(local));
      return undefined;
    }
    setOrigem("novo");
    const novo = novoRascunho();
    if (projetoId)
      novo.form = { ...novo.form, colecaoIds: [projetoId], estado: estadoInicial ?? "" };
    setDraft(novo);
    return undefined;
  }, [
    draft,
    draftId,
    equipmentId,
    rascunhoId,
    projetoId,
    estadoInicial,
    buscarAnuncio,
    buscarNotas,
  ]);

  // Links dos vídeos já salvos (para escolher um momento como capa).
  const [urlsVideos, setUrlsVideos] = useState<Record<string, string>>({});
  useEffect(() => {
    const faltando = videosExistentes.filter((path) => !urlsVideos[path]);
    if (faltando.length === 0) return;
    let ativo = true;
    void buscarFotos({ data: { paths: faltando } })
      .then((mapa) => ativo && setUrlsVideos((a) => ({ ...a, ...mapa })))
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [videosExistentes, urlsVideos, buscarFotos]);

  // Links para exibir as fotos já salvas.
  useEffect(() => {
    const faltando = fotosExistentes.filter((path) => !urlsExistentes[path]);
    if (faltando.length === 0) return;
    let ativo = true;
    void (async () => {
      try {
        const mapa = await buscarFotos({ data: { paths: faltando } });
        if (ativo) setUrlsExistentes((atual) => ({ ...atual, ...mapa }));
      } catch {
        // Sem link mostramos apenas o espaço da foto.
      }
    })();
    return () => {
      ativo = false;
    };
  }, [fotosExistentes, urlsExistentes, buscarFotos]);

  /** Envia ao armazenamento as fotos e vídeos escolhidos nesta sessão. */
  async function enviarMidiasDaSessao(
    fotosDaSessao: Draft["photos"],
    videosDaSessao: UploadedVideo[],
  ) {
    const pasta = pastaRef.current;
    const fotos: Array<{ id: string; path: string }> = [];
    for (const photo of fotosDaSessao) {
      const file = filesRef.current.get(photo.id);
      if (!file) continue;
      const extensao = photo.name.split(".").pop() ?? "jpg";
      const caminho = `${pasta}/original-${crypto.randomUUID()}.${extensao}`;
      const { error } = await supabase.storage.from("equipamentos").upload(caminho, file, {
        contentType: file.type,
        upsert: false,
      });
      if (error) {
        // Mantém as demais fotos e o formulário; avisa qual falhou.
        console.error("[fotos] falha no envio", photo.name, error);
        toast.error(`A foto "${photo.name}" não foi enviada: ${error.message}`);
        continue;
      }
      fotos.push({ id: photo.id, path: caminho });
      // Miniatura leve para os cards do site (opcional: falha não bloqueia o envio).
      void gerarMiniatura(file).then((mini) =>
        mini
          ? supabase.storage
              .from("equipamentos")
              .upload(caminhoMiniatura(caminho), mini, { contentType: "image/webp", upsert: true })
              .then(({ error: e }) => e && console.warn("[fotos] miniatura", e.message))
          : undefined,
      );
    }
    const vids: Array<{ id: string; path: string }> = [];
    for (const video of videosDaSessao) {
      const extensao = video.name.split(".").pop() ?? "mp4";
      const caminho = `${pasta}/video-${crypto.randomUUID()}.${extensao}`;
      const { error } = await supabase.storage.from("equipamentos").upload(caminho, video.file, {
        contentType: video.file.type,
        upsert: false,
      });
      if (error) throw error;
      vids.push({ id: video.id, path: caminho });
    }
    return { fotos, vids };
  }

  function montarValores(
    form: DraftForm,
    midia: { fotos: string[]; imagem: string | null; videos: string[]; legacy: string[] },
  ) {
    const tema = temaDe(form);
    const tecnicos: Record<string, string> = {};
    for (const nome of nomesDoTema(tema)) {
      const v = (form.tecnicos[nome] ?? "").trim();
      if (v) tecnicos[nome] = v;
    }
    for (const extra of form.itensExtras ?? []) {
      const nome = extra.nome.trim();
      const valor = extra.valor.trim();
      if (nome && valor) tecnicos[nome] = valor;
    }
    return {
      titulo: form.titulo.trim(),
      fabricante: form.fabricante.trim() || "Não informado",
      modelo: form.modelo.trim() || "Não informado",
      categoria: estadoRef.current.categoriaBanco || "outro",
      empresa: form.empresa.trim() || null,
      cidade: form.cidade.trim() || null,
      estado: form.estado,
      ano: form.ano ? Number(form.ano) : null,
      descricao: form.descricao.trim() || null,
      preco_min:
        (form.modoPreco ?? (form.sobConsulta ? "consulta" : "preco")) === "preco"
          ? lerPrecoBrasileiro(form.precoMin)
          : null,
      preco_promocional: lerPrecoBrasileiro(form.precoPromocional ?? ""),
      modo_preco: form.modoPreco ?? (form.sobConsulta ? ("consulta" as const) : ("preco" as const)),
      ...(isAdmin
        ? {
            colecaoIds: form.colecaoIds ?? [],
            precificacao: {
              valor_cliente: lerPrecoBrasileiro(form.valorCliente ?? ""),
              comissao_pct: lerPercentual(form.comissaoPct),
            },
          }
        : {}),
      preco_max: null,
      sob_consulta: (form.modoPreco ?? (form.sobConsulta ? "consulta" : "preco")) === "consulta",
      status: form.status,
      novo: form.novo,
      tecnicos,
      fotos: midia.fotos,
      videos: midia.videos,
      video_url: form.videoUrl.trim() ? form.videoUrl.trim() : null,
      imagem: midia.imagem,
      setores: form.setores ?? [],
      watermark_opacity: Math.min(100, Math.max(0, form.watermarkOpacity ?? 70)),
      watermark_size: Math.min(60, Math.max(15, form.watermarkSize ?? 25)),
      legacy_watermark_photos: midia.legacy,
      itens_inclusos: (form.inclusosText ?? "").trim() || null,
      negociavel: form.negociavel,
    };
  }

  /** Salva o rascunho no banco (com as fotos já enviadas), para abrir em qualquer aparelho. */
  const salvarNoBanco = useCallback(async (): Promise<void> => {
    if (salvandoRef.current) {
      pendenteRef.current = true;
      return salvandoRef.current;
    }
    const tarefa = (async () => {
      const atual = estadoRef.current;
      const d = atual.draft;
      if (!d) return;
      setSalvando(true);
      try {
        const subir = isAdmin
          ? await enviarMidiasDaSessao(d.photos, atual.videos)
          : { fotos: [], vids: [] };
        const fotos = [...atual.fotosExistentes, ...subir.fotos.map((f) => f.path)];
        const capaSessao = subir.fotos.find((f) => f.id === d.coverId)?.path;
        const imagem =
          (atual.capaExistente && fotos.includes(atual.capaExistente)
            ? atual.capaExistente
            : null) ??
          capaSessao ??
          fotos[0] ??
          null;
        const videosSalvos = [...atual.videosExistentes, ...subir.vids.map((v) => v.path)];
        const valores = montarValores(d.form, { fotos, imagem, videos: videosSalvos, legacy: [] });
        const res = await salvarRascunhoFn({
          data: { id: dbIdRef.current ?? undefined, values: valores },
        });
        const primeiro = !dbIdRef.current;
        dbIdRef.current = res.id;
        if (isAdmin && (d.form.notasInternas ?? "").trim()) {
          await salvarNotas({ data: { id: res.id, notas: d.form.notasInternas ?? "" } });
        }
        if (subir.fotos.length || subir.vids.length) {
          const enviadas = new Set(subir.fotos.map((f) => f.id));
          const videosEnviados = new Set(subir.vids.map((v) => v.id));
          subir.fotos.forEach((f) => filesRef.current.delete(f.id));
          setFotosExistentes(fotos);
          setCapaExistente(imagem);
          setVideosExistentes(videosSalvos);
          setVideos((lista) => lista.filter((v) => !videosEnviados.has(v.id)));
          setDraft((x) =>
            x ? { ...x, photos: x.photos.filter((p) => !enviadas.has(p.id)), coverId: null } : x,
          );
        }
        setSalvoEm(Date.now());
        if (primeiro) {
          setOrigem("banco");
          // Mantém o caminho de volta (projeto ou visão) depois do primeiro salvamento.
          const atual = new URLSearchParams(window.location.search);
          const voltarProjeto = atual.get("voltarProjeto");
          const visao = atual.get("visao");
          void navigate({
            to: "/admin/equipamentos",
            search: {
              rascunho: res.id,
              ...(voltarProjeto ? { voltarProjeto } : {}),
              ...(visao ? { visao } : {}),
            },
            replace: true,
          });
        }
        void queryClient.invalidateQueries({ queryKey: ["rascunhos-banco"] });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Não foi possível salvar o rascunho.");
      } finally {
        setSalvando(false);
      }
    })();
    salvandoRef.current = tarefa;
    await tarefa;
    salvandoRef.current = null;
    if (pendenteRef.current) {
      pendenteRef.current = false;
      await salvarNoBanco();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, salvarRascunhoFn, salvarNotas, navigate, queryClient]);

  // Salvamento automático.
  useEffect(() => {
    if (!draft || editando) return;
    if (!carregadoRef.current) {
      carregadoRef.current = true;
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    if (origem === "local") {
      timerRef.current = setTimeout(() => {
        const salvo = saveDraft(draft);
        setSalvoEm(salvo.atualizadoEm);
      }, 500);
      return;
    }
    if (!dbIdRef.current && !temConteudo(draft, videos.length)) return;
    timerRef.current = setTimeout(() => void salvarNoBanco(), 1500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.form, draft?.photos, draft?.coverId, fotosExistentes, capaExistente, videos.length, videosExistentes]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const set = useCallback(<K extends keyof DraftForm>(key: K, value: DraftForm[K]) => {
    setErros((atuais) =>
      atuais.includes(key as CampoObrigatorio) ? atuais.filter((k) => k !== key) : atuais,
    );
    setDraft((atual) => (atual ? { ...atual, form: { ...atual.form, [key]: value } } : atual));
  }, []);

  function aplicarComissao(valorTxt: string, pctTxt: string) {
    const valor = lerPrecoBrasileiro(valorTxt),
      pct = lerPercentual(pctTxt);
    setDraft((atual) =>
      atual
        ? {
            ...atual,
            form: {
              ...atual.form,
              valorCliente: valorTxt,
              comissaoPct: pctTxt,
              ...(valor != null && pct != null
                ? { precoMin: formatarPreco(precoComComissao(valor, pct)) }
                : {}),
            },
          }
        : atual,
    );
  }
  // Comissão vazia herda a comissão padrão do projeto marcado.
  const colecoesMarcadas = draft?.form.colecaoIds;
  useEffect(() => {
    const f = draft?.form;
    if (!isAdmin || !f || (f.comissaoPct ?? "").trim()) return;
    const padrao = colecoes.data?.find(
      (c) => (colecoesMarcadas ?? []).includes(c.id) && c.comissao_padrao_pct != null,
    )?.comissao_padrao_pct;
    if (padrao != null) aplicarComissao(f.valorCliente ?? "", formatarPercentual(padrao));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, colecoes.data, colecoesMarcadas]);

  function escolherTema(tema: Tema) {
    setErros((a) => a.filter((k) => k !== "tema"));
    setDraft((atual) => {
      if (!atual) return atual;
      const f = atual.form;
      const nomes = nomesDoTema(tema);
      // Nada se perde: o que não é do novo tema vai para "outros itens" e vice-versa.
      const tecnicos: Record<string, string> = {};
      const extras: Extra[] = [];
      for (const [nome, valor] of Object.entries(f.tecnicos)) {
        if (nomes.includes(nome)) tecnicos[nome] = valor;
        else if (valor.trim()) extras.push({ nome, valor });
      }
      for (const extra of f.itensExtras ?? []) {
        if (nomes.includes(extra.nome.trim()) && !tecnicos[extra.nome.trim()])
          tecnicos[extra.nome.trim()] = extra.valor;
        else extras.push(extra);
      }
      const outros = (f.setores ?? []).filter((s) => !(THEMES as readonly string[]).includes(s));
      return {
        ...atual,
        form: { ...f, setores: [tema, ...outros], tecnicos, itensExtras: extras },
      };
    });
  }

  const tentarDestaque = async (v: boolean) => {
    if (!draft) return;
    if (!v || draft.form.destaque) {
      set("destaque", v);
      return;
    }
    try {
      const total = await contarDestaques();
      if (total >= MAX_DESTAQUES) {
        toast.error(`Você já tem ${MAX_DESTAQUES} destaques. Tire um antes de adicionar outro.`);
        return;
      }
      set("destaque", true);
    } catch {
      toast.error("Não foi possível verificar os destaques agora.");
    }
  };

  const photos: UploadedPhoto[] = useMemo(
    () =>
      (draft?.photos ?? []).map((p) => {
        const file = filesRef.current.get(p.id);
        const base = { id: p.id, name: p.name, url: p.thumb };
        return file ? { ...base, file } : base;
      }),
    [draft?.photos],
  );

  async function onPhotosChange(lista: UploadedPhoto[]) {
    if (!draft) return;
    const anteriores = new Map(draft.photos.map((p) => [p.id, p]));
    const novas = await Promise.all(
      lista.map(async (p) => {
        const existente = anteriores.get(p.id);
        if (existente) return existente;
        if (p.file) filesRef.current.set(p.id, p.file);
        const thumb = p.file ? await makeThumb(p.file) : p.url;
        return { id: p.id, name: p.name, thumb };
      }),
    );
    setDraft((atual) =>
      atual
          ? {
              ...atual,
              photos: novas,
              // Anúncio que já tem capa: foto nova entra como foto comum, não como segunda capa.
              coverId:
                atual.coverId && novas.some((p) => p.id === atual.coverId)
                  ? atual.coverId
                  : capaExistente && fotosExistentes.includes(capaExistente)
                    ? null
                    : (novas[0]?.id ?? null),
            }
          : atual,
    );
  }

  async function salvarRascunhoAgora() {
    if (!draft) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (origem === "local") {
      saveDraft(draft);
      setSalvoEm(Date.now());
      toast.success("Rascunho salvo");
      return;
    }
    await salvarNoBanco();
    if (dbIdRef.current) {
      toast.success("Rascunho salvo");
      aoConcluir?.();
    }
  }

  async function enviar(ignorarRecomendados = false, decisao?: DecisaoReducao) {
    if (!draft) return;
    const { form } = draft;
    const faltantes = camposFaltantes(form);
    if (faltantes.length > 0) {
      setErros(faltantes.map((c) => c.key));
      toast.error(
        faltantes.length === 1
          ? `Falta preencher: ${faltantes[0]!.label}.`
          : `Faltam ${faltantes.length} campos obrigatórios: ${faltantes.map((c) => c.label).join(", ")}.`,
      );
      const alvo = document.getElementById(`campo-${faltantes[0]!.key}`);
      const etapa = alvo?.closest("[data-passo]")?.getAttribute("data-passo");
      if (etapa) setPasso(Number(etapa));
      requestAnimationFrame(() => {
        document
          .getElementById(`campo-${faltantes[0]!.key}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }
    setErros([]);

    const recomendadosVazios = camposRecomendados.filter((c) => !form[c.key].trim());
    if (!ignorarRecomendados && recomendadosVazios.length > 0) {
      setConfirmarRecomendados(recomendadosVazios.map((c) => c.label));
      return;
    }
    setConfirmarRecomendados(null);

    const atualPreco = precoAtualRef.current;
    const novoPreco =
      (form.modoPreco ?? "preco") === "preco" ? lerPrecoBrasileiro(form.precoMin) : null;
    if (
      editando &&
      atualPreco &&
      precisaConfirmarReducao(atualPreco, novoPreco) &&
      !decisao &&
      !removerReducao
    ) {
      setConfirmarReducao(true);
      return;
    }
    setConfirmarReducao(false);

    if (
      origem === "local" &&
      draft.photos.length > 0 &&
      draft.photos.every((p) => !filesRef.current.has(p.id))
    ) {
      toast.error("As fotos deste rascunho antigo precisam ser reenviadas antes de publicar.");
      return;
    }

    setPublicando(true);
    try {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (salvandoRef.current) await salvandoRef.current;
      const atual = estadoRef.current;
      const d = atual.draft ?? draft;
      const subir = await enviarMidiasDaSessao(d.photos, atual.videos);
      const fotos = [...atual.fotosExistentes, ...subir.fotos.map((f) => f.path)];
      const capaSessao = subir.fotos.find((f) => f.id === d.coverId)?.path;
      const imagem =
        (atual.capaExistente && fotos.includes(atual.capaExistente) ? atual.capaExistente : null) ??
        capaSessao ??
        fotos[0] ??
        null;
      const videosFinais = [...atual.videosExistentes, ...subir.vids.map((v) => v.path)];
      const valores = montarValores(d.form, {
        fotos,
        imagem,
        videos: videosFinais,
        legacy: editando ? fotosComMarcaAntiga.filter((p) => fotos.includes(p)) : [],
      });

      if (editando && equipmentId) {
        await salvarEdicao({
          data: {
            id: equipmentId,
            values: {
              ...valores,
              reducao: removerReducao ? "remover" : decisao,
              publicado: true,
              verificado: false,
              destaque: d.form.destaque,
              rascunho: false,
            },
          },
        });
        toast.success("Anúncio atualizado!");
      } else {
        const criado = await publicar({
          data: {
            ...valores,
            publicado: isAdmin,
            verificado: false,
            destaque: isAdmin && d.form.destaque,
            rascunho: false,
            draftId: dbIdRef.current ?? undefined,
            notasInternas: (d.form.notasInternas ?? "").trim() || undefined,
          },
        });
        if (origem === "local") deleteDraft(d.id);
        void queryClient.invalidateQueries({ queryKey: ["rascunhos-banco"] });
        if (criado.emAnalise) {
          setEnviadoParaAnalise(valores.titulo);
          toast.success("Equipamento enviado para análise!");
          return;
        }
        toast.success("Equipamento publicado!");
      }
      if (aoConcluir) aoConcluir();
      else void navigate({ to: "/admin/publicados" });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível publicar o equipamento.",
      );
    } finally {
      setPublicando(false);
    }
  }

  if (enviadoParaAnalise) {
    const mensagem = `Olá! Acabei de enviar o equipamento "${enviadoParaAnalise}" para análise na Conecta Ativos.`;
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-border bg-surface p-6 text-center shadow-soft sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft">
          <Check className="h-6 w-6 text-primary" />
        </div>
        <h2 className="mt-4 text-xl font-semibold text-graphite">
          Equipamento enviado para análise
        </h2>
        <p className="mt-2 text-sm text-metal">
          Recebemos <span className="font-medium text-graphite">{enviadoParaAnalise}</span>. Nossa
          equipe vai revisar as informações e você receberá o ok assim que o anúncio for publicado
          no marketplace.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button asChild className="h-12 rounded-2xl">
            <a
              href={`${CONTATO.whatsappUrl}?text=${encodeURIComponent(mensagem)}`}
              target="_blank"
              rel="noreferrer"
            >
              Avisar no WhatsApp
            </a>
          </Button>
          <Button
            variant="outline"
            className="h-12 rounded-2xl"
            onClick={() => void navigate({ to: "/meus-anuncios" })}
          >
            Ver meus anúncios
          </Button>
        </div>
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="rounded-3xl border border-border bg-surface p-8 text-sm text-metal shadow-soft">
        Preparando o editor...
      </div>
    );
  }

  const { form } = draft;
  const tema = temaDe(form);
  const camposTema = tema ? THEME_TECNICOS[tema] : [];
  const extras = form.itensExtras ?? [];
  const setExtras = (lista: Extra[]) => set("itensExtras", lista);
  const mostrarExistentes = fotosExistentes.length > 0;

  const esconder = (n: number) => (passo !== n ? "max-lg:hidden" : "");
  const ultimo = passo === PASSOS.length - 1;

  return (
    <div id="topo-wizard" className="min-w-0 scroll-mt-20 pb-4">
      {/* No celular: some a barra de menus e o botão do WhatsApp para o botão Próximo ficar sempre à mão. */}
      <style>{`@media (max-width: 1023px) { [data-barra-celular], .fixed.bg-\\[\\#25D366\\] { display: none !important; } }`}</style>
      <nav aria-label="Etapas do anúncio" className="mb-4 grid grid-cols-4 gap-2 lg:hidden">
        {PASSOS.map((nome, i) => (
          <button
            key={nome}
            type="button"
            onClick={() => irParaPasso(i)}
            aria-current={passo === i ? "step" : undefined}
            className="min-w-0 text-center"
          >
            <span className={cn("block h-1.5 rounded-full", i <= passo ? "bg-primary" : "bg-border")} />
            <span className={cn("mt-1.5 block truncate text-[11px]", passo === i ? "font-semibold text-primary" : "text-metal")}>
              {i + 1} {nome}
            </span>
          </button>
        ))}
      </nav>
      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-6 lg:space-y-0">
        {/* 1. Fotos e vídeo */}
        <div data-passo={0} className={cn("min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto", esconder(0))}>
          <Secao
            numero={1}
            titulo="Fotos e vídeo"
            descricao="A 1ª foto é a capa. Arraste para reordenar."
          >
            {mostrarExistentes && (
              <div className="mb-6">
                <ExistingPhotos
                  paths={fotosExistentes}
                  urls={urlsExistentes}
                  coverPath={capaExistente}
                  onChange={setFotosExistentes}
                  onCoverChange={(path) => {
                    setCapaExistente(path);
                // Só uma capa por vez: escolher uma foto já salva tira a marca das fotos novas.
                if (path) setDraft((a) => (a ? { ...a, coverId: null } : a));
                    if (editando && equipmentId && path) {
                      salvarCapa({ data: { id: equipmentId, path } })
                        .then(() => toast.success("Capa atualizada no anúncio."))
                        .catch(() => toast.error("Não foi possível salvar a capa."));
                    }
                  }}
                />
              </div>
            )}
            <PhotoUploader
              photos={photos}
              onChange={(lista) => void onPhotosChange(lista)}
              coverId={draft.coverId}
              onCoverChange={(id) => {
                setDraft((a) => (a ? { ...a, coverId: id } : a));
                // Só uma capa por vez: a foto nova escolhida tira a marca da foto já salva.
                if (id) setCapaExistente(null);
              }}
              watermarkOpacity={form.watermarkOpacity ?? 70}
              watermarkSize={form.watermarkSize ?? 25}
            />
            <button
              type="button"
              onClick={() => setMarcaAberta((v) => !v)}
              aria-expanded={marcaAberta}
              className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary lg:hidden"
            >
              Ajustar marca d'água
              <ChevronDown className={cn("h-4 w-4 transition-transform", marcaAberta && "rotate-180")} />
            </button>
            <div className={cn("mt-5 grid gap-4 rounded-2xl border border-border bg-background p-4 sm:grid-cols-2", !marcaAberta && "max-lg:hidden", "max-lg:mt-3")}>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-graphite">Transparência</span>
                  <span className="tabular-nums text-metal">{form.watermarkOpacity ?? 70}%</span>
                </div>
                <Slider
                  aria-label="Transparência do logo nas fotos"
                  value={[form.watermarkOpacity ?? 70]}
                  min={0}
                  max={100}
                  onValueChange={([valor]) => set("watermarkOpacity", valor ?? 70)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-graphite">Tamanho</span>
                  <span className="tabular-nums text-metal">{form.watermarkSize ?? 25}%</span>
                </div>
                <Slider
                  aria-label="Tamanho do logo nas fotos"
                  value={[form.watermarkSize ?? 25]}
                  min={15}
                  max={60}
                  onValueChange={([valor]) => set("watermarkSize", valor ?? 25)}
                />
              </div>
            </div>
            <div className="mt-5">
              <VideoUploader
                videos={videos}
                onChange={setVideos}
                link={form.videoUrl}
                onLinkChange={(v) => set("videoUrl", v)}
              />
              {videosExistentes.length > 0 && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs font-medium text-graphite">
                    Vídeos já salvos neste anúncio ({videosExistentes.length})
                  </p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {videosExistentes.map((path, i) => (
                      <li
                        key={path}
                        className="overflow-hidden rounded-xl border border-border bg-background"
                      >
                        {urlsVideos[path] ? (
                          <video
                            src={urlsVideos[path]}
                            controls
                            playsInline
                            preload="metadata"
                            className="aspect-video w-full bg-black"
                          />
                        ) : (
                          <div className="flex aspect-video w-full items-center justify-center bg-muted text-xs text-metal">
                            Carregando vídeo...
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-xs text-metal">Vídeo {i + 1}</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (!window.confirm("Remover este vídeo do anúncio?")) return;
                              setVideosExistentes((lista) => lista.filter((v) => v !== path));
                              toast.success(
                                editando
                                  ? "Vídeo removido. Clique em “Publicar alterações” para salvar."
                                  : "Vídeo removido do anúncio.",
                              );
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Remover
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <CapaDoVideo
                fontes={[
                  ...videos.map((v) => ({ id: v.id, nome: v.name, url: v.url })),
                  ...videosExistentes
                    .filter((p) => urlsVideos[p])
                    .map((p) => ({ id: p, nome: p, url: urlsVideos[p]! })),
                ]}
                onCapturar={async (arquivo) => {
                  const pronta = await optimizePhoto(arquivo);
                  const nova: UploadedPhoto = {
                    id: `${pronta.name}-${pronta.size}-${crypto.randomUUID()}`,
                    name: pronta.name,
                    url: URL.createObjectURL(pronta),
                    file: pronta,
                  };
                  await onPhotosChange([nova, ...photos]);
                  setDraft((a) => (a ? { ...a, coverId: nova.id } : a));
                  setCapaExistente(null);
                }}
              />
            </div>
          </Secao>
        </div>

        <div className="min-w-0 space-y-4">
          {/* 2. O essencial */}
          <div data-passo={1} className={esconder(1)}>
          <Secao numero={2} titulo="O essencial">
            <div className="grid gap-4">
              <Field label="Título" required anchor="titulo" error={erros.includes("titulo")}>
                <Input
                  className="h-11 rounded-2xl"
                  placeholder="Ex.: Envasadora automática 8 bicos"
                  value={form.titulo}
                  onChange={(e) => set("titulo", e.target.value)}
                />
                {!editando && isAdmin && (
                  <SimilarAnunciosWarning
                    key={draft.id}
                    titulo={form.titulo}
                    fabricante={form.fabricante}
                    modelo={form.modelo}
                  />
                )}
              </Field>

              <Field label="Tema" required anchor="tema" error={erros.includes("tema")}>
                <div
                  role="radiogroup"
                  aria-label="Tema"
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  {THEMES.map((t) => {
                    const ativo = tema === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={ativo}
                        onClick={() => escolherTema(t)}
                        className={cn(
                          "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition-colors duration-200",
                          ativo
                            ? "border-primary bg-primary-soft font-medium text-primary-deep"
                            : "border-border bg-surface text-graphite hover:bg-primary-soft/60",
                          erros.includes("tema") && !ativo && "border-destructive",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-4 w-4 shrink-0 place-items-center rounded-full border",
                            ativo
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border",
                          )}
                        >
                          {ativo && <Check className="h-3 w-3 shrink-0" />}
                        </span>
                        <span className="min-w-0">{t}</span>
                      </button>
                    );
                  })}
                </div>
              </Field>

              {isAdmin && (
                <Field label="Projetos">
                  <div className="space-y-2">
                    {colecoes.data?.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-sm text-graphite">
                        <Checkbox
                          checked={(form.colecaoIds ?? []).includes(c.id)}
                          onCheckedChange={(v) =>
                            set(
                              "colecaoIds",
                              v
                                ? [...(form.colecaoIds ?? []), c.id]
                                : (form.colecaoIds ?? []).filter((id) => id !== c.id),
                            )
                          }
                        />
                        {c.nome}
                        {!c.ativa && " (inativa)"}
                      </label>
                    ))}
                  </div>
                </Field>
              )}

              <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 md:gap-4">
                <Field
                  label="Estado ou região"
                  required
                  anchor="estado"
                  error={erros.includes("estado")}
                >
                  <Select value={form.estado} onValueChange={(v) => set("estado", v)}>
                    <SelectTrigger className="!h-11 w-full min-w-0 rounded-2xl">
                      <SelectValue placeholder="UF ou região" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Região</SelectLabel>
                        {regioes.map((r) => (
                          <SelectItem key={r} value={r}>
                            {`Região ${r}`}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>Estado (UF)</SelectLabel>
                        {ufs.map((uf) => (
                          <SelectItem key={uf} value={uf}>
                            {uf}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      {/* Anúncios antigos com outro valor continuam aparecendo. */}
                      {form.estado &&
                        !ufs.includes(form.estado as (typeof ufs)[number]) &&
                        !regioes.includes(form.estado as (typeof regioes)[number]) && (
                          <SelectItem value={form.estado}>{form.estado} (atual)</SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Cidade (opcional)">
                  <Input
                    className="h-11 rounded-2xl"
                    placeholder="Opcional"
                    value={form.cidade}
                    onChange={(e) => set("cidade", e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </Secao>
          </div>

          {/* 3. Dados técnicos */}
          <div data-passo={2} className={esconder(2)}>
          <Secao numero={3} titulo="Dados técnicos">
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 md:gap-4 lg:grid-cols-[repeat(3,minmax(0,1fr))]">
              <Field label="Fabricante" className="lg:order-1">
                <Input
                  className="h-11 rounded-2xl"
                  placeholder="Ex.: WEG"
                  value={form.fabricante}
                  onChange={(e) => set("fabricante", e.target.value)}
                />
              </Field>
              <Field label="Modelo" className="lg:order-2">
                <Input
                  className="h-11 rounded-2xl"
                  placeholder="Ex.: W22"
                  value={form.modelo}
                  onChange={(e) => set("modelo", e.target.value)}
                />
              </Field>
              {camposTema.map((campo) => (
                <Field key={campo.nome} label={campo.nome} className="lg:order-4">
                  <Input
                    className="h-11 rounded-2xl"
                    placeholder={`Ex.: ${campo.exemplo}`}
                    value={form.tecnicos[campo.nome] ?? ""}
                    onChange={(e) =>
                      set("tecnicos", { ...form.tecnicos, [campo.nome]: e.target.value })
                    }
                  />
                </Field>
              ))}
              <Field label="Ano" className="lg:order-3">
                <Input
                  type="number"
                  inputMode="numeric"
                  className="h-11 rounded-2xl"
                  placeholder="Ex.: 2018"
                  value={form.ano}
                  onChange={(e) => set("ano", e.target.value)}
                />
              </Field>
            </div>
            {!tema && (
              <p className="mt-3 text-xs text-metal">
                Escolha o tema para ver os campos sugeridos.
              </p>
            )}

            {extras.length > 0 && (
              <ul className="mt-4 space-y-2">
                {extras.map((item, i) => (
                  <li
                    key={i}
                    className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2"
                  >
                    <Input
                      aria-label="Nome do item"
                      className="h-11 rounded-2xl"
                      placeholder="Nome"
                      value={item.nome}
                      onChange={(e) =>
                        setExtras(
                          extras.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)),
                        )
                      }
                    />
                    <Input
                      aria-label="Valor do item"
                      className="h-11 rounded-2xl"
                      placeholder="Valor"
                      value={item.valor}
                      onChange={(e) =>
                        setExtras(
                          extras.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)),
                        )
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remover item"
                      className="h-11 w-11 rounded-2xl text-metal"
                      onClick={() => setExtras(extras.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <Button
              type="button"
              variant="outline"
              className="mt-3 h-11 rounded-2xl"
              onClick={() => setExtras([...extras, { nome: "", valor: "" }])}
            >
              <Plus className="mr-1 h-4 w-4" /> Adicionar outro item
            </Button>

            <div className="mt-5 grid gap-4 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
              <Field label="O que acompanha">
                <Textarea
                  rows={3}
                  className="rounded-2xl"
                  placeholder="Ex.: manual, painel elétrico, peças de reposição..."
                  value={form.inclusosText ?? ""}
                  onChange={(e) => set("inclusosText", e.target.value)}
                />
              </Field>
              <Field label="Descrição">
                <Textarea
                  rows={5}
                  className="rounded-2xl"
                  placeholder="Estado de conservação, histórico de uso, manutenções realizadas..."
                  value={form.descricao}
                  onChange={(e) => set("descricao", e.target.value)}
                />
              </Field>
            </div>
          </Secao>
          </div>

          {/* 4. Preço e vitrine */}
          <div data-passo={3} className={cn("space-y-4", esconder(3))}>
          <Secao numero={4} titulo="Preço e vitrine">
            <div className="space-y-1">
              <div
                role="radiogroup"
                aria-label="Modo de preço"
                className="flex flex-wrap gap-2 pb-4"
              >
                {(
                  [
                    ["preco", "Preço"],
                    ["consulta", "Sob consulta"],
                    ["oferta", "Faça sua oferta"],
                  ] as const
                ).map(([modo, label]) => (
                  <Button
                    key={modo}
                    type="button"
                    role="radio"
                    aria-checked={
                      (form.modoPreco ?? (form.sobConsulta ? "consulta" : "preco")) === modo
                    }
                    variant={
                      (form.modoPreco ?? (form.sobConsulta ? "consulta" : "preco")) === modo
                        ? "default"
                        : "outline"
                    }
                    onClick={() => {
                      set("modoPreco", modo);
                      set("sobConsulta", modo === "consulta");
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {(form.modoPreco ?? (form.sobConsulta ? "consulta" : "preco")) === "preco" && (
                <div className="pb-2">
                  {isAdmin && (
                    <div className="mb-3 grid gap-3 sm:grid-cols-2">
                      <Field label="Valor do cliente (R$)">
                        <Input
                          type="text"
                          inputMode="decimal"
                          className="h-11 rounded-2xl"
                          value={form.valorCliente ?? ""}
                          onChange={(e) => aplicarComissao(e.target.value, form.comissaoPct ?? "")}
                          onBlur={(e) => set("valorCliente", formatarCampoPreco(e.target.value))}
                        />
                      </Field>
                      <Field label="Comissão (%)">
                        <Input
                          type="text"
                          inputMode="decimal"
                          className="h-11 rounded-2xl"
                          placeholder="Ex.: 8,5"
                          value={form.comissaoPct ?? ""}
                          onChange={(e) => aplicarComissao(form.valorCliente ?? "", e.target.value)}
                        />
                      </Field>
                      <p className="text-xs text-metal sm:col-span-2">Só você vê.</p>
                    </div>
                  )}
                  <Field label="Preço (R$)">
                    <Input
                      type="text"
                      inputMode="decimal"
                      className="h-11 rounded-2xl"
                      value={form.precoMin}
                      onChange={(e) => set("precoMin", e.target.value)}
                      onBlur={(e) => set("precoMin", formatarCampoPreco(e.target.value))}
                    />
                  </Field>
                  {editando && precoAtualRef.current?.preco_anterior != null && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="mt-2"
                      disabled={removerReducao}
                      onClick={() => setRemoverReducao(true)}
                    >
                      {removerReducao
                        ? "Preço reduzido será removido ao salvar"
                        : "Remover preço reduzido"}
                    </Button>
                  )}
                  {isAdmin &&
                    (() => {
                      const preco = lerPrecoBrasileiro(form.precoMin);
                      const cliente = lerPrecoBrasileiro(form.valorCliente ?? "");
                      const ganho = ganhoComissao(preco, cliente);
                      const promo = lerPrecoBrasileiro(form.precoPromocional ?? "");
                      const ganhoPromo = ganhoComissao(promo, cliente);
                      return (
                        <div className="mt-2 space-y-2 text-sm">
                          {preco != null && cliente != null && (
                            <div className="flex flex-wrap gap-2">
                              {sugestoesArredondamento(preco).map((v) => (
                                <Button
                                  key={v}
                                  type="button"
                                  size="sm"
                                  variant={v === preco ? "default" : "outline"}
                                  onClick={() => set("precoMin", formatarPreco(v))}
                                >
                                  {formatarPreco(v)}
                                </Button>
                              ))}
                            </div>
                          )}
                          {ganho && (
                            <p className="text-graphite">
                              Sua comissão: {formatarPreco(Math.round(ganho.valor * 100) / 100)} (
                              {formatarPercentual(ganho.pct)}%)
                            </p>
                          )}
                          {ganhoPromo && (
                            <p
                              className={
                                ganhoPromo.valor < 0
                                  ? "font-medium text-destructive"
                                  : "text-graphite"
                              }
                            >
                              Comissão com promoção:{" "}
                              {formatarPreco(Math.round(ganhoPromo.valor * 100) / 100)} (
                              {formatarPercentual(ganhoPromo.pct)}%)
                              {ganhoPromo.valor < 0 && " — abaixo do valor do cliente"}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  <div className="mt-3">
                    <Field label="Preço promocional (R$)">
                      <Input
                        type="text"
                        inputMode="decimal"
                        className="h-11 rounded-2xl"
                        value={form.precoPromocional ?? ""}
                        onChange={(e) => set("precoPromocional", e.target.value)}
                        onBlur={(e) => set("precoPromocional", formatarCampoPreco(e.target.value))}
                      />
                    </Field>
                  </div>
                </div>
              )}
              <ToggleRow
                label="Valor negociável"
                checked={form.negociavel}
                onChange={(v) => set("negociavel", v)}
              />
              {isAdmin && (
                <ToggleRow
                  label={`Destaque (máx. ${MAX_DESTAQUES})`}
                  checked={form.destaque}
                  onChange={(v) => void tentarDestaque(v)}
                />
              )}
            </div>
            <div className="mt-4 max-w-sm">
              <Field label="Status">
                <Select
                  value={form.status}
                  onValueChange={(v) => set("status", v as EquipmentStatus)}
                >
                  <SelectTrigger className="!h-11 w-full min-w-0 rounded-2xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="disponivel">Disponível</SelectItem>
                    <SelectItem value="reservado">Reservado</SelectItem>
                    <SelectItem value="vendido">Vendido</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            {isAdmin && !editando && (
              <section className="mt-6 rounded-xl border border-dashed border-border bg-muted/60 p-4 md:p-5">
                <label
                  htmlFor="notas-internas-rascunho"
                  className="flex items-center gap-2 text-sm font-semibold text-graphite"
                >
                  <Lock className="h-4 w-4" aria-hidden /> Anotações internas (só você vê)
                </label>
                <p className="mt-1 text-xs text-metal">
                  Visível só para você — não aparece no anúncio público.
                </p>
                <Textarea
                  id="notas-internas-rascunho"
                  className="mt-3 min-h-28 bg-background"
                  placeholder="Ex.: comissão negociada, combinados com o vendedor..."
                  value={form.notasInternas ?? ""}
                  onChange={(e) => set("notasInternas", e.target.value)}
                />
              </section>
            )}

            {!editando && !isAdmin && (
              <div className="mt-6 flex items-start gap-2 rounded-2xl border border-brand/25 bg-brand/5 p-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                <p className="text-xs text-graphite">
                  Fique tranquilo: você não terá nenhum custo de publicação. Seu anúncio será
                  revisado pela equipe Conecta Ativos e você recebe um retorno assim que for
                  aprovado.
                </p>
              </div>
            )}
          </Secao>
          <section className="rounded-3xl border border-border bg-surface p-4 shadow-soft lg:hidden">
            <h2 className="text-base font-semibold text-graphite">Revisar antes de publicar</h2>
            <div className="mt-3 flex min-w-0 gap-3">
              {(photos[0]?.url || (capaExistente && urlsExistentes[capaExistente]) || urlsExistentes[fotosExistentes[0] ?? ""]) && (
                <img
                  src={photos.find((f) => f.id === draft.coverId)?.url || (capaExistente && urlsExistentes[capaExistente]) || urlsExistentes[fotosExistentes[0] ?? ""] || photos[0]?.url}
                  alt=""
                  className="h-16 w-20 shrink-0 rounded-xl object-cover"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-graphite">{form.titulo || "Sem título"}</p>
                <p className="text-xs text-metal">{[tema, form.cidade, form.estado].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-metal">
              {fotosExistentes.length + photos.length} foto(s)
              {camposFaltantes(form).length
                ? ` · Falta: ${camposFaltantes(form).map((c) => c.label).join(", ")}`
                : " · Tudo o que é obrigatório está preenchido"}
            </p>
          </section>
          </div>
        </div>
      </div>

      {/* Rodapé fixo */}
      <div className="sticky bottom-0 z-20 -mx-4 mt-4 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-metal">
            {salvando ? (
              <>
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" /> Salvando...
              </>
            ) : salvoEm ? (
              <>
                <Cloud className="h-3.5 w-3.5 shrink-0 text-primary" /> Salvo às{" "}
                {formatSavedAt(salvoEm)}
              </>
            ) : editando ? (
              "Alterações vão para o site ao publicar."
            ) : clienteVinculado ? (
              "Para publicar, use a página do cliente."
            ) : (
              "Salvamento automático ligado."
            )}
          </span>
          <div className="flex w-full gap-2 lg:hidden">
            {passo > 0 && (
              <Button variant="outline" className="h-11 flex-1 rounded-2xl" onClick={() => irParaPasso(passo - 1)}>
                <ArrowLeft className="mr-2 h-4 w-4 shrink-0" /> Voltar
              </Button>
            )}
            {!ultimo ? (
              <Button className="h-11 flex-1 rounded-2xl" onClick={() => irParaPasso(passo + 1)}>
                Próximo <ArrowRight className="ml-2 h-4 w-4 shrink-0" />
              </Button>
            ) : clienteVinculado && !editando ? (
              <Button variant="outline" className="h-11 flex-1 rounded-2xl" disabled={publicando || salvando} onClick={() => void salvarRascunhoAgora()}>
                <Save className="mr-2 h-4 w-4 shrink-0" /> Salvar rascunho
              </Button>
            ) : (
              <Button className="h-11 flex-1 rounded-2xl" disabled={publicando} onClick={() => void enviar()}>
                {publicando && <Loader2 className="mr-2 h-4 w-4 shrink-0 animate-spin" />}
                {editando ? "Publicar alterações" : isAdmin ? "Publicar no site" : "Enviar equipamento"}
              </Button>
            )}
          </div>
          <div className="flex shrink-0 gap-2 max-lg:hidden">
            {!editando && (
              <Button
                variant="outline"
                className="h-11 rounded-2xl"
                disabled={publicando || salvando}
                onClick={() => void salvarRascunhoAgora()}
              >
                <Save className="mr-2 h-4 w-4 shrink-0" />
                Salvar rascunho
              </Button>
            )}
            {clienteVinculado && !editando ? null : (
              <Button
                className="h-11 rounded-2xl"
                disabled={publicando}
                onClick={() => void enviar()}
              >
                {publicando && <Loader2 className="mr-2 h-4 w-4 shrink-0 animate-spin" />}
                {editando ? "Publicar alterações" : isAdmin ? "Publicar" : "Enviar equipamento"}
              </Button>
            )}
          </div>
        </div>
      </div>

      <Dialog
        open={confirmarRecomendados !== null}
        onOpenChange={(o) => !o && setConfirmarRecomendados(null)}
      >
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tem certeza que não quer preencher?</DialogTitle>
            <DialogDescription>
              {confirmarRecomendados?.join(" e ")}{" "}
              {confirmarRecomendados?.length === 1 ? "está" : "estão"} em branco. Esses dados ajudam
              muito o comprador — mas você pode seguir sem eles.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button className="h-11 rounded-2xl" onClick={() => setConfirmarRecomendados(null)}>
              Voltar e preencher
            </Button>
            <Button
              variant="outline"
              className="h-11 rounded-2xl"
              onClick={() => {
                setConfirmarRecomendados(null);
                void enviar(true);
              }}
            >
              Continuar assim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmarReducao} onOpenChange={setConfirmarReducao}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mostrar como preço reduzido no site?</DialogTitle>
            <DialogDescription>
              O preço anterior aparecerá riscado junto ao novo preço.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => void enviar(true, "nao")}>
              Não
            </Button>
            <Button onClick={() => void enviar(true, "sim")}>Sim</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Secao({
  numero,
  titulo,
  descricao,
  children,
}: {
  numero: number;
  titulo: string;
  descricao?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-3xl border border-border bg-surface p-4 shadow-soft lg:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold text-graphite">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs text-primary-deep">
          {numero}
        </span>
        {titulo}
      </h2>
      {descricao && <p className="mt-1 text-sm text-metal">{descricao}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  children,
  required = false,
  error = false,
  anchor,
  className,
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  error?: boolean;
  anchor?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 scroll-mt-24",
        error &&
          "[&_button[role=combobox]]:border-destructive [&_button[role=combobox]]:ring-2 [&_button[role=combobox]]:ring-destructive/25 [&_input]:border-destructive [&_input]:ring-2 [&_input]:ring-destructive/25",
        className,
      )}
      {...(anchor ? { id: `campo-${anchor}` } : {})}
    >
      <Label className="mb-1.5 block text-xs font-medium text-metal">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      {children}
      {error && <p className="mt-1 text-xs font-medium text-destructive">Campo obrigatório</p>}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 rounded-2xl px-1 py-2.5">
      <span className="truncate text-sm text-graphite">{label}</span>
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        className="shrink-0"
        aria-label={label}
      />
    </div>
  );
}
