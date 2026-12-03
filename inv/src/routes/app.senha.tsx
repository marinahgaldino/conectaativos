import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

/** Link de convite da equipe de inventário: a própria pessoa cria a senha. */
export const Route = createFileRoute("/app/senha")({
  head: () => ({ meta: [{ title: "Criar senha — Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: CriarSenha,
});

function CriarSenha() {
  const navigate = useNavigate();
  const [estado, setEstado] = useState<"lendo" | "ok" | "invalido">("lendo");
  const [email, setEmail] = useState("");
  const [s1, setS1] = useState("");
  const [s2, setS2] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    // O Supabase lê o link sozinho e cria a sessão; damos um instante para isso.
    const { data } = supabase.auth.onAuthStateChange((_ev, s) => {
      if (s?.user) {
        setEmail(s.user.email ?? "");
        setEstado("ok");
      }
    });
    const t = setTimeout(async () => {
      const { data: s } = await supabase.auth.getSession();
      if (s.session?.user) {
        setEmail(s.session.user.email ?? "");
        setEstado("ok");
      } else setEstado((e) => (e === "ok" ? e : "invalido"));
    }, 2500);
    return () => {
      clearTimeout(t);
      data.subscription.unsubscribe();
    };
  }, []);

  const salvar = async () => {
    if (s1.length < 8) return toast.error("A senha precisa de pelo menos 8 caracteres.");
    if (s1 !== s2) return toast.error("As duas senhas não estão iguais.");
    setOcupado(true);
    const { error } = await supabase.auth.updateUser({ password: s1 });
    setOcupado(false);
    if (error) return toast.error(error.message);
    toast.success("Senha criada. Bem-vinda ao app de inventário.");
    void navigate({ to: "/app" });
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <div className="bg-[#1E2533] px-4 py-3 font-semibold text-white">Conecta Ativos · Inventário</div>
      <div className="mx-auto w-full max-w-sm flex-1 space-y-4 p-6">
        {estado === "lendo" && <Loader2 className="mx-auto h-6 w-6 animate-spin text-metal" />}
        {estado === "invalido" && (
          <p className="rounded-2xl bg-muted p-4 text-sm text-metal">
            Este link expirou ou já foi usado. Peça um novo link para a Marina.
          </p>
        )}
        {estado === "ok" && (
          <>
            <div>
              <h1 className="text-xl font-semibold text-graphite">Crie sua senha</h1>
              <p className="text-sm text-metal">{email}</p>
            </div>
            <label className="block text-xs text-metal">
              Nova senha (mínimo 8 caracteres)
              <Input type="password" autoComplete="new-password" className="mt-1 rounded-2xl" value={s1} onChange={(e) => setS1(e.target.value)} />
            </label>
            <label className="block text-xs text-metal">
              Repita a senha
              <Input type="password" autoComplete="new-password" className="mt-1 rounded-2xl" value={s2} onChange={(e) => setS2(e.target.value)} />
            </label>
            <Button className="w-full rounded-2xl" disabled={ocupado} onClick={() => void salvar()}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Salvar e entrar
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
