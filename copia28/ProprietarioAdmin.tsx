import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addPerguntaProprietario,
  decidirPerguntaProprietario,
  getLinkProprietario,
  setLinkProprietario,
  type PerguntaProprietario,
} from "@/lib/proprietario.functions";

/** Faixa no topo da visão do projeto: criar, copiar ou desativar o link do proprietário. */
export function LinkProprietario({ clienteId, pendentes }: { clienteId: string; pendentes: number }) {
  const buscar = useServerFn(getLinkProprietario);
  const salvar = useServerFn(setLinkProprietario);
  const qc = useQueryClient();
  const chave = ["link-proprietario", clienteId];
  const { data: link, isLoading } = useQuery({
    queryKey: chave,
    queryFn: () => buscar({ data: { clienteId } }),
  });
  const [salvando, setSalvando] = useState(false);
  const url = link?.token ? `${window.location.origin}/p/${link.token}` : "";

  async function mudar(ativo: boolean) {
    setSalvando(true);
    try {
      const novo = await salvar({ data: { clienteId, ativo } });
      qc.setQueryData(chave, novo);
      if (ativo && novo?.token) {
        await copiar(`${window.location.origin}/p/${novo.token}`);
      } else if (!ativo) {
        toast.success("Link desativado. Quem tiver o endereço não consegue mais abrir.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o link.");
    } finally {
      setSalvando(false);
    }
  }

  async function copiar(endereco: string) {
    try {
      await navigator.clipboard.writeText(endereco);
      toast.success("Link copiado. Envie para o proprietário.");
    } catch {
      window.prompt("Copie o link do proprietário:", endereco);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-3">
      <Link2 className="h-4 w-4 text-primary" aria-hidden />
      <span className="text-sm font-semibold text-graphite">Link do proprietário</span>
      <span className="text-xs text-metal">
        Ele vê esta visão só com o valor dele, os similares e as suas perguntas.
      </span>
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-metal" />
      ) : link?.ativo ? (
        <>
          <Button size="sm" className="rounded-full" onClick={() => void copiar(url)}>
            <Copy className="h-3.5 w-3.5" /> Copiar link
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={salvando}
            onClick={() => void mudar(false)}
          >
            Desativar link
          </Button>
        </>
      ) : (
        <Button size="sm" className="rounded-full" disabled={salvando} onClick={() => void mudar(true)}>
          {link ? "Reativar e copiar link" : "Criar e copiar link"}
        </Button>
      )}
      {pendentes > 0 && (
        <span className="text-xs font-semibold text-primary">
          {pendentes} {pendentes === 1 ? "resposta aguardando" : "respostas aguardando"} seu OK
        </span>
      )}
    </div>
  );
}

/** Perguntas da administradora e respostas/sugestões do proprietário (em cinza até o OK). */
export function PerguntasItem({
  clienteId,
  equipmentId,
  perguntas,
  aoMudar,
}: {
  clienteId: string;
  equipmentId: string;
  perguntas: PerguntaProprietario[];
  aoMudar: () => void;
}) {
  const perguntar = useServerFn(addPerguntaProprietario);
  const decidir = useServerFn(decidirPerguntaProprietario);
  const [nova, setNova] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function enviar() {
    if (!nova.trim()) return;
    setOcupado("nova");
    try {
      await perguntar({ data: { clienteId, equipmentId, pergunta: nova } });
      setNova("");
      aoMudar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a pergunta.");
    } finally {
      setOcupado(null);
    }
  }

  async function acao(id: string, a: "aprovar" | "incluir" | "descartar") {
    setOcupado(id);
    try {
      await decidir({ data: { id, acao: a } });
      if (a === "incluir") toast.success("Incluído na descrição do anúncio.");
      if (a === "aprovar" && perguntas.find((p) => p.id === id)?.tipo === "valor") toast.success("Valor do cliente atualizado.");
      aoMudar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="border-t border-border pt-4">
      <p className="text-sm font-semibold text-graphite">Perguntas para o proprietário</p>
      <div className="mt-2 grid gap-2 lg:grid-cols-2">
        {perguntas.map((p) => (
          <div
            key={p.id}
            className={
              p.tipo !== "pergunta"
                ? "rounded-2xl bg-muted p-3"
                : "rounded-2xl border border-border bg-background p-3"
            }
          >
            {p.tipo === "pergunta" && (
              <p className="text-sm font-medium text-graphite">{p.pergunta}</p>
            )}
            {p.resposta || (p.fotosUrls?.length ?? 0) > 0 ? (
              <div className={p.tipo === "pergunta" ? "mt-2 rounded-xl bg-muted p-2.5" : ""}>
                <p className="text-xs text-metal">
                  {p.tipo === "valor" ? "Novo valor pedido pelo proprietário" : p.tipo === "sugestao" ? "Sugestão do proprietário" : "Resposta do proprietário"} ·{" "}
                  {p.status === "aprovada" ? (p.tipo === "valor" ? "aplicado" : "aprovada") : "aguardando seu OK"}
                </p>
                {p.resposta && (
                  <p className="mt-0.5 whitespace-pre-line text-sm text-graphite">{p.resposta}</p>
                )}
                {(p.fotosUrls?.length ?? 0) > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {(p.fotosUrls ?? []).map((u, i) => (
                      <a key={u} href={u} target="_blank" rel="noopener noreferrer" title="Abrir foto inteira">
                        <img
                          src={u}
                          alt={"Foto do proprietário " + (i + 1)}
                          loading="lazy"
                          className="h-16 w-16 rounded-xl object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-1 text-xs text-metal">Sem resposta ainda</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {(p.resposta || (p.fotosUrls?.length ?? 0) > 0) && p.status === "respondida" && (
                <>
                  <Button
                    size="sm"
                    className="h-8 rounded-full"
                    disabled={ocupado === p.id}
                    onClick={() => void acao(p.id, "aprovar")}
                  >
                    {p.tipo === "valor" ? "OK, aplicar valor" : "OK, aprovar"}
                  </Button>
                  {p.tipo !== "valor" && <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-full"
                    disabled={ocupado === p.id}
                    onClick={() => void acao(p.id, "incluir")}
                  >
                    OK, incluir na descrição
                  </Button>}
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="h-8 rounded-full text-metal"
                disabled={ocupado === p.id}
                onClick={() => void acao(p.id, "descartar")}
              >
                {p.resposta ? "Descartar" : "Apagar pergunta"}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <Input
          value={nova}
          onChange={(e) => setNova(e.target.value)}
          placeholder="Nova pergunta para este item…"
          aria-label="Nova pergunta para o proprietário"
          className="h-10 rounded-full"
        />
        <Button type="submit" className="h-10 rounded-full" disabled={!nova.trim() || ocupado === "nova"}>
          Perguntar
        </Button>
      </form>
    </div>
  );
}
