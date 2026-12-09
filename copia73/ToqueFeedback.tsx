import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

const ALVO = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], label, summary';
let ultimoToque = 0;
let emAndamento = 0;
const ouvintes = new Set<(n: number) => void>();
let instalado = false;

/** Conta só as chamadas disparadas logo depois de um toque (as automáticas de fundo não acendem a barra). */
function instalarContador() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  const original = window.fetch.bind(window);
  window.fetch = (async (...args: Parameters<typeof fetch>) => {
    const doUsuario = Date.now() - ultimoToque < 1500;
    if (!doUsuario) return original(...args);
    emAndamento++;
    ouvintes.forEach((f) => f(emAndamento));
    try {
      return await original(...args);
    } finally {
      emAndamento = Math.max(0, emAndamento - 1);
      ouvintes.forEach((f) => f(emAndamento));
    }
  }) as typeof fetch;
}

/**
 * Retorno ao tocar: vibração curtinha (Android) e uma barra fina no topo enquanto o sistema
 * responde, para nunca parecer que o toque "não foi". O afundar do botão fica no CSS.
 */
export function ToqueFeedback() {
  const [ocupado, setOcupado] = useState(false);
  const navegando = useRouterState({ select: (s) => s.status === "pending" });

  useEffect(() => {
    instalarContador();
    const toque = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(ALVO);
      if (!el || (el as HTMLButtonElement).disabled) return;
      ultimoToque = Date.now();
      if (e.pointerType === "touch") {
        try {
          navigator.vibrate?.(8);
        } catch {
          /* aparelho sem vibração */
        }
      }
    };
    document.addEventListener("pointerdown", toque, { capture: true, passive: true });
    let t: number | undefined;
    const ouvir = (n: number) => {
      window.clearTimeout(t);
      if (n > 0) t = window.setTimeout(() => setOcupado(true), 150);
      else setOcupado(false);
    };
    ouvintes.add(ouvir);
    return () => {
      document.removeEventListener("pointerdown", toque, { capture: true });
      ouvintes.delete(ouvir);
      window.clearTimeout(t);
    };
  }, []);

  if (!ocupado && !navegando) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[9999] h-[3px] overflow-hidden bg-primary/15">
      <div className="barra-toque h-full w-1/3 rounded-full bg-primary" />
    </div>
  );
}
