import { createFileRoute } from "@tanstack/react-router";

// Volta do Google depois que a administradora autoriza o canal do YouTube.
// Confere o "state" (gerado no painel há menos de 15 min), troca o código pelo
// refresh token, guarda no servidor e volta para o painel.
const PAINEL = "https://conectaativos.ind.br/admin/inventarios";
const voltar = (q: string) => new Response(null, { status: 302, headers: { Location: `${PAINEL}?${q}`, "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/youtube/retorno")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        if (url.searchParams.get("error") || !code || !state) return voltar("youtube=cancelado");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const sb = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
        const yt = await import("@/lib/youtube.server");
        try {
          const guardado = JSON.parse((await yt.lerSegredo(sb, "youtube_oauth_state")) ?? "{}") as { s?: string; t?: number };
          if (!guardado.s || guardado.s !== state || Date.now() - (guardado.t ?? 0) > 15 * 60 * 1000) return voltar("youtube=expirou");
          await yt.gravarSegredo(sb, "youtube_oauth_state", "{}");
          await yt.trocarCodigo(sb, code);
          return voltar("youtube=ok");
        } catch (e) {
          return voltar("youtube=erro&msg=" + encodeURIComponent((e as Error).message.slice(0, 150)));
        }
      },
    },
  },
});
