import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, ClipboardList, CloudOff, Loader2, LogOut, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEnvioInventario } from "@/components/inventario/envio";
import { supabase } from "@/integrations/supabase/client";
import { appInventarios } from "@/lib/inventario.functions";
import {
  lerListaCache,
  limparListaCache,
  listarGuardados,
  protegerArmazenamento,
  registrarModoOffline,
  salvarListaCache,
  sessaoGuardada,
  type ListaCache,
} from "@/lib/inventario-offline";
import { cn } from "@/lib/utils";
import { definirLembrar, destinoDepoisDoLogin, sairSeNaoLembrar } from "@/lib/login-destino";

/**
 * App de inventário (celular). Fica fora do painel de propósito: abre sem internet,
 * com a sessão e a lista de inventários guardadas no próprio celular.
 */
export const Route = createFileRoute("/app/")({
  head: () => ({
    meta: [
      { title: "Inventário — Conecta Ativos" },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#1E2533" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Conecta" },
    ],
    links: [
      { rel: "manifest", href: "/manifest-inventario.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  component: AppInicio,
});

const dataBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");
const horaBr = (t: number) =>
  new Date(t).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Topo({ children }: { children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 bg-[#1E2533] px-4 py-3 text-white">
      <img src="/apple-touch-icon.png" alt="" className="h-8 w-8 rounded-lg" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-tight">Conecta Ativos</span>
        <span className="block text-xs opacity-70">Inventário</span>
      </span>
      {children}
    </div>
  );
}

function AppInicio() {
  // Nada depende do servidor até abrir no celular (a página pode vir da cópia guardada).
  const [pronto, setPronto] = useState(false);
  const [sessao, setSessao] = useState<ReturnType<typeof sessaoGuardada>>(null);
  useEffect(() => {
    let ativo = true;
    void (async () => {
      await sairSeNaoLembrar();
      const s = sessaoGuardada();
      // Veio pelo "Fazer login" do app já com a conta aberta: administradora/vendedora vão ao painel.
      if (s && navigator.onLine && new URLSearchParams(location.search).get("entrar") === "1") {
        const destino = await destinoDepoisDoLogin();
        if (destino === "/admin") {
          location.assign("/admin");
          return;
        }
      }
      if (!ativo) return;
      setSessao(s);
      setPronto(true);
    })();
    const { data } = supabase.auth.onAuthStateChange((ev) => {
      if (ev === "SIGNED_IN" || ev === "SIGNED_OUT") setSessao(sessaoGuardada());
    });
    return () => {
      ativo = false;
      data.subscription.unsubscribe();
    };
  }, []);

  if (!pronto)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-metal" />
      </div>
    );
  return sessao ? <Lista sessao={sessao} /> : <Entrar aoEntrar={() => setSessao(sessaoGuardada())} />;
}

function Entrar({ aoEntrar }: { aoEntrar: () => void }) {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [lembrar, setLembrar] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [tela, setTela] = useState<"entrar" | "esqueci" | "enviado">("entrar");
  const online = typeof navigator === "undefined" || navigator.onLine;

  const entrar = async () => {
    setOcupado(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: senha });
    if (error) {
      setOcupado(false);
      toast.error(/invalid/i.test(error.message) ? "E-mail ou senha não conferem." : error.message);
      return;
    }
    definirLembrar(lembrar);
    // Administradora e vendedoras vão para o painel; equipe de inventário fica no inventário.
    const destino = await destinoDepoisDoLogin();
    setOcupado(false);
    if (destino === "/admin") {
      location.assign("/admin");
      return;
    }
    aoEntrar();
  };

  const enviarLink = async () => {
    setOcupado(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${location.origin}/reset-password`,
    });
    setOcupado(false);
    if (error) {
      toast.error(/rate|limit/i.test(error.message) ? "Muitos pedidos seguidos. Tente de novo em alguns minutos." : error.message);
      return;
    }
    setTela("enviado");
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <Topo />
      <div className="mx-auto w-full max-w-sm flex-1 space-y-4 p-6">
        {tela === "enviado" ? (
          <>
            <div>
              <h1 className="text-xl font-semibold text-graphite">Link enviado</h1>
              <p className="mt-1 text-sm text-metal">
                Se esse e-mail tiver acesso, o link chega em alguns minutos. Confira também o lixo eletrônico.
              </p>
            </div>
            <Button className="w-full rounded-2xl" onClick={() => setTela("entrar")}>
              Voltar para entrar
            </Button>
          </>
        ) : (
          <>
            <div>
              <h1 className="text-xl font-semibold text-graphite">{tela === "esqueci" ? "Esqueci minha senha" : "Entrar"}</h1>
              <p className="text-sm text-metal">
                {tela === "esqueci"
                  ? "Digite seu e-mail. Enviamos um link para você criar uma senha nova."
                  : "Use seu e-mail e sua senha."}
              </p>
            </div>
            {!online && (
              <p className="flex items-start gap-2 rounded-2xl bg-[#FFF4E0] p-3 text-sm text-[#8A5300]">
                <CloudOff className="mt-0.5 h-4 w-4 shrink-0" />
                Para entrar pela primeira vez neste celular é preciso internet. Depois, o app abre e coleta sem sinal.
              </p>
            )}
            <label className="block text-xs text-metal">
              E-mail
              <Input type="email" autoComplete="username" inputMode="email" className="mt-1 rounded-2xl" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {tela === "entrar" && (
              <>
                <label className="block text-xs text-metal">
                  Senha
                  <Input type="password" autoComplete="current-password" className="mt-1 rounded-2xl" value={senha} onChange={(e) => setSenha(e.target.value)} />
                </label>
                <label className="flex items-center gap-2 text-sm text-graphite">
                  <input type="checkbox" className="h-[18px] w-[18px] accent-[#2563EB]" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} />
                  Lembrar meu acesso neste aparelho
                </label>
                <Button className="w-full rounded-2xl" disabled={!online || ocupado || !email.trim() || !senha} onClick={() => void entrar()}>
                  {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Entrar
                </Button>
                <button type="button" className="block w-full text-center text-sm font-medium text-primary" onClick={() => setTela("esqueci")}>
                  Esqueci minha senha
                </button>
              </>
            )}
            {tela === "esqueci" && (
              <>
                <Button className="w-full rounded-2xl" disabled={!online || ocupado || !email.trim()} onClick={() => void enviarLink()}>
                  {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Enviar link
                </Button>
                <button type="button" className="block w-full text-center text-sm font-medium text-primary" onClick={() => setTela("entrar")}>
                  ← Voltar para entrar
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Lista({ sessao }: { sessao: { userId: string; email: string } }) {
  const router = useRouter();
  const fnLista = useServerFn(appInventarios);
  const envio = useEnvioInventario();
  const [lista, setLista] = useState<ListaCache | null>(() => lerListaCache(sessao.userId));
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [livreMb, setLivreMb] = useState<number | null>(null);

  const atualizar = useCallback(async () => {
    if (!navigator.onLine) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await fnLista();
      const nova: ListaCache = { userId: sessao.userId, nome: r.nome, papel: r.papel, atualizadoEm: Date.now(), inventarios: r.inventarios };
      salvarListaCache(nova);
      setLista(nova);
      // Deixa a tela de coleta de cada inventário pronta no celular (código e áreas).
      for (const i of r.inventarios.slice(0, 10)) void router.preloadRoute({ to: "/app/coleta/$id", params: { id: i.id } }).catch(() => undefined);
      setTimeout(() => registrarModoOffline(["/app"]), 1500);
    } catch (e) {
      const msg = (e as Error).message;
      setErro(/acesso negado/i.test(msg) ? "Seu acesso ao inventário não está liberado. Fale com a Marina." : msg);
    } finally {
      setCarregando(false);
    }
  }, [fnLista, router, sessao.userId]);

  useEffect(() => {
    registrarModoOffline(["/app"]);
    void protegerArmazenamento().then((r) => setLivreMb(r.livreMb));
    void atualizar();
    const on = () => void atualizar();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [atualizar]);

  const sair = async () => {
    const guardados = await listarGuardados().catch(() => []);
    if (guardados.length) {
      toast.error(`Há ${guardados.length} ${guardados.length === 1 ? "item" : "itens"} ainda não enviados. Conecte à internet e espere enviar antes de sair.`);
      return;
    }
    if (!navigator.onLine) {
      toast.error("Sem internet: se sair agora, só dá para entrar de novo com sinal.");
      return;
    }
    await supabase.auth.signOut();
    limparListaCache();
    location.reload();
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <Topo>
        <button type="button" aria-label="Sair" onClick={() => void sair()} className="rounded-full p-2 opacity-80 hover:opacity-100">
          <LogOut className="h-5 w-5" />
        </button>
      </Topo>

      {/* Atalhos: voltar ao site (todos) e ao painel (Marina e vendedoras). */}
      <div className="flex gap-2 overflow-x-auto bg-[#1E2533] px-4 pb-3 text-sm font-semibold text-white">
        {(lista?.papel === "admin" || lista?.papel === "vendedora") && (
          <Link to="/admin" className="shrink-0 rounded-full bg-white/10 px-4 py-1.5">
            ← Painel
          </Link>
        )}
        <Link to="/" className="shrink-0 rounded-full bg-white/10 px-4 py-1.5">
          Site
        </Link>
        <span className="shrink-0 rounded-full bg-primary px-4 py-1.5">Inventários</span>
      </div>

      {(!envio.online || envio.pendentes > 0) && (
        <div className={cn("flex items-center gap-2 px-4 py-2 text-xs", envio.online ? "bg-primary-soft text-primary-deep" : "bg-[#FFF4E0] text-[#8A5300]")}>
          {!envio.online && <CloudOff className="h-4 w-4" />}
          {envio.online
            ? `Enviando ${envio.pendentes} ${envio.pendentes === 1 ? "item" : "itens"}…`
            : envio.pendentes
              ? `Sem internet · ${envio.pendentes} ${envio.pendentes === 1 ? "item guardado" : "itens guardados"} no celular`
              : "Sem internet · pode coletar normalmente"}
        </div>
      )}

      <div className="flex-1 space-y-4 p-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-xs text-metal">Olá{lista?.nome ? `, ${lista.nome}` : ""}</p>
            <h1 className="text-xl font-semibold text-graphite">Seus inventários</h1>
          </div>
          <button
            type="button"
            onClick={() => void atualizar()}
            disabled={!envio.online || carregando}
            className="flex items-center gap-1 text-xs text-metal disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", carregando && "animate-spin")} /> Atualizar
          </button>
        </div>

        {erro && <p className="rounded-2xl bg-muted p-3 text-sm text-destructive">{erro}</p>}
        {!lista && carregando && <Loader2 className="mx-auto h-6 w-6 animate-spin text-metal" />}
        {!lista && !carregando && !envio.online && (
          <p className="rounded-2xl bg-[#FFF4E0] p-4 text-sm text-[#8A5300]">
            Este celular ainda não baixou seus inventários. Abra o app uma vez com internet antes de ir para a fábrica.
          </p>
        )}
        {lista && lista.inventarios.length === 0 && (
          <p className="rounded-2xl bg-muted p-4 text-sm text-metal">Nenhum inventário liberado para você ainda.</p>
        )}

        <ul className="grid grid-cols-1 gap-2">
          {lista?.inventarios.map((i) => (
            <li key={i.id} className="min-w-0">
              <Link
                to="/app/coleta/$id"
                params={{ id: i.id }}
                className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 active:border-primary"
              >
                <ClipboardList className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-graphite">{i.nome}</span>
                  <span className="block truncate text-xs text-metal">
                    {[i.empresa, i.cidade && `${i.cidade}${i.estado ? `/${i.estado}` : ""}`, i.data_visita && `visita ${dataBr(i.data_visita)}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#1F7A4D]">
                    <CheckCircle2 className="h-3 w-3" /> Pronto para usar sem internet
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-metal">
                  <b className="block text-base text-graphite">{i.itens}</b>
                  itens
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {lista && (
          <p className="text-center text-[11px] text-metal">
            Lista atualizada em {horaBr(lista.atualizadoEm)}
          </p>
        )}
      </div>
    </div>
  );
}
