// Confirmação de disponibilidade pelos donos dos equipamentos (WhatsApp por modelo aprovado, via YCloud).
// Ações (POST JSON {acao}):
//   "enviar"        {cliente_id}  -> só a equipe (whatsapp_pode). Cria o link e envia agora.
//   "rodar"                       -> agendador diário: envia a quem está há 15 dias sem pedido. Pode ser chamado
//                                    por qualquer um sem risco: só envia o que está vencido, uma vez a cada 15 dias.
//   "criar_modelo" / "ver_modelo" -> só a equipe. Cadastra/consulta o modelo na Meta via YCloud.
// Publicar com verify_jwt = false (o agendador chama sem login). Segredos: YCLOUD_API_KEY, WHATSAPP_NUMERO.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const MODELO = "confirmacao_disponibilidade";
const IDIOMA = "pt_BR";
const SITE = "https://conectaativos.ind.br";
const DIAS = 15;
const YC = "https://api.ycloud.com/v2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

function telefoneE164(t: string | null): string | null {
  let d = String(t ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (!d.startsWith("55") || d.length < 12 || d.length > 13) return null;
  return "+" + d;
}
function primeiroNome(c: { contato_nome: string | null; nome: string }): string {
  const n = (c.contato_nome || c.nome || "").trim().split(/\s+/)[0] || "tudo bem";
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "método não aceito" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ycKey = Deno.env.get("YCLOUD_API_KEY");
  const meuNumero = (Deno.env.get("WHATSAPP_NUMERO") ?? "").replace(/\D/g, "");
  if (!ycKey || !meuNumero) return json({ erro: "WhatsApp ainda não conectado." }, 409);
  const yc = (path: string, init: RequestInit = {}) =>
    fetch(YC + path, { ...init, headers: { "X-API-Key": ycKey, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  const corpo = await req.json().catch(() => ({}));
  const acao = String(corpo?.acao ?? "");

  let usuarioId: string | null = null;
  if (acao !== "rodar") {
    const usuario = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: pode } = await usuario.rpc("whatsapp_pode");
    if (pode !== true) return json({ erro: "Só a equipe pode fazer isso." }, 403);
    usuarioId = (await usuario.auth.getUser()).data.user?.id ?? null;
  }

  async function waba(): Promise<string | null> {
    const r = await yc("/whatsapp/phoneNumbers?limit=50");
    const j = await r.json().catch(() => ({}));
    const item = (j?.items ?? []).find((p: { phoneNumber?: string }) => String(p.phoneNumber ?? "").replace(/\D/g, "") === meuNumero);
    return item?.wabaId ?? null;
  }

  if (acao === "criar_modelo" || acao === "ver_modelo") {
    const wabaId = await waba();
    if (!wabaId) return json({ erro: "Número não encontrado no YCloud." }, 404);
    if (acao === "ver_modelo") {
      const r = await yc(`/whatsapp/templates/${wabaId}/${MODELO}/${IDIOMA}`);
      return json(await r.json().catch(() => ({})), r.status);
    }
    const r = await yc("/whatsapp/templates", {
      method: "POST",
      body: JSON.stringify({
        wabaId,
        name: MODELO,
        language: IDIOMA,
        category: "UTILITY",
        components: [
          {
            type: "BODY",
            text:
              "Olá, {{1}}! Aqui é a Conecta Ativos.\n\nVocê tem {{2}} equipamento(s) anunciado(s) no nosso site. Pode confirmar se ainda estão disponíveis? Leva menos de 1 minuto.",
            example: { body_text: [["Carlos", "4"]] },
          },
          { type: "FOOTER", text: "Conecta Ativos" },
          {
            type: "BUTTONS",
            buttons: [
              { type: "URL", text: "Confirmar equipamentos", url: `${SITE}/confirmar/{{1}}`, example: [`${SITE}/confirmar/3f2a9c1e`] },
            ],
          },
        ],
      }),
    });
    return json(await r.json().catch(() => ({})), r.status);
  }

  /** Itens do dono que estão no site agora. */
  async function itensNoSite(clienteId: string): Promise<number> {
    const { data } = await db
      .from("cliente_equipamentos")
      .select("equipments!inner(id, publicado, rascunho, status)")
      .eq("cliente_id", clienteId)
      .eq("equipments.publicado", true)
      .eq("equipments.rascunho", false)
      .neq("equipments.status", "vendido");
    return (data ?? []).length;
  }

  async function enviarPara(clienteId: string, origem: "manual" | "automatico") {
    const { data: c } = await db.from("clientes").select("id, nome, contato_nome, telefone").eq("id", clienteId).maybeSingle();
    if (!c) return { ok: false, erro: "Cliente não encontrado." };
    const tel = telefoneE164(c.telefone);
    if (!tel) return { ok: false, erro: "Cliente sem telefone válido na ficha." };
    const qtd = await itensNoSite(c.id);
    if (!qtd) return { ok: false, erro: "Este cliente não tem equipamentos no site agora." };
    const { data: pedido, error } = await db
      .from("disponibilidade_pedidos")
      .insert({ cliente_id: c.id, origem, criado_por: usuarioId })
      .select("id, token")
      .single();
    if (error || !pedido) return { ok: false, erro: error?.message ?? "Falha ao criar o link." };
    const r = await yc("/whatsapp/messages/sendDirectly", {
      method: "POST",
      body: JSON.stringify({
        from: `+${meuNumero}`,
        to: tel,
        type: "template",
        template: {
          name: MODELO,
          language: { code: IDIOMA },
          components: [
            { type: "body", parameters: [{ type: "text", text: primeiroNome(c) }, { type: "text", text: String(qtd) }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: pedido.token }] },
          ],
        },
      }),
    });
    const resp = await r.json().catch(() => ({}));
    const ok = r.ok && resp?.status !== "failed";
    const erro = ok ? null : (resp?.whatsappApiError?.message ?? resp?.errorMessage ?? resp?.error?.message ?? `Erro ${r.status}`);
    await db.from("disponibilidade_pedidos").update({ envio_status: ok ? "enviado" : "falhou", envio_erro: erro }).eq("id", pedido.id);
    await db.from("whatsapp_mensagens").insert({
      telefone: tel.replace(/\D/g, ""), direcao: "saida", tipo: "template", origem: "app",
      texto: `[Pedido de confirmação de disponibilidade · ${qtd} equipamento(s)] ${SITE}/confirmar/${pedido.token}`,
      status: ok ? "enviada" : "falhou", wa_id: resp?.wamid ?? resp?.id ?? null, erro,
    });
    return ok ? { ok: true, pedido_id: pedido.id } : { ok: false, erro };
  }

  if (acao === "enviar") {
    const id = String(corpo?.cliente_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ erro: "Cliente inválido." }, 400);
    const r = await enviarPara(id, "manual");
    return json(r, r.ok ? 200 : 422);
  }

  if (acao === "rodar") {
    const limite = new Date(Date.now() - DIAS * 86400_000).toISOString();
    const { data: clientes } = await db
      .from("clientes")
      .select("id, lembrete_desde")
      .eq("lembrete_disponibilidade", true)
      .not("telefone", "is", null)
      .lte("lembrete_desde", limite);
    const resultado: { id: string; ok: boolean; erro?: string }[] = [];
    for (const c of clientes ?? []) {
      const { data: ult } = await db
        .from("disponibilidade_pedidos")
        .select("enviado_em")
        .eq("cliente_id", c.id)
        .order("enviado_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (ult && new Date(ult.enviado_em).getTime() > Date.parse(limite)) continue;
      if (!(await itensNoSite(c.id))) continue;
      const r = await enviarPara(c.id, "automatico");
      resultado.push({ id: c.id, ok: r.ok, erro: r.ok ? undefined : r.erro });
      if (resultado.length >= 40) break; // teto por dia
    }
    return json({ enviados: resultado.filter((r) => r.ok).length, resultado });
  }

  return json({ erro: "Ação desconhecida." }, 400);
});
