import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";

/** Política de privacidade do site e do aplicativo Conecta Ativos (exigida pela App Store e pelo Google Play). */
export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de privacidade — Conecta Ativos" },
      { name: "description", content: "Como o site e o aplicativo Conecta Ativos tratam os dados de quem usa." },
    ],
  }),
  component: Privacidade,
});

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold text-graphite">{titulo}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-metal">{children}</div>
    </section>
  );
}

function Privacidade() {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-5 py-10">
        <Link to="/" className="text-sm font-semibold text-primary">
          ← Conecta Ativos
        </Link>
        <h1 className="mt-4 text-3xl font-semibold text-graphite">Política de privacidade</h1>
        <p className="mt-2 text-sm text-metal">Vale para o site conectaativos.ind.br e para o aplicativo Conecta Ativos. Atualizada em dezembro de 2026.</p>

        <Secao titulo="Quem somos">
          <p>
            Conecta Ativos é uma intermediadora de compra e venda de equipamentos industriais usados, operada por Marina Helen Galdino. Contato:
            conectaativosvendas@gmail.com · WhatsApp (19) 99224-5656.
          </p>
        </Secao>

        <Secao titulo="Quais dados coletamos">
          <p>De quem usa o painel ou o aplicativo (equipe e convidados): nome, e-mail e senha de acesso (a senha fica protegida e não é visível para a Conecta Ativos).</p>
          <p>
            No inventário de equipamentos: fotos, áudios e textos sobre os itens inventariados. Esses dados descrevem máquinas e instalações, não pessoas.
          </p>
          <p>De quem entra em contato pelo site: nome, telefone, e-mail, empresa e a mensagem enviada.</p>
        </Secao>

        <Secao titulo="Para que usamos">
          <p>Para dar acesso ao painel e ao aplicativo, montar inventários, anunciar equipamentos e responder a quem nos procura. Não vendemos dados e não usamos para publicidade de terceiros.</p>
        </Secao>

        <Secao titulo="Onde os dados ficam">
          <p>
            Em servidores do Supabase e da Cloudflare. No aplicativo, os itens do inventário podem ficar guardados no próprio celular até serem enviados, quando não há internet.
          </p>
          <p>Fotos e descrições dos itens são lidas por um serviço de inteligência artificial (Anthropic) apenas para preencher a ficha de cada equipamento.</p>
        </Secao>

        <Secao titulo="Câmera e microfone">
          <p>O aplicativo usa a câmera para fotografar os equipamentos e o microfone para gravar a descrição falada. O uso acontece só quando a pessoa toca nos botões de foto ou de fala.</p>
        </Secao>

        <Secao titulo="Seus direitos">
          <p>
            Você pode pedir acesso, correção ou exclusão dos seus dados e da sua conta pelo e-mail conectaativosvendas@gmail.com. Atendemos conforme a Lei Geral de Proteção de Dados
            (Lei 13.709/2018).
          </p>
        </Secao>
      </div>
    </div>
  );
}
