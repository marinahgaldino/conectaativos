import { cn } from "@/lib/utils";

/**
 * Escolha por botões de toque lado a lado (no lugar de menu suspenso).
 * Muitas opções: a fileira arrasta para o lado no celular.
 */
export function Opcoes<T extends string>({
  titulo,
  valor,
  opcoes,
  onChange,
  className,
}: {
  titulo?: string | undefined;
  valor: T;
  opcoes: { valor: T; rotulo: string }[];
  onChange: (v: T) => void;
  className?: string | undefined;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      {titulo && <p className="mb-1.5 ml-0.5 text-[11px] font-bold uppercase tracking-wider text-metal">{titulo}</p>}
      <div role="radiogroup" aria-label={titulo} className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:flex-wrap">
        {opcoes.map((o) => {
          const ativo = o.valor === valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={ativo}
              onClick={() => onChange(o.valor)}
              className={cn(
                "h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition-colors",
                ativo ? "border-primary bg-primary-soft text-primary-deep" : "border-input bg-surface text-graphite hover:bg-muted",
              )}
            >
              {o.rotulo}
            </button>
          );
        })}
      </div>
    </div>
  );
}
