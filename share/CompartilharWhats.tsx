import { MessageCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Compartilhar um anúncio com alguém pelo WhatsApp.
 * No celular abre a janela de compartilhar do próprio aparelho (a pessoa escolhe o contato no WhatsApp);
 * no computador abre o WhatsApp Web já com a mensagem, para escolher o contato.
 */
export async function compartilharNoWhats(texto: string, titulo?: string) {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  const celular = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (celular && nav.share) {
    try {
      await nav.share({ title: titulo, text: texto });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // a pessoa fechou a janela
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener,noreferrer");
}

/** Mensagem curta de um anúncio: título, preço (quando é público) e link. */
export function textoAnuncio(titulo: string, link: string, preco?: number | null) {
  const valor =
    preco && preco > 0 ? `Preço: ${preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}` : null;
  return [titulo, valor, link].filter(Boolean).join("\n");
}

export function BotaoCompartilharWhats({
  texto,
  titulo,
  icone = false,
  className,
}: {
  texto: string;
  titulo?: string;
  icone?: boolean;
  className?: string;
}) {
  return (
    <Button
      type="button"
      size={icone ? "icon" : "sm"}
      variant="outline"
      title="Compartilhar no WhatsApp"
      aria-label="Compartilhar no WhatsApp"
      className={cn("border-[#25D366]/40 text-[#128C7E] hover:bg-[#25D366]/10", icone && "h-8 w-8", className)}
      onClick={() => void compartilharNoWhats(texto, titulo)}
    >
      <MessageCircle className="h-3.5 w-3.5" />
      {!icone && "WhatsApp"}
    </Button>
  );
}
