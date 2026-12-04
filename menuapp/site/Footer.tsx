import { Instagram, MessageCircle } from "lucide-react";
import { Link } from "@tanstack/react-router";

import { CONTATO } from "@/data/equipment";

export function Footer() {
  return (
    <footer className="bg-graphite app:hidden">
      <div className="site-container flex min-w-0 flex-col items-center gap-2 py-3 text-center sm:flex-row sm:justify-between sm:gap-4 sm:text-left">
        <p className="flex items-center gap-2 text-[11px] text-graphite-foreground/50">
          <span>© {new Date().getFullYear()} Conecta Ativos</span>
          <span aria-hidden>·</span>
          <Link
            to="/termos"
            className="text-[11px] text-graphite-foreground/50 transition-colors duration-200 hover:text-graphite-foreground/80"
          >
            Termos de Uso
          </Link>
        </p>
        {/* Área de toque de 44px nos links sem aumentar a altura visível do rodapé */}
        <div className="-my-2.5 flex shrink-0 items-center gap-1">
          <a
            href={CONTATO.instagramUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Instagram"
            className="grid h-11 w-11 place-items-center rounded-full text-graphite-foreground/65 transition-colors duration-200 hover:text-graphite-foreground"
          >
            <Instagram className="h-4 w-4 shrink-0" />
          </a>
          <a
            href={CONTATO.whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-graphite-foreground/80 transition-colors duration-200 hover:text-graphite-foreground"
          >
            <MessageCircle className="h-4 w-4 shrink-0" />
            {CONTATO.whatsappLabel}
          </a>
        </div>
      </div>
    </footer>
  );
}
