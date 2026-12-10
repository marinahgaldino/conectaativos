import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { Logo } from "@/components/site/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable/index";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Acesso da administradora — Conecta Ativos" },
      {
        name: "description",
        content:
          "Área restrita para gestão dos anúncios de equipamentos industriais do Conecta Ativos.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Acesso da administradora — Conecta Ativos" },
      { property: "og:description", content: "Área restrita do marketplace Conecta Ativos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const CONTA_AUTORIZADA = "conectaativosvendas@gmail.com";

// "Continuar com Google" só existe no servidor antigo (login do Lovable).
// No Supabase próprio o acesso é por e-mail e senha.
const LOGIN_GOOGLE_LOVABLE = /wkglvhxvbcmanxxhxcvc/.test(
  String(import.meta.env["VITE_SUPABASE_URL"] ?? ""),
);

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);

  async function forgotPassword() {
    if (!email) {
      toast.error("Informe seu e-mail para redefinir a senha.");
      return;
    }
    setResetLoading(true);
    try {
      // Import dinâmico: mantém o supabase-js fora do bundle de entrada da Home.
      const { supabase } = await import("@/integrations/supabase/client");
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      toast.success("Enviamos um link de redefinição para o seu e-mail.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar o e-mail.");
    } finally {
      setResetLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      // Import dinâmico: mantém o supabase-js fora do bundle de entrada da Home.
      const { supabase } = await import("@/integrations/supabase/client");
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
        if (error) throw error;
        // Administradora e vendedoras: painel. Equipe de inventário: app de inventário.
        const { destinoDepoisDoLogin } = await import("@/lib/login-destino");
        void navigate({ to: await destinoDepoisDoLogin() });
      } else {
        // Cadastro temporário: aceito só para o e-mail autorizado.
        if (email.trim().toLowerCase() !== CONTA_AUTORIZADA) {
          toast.error("A criação de novas contas está fechada. Fale com a administradora.");
          return;
        }
        const { error } = await supabase.auth.signUp({
          email: CONTA_AUTORIZADA,
          password: senha,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        toast.success("Conta criada. Abra o e-mail e clique no link de confirmação.");
        setMode("login");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível entrar.");
    } finally {
      setLoading(false);
    }
  }

  async function google() {
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error("Não foi possível entrar com o Google.");
      return;
    }
    if (result.redirected) return;
    void navigate({ to: "/admin" });
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 py-10">
      <div className="w-full max-w-sm min-w-0">
        <div className="flex justify-center">
          <Logo variant="stacked" />
        </div>

        <div className="mt-8 rounded-3xl border border-border bg-surface p-6 shadow-soft">
          <h1 className="text-lg font-semibold text-graphite">
            {mode === "login" ? "Entrar no painel" : "Criar acesso"}
          </h1>
          <p className="mt-1 text-sm text-metal">Área restrita à administradora do marketplace.</p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <Label className="mb-1.5 block text-xs font-medium text-metal">E-mail</Label>
              <Input
                type="email"
                required
                autoComplete="email"
                className="h-11 rounded-2xl"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs font-medium text-metal">Senha</Label>
              <Input
                type="password"
                required
                minLength={6}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                className="h-11 rounded-2xl"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={loading} className="h-12 w-full rounded-2xl">
              {mode === "login" ? "Entrar" : "Criar conta"}
            </Button>
          </form>

          {LOGIN_GOOGLE_LOVABLE && (
            <Button variant="outline" className="mt-3 h-12 w-full rounded-2xl" onClick={google}>
              Continuar com Google
            </Button>
          )}

          {mode === "login" && (
            <button
              type="button"
              onClick={forgotPassword}
              disabled={resetLoading}
              className="mt-4 w-full text-center text-sm text-primary hover:underline disabled:opacity-60"
            >
              {resetLoading ? "Enviando..." : "Esqueci minha senha"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMode(mode === "login" ? "signup" : "login")}
            className="mt-4 w-full text-center text-sm text-primary hover:underline"
          >
            {mode === "login" ? "Criar conta" : "Já tenho conta — entrar"}
          </button>
        </div>
      </div>
    </main>
  );
}
