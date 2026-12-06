import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Blocos que a pessoa pode recolher (setinha no título). Fica guardado neste aparelho,
 * então quem fechou um bloco encontra ele fechado da próxima vez.
 */
const PREFIXO = "recolhido:";

function gravar(chave: string, recolhido: boolean) {
  try {
    if (recolhido) localStorage.setItem(PREFIXO + chave, "1");
    else localStorage.removeItem(PREFIXO + chave);
  } catch {
    /* sem armazenamento: só não lembra */
  }
}

/** Um bloco só. Sem chave, o bloco não recolhe (fica como sempre foi). */
export function useRecolhido(chave?: string): [boolean, () => void] {
  const [recolhido, setRecolhido] = useState(false);
  useEffect(() => {
    if (!chave) return;
    try {
      setRecolhido(localStorage.getItem(PREFIXO + chave) === "1");
    } catch {
      /* ignora */
    }
  }, [chave]);
  const alternar = () =>
    setRecolhido((v) => {
      if (chave) gravar(chave, !v);
      return !v;
    });
  return [chave ? recolhido : false, alternar];
}

/** Vários blocos de uma lista (ex.: um por projeto). */
export function useRecolhidos(prefixo: string) {
  const [mapa, setMapa] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const inicio = `${PREFIXO}${prefixo}:`;
      const m: Record<string, boolean> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(inicio)) m[k.slice(inicio.length)] = true;
      }
      setMapa(m);
    } catch {
      /* ignora */
    }
  }, [prefixo]);
  return {
    esta: (id: string) => !!mapa[id],
    alternar: (id: string) =>
      setMapa((m) => {
        const novo = !m[id];
        gravar(`${prefixo}:${id}`, novo);
        return { ...m, [id]: novo };
      }),
  };
}

export function BotaoRecolher({
  recolhido,
  onClick,
  nome,
  className,
}: {
  recolhido: boolean;
  onClick: () => void;
  nome: string;
  className?: string | undefined;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={!recolhido}
      aria-label={`${recolhido ? "Abrir" : "Recolher"} ${nome}`}
      title={recolhido ? "Abrir" : "Recolher"}
      className={cn(
        "grid h-8 w-8 shrink-0 place-items-center rounded-full border border-border bg-surface text-metal transition-colors hover:bg-muted",
        className,
      )}
    >
      <ChevronDown className={cn("h-4 w-4 transition-transform", recolhido && "-rotate-90")} />
    </button>
  );
}
