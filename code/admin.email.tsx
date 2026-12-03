import { useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, Copy, Loader2, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { codigoGmail, ligarGmail, statusEmail } from "@/lib/email.functions";
import { assinaturaHtml } from "@/lib/assinatura";

export const Route = createFileRoute("/_authenticated/admin/email")({
  head: () => ({
    meta: [
      { title: "Meu e-mail — Painel Conecta Ativos" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MeuEmail,
});

const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-semibold text-graphite">{titulo}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Passo({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-sm text-graphite">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{n}</span>
      <div className="min-w-0 space-y-2">{children}</div>
    </li>
  );
}

function copiar(t: string) {
  void navigator.clipboard.writeText(t).then(
    () => toast.success("Copiado."),
    () => toast.error("Não foi possível copiar."),
  );
}

function MeuEmail() {
  const qc = useQueryClient();
  const fnStatus = useServerFn(statusEmail);
  const fnCodigo = useServerFn(codigoGmail);
  const fnLigar = useServerFn(ligarGmail);
  const st = useQuery({ queryKey: ["email-status"], queryFn: () => fnStatus() });
  const [url, setUrl] = useState("");

  const codigo = useMutation({ mutationFn: () => fnCodigo(), onError: (e) => toast.error((e as Error).message) });
  const ligar = useMutation({
    mutationFn: () => fnLigar({ data: { url } }),
    onSuccess: (r) => {
      toast.success(`Gmail ligado${r.email ? `: ${r.email}` : ""}.`);
      void qc.invalidateQueries({ queryKey: ["email-status"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (st.isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-metal" />;
  if (st.error || !st.data) return <p className="mt-6 text-sm text-destructive">{(st.error as Error)?.message}</p>;
  const eu = st.data.eu;

  return (
    <div className="min-w-0 max-w-4xl">
      <Link to="/admin/base" className="inline-flex items-center gap-1 text-sm text-metal hover:text-graphite">
        <ArrowLeft className="h-4 w-4" /> Base Conecta
      </Link>
      <h1 className="mt-2 text-2xl font-semibold text-graphite">Meu e-mail</h1>
      <p className="text-sm text-metal">
        Liga o seu Gmail ao painel: você escreve e responde e-mails pela ficha do contato, tudo entra no histórico e a sua
        assinatura vai automática em todo e-mail (pelo painel ou direto no Gmail).
      </p>

      <div className="mt-5 space-y-4">
        <Cartao titulo="Situação">
          {eu.ligado ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" /> Ligado: {eu.email ?? "—"} · última sincronização {quando(eu.ultimaSync)}
            </p>
          ) : (
            <p className="text-sm text-metal">Ainda não ligado. Siga os passos abaixo (uns 10 minutos, uma vez só).</p>
          )}
          {st.data.todas.length > 0 && (
            <ul className="mt-3 grid gap-1 text-sm">
              {st.data.todas.map((t) => (
                <li key={t.dono} className="flex flex-wrap gap-2">
                  <b className="text-graphite">{t.nome}:</b>
                  <span className={t.ligado ? "text-[#15803D]" : "text-metal"}>
                    {t.ligado ? `ligado (${t.email ?? "—"}) · sincronizado ${quando(t.ultimaSync)}` : "não ligado"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Cartao>

        <Cartao titulo="Sua assinatura">
          <div className="overflow-x-auto rounded-2xl border border-border bg-white p-4" dangerouslySetInnerHTML={{ __html: assinaturaHtml(eu.dono) }} />
        </Cartao>

        <Cartao titulo={eu.ligado ? "Ligar de novo (se precisar)" : "Como ligar"}>
          <ol className="space-y-4">
            <Passo n={1}>
              <p>Gere o seu código. Ele é só seu: não envie para ninguém.</p>
              <Button type="button" className="rounded-2xl" disabled={codigo.isPending} onClick={() => codigo.mutate()}>
                {codigo.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Gerar meu código
              </Button>
              {codigo.data && (
                <p className="text-xs text-metal">
                  Use a conta Google <b className="text-graphite">{codigo.data.emailEsperado}</b> nos próximos passos.
                </p>
              )}
            </Passo>
            <Passo n={2}>
              <p>
                Abra{" "}
                <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer" className="font-semibold text-primary underline">
                  script.google.com (novo projeto)
                </a>
                , apague o que estiver escrito e cole o código:
              </p>
              {codigo.data && (
                <div className="space-y-2">
                  <Textarea readOnly rows={5} className="rounded-2xl font-mono text-xs" value={codigo.data.codigo} />
                  <Button type="button" variant="outline" size="sm" className="rounded-2xl" onClick={() => copiar(codigo.data!.codigo)}>
                    <Copy className="h-4 w-4" /> Copiar código
                  </Button>
                </div>
              )}
            </Passo>
            <Passo n={3}>
              <p>
                Na engrenagem <b>Configurações do projeto</b>, marque <b>Mostrar o arquivo de manifesto "appsscript.json"</b>. Volte ao
                Editor, abra <b>appsscript.json</b>, apague tudo e cole:
              </p>
              {codigo.data && (
                <div className="space-y-2">
                  <Textarea readOnly rows={4} className="rounded-2xl font-mono text-xs" value={codigo.data.manifesto} />
                  <Button type="button" variant="outline" size="sm" className="rounded-2xl" onClick={() => copiar(codigo.data!.manifesto)}>
                    <Copy className="h-4 w-4" /> Copiar configuração
                  </Button>
                </div>
              )}
            </Passo>
            <Passo n={4}>
              <p>
                Clique em <b>Implantar › Nova implantação › App da Web</b> (Executar como: <b>Eu</b>; Quem pode acessar:{" "}
                <b>Qualquer pessoa</b>) e em <b>Implantar</b>. Autorize com a sua conta (se aparecer "app não verificado", clique em{" "}
                <b>Avançado › Acessar</b>: o app é seu). Copie o <b>URL do app da Web</b> e cole aqui:
              </p>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="min-w-[260px] flex-1 rounded-2xl"
                  placeholder="https://script.google.com/macros/s/…/exec"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <Button type="button" className="rounded-2xl" disabled={!url.trim() || ligar.isPending} onClick={() => ligar.mutate()}>
                  {ligar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Ligar
                </Button>
              </div>
            </Passo>
            <Passo n={5}>
              <p>
                No editor, escolha a função <b>instalar</b> no menu de cima e clique em <b>Executar</b> (autorize de novo se pedir). Isso
                coloca a assinatura no seu Gmail e liga a sincronização a cada 15 minutos.
              </p>
            </Passo>
          </ol>
        </Cartao>
      </div>
    </div>
  );
}
