import { useState } from "react";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";

import { MediaLightbox } from "@/components/site/MediaLightbox";
import { PhotoWatermark } from "@/components/site/PhotoWatermark";
import type { MediaItem } from "@/data/equipment";
import { cn } from "@/lib/utils";

/**
 * Foto principal grande com setas de navegação e tira de miniaturas
 * sempre visível abaixo (todas de uma vez). Clique numa miniatura troca
 * a foto principal; clique na foto principal abre a tela cheia com zoom.
 */
export function MediaGallery({
  itens,
  titulo,
  watermarkOpacity = 15,
  watermarkSize = 30,
}: {
  itens: MediaItem[];
  titulo: string;
  watermarkOpacity?: number | undefined;
  watermarkSize?: number | undefined;
}) {
  const [indice, setIndice] = useState(0);
  const [zoomIndex, setZoomIndex] = useState<number | null>(null);
  const total = itens.length;

  if (total === 0) return null;

  const atual = itens[Math.min(indice, total - 1)];
  if (!atual) return null;

  return (
    <div className="min-w-0 self-start">
      {/* Foto principal */}
      <div className="relative overflow-hidden rounded-xl bg-background">
        <button
          type="button"
          onClick={() => setZoomIndex(Math.min(indice, total - 1))}
          aria-label={`Ampliar ${atual.tipo === "foto" ? "foto" : "vídeo"} de ${titulo}`}
          className="group relative block aspect-square w-full cursor-zoom-in md:aspect-[16/11]"
        >
          {atual.tipo === "foto" ? (
            <>
              <img
                src={atual.url}
                alt={`${titulo} — foto ${indice + 1}`}
                className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                loading="eager"
              />
              <PhotoWatermark
                source={atual.url}
                opacity={watermarkOpacity}
                size={watermarkSize}
                legacyWatermark={atual.legacyWatermark}
              />
            </>
          ) : (
            <span className="grid h-full w-full place-items-center bg-graphite/90 text-primary-foreground">
              <Play className="h-10 w-10 fill-current" />
              <span className="sr-only">Vídeo</span>
            </span>
          )}
        </button>

        {total > 1 && indice > 0 && (
          <button
            type="button"
            aria-label="Foto anterior"
            onClick={() => setIndice((i) => Math.max(0, i - 1))}
            className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-graphite shadow-soft backdrop-blur transition-colors hover:bg-surface"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        {total > 1 && indice < total - 1 && (
          <button
            type="button"
            aria-label="Próxima foto"
            onClick={() => setIndice((i) => Math.min(total - 1, i + 1))}
            className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-graphite shadow-soft backdrop-blur transition-colors hover:bg-surface"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Tira de miniaturas — sempre visível, todas ao mesmo tempo */}
      {total > 1 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {itens.map((item, i) => (
            <button
              key={`${item.tipo}-${i}`}
              type="button"
              onClick={() => setIndice(i)}
              aria-label={`Ver ${item.tipo === "foto" ? "foto" : "vídeo"} ${i + 1} de ${titulo}`}
              aria-current={i === indice}
              className={cn(
                "relative h-16 w-20 shrink-0 overflow-hidden rounded-lg border transition-all sm:h-20 sm:w-24",
                i === indice
                  ? "border-primary ring-2 ring-primary"
                  : "border-transparent opacity-80 hover:opacity-100",
              )}
            >
              {item.tipo === "foto" ? (
                <img
                  src={item.thumb || item.url}
                  alt=""
                  className="h-full w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span className="grid h-full w-full place-items-center bg-graphite/90 text-primary-foreground">
                  <Play className="h-4 w-4 fill-current" />
                  <span className="sr-only">Vídeo {i + 1}</span>
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {zoomIndex !== null && (
        <MediaLightbox
          itens={itens}
          index={zoomIndex}
          titulo={titulo}
          watermarkOpacity={watermarkOpacity}
          watermarkSize={watermarkSize}
          onIndexChange={setZoomIndex}
          onClose={() => setZoomIndex(null)}
        />
      )}
    </div>
  );
}
