/**
 * Código do Google Apps Script que liga o Gmail de cada pessoa ao painel.
 * Roda na conta Google dela (ela autoriza uma vez). Faz três coisas:
 *  1. Responde ao painel: lista as conversas com um contato e envia e-mails (com a assinatura).
 *  2. A cada 15 minutos, manda ao painel os e-mails trocados, para o histórico da Base.
 *  3. Define a assinatura padrão do Gmail (vale para e-mails escritos direto no Gmail).
 */
export function codigoGmailScript(token: string, nome: string, assinatura: string): string {
  const j = (v: string) => JSON.stringify(v);
  return `// Conecta Ativos: liga este Gmail ao painel. Não compartilhe este código (ele tem a chave da sua conta).
var TOKEN = ${j(token)};
var NOME = ${j(nome)};
var SITE = "https://conectaativos.ind.br";
var ASSINATURA = ${j(assinatura)};

// Rode esta função uma vez (botão Executar) depois de implantar como app da Web.
function instalar() {
  var eu = Session.getEffectiveUser().getEmail();
  Gmail.Users.Settings.SendAs.patch({ signature: ASSINATURA }, "me", eu);
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("sincronizar").timeBased().everyMinutes(15).create();
  sincronizar();
  Logger.log("Pronto: assinatura definida e sincronização ligada para " + eu);
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return saida({ erro: "Pedido inválido." }); }
  if (!req || req.token !== TOKEN) return saida({ erro: "Acesso negado." });
  try {
    if (req.acao === "ping") return saida({ ok: true, email: Session.getEffectiveUser().getEmail() });
    if (req.acao === "conversas") return saida({ ok: true, mensagens: conversas(req.email, 15) });
    if (req.acao === "enviar") return saida(enviar(req));
    return saida({ erro: "Ação desconhecida." });
  } catch (err) {
    return saida({ erro: String((err && err.message) || err) });
  }
}

function saida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function emailValido(v) {
  return typeof v === "string" && /^[^\\s@"()<>,;:]+@[^\\s@"()<>,;:]+\\.[^\\s@"()<>,;:]+$/.test(v);
}

// Tira do texto a parte citada da mensagem anterior.
function limpar(t) {
  var linhas = String(t || "").replace(/\\r/g, "").split("\\n");
  var fim = [];
  for (var i = 0; i < linhas.length; i++) {
    var l = linhas[i];
    if (/^\\s*>/.test(l)) continue;
    if (/^(Em|On) .{5,160}(escreveu|wrote):\\s*$/.test(l.trim())) break;
    if (/^-{2,}\\s*(Mensagem original|Original Message)/i.test(l.trim())) break;
    fim.push(l);
  }
  return fim.join("\\n").replace(/\\n{3,}/g, "\\n\\n").trim().slice(0, 4000);
}

function paraObjeto(m, eu) {
  var de = m.getFrom();
  return {
    id: m.getId(),
    threadId: m.getThread().getId(),
    assunto: m.getSubject(),
    de: de,
    para: [m.getTo(), m.getCc()].filter(String).join(", "),
    data: m.getDate().toISOString(),
    enviada: de.toLowerCase().indexOf(eu) >= 0,
    texto: limpar(m.getPlainBody())
  };
}

function conversas(email, max) {
  if (!emailValido(email)) throw new Error("E-mail do contato inválido.");
  var eu = Session.getEffectiveUser().getEmail().toLowerCase();
  var threads = GmailApp.search("from:" + email + " OR to:" + email + " OR cc:" + email, 0, max);
  var lista = [];
  threads.forEach(function (t) { t.getMessages().forEach(function (m) { lista.push(paraObjeto(m, eu)); }); });
  return lista;
}

function html(texto) {
  return String(texto || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\\n/g, "<br>");
}

function enviar(r) {
  if (!emailValido(r.para)) throw new Error("E-mail do contato inválido.");
  var corpo = String(r.texto || "").slice(0, 20000);
  if (!corpo.trim()) throw new Error("Escreva a mensagem.");
  var eu = Session.getEffectiveUser().getEmail().toLowerCase();
  var htmlBody = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1F2937">' + html(corpo) + "</div><br>" + ASSINATURA;
  if (r.threadId) {
    var t = GmailApp.getThreadById(String(r.threadId));
    if (!t) throw new Error("Conversa não encontrada no Gmail.");
    var msgs = t.getMessages();
    var alvo = null;
    for (var i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].getFrom().toLowerCase().indexOf(eu) < 0) { alvo = msgs[i]; break; }
    }
    if (alvo) {
      alvo.reply(corpo, { htmlBody: htmlBody, name: NOME });
      return { ok: true };
    }
  }
  var assunto = String(r.assunto || "").slice(0, 200) || "Conecta Ativos";
  GmailApp.sendEmail(r.para, assunto, corpo, { htmlBody: htmlBody, name: NOME });
  return { ok: true };
}

// A cada 15 minutos: e-mails das últimas 2 horas vão para o histórico do painel.
function sincronizar() {
  var eu = Session.getEffectiveUser().getEmail().toLowerCase();
  var threads = GmailApp.search("newer_than:1d -in:chats -in:spam -in:trash", 0, 50);
  var limite = Date.now() - 2 * 60 * 60 * 1000;
  var lista = [];
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (m.getDate().getTime() >= limite) lista.push(paraObjeto(m, eu));
    });
  });
  UrlFetchApp.fetch(SITE + "/api/public/email-sync", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ token: TOKEN, email: eu, mensagens: lista }),
    muteHttpExceptions: true
  });
}
`;
}

/** Arquivo de configuração do projeto (liga o serviço avançado do Gmail, usado para a assinatura). */
export const MANIFESTO_GMAIL_SCRIPT = `{
  "timeZone": "America/Sao_Paulo",
  "dependencies": {
    "enabledAdvancedServices": [{ "userSymbol": "Gmail", "serviceId": "gmail", "version": "v1" }]
  },
  "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" },
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8"
}
`;
