// AGIL CM — Formulários do site.
// Recebe o que a pessoa preencheu em "Peça seu orçamento" e no simulador, manda para a caixa da Ágil e confirma para ela.
// Fica na conta contato@agilcm.com.br e é publicado como App da Web (executar como "Eu", acesso "Qualquer pessoa").
// Só tem permissão para enviar e-mail: não lê a caixa de entrada nem o Drive.

const PARA = 'contato@agilcm.com.br';
const WHATSAPP = '5532999217912';

// O endereço do script é público: estes limites seguram robôs
const MAX_POR_DIA = 150;
const MAX_POR_PESSOA = 5; // no mesmo e-mail, a cada 6 horas

function saida_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Texto numa linha só (o assunto não pode ter quebra) e com tamanho máximo */
function linha_(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function html_(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** O contador do dia, guardado no próprio script */
function contagem_() {
  const dia = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd');
  const [d, n] = String(PropertiesService.getScriptProperties().getProperty('contagem') || '').split('|');
  return { dia: dia, n: d === dia ? Number(n) || 0 : 0 };
}

function emailParaAgil_(p) {
  const campos = [['Nome', p.nome], ['E-mail', p.email]].concat(p.campos);
  const tel = (p.campos.filter((c) => /telefone|whatsapp/i.test(c[0]))[0] || ['', ''])[1].replace(/\D/g, '').replace(/^0+/, '');
  const zap = tel.length === 10 || tel.length === 11 ? '55' + tel : /^55\d{10,11}$/.test(tel) ? tel : '';
  const botao = (href, texto, cor) =>
    '<a href="' + html_(href) + '" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:8px;background:' + cor + ';color:#fff;font-weight:bold;text-decoration:none">' + texto + '</a>';
  return {
    to: PARA,
    replyTo: p.email,
    name: 'Site Ágil CM',
    subject: p.assunto,
    body: campos.map((c) => c[0] + ': ' + c[1]).join('\n') + '\n\nMensagem:\n' + p.mensagem + '\n\nPara responder, escreva para ' + p.email + (zap ? ' ou chame em https://wa.me/' + zap : ''),
    htmlBody:
      '<div style="font-family:Arial,sans-serif;font-size:15px;color:#0F2053"><table cellpadding="6" style="border-collapse:collapse">' +
      campos.map((c) => '<tr><td style="color:#64748b;vertical-align:top">' + html_(c[0]) + '</td><td><b>' + html_(c[1]) + '</b></td></tr>').join('') +
      '</table><p style="border-left:3px solid #0478CA;padding-left:12px">' + html_(p.mensagem).replace(/\n/g, '<br>') + '</p>' +
      botao('mailto:' + p.email + '?subject=' + encodeURIComponent('Re: ' + p.assunto), 'Responder por e-mail', '#0478CA') +
      (zap ? botao('https://wa.me/' + zap, 'Chamar no WhatsApp', '#0E7A3F') : '') +
      '</div>',
  };
}

/** Confirmação com texto fixo: nada do que foi digitado vai junto, para ninguém usar o site para mandar recado a terceiros */
function confirmacao_(email) {
  return {
    to: email,
    name: 'Ágil CM',
    subject: 'Recebemos a sua mensagem',
    body:
      'Olá!\n\nRecebemos a mensagem enviada pelo nosso site e vamos responder em horário comercial: de segunda a sexta, das 8h às 18h, e aos sábados, das 8h às 12h.\n\n' +
      'Se for urgente, chame no WhatsApp: https://wa.me/' + WHATSAPP + '\n\nSe não foi você, pode ignorar este e-mail.\n\nÁgil CM\nhttps://www.agilcm.com.br',
  };
}

// GET → só diz que está no ar
function doGet() {
  return saida_({ ok: true, servico: 'formularios' });
}

// POST { assunto, nome, email, campos: { rótulo: valor }, mensagem }  →  { ok } ou { ok: false, erro }
function doPost(e) {
  let r;
  try {
    r = JSON.parse(e.postData.contents) || {};
  } catch (err) {
    return saida_({ ok: false, erro: 'json' });
  }
  const p = {
    assunto: linha_(r.assunto, 150) || '[Site Ágil CM] Contato',
    nome: linha_(r.nome, 120),
    email: linha_(r.email, 160).toLowerCase(),
    campos: Object.keys(r.campos || {}).slice(0, 15).map((k) => [linha_(k, 40), linha_(r.campos[k], 300)]).filter((c) => c[0] && c[1]),
    mensagem: String(r.mensagem || '').trim().slice(0, 5000),
  };
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/.test(p.email)) return saida_({ ok: false, erro: 'email' });
  if (!p.nome || !p.mensagem) return saida_({ ok: false, erro: 'vazio' });

  const cache = CacheService.getScriptCache();
  const digital = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(p), Utilities.Charset.UTF_8));
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return saida_({ ok: false, erro: 'ocupado' });
  try {
    if (cache.get('m' + digital)) return saida_({ ok: true, repetida: true }); // clicou duas vezes: já foi
    const hoje = contagem_();
    const dela = Number(cache.get('p' + p.email)) || 0;
    if (hoje.n >= MAX_POR_DIA || dela >= MAX_POR_PESSOA) return saida_({ ok: false, erro: 'limite' });
    MailApp.sendEmail(emailParaAgil_(p)); // se falhar, cai no catch e o site oferece o WhatsApp
    cache.put('m' + digital, '1', 600);
    cache.put('p' + p.email, String(dela + 1), 21600);
    PropertiesService.getScriptProperties().setProperty('contagem', hoje.dia + '|' + (hoje.n + 1));
    try {
      if (!dela) MailApp.sendEmail(confirmacao_(p.email));
    } catch (err) {
      // endereço que não existe ou cota do dia: a mensagem para a Ágil já foi
    }
    return saida_({ ok: true });
  } catch (err) {
    return saida_({ ok: false, erro: 'envio' });
  } finally {
    trava.releaseLock();
  }
}
