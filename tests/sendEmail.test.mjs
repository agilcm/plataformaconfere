// Formulários do site (src/lib/sendEmail.ts): só dizem "enviada" quando o FormSubmit confirma, e não deixam o visitante
// esperando para sempre quando ele não responde.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail } from '../src/lib/sendEmail.ts';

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
  await comFetch(mudo, () => assert.rejects(sendEmail(pedido, 40), { name: 'AbortError' }));
  assert.ok(Date.now() - inicio < 2000);
});
