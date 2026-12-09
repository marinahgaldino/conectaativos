import { cn } from "@/lib/utils";

/**
 * Mostra a foto inteira (sem recorte). O espaço que sobra no quadro é preenchido
 * com a própria foto desfocada, no mesmo tom — sem faixas cinzas.
 */
export function FotoBorda({ src, className, lazy }: { src: string; className?: string; lazy?: boolean }) {
  return (
    <span className={cn("relative block overflow-hidden bg-muted", className)}>
      <img src={src} alt="" aria-hidden loading={lazy ? "lazy" : undefined} className="absolute inset-0 h-full w-full scale-110 object-cover opacity-80 blur-xl" />
      <img src={src} alt="" loading={lazy ? "lazy" : undefined} className="relative h-full w-full object-contain" />
    </span>
  );
}
