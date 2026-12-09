// Encaminha as chamadas da página para o servidor (o navegador do cliente só vê este endereço).
const ORIGEM = "https://conectaativos.ind.br/api/public/lev/";

export async function onRequest({ request, params }) {
  const caminho = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean).map(encodeURIComponent).join("/");
  if (!caminho || !["GET", "POST"].includes(request.method)) return new Response("Não encontrado", { status: 404 });
  const resp = await fetch(ORIGEM + caminho, {
    method: request.method,
    headers: { "Content-Type": request.headers.get("Content-Type") || "application/json" },
    body: request.method === "POST" ? await request.text() : undefined,
  });
  const cab = new Headers();
  for (const k of ["content-type", "cache-control"]) {
    const v = resp.headers.get(k);
    if (v) cab.set(k, v);
  }
  cab.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(resp.body, { status: resp.status, headers: cab });
}
