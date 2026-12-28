// Formulários do site (src/lib/sendEmail.ts): só dizem "enviada" quando o FormSubmit confirma, e não deixam o visitante
// esperando para sempre quando ele não responde. O FormSubmit pode levar até dois minutos: a tela avisa e segue esperando.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviar, SemConfirmacao, sendEmail } from '../src/lib/sendEmail.ts';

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

test('formulário: vai para a Ágil, com cópia para o visitante', async () => {
  let enviado;
  await comFetch(
    async (url, o) => {
      enviado = { url, ...JSON.parse(o.body) };
      return new Response('{"success":"true","message":"The form was submitted successfully."}');
    },
    () => sendEmail(pedido),
  );
  assert.equal(enviado.url, 'https://formsubmit.co/ajax/contato@agilcm.com.br');
  assert.equal(enviado._cc, 'fulana@exemplo.com');
  assert.equal(enviado._replyto, 'fulana@exemplo.com');
  assert.deepEqual([enviado.Nome, enviado.Telefone, enviado.Mensagem], ['Fulana', '32 0000-0000', 'Oi']);
});

test('formulário: sem a confirmação do serviço, dá erro (e a tela oferece o WhatsApp)', async () => {
  await comFetch(resposta('{"success":"false","message":"This form needs Activation."}'), () => assert.rejects(sendEmail(pedido), /needs Activation/));
  await comFetch(resposta('<html>verificação</html>'), () => assert.rejects(sendEmail(pedido), /Falha no envio/));
  await comFetch(resposta('{"success":"true"}', 503), () => assert.rejects(sendEmail(pedido), /Falha no envio/));
});

test('formulário: serviço que não responde não prende o visitante em "Enviando…"', async () => {
  const mudo = (_, o) => new Promise((_ok, falha) => o.signal.addEventListener('abort', () => falha(o.signal.reason)));
  const inicio = Date.now();
  await comFetch(mudo, () => assert.rejects(sendEmail(pedido, 40), SemConfirmacao));
  assert.ok(Date.now() - inicio < 2000);
});

test('formulário: a tela acompanha o envio, avisa na demora e separa "sem confirmação" de "não foi"', async () => {
  const mudo = (_, o) => new Promise((_ok, falha) => o.signal.addEventListener('abort', () => falha(o.signal.reason)));
  const lento = (ms, corpo) => () => new Promise((ok) => setTimeout(() => ok(new Response(corpo)), ms));
  const caminho = async (falso, tempos) => {
    const estados = [];
    await comFetch(falso, () => enviar(pedido, (e) => estados.push(e), tempos));
    await new Promise((ok) => setTimeout(ok, 60)); // nenhum aviso de demora pode aparecer depois do fim
    return estados;
  };
  const tempos = { demora: 40, espera: 400 };
  assert.deepEqual(await caminho(resposta('{"success":"true"}'), tempos), ['sending', 'sent']);
  assert.deepEqual(await caminho(lento(120, '{"success":"true"}'), tempos), ['sending', 'slow', 'sent'], 'demorou, mas a confirmação ainda vale');
  assert.deepEqual(await caminho(resposta('{"success":"false"}'), tempos), ['sending', 'error']);
  assert.deepEqual(await caminho(lento(120, '{"success":"false"}'), tempos), ['sending', 'slow', 'error']);
  assert.deepEqual(await caminho(mudo, { demora: 20, espera: 80 }), ['sending', 'slow', 'unconfirmed'], 'a mensagem pode ter chegado: não dizer que falhou');
  assert.deepEqual(await caminho(async () => Promise.reject(new TypeError('Failed to fetch')), tempos), ['sending', 'error'], 'sem internet');
});
