import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

/** Lixeira com confirmação ("Tem certeza que deseja apagar…?") antes de apagar de verdade. */
export function BotaoApagar({
  pergunta,
  detalhe,
  onApagar,
  rotulo,
  className,
}: {
  pergunta: string;
  detalhe?: string;
  onApagar: () => Promise<void>;
  /** Texto ao lado do ícone (sem texto, fica só o ícone). */
  rotulo?: string;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [apagando, setApagando] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={rotulo ?? "Apagar"}
        title={rotulo ?? "Apagar"}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setAberto(true);
        }}
        className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-xl p-2 text-sm font-medium text-destructive hover:bg-destructive/10", className)}
      >
        <Trash2 className="h-4 w-4" />
        {rotulo && <span>{rotulo}</span>}
      </button>
      <AlertDialog open={aberto} onOpenChange={(o) => !apagando && setAberto(o)}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{pergunta}</AlertDialogTitle>
            {detalhe && <AlertDialogDescription>{detalhe}</AlertDialogDescription>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={apagando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={apagando}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async (e) => {
                e.preventDefault();
                setApagando(true);
                try {
                  await onApagar();
                  setAberto(false);
                } finally {
                  setApagando(false);
                }
              }}
            >
              {apagando && <Loader2 className="h-4 w-4 animate-spin" />} Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
