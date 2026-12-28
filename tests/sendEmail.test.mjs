// Envio por e-mail dos formulários do site (src/lib/sendEmail.ts), pela conta Google da Ágil: só dizem "enviada" quando o
// script confirma, e não deixam o visitante esperando para sempre quando ele não responde.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTATO_URL, EMAIL_LIGADO, enviar, SemConfirmacao, sendEmail } from '../src/lib/sendEmail.ts';
import { criarScriptDeContato } from './appsScriptSimulado.mjs';

const pedido = { subject: 'Assunto', name: 'Fulana', email: 'fulana@exemplo.com', message: 'Oi', fields: { Telefone: '32 0000-0000' } };
const comFetch = async (falso, fn) => {
  const original = globalThis.fetch;
  globalThis.fetch = falso;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
};
const resposta =
  (corpo, status = 200) =>
  async () =>
    new Response(corpo, { status });

const URL_TESTE = 'https://script.google.com/macros/s/TESTE/exec';
const mudo = (_, o) => new Promise((_ok, falha) => o.signal.addEventListener('abort', () => falha(o.signal.reason)));

test('formulário: chega na caixa da Ágil com tudo que foi preenchido e a pessoa recebe a confirmação', async () => {
  const script = criarScriptDeContato();
  let opcoes;
  await comFetch(
    async (url, o) => {
      assert.equal(url, URL_TESTE);
      opcoes = o;
      return new Response(JSON.stringify(script.post(o.body)));
    },
    () => sendEmail(pedido, 2000, URL_TESTE),
  );
  assert.equal(opcoes.headers, undefined, 'sem cabeçalho próprio: o navegador não faz a consulta prévia, que o Apps Script não responde');
  const [agil, pessoa] = script.emails;
  assert.deepEqual([agil.to, agil.replyTo, agil.subject], ['contato@agilcm.com.br', 'fulana@exemplo.com', 'Assunto']);
  assert.match(agil.body, /Nome: Fulana\nE-mail: fulana@exemplo\.com\nTelefone: 32 0000-0000\n\nMensagem:\nOi/);
  assert.equal(pessoa.to, 'fulana@exemplo.com');
  assert.ok(!/Oi|Fulana|Assunto/.test(pessoa.subject + pessoa.body.replace('Olá!', '')), 'a confirmação tem texto fixo: nada do que foi digitado');
});

test('formulário: sem o endereço do script, o e-mail está desligado e nada sai do navegador', async () => {
  let saiu = 0;
  await comFetch(
    async () => (saiu++, new Response('{"ok":true}')),
    () => assert.rejects(sendEmail(pedido, 2000, ''), /desligado/),
  );
  assert.equal(saiu, 0);
  assert.equal(EMAIL_LIGADO, !!CONTATO_URL);
  if (CONTATO_URL) assert.match(CONTATO_URL, /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/, 'o endereço do App da Web termina em /exec');
});

test('formulário: serviço que não responde não prende o visitante em "Enviando…"', async () => {
  const inicio = Date.now();
  await comFetch(mudo, () => assert.rejects(sendEmail(pedido, 40, URL_TESTE), SemConfirmacao));
  assert.ok(Date.now() - inicio < 2000);
});

test('formulário: a tela acompanha o envio, avisa na demora e só diz "enviada" quando o script confirma', async () => {
  const lento = (ms, corpo) => () => new Promise((ok) => setTimeout(() => ok(new Response(corpo)), ms));
  const caminho = async (falso, tempos = { demora: 40, espera: 400 }) => {
    const estados = [];
    await comFetch(falso, () => enviar(pedido, (e) => estados.push(e), { ...tempos, url: URL_TESTE }));
    await new Promise((ok) => setTimeout(ok, 60)); // nenhum aviso de demora pode aparecer depois do fim
    return estados;
  };
  assert.deepEqual(await caminho(resposta('{"ok":true}')), ['sending', 'sent']);
  assert.deepEqual(await caminho(lento(120, '{"ok":true}')), ['sending', 'slow', 'sent'], 'demorou, mas a confirmação ainda vale');
  assert.deepEqual(await caminho(resposta('{"ok":false,"erro":"limite"}')), ['sending', 'error']);
  assert.deepEqual(await caminho(lento(120, '{"ok":false}')), ['sending', 'slow', 'error']);
  assert.deepEqual(await caminho(resposta('<html>erro do Google</html>')), ['sending', 'error']);
  assert.deepEqual(await caminho(resposta('{"ok":true}', 503)), ['sending', 'error']);
  assert.deepEqual(await caminho(mudo, { demora: 20, espera: 80 }), ['sending', 'slow', 'unconfirmed'], 'a mensagem pode ter chegado: não dizer que falhou');
  assert.deepEqual(await caminho(async () => Promise.reject(new TypeError('Failed to fetch'))), ['sending', 'error'], 'sem internet');
});

// ---- o script da conta Google (scripts/apps-script/contato.gs)
const doisEmails = (s) => s.emails.map((m) => m.to);
const recado = (extra = {}) => ({
  assunto: '[Site Ágil CM] Limpeza - Vila Teste',
  nome: 'Fulana',
  email: 'fulana@example.com',
  campos: { Telefone: '(32) 99999-0000', Origem: 'instagram' },
  mensagem: 'Preciso de 2 pessoas\n<b>por favor</b>',
  ...extra,
});

test('script de contato: o e-mail para a Ágil responde direto à pessoa e não deixa passar código', () => {
  const s = criarScriptDeContato();
  assert.deepEqual(s.post(recado({ assunto: 'Oi\nBcc: x@y.com' })), { ok: true });
  const [agil] = s.emails;
  assert.equal(agil.subject, 'Oi Bcc: x@y.com', 'o assunto fica numa linha só');
  assert.match(agil.htmlBody, /Preciso de 2 pessoas<br>&lt;b&gt;por favor&lt;\/b&gt;/);
  assert.match(agil.htmlBody, /href="mailto:fulana@example\.com\?subject=Re%3A%20Oi/);
  assert.match(agil.htmlBody, /href="https:\/\/wa\.me\/5532999990000"/);
  assert.match(agil.body, /Origem: instagram/);
  s.post(recado({ campos: { Telefone: '123' } }));
  assert.ok(!/wa\.me/.test(s.emails[2].htmlBody + s.emails[2].body), 'telefone incompleto não vira botão');
});

test('script de contato: recusa o que não dá para responder e segura robô e clique repetido', () => {
  const s = criarScriptDeContato();
  for (const email of ['', 'fulana', 'a@b.com, c@d.com', 'a@b.com;c@d.com', 'fulana@site'])
    assert.deepEqual(s.post(recado({ email })), { ok: false, erro: 'email' }, `"${email}"`);
  assert.deepEqual(s.post(recado({ mensagem: '  ' })), { ok: false, erro: 'vazio' });
  assert.deepEqual(s.post('isto não é json'), { ok: false, erro: 'json' });
  assert.deepEqual(s.post('null'), { ok: false, erro: 'email' });
  assert.equal(s.emails.length, 0);
  assert.deepEqual(s.post(recado()), { ok: true });
  assert.deepEqual(s.post(recado()), { ok: true, repetida: true });
  assert.deepEqual(doisEmails(s), ['contato@agilcm.com.br', 'fulana@example.com'], 'clique repetido não manda outra vez');
  for (let i = 0; i < 4; i++) assert.equal(s.post(recado({ mensagem: `outra ${i}` })).ok, true);
  assert.deepEqual(s.post(recado({ mensagem: 'mais uma' })), { ok: false, erro: 'limite' }, '5 por pessoa');
  assert.equal(s.emails.filter((m) => m.to === 'fulana@example.com').length, 1, 'uma confirmação só');
  for (let i = 5; i < 150; i++) assert.equal(s.post(recado({ email: `p${i}@example.com` })).ok, true, String(i));
  assert.deepEqual(s.post(recado({ email: 'depois@example.com' })), { ok: false, erro: 'limite' }, '150 por dia');
  s.passarODia();
  assert.deepEqual(s.post(recado({ email: 'depois@example.com' })), { ok: true }, 'no dia seguinte volta');
});

test('script de contato: só diz que enviou quando a mensagem saiu para a Ágil', () => {
  const s = criarScriptDeContato();
  s.falhar = (m) => m.to === 'contato@agilcm.com.br';
  assert.deepEqual(s.post(recado()), { ok: false, erro: 'envio' });
  s.falhar = (m) => m.to !== 'contato@agilcm.com.br';
  assert.deepEqual(s.post(recado()), { ok: true }, 'a falha anterior não conta como repetida, e a confirmação que não saiu não atrapalha');
  assert.deepEqual(doisEmails(s), ['contato@agilcm.com.br']);
});
