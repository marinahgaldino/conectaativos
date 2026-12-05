import { createFileRoute } from "@tanstack/react-router";

/**
 * Recebe do script do Gmail (a cada 15 minutos) os e-mails recentes da pessoa.
 * Só entra o que foi trocado com contatos da Base; o resto é descartado sem guardar.
 * A chave (token) de cada conta identifica quem enviou.
 */
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/public/email-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const tamanho = Number(request.headers.get("content-length") ?? 0);
        if (tamanho > 3_000_000) return json({ erro: "Pedido grande demais." }, 413);
        let corpo: { token?: unknown; email?: unknown; mensagens?: unknown };
        try {
          corpo = await request.json();
        } catch {
          return json({ erro: "Pedido inválido." }, 400);
        }
        const srv = await import("@/lib/email.server");
        const sb = await srv.admin();
        const conta = await srv.contaPorToken(sb, String(corpo.token ?? ""));
        if (!conta) return json({ erro: "Acesso negado." }, 403);
        const novas = await srv.guardarMensagens(sb, conta, srv.normalizarMensagens(corpo.mensagens));
        const email = srv.enderecos(String(corpo.email ?? ""))[0] ?? conta.email;
        await sb.from("email_contas").update({ ultima_sync: new Date().toISOString(), email }).eq("dono", conta.dono);
        return json({ ok: true, novas });
      },
    },
  },
});
