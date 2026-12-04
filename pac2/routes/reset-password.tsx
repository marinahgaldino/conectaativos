import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { Logo } from "@/components/site/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Redefinir senha — Conecta Ativos" },
      {
        name: "description",
        content: "Defina uma nova senha para acessar o painel do Conecta Ativos.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Redefinir senha — Conecta Ativos" },
      { property: "og:description", content: "Defina uma nova senha para o painel do Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [loading, setLoading] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    let active = true;
    void import("@/integrations/supabase/client").then(({ supabase }) => {
      supabase.auth.getSession().then(({ data }) => {
        if (active && data.session) setSessionReady(true);
      });
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event) => {
        if (active && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN")) {
          setSessionReady(true);
        }
      });
    });
    return () => {
      active = false;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (senha !== confirmacao) {
      toast.error("As senhas não coincidem.");
      return;
    }
    setLoading(true);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { error } = await supabase.auth.updateUser({ password: senha });
      if (error) throw error;
      toast.success("Senha redefinida com sucesso.");
      // Administradora e vendedoras vão ao painel; equipe de inventário ao app de inventário.
      const { destinoDepoisDoLogin } = await import("@/lib/login-destino");
      void navigate({ to: await destinoDepoisDoLogin() });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível redefinir a senha.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 py-10">
      <div className="w-full max-w-sm min-w-0">
        <div className="flex justify-center">
          <Logo variant="stacked" />
        </div>

        <div className="mt-8 rounded-3xl border border-border bg-surface p-6 shadow-soft">
          <h1 className="text-lg font-semibold text-graphite">Redefinir senha</h1>
          <p className="mt-1 text-sm text-metal">
            {sessionReady
              ? "Crie uma nova senha para acessar o painel."
              : "Abrindo o link de redefinição... Se nada acontecer, solicite um novo link na tela de acesso."}
          </p>

          {sessionReady && (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <div>
                <Label className="mb-1.5 block text-xs font-medium text-metal">Nova senha</Label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  className="h-11 rounded-2xl"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs font-medium text-metal">
                  Confirmar nova senha
                </Label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  className="h-11 rounded-2xl"
                  value={confirmacao}
                  onChange={(e) => setConfirmacao(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={loading} className="h-12 w-full rounded-2xl">
                {loading ? "Salvando..." : "Salvar nova senha"}
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
