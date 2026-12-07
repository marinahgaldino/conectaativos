import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, ClipboardList, Copy, KeyRound, Loader2, MessageCircle, Plus, Smartphone, UserPlus, Youtube } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  continuarVideos,
  convidarEquipe,
  criarInventario,
  desativarEquipe,
  listEquipe,
  listInventarios,
  salvarChaveIA,
  salvarSegredoGoogle,
  urlConectarYoutube,
  youtubeStatus,
  type MembroEquipe,
} from "@/lib/inventario.functions";

export const Route = createFileRoute("/_authenticated/admin/inventarios/")({
  head: () => ({ meta: [{ title: "Inventários — Painel Conecta Ativos" }, { name: "robots", content: "noindex" }] }),
  component: Inventarios,
});

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-semibold text-graphite">{titulo}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

const dataBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

const mensagemConvite = (nome: string, link: string) =>
  `Olá, ${nome}! Este é o seu acesso ao app de inventário da Conecta Ativos.\n\n` +
  `1. Crie sua senha por este link (vale por pouco tempo, use logo): ${link}\n` +
  `2. No celular, abra conectaativos.ind.br/app e adicione à tela inicial (iPhone: Compartilhar > Adicionar à Tela de Início; Android: menu > Instalar app).\n` +
  `3. Abra o app uma vez com internet antes de ir para a fábrica. Depois ele funciona sem sinal.`;

/** Canal do YouTube da Conecta Ativos: chave secreta do Google + autorização do canal. */
function ConfigYoutube() {
  const qc = useQueryClient();
  const fnStatus = useServerFn(youtubeStatus);
  const fnSegredo = useServerFn(salvarSegredoGoogle);
  const fnUrl = useServerFn(urlConectarYoutube);
  const fnFila = useServerFn(continuarVideos);
  const q = useQuery({ queryKey: ["youtube-status"], queryFn: () => fnStatus() });
  const [segredo, setSegredo] = useState("");

  // Volta da tela do Google.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const r = p.get("youtube");
    if (!r) return;
    if (r === "ok") toast.success("Canal do YouTube conectado.");
    else if (r === "cancelado") toast.error("Conexão com o YouTube cancelada.");
    else if (r === "expirou") toast.error("O link de conexão expirou. Clique em Conectar de novo.");
    else toast.error("YouTube: " + (p.get("msg") ?? "não foi possível conectar."));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const gravar = useMutation({
    mutationFn: () => fnSegredo({ data: { segredo } }),
    onSuccess: () => {
      setSegredo("");
      toast.success("Chave secreta do Google salva.");
      void qc.invalidateQueries({ queryKey: ["youtube-status"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const conectar = useMutation({
    mutationFn: () => fnUrl(),
    onSuccess: (r) => {
      window.location.href = r.url;
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const fila = useMutation({
    mutationFn: () => fnFila(),
    onSuccess: (r) => {
      const st = (r as { status: string; erro?: string }).status;
      if (st === "youtube") toast.success("Vídeo enviado ao YouTube.");
      else if (st === "vazia") toast.success("Nada na fila agora.");
      else toast.message((r as { erro?: string }).erro ?? "Vídeo continua na fila.");
      void qc.invalidateQueries({ queryKey: ["youtube-status"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const s = q.data;
  return (
    <Cartao titulo={s?.conectado ? "YouTube conectado" : "Configurar o YouTube"}>
      {!s ? (
        <Loader2 className="h-5 w-5 animate-spin text-metal" />
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-metal">
            Os vídeos gravados no app vão sozinhos para o canal da Conecta Ativos (até uns 6 por dia; o resto fica na fila e vai no dia seguinte).
          </p>
          <div>
            <p className="font-semibold text-graphite">1. Chave secreta do Google</p>
            {s.segredo && (
              <p className="mt-1 flex items-center gap-1 text-metal">
                <CheckCircle2 className="h-4 w-4 text-primary" /> Salva. Para trocar, cole a nova abaixo.
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <Input type="password" autoComplete="off" className="rounded-2xl" placeholder="GOCSPX-…" value={segredo} onChange={(e) => setSegredo(e.target.value)} />
              <Button className="rounded-2xl" disabled={!segredo.trim() || gravar.isPending} onClick={() => gravar.mutate()}>
                <KeyRound className="h-4 w-4" /> Salvar
              </Button>
            </div>
          </div>
          <div>
            <p className="font-semibold text-graphite">2. Canal</p>
            {s.conectado && (
              <p className="mt-1 flex items-center gap-1 text-metal">
                <CheckCircle2 className="h-4 w-4 text-primary" /> Conectado. {s.enviados} vídeo(s) no YouTube · {s.fila} na fila.
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant={s.conectado ? "outline" : "default"} className="rounded-2xl" disabled={!s.segredo || conectar.isPending} onClick={() => conectar.mutate()}>
                {conectar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Youtube className="h-4 w-4" />}
                {s.conectado ? "Conectar de novo" : "Conectar canal do YouTube"}
              </Button>
              {s.conectado && s.fila > 0 && (
                <Button variant="outline" className="rounded-2xl" disabled={fila.isPending} onClick={() => fila.mutate()}>
                  {fila.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Enviar fila agora
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Cartao>
  );
}

/** Equipe de inventário: pessoas que só coletam pelo app (sem acesso ao painel nem aos preços). */
function Equipe() {
  const qc = useQueryClient();
  const fnList = useServerFn(listEquipe);
  const fnConvidar = useServerFn(convidarEquipe);
  const fnAtivo = useServerFn(desativarEquipe);
  const q = useQuery({ queryKey: ["inventario-equipe"], queryFn: () => fnList() });
  const [f, setF] = useState({ nome: "", email: "", telefone: "" });
  const [convite, setConvite] = useState<{ nome: string; telefone: string; link: string } | null>(null);

  const convidar = useMutation({
    mutationFn: (m: { nome: string; email: string; telefone: string }) => fnConvidar({ data: m }).then((r) => ({ ...m, ...r })),
    onSuccess: (r) => {
      setConvite({ nome: r.nome, telefone: r.telefone, link: r.link });
      setF({ nome: "", email: "", telefone: "" });
      void qc.invalidateQueries({ queryKey: ["inventario-equipe"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const ativo = useMutation({
    mutationFn: (m: MembroEquipe) => fnAtivo({ data: { user_id: m.user_id, ativo: !m.ativo } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["inventario-equipe"] }),
    onError: (e) => toast.error((e as Error).message),
  });
  const zap = (tel: string) => tel.replace(/\D/g, "").replace(/^(?!55)(\d{10,11})$/, "55$1");

  return (
    <Cartao titulo="Equipe de inventário">
      <p className="text-sm text-metal">
        Quem vai à fábrica coletar e não é vendedora. A pessoa recebe um link, cria a própria senha e usa só o app, sem ver preços nem o painel.
      </p>
      <ul className="mt-3 divide-y divide-border">
        {(q.data ?? []).map((m) => (
          <li key={m.user_id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className={m.ativo ? "font-semibold text-graphite" : "text-metal line-through"}>{m.nome}</span>
              <span className="block truncate text-xs text-metal">{m.email}</span>
            </span>
            <button
              type="button"
              className="text-xs font-semibold text-primary"
              disabled={convidar.isPending}
              onClick={() => convidar.mutate({ nome: m.nome, email: m.email, telefone: m.telefone ?? "" })}
            >
              Novo link
            </button>
            <button type="button" className="text-xs text-metal" disabled={ativo.isPending} onClick={() => ativo.mutate(m)}>
              {m.ativo ? "Tirar acesso" : "Devolver acesso"}
            </button>
          </li>
        ))}
      </ul>

      {convite && (
        <div className="mt-3 rounded-2xl bg-primary-soft p-3 text-sm text-primary-deep">
          <p className="font-semibold">Link da {convite.nome} pronto</p>
          <p className="text-xs">Envie agora: o link expira em pouco tempo. Se expirar, toque em "Novo link".</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-2xl"
              onClick={() => void navigator.clipboard.writeText(mensagemConvite(convite.nome, convite.link)).then(() => toast.success("Mensagem copiada."))}
            >
              <Copy className="h-4 w-4" /> Copiar mensagem
            </Button>
            {zap(convite.telefone).length >= 12 && (
              <Button size="sm" className="rounded-2xl" asChild>
                <a href={`https://wa.me/${zap(convite.telefone)}?text=${encodeURIComponent(mensagemConvite(convite.nome, convite.link))}`} target="_blank" rel="noreferrer">
                  <MessageCircle className="h-4 w-4" /> Enviar no WhatsApp
                </a>
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <Input className="rounded-2xl" placeholder="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
        <Input className="rounded-2xl" type="email" placeholder="E-mail" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Input className="rounded-2xl" inputMode="tel" placeholder="WhatsApp (opcional)" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} />
      </div>
      <Button className="mt-2 w-full rounded-2xl" disabled={!f.nome.trim() || !f.email.trim() || convidar.isPending} onClick={() => convidar.mutate(f)}>
        {convidar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Cadastrar e gerar link
      </Button>
      <p className="mt-2 text-xs text-metal">Depois, em cada inventário, marque quem da equipe pode coletar nele.</p>
    </Cartao>
  );
}

function Inventarios() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fnList = useServerFn(listInventarios);
  const fnCriar = useServerFn(criarInventario);
  const fnChave = useServerFn(salvarChaveIA);
  const q = useQuery({ queryKey: ["inventarios"], queryFn: () => fnList() });
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ nome: "", empresa: "", endereco: "", cidade: "", estado: "", data_visita: "", areas: "" });
  const [chave, setChave] = useState("");
  // Equipe, IA, YouTube e o aviso do app ficam guardados num bloco só; a página mostra primeiro os inventários.
  const [ajustes, setAjustes] = useState(() => typeof window !== "undefined" && /youtube|google/i.test(window.location.search));

  const criar = useMutation({
    mutationFn: () => fnCriar({ data: f }),
    onSuccess: (r) => navigate({ to: "/admin/inventarios/$id", params: { id: r.id } }),
    onError: (e) => toast.error((e as Error).message),
  });
  const gravarChave = useMutation({
    mutationFn: () => fnChave({ data: { chave } }),
    onSuccess: () => {
      setChave("");
      toast.success("Chave da IA salva.");
      void qc.invalidateQueries({ queryKey: ["inventarios"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="min-w-0 max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-graphite">Inventários</h1>
          <p className="text-sm text-metal">Fotografe, fale e siga para o próximo: a IA preenche a ficha.</p>
        </div>
        <Button className="rounded-2xl" onClick={() => setNovo(!novo)}>
          <Plus className="h-4 w-4" /> Novo inventário
        </Button>
      </div>

      <div className="mt-5 space-y-4">
        {novo && (
          <Cartao titulo="Novo inventário">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2 text-xs text-metal">
                Nome
                <Input className="mt-1 rounded-2xl" placeholder="Ex.: Will Máquinas — Paranapiacaba" value={f.nome} onChange={set("nome")} />
              </label>
              <label className="text-xs text-metal">
                Empresa
                <Input className="mt-1 rounded-2xl" value={f.empresa} onChange={set("empresa")} />
              </label>
              <label className="text-xs text-metal">
                Data da visita
                <Input type="date" className="mt-1 rounded-2xl" value={f.data_visita} onChange={set("data_visita")} />
              </label>
              <label className="sm:col-span-2 text-xs text-metal">
                Endereço
                <Input className="mt-1 rounded-2xl" value={f.endereco} onChange={set("endereco")} />
              </label>
              <label className="text-xs text-metal">
                Cidade
                <Input className="mt-1 rounded-2xl" value={f.cidade} onChange={set("cidade")} />
              </label>
              <label className="text-xs text-metal">
                UF
                <Input className="mt-1 rounded-2xl" maxLength={2} value={f.estado} onChange={set("estado")} />
              </label>
              <label className="sm:col-span-2 text-xs text-metal">
                Áreas da fábrica (separe por vírgula; dá para criar depois)
                <Textarea rows={2} className="mt-1 rounded-2xl" placeholder="Galpão 1, Galpão 2, Pátio" value={f.areas} onChange={set("areas")} />
              </label>
            </div>
            <Button className="mt-3 w-full rounded-2xl" disabled={!f.nome.trim() || criar.isPending} onClick={() => criar.mutate()}>
              {criar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Criar e começar
            </Button>
          </Cartao>
        )}

        {q.isLoading && <Loader2 className="mx-auto h-6 w-6 animate-spin text-metal" />}
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {q.data && q.data.inventarios.length === 0 && !novo && (
          <p className="rounded-2xl bg-muted p-4 text-sm text-metal">Nenhum inventário ainda. Toque em "Novo inventário".</p>
        )}
        <ul className="grid gap-2">
          {q.data?.inventarios.map((i) => (
            <li key={i.id}>
              <Link
                to="/admin/inventarios/$id"
                params={{ id: i.id }}
                className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-primary"
              >
                <ClipboardList className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-graphite">{i.nome}</span>
                  <span className="block truncate text-xs text-metal">
                    {[i.cidade && `${i.cidade}${i.estado ? `/${i.estado}` : ""}`, i.data_visita && `visita ${dataBr(i.data_visita)}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-metal">
                  <b className="block text-base text-graphite">{i.itens}</b>
                  itens{i.conferir ? ` · ${i.conferir} conferir` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => setAjustes((v) => !v)}
          aria-expanded={ajustes}
          className="block px-1 text-sm font-semibold text-primary"
        >
          {ajustes ? "Fechar ajustes ↑" : q.data?.admin ? "Equipe, IA, YouTube e app no celular →" : "Como usar o app no celular →"}
        </button>

        {ajustes && (<>
        <Cartao titulo="App no celular">
          <div className="flex items-start gap-3 text-sm text-metal">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="space-y-1">
              <p>
                No celular, abra <b className="text-graphite">conectaativos.ind.br/app</b>, entre com seu e-mail e senha e adicione à tela inicial. O ícone da Conecta abre direto nos seus inventários.
              </p>
              <p>Antes de ir para a fábrica, abra o app uma vez com internet: ele guarda o acesso, os inventários e a tela de coleta. Na fábrica, funciona sem sinal e envia sozinho quando a internet voltar.</p>
              <Link to="/app" className="inline-block font-semibold text-primary">
                Abrir o app →
              </Link>
            </div>
          </div>
        </Cartao>

        {q.data?.admin && <Equipe />}

        {q.data?.admin && (
          <Cartao titulo={q.data.iaConfigurada ? "IA configurada" : "Configurar a IA"}>
            <p className="text-sm text-metal">
              {q.data.iaConfigurada
                ? "A leitura de plaqueta e da fala está ligada. Para trocar a chave, cole a nova abaixo."
                : "Cole aqui a chave da API da Anthropic (começa com sk-ant-). Ela fica guardada só no servidor e não aparece de novo."}
            </p>
            <div className="mt-2 flex gap-2">
              <Input type="password" autoComplete="off" className="rounded-2xl" placeholder="sk-ant-…" value={chave} onChange={(e) => setChave(e.target.value)} />
              <Button className="rounded-2xl" disabled={!chave.trim() || gravarChave.isPending} onClick={() => gravarChave.mutate()}>
                <KeyRound className="h-4 w-4" /> Salvar
              </Button>
            </div>
          </Cartao>
        )}

        {q.data?.admin && <ConfigYoutube />}
        </>)}
      </div>
    </div>
  );
}
