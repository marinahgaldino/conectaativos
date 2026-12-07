import { ArrowLeft, ArrowRight, Star, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Fotos que já estão salvas no anúncio em edição.
 * Mostra a capa atual e permite reordenar, trocar a capa ou remover.
 */
export function ExistingPhotos({
  paths,
  urls,
  coverPath,
  onChange,
  onCoverChange,
}: {
  paths: string[];
  urls: Record<string, string>;
  coverPath: string | null;
  onChange: (paths: string[]) => void;
  onCoverChange: (path: string | null) => void;
}) {
  if (paths.length === 0) return null;

  function remove(path: string) {
    const restantes = paths.filter((p) => p !== path);
    onChange(restantes);
    if (coverPath === path) onCoverChange(restantes[0] ?? null);
  }

  function move(index: number, direction: -1 | 1) {
    const destino = index + direction;
    if (destino < 0 || destino >= paths.length) return;
    const copia = [...paths];
    const [item] = copia.splice(index, 1);
    if (item) copia.splice(destino, 0, item);
    onChange(copia);
  }

  return (
    <div className="min-w-0">
      <p className="text-sm font-medium text-graphite">
        Fotos já no anúncio ({paths.length})
      </p>
      <p className="mt-1 text-xs text-metal">
        Estas fotos continuam no anúncio. As novas que você enviar entram no fim da lista.
      </p>

      <ul className="mt-3 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 sm:gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))]">
        {paths.map((path, index) => (
          <li
            key={path}
            className="relative min-w-0 overflow-hidden rounded-2xl border border-border bg-surface"
          >
            {urls[path] ? (
              <img src={urls[path]} alt={`Foto ${index + 1} do anúncio`} className="aspect-[4/3] w-full object-cover" />
            ) : (
              <div className="aspect-[4/3] w-full animate-pulse bg-border/60" />
            )}

            {coverPath === path && (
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
                  onClick={() => onCoverChange(path)}
                  className="grid h-6 w-6 place-items-center sm:h-7 sm:w-7 rounded-lg text-metal transition-colors duration-200 hover:bg-primary-soft hover:text-primary"
                >
                  <Star className={cn("h-3.5 w-3.5 shrink-0", coverPath === path && "fill-primary text-primary")} />
                </button>
                <button
                  type="button"
                  aria-label="Remover foto do anúncio"
                  onClick={() => remove(path)}
                  className="grid h-6 w-6 place-items-center sm:h-7 sm:w-7 rounded-lg text-metal transition-colors duration-200 hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
