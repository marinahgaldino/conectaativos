import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Star, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PhotoWatermark } from "@/components/site/PhotoWatermark";
import { cn } from "@/lib/utils";
import { optimizePhoto } from "@/lib/watermark";
import { FotoErro, motivoRecusaFoto } from "@/lib/foto-arquivo";
import { toast } from "sonner";

export interface UploadedPhoto {
  id: string;
  name: string;
  /** URL local (object URL) usada apenas na pré-visualização. */
  url: string;
  /** Arquivo original, enviado ao armazenamento na publicação. */
  file?: File;
}

const MAX_PHOTOS = 20;

export function PhotoUploader({
  photos,
  onChange,
  coverId,
  onCoverChange,
  watermarkOpacity = 70,
  watermarkSize = 25,
}: {
  photos: UploadedPhoto[];
  onChange: (photos: UploadedPhoto[]) => void;
  coverId: string | null;
  onCoverChange: (id: string | null) => void;
  watermarkOpacity?: number;
  watermarkSize?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const restantes = MAX_PHOTOS - photos.length;
    const aceitas: File[] = [];
    for (const file of Array.from(files)) {
      const motivo = motivoRecusaFoto(file);
      if (motivo) {
        console.warn("[fotos] recusada", file.name, file.type, file.size, motivo);
        toast.error(`${file.name}: ${motivo}`);
      } else aceitas.push(file);
    }
    const selecionadas = aceitas.slice(0, Math.max(restantes, 0));
    if (selecionadas.length === 0) return;

    setProcessing(true);
    try {
      const novas: UploadedPhoto[] = [];
      // Uma por vez: evita picos de memória no celular e isola falhas.
      for (const file of selecionadas) {
        try {
          // Preserva os pixels sem logo para reutilização no Estúdio.
          const marcada = await optimizePhoto(file);
          novas.push({
            id: `${marcada.name}-${marcada.size}-${crypto.randomUUID()}`,
            name: marcada.name,
            url: URL.createObjectURL(marcada),
            file: marcada,
          });
        } catch (error) {
          console.error("[fotos] falha ao preparar", file.name, error);
          const motivo = error instanceof FotoErro ? error.message : "não foi possível ler a imagem";
          toast.error(`${file.name}: ${motivo}`);
        }
      }
      if (novas.length > 0) {
        const atualizadas = [...photos, ...novas];
        onChange(atualizadas);
        if (!coverId && atualizadas[0]) onCoverChange(atualizadas[0].id);
      }
    } finally {
      setProcessing(false);
    }
  }

  function remove(id: string) {
    const restantes = photos.filter((p) => p.id !== id);
    onChange(restantes);
    if (coverId === id) onCoverChange(restantes[0]?.id ?? null);
  }

  function move(index: number, direction: -1 | 1) {
    const destino = index + direction;
    if (destino < 0 || destino >= photos.length) return;
    const copia = [...photos];
    const [item] = copia.splice(index, 1);
    if (item) copia.splice(destino, 0, item);
    onChange(copia);
  }

  return (
    <div className="min-w-0">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed p-8 text-center transition-colors duration-200",
          dragging ? "border-primary bg-primary-soft" : "border-border bg-surface hover:bg-primary-soft/60",
        )}
      >
        <ImagePlus className="h-6 w-6 shrink-0 text-primary" strokeWidth={1.6} />
        <p className="text-sm font-medium text-graphite">Arraste as fotos ou clique para selecionar</p>
        <p className="text-xs text-metal">
          Até {MAX_PHOTOS} imagens · {photos.length} adicionada{photos.length === 1 ? "" : "s"}
        </p>
        <p className="inline-flex items-center gap-1.5 text-xs text-metal">
          {processing && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />}
          {processing ? "Preparando fotos..." : "Marca d'água oficial exibida no anúncio"}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,.heic,.heif,.jpg,.jpeg,.png,.webp"
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {photos.length > 0 && (
        <ul className="mt-4 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 sm:gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))]">
          {photos.map((photo, index) => (
            <li
              key={photo.id}
              className="group relative min-w-0 overflow-hidden rounded-2xl border border-border bg-surface"
            >
              <img src={photo.url} alt={photo.name} className="aspect-[4/3] w-full object-cover" />
              <PhotoWatermark source={photo.url} opacity={watermarkOpacity} size={watermarkSize} legacyWatermark={false} />

              {coverId === photo.id && (
                <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">
                  Capa
                </span>
              )}

              <div className="flex items-center justify-between gap-0.5 p-1 sm:gap-1 sm:p-2">
                <div className="flex shrink-0 sm:gap-1">
                  <button
                    type="button"
                    aria-label="Mover para a esquerda"
                    onClick={() => move(index, -1)}
                    className="grid h-6 w-6 place-items-center sm:h-7 sm:w-7 rounded-lg text-metal transition-colors duration-200 hover:bg-primary-soft hover:text-primary"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  </button>
                  <button
                    type="button"
                    aria-label="Mover para a direita"
                    onClick={() => move(index, 1)}
                    className="grid h-6 w-6 place-items-center sm:h-7 sm:w-7 rounded-lg text-metal transition-colors duration-200 hover:bg-primary-soft hover:text-primary"
                  >
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
                <div className="flex shrink-0 sm:gap-1">
                  <button
                    type="button"
                    aria-label="Definir como capa"
                    onClick={() => onCoverChange(photo.id)}
                    className="grid h-6 w-6 place-items-center sm:h-7 sm:w-7 rounded-lg text-metal transition-colors duration-200 hover:bg-primary-soft hover:text-primary"
                  >
                    <Star className={cn("h-3.5 w-3.5 shrink-0", coverId === photo.id && "fill-primary text-primary")} />
                  </button>
                  <button
                    type="button"
                    aria-label="Excluir imagem"
                    onClick={() => remove(photo.id)}
                    className="grid h-6 w-6 place-items-center sm:h-7 sm:w-7 rounded-lg text-metal transition-colors duration-200 hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {photos.length === 0 && (
        <Button
          type="button"
          variant="outline"
          className="mt-3 h-11 w-full rounded-2xl sm:hidden"
          onClick={() => inputRef.current?.click()}
        >
          Selecionar fotos
        </Button>
      )}
    </div>
  );
}
