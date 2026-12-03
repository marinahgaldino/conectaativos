/**
 * Assinatura de e-mail de cada pessoa da Conecta (arte em fatias, para o WhatsApp,
 * o Instagram e o e-mail/site ficarem clicáveis no Gmail, que não aceita mapa de imagem).
 */
import type { Carteira } from "@/lib/base";

const SITE = "https://conectaativos.ind.br";
const IMG = `${SITE}/assinaturas`;
const WHATS = "https://wa.me/5519992245656";
const INSTA = "https://www.instagram.com/conectaativos";

interface Pessoa {
  nome: string;
  email: string;
  /** Terceira linha da arte: site (Marina) ou e-mail (vendedoras). */
  linha3: { href: string; alt: string };
}

export const PESSOAS: Record<Carteira, Pessoa> = {
  marina: {
    nome: "Marina Galdino",
    email: "conectaativosvendas@gmail.com",
    linha3: { href: SITE, alt: "www.conectaativos.ind.br" },
  },
  gabi: {
    nome: "Gabrieli Grigoleti",
    email: "gabrieli.conectaativos@gmail.com",
    linha3: { href: "mailto:gabrieli.conectaativos@gmail.com", alt: "gabrieli.conectaativos@gmail.com" },
  },
  fabia: {
    nome: "Fabia Plácido",
    email: "fabia.conectaativos@gmail.com",
    linha3: { href: "mailto:fabia.conectaativos@gmail.com", alt: "fabia.conectaativos@gmail.com" },
  },
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** HTML da assinatura (600 px de largura, imagens hospedadas no site). */
export function assinaturaHtml(quem: Carteira): string {
  const p = PESSOAS[quem];
  const img = (arq: string, w: number, h: number, alt: string) =>
    `<img src="${IMG}/${arq}" width="${w}" height="${h}" alt="${esc(alt)}" style="display:block;border:0;outline:none">`;
  const link = (href: string, conteudo: string) => `<a href="${esc(href)}" target="_blank" style="display:block">${conteudo}</a>`;
  const td = (conteudo: string, extra = "") => `<td${extra} style="padding:0;margin:0;line-height:0;font-size:0">${conteudo}</td>`;
  const linhas = [
    td(img(`${quem}-e1.jpg`, 200, 53, p.nome)) +
      td(link(SITE, img("d.jpg", 400, 126, "Conecta Ativos · Intermediação de ativos industriais")), ' rowspan="5"'),
    td(link(WHATS, img(`${quem}-e2.jpg`, 200, 20, "WhatsApp (19) 99224-5656"))),
    td(link(INSTA, img(`${quem}-e3.jpg`, 200, 20, "@conectaativos"))),
    td(link(p.linha3.href, img(`${quem}-e4.jpg`, 200, 20, p.linha3.alt))),
    td(img(`${quem}-e5.jpg`, 200, 13, "")),
  ];
  return (
    `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-spacing:0">` +
    linhas.map((l) => `<tr>${l}</tr>`).join("") +
    `</table>` +
    `<div style="font-family:Arial,sans-serif;font-size:12px;color:#6B7280;margin-top:6px">` +
    `${esc(p.nome)} · Conecta Ativos · <a href="${WHATS}" style="color:#1675E8;text-decoration:none">(19) 99224-5656</a> · ` +
    `<a href="${SITE}" style="color:#1675E8;text-decoration:none">conectaativos.ind.br</a></div>`
  );
}
