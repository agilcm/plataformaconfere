import test from 'node:test';
import assert from 'node:assert/strict';
import { mensagemDosAlertas } from '../scripts/alertas-telegram.mjs';

test('avisos no Telegram: empenho primeiro, texto escapado e prazo em Brasília', () => {
  const t = mensagemDosAlertas([
    { tipo: 'orgao', orgao: 'Prefeitura de X', assunto: 'Recesso <fim de ano>' },
    { tipo: 'empenho', orgao: 'Câmara de Y', resumo: 'Entregar', prazo: '2027-01-05T17:00:00Z', link: 'https://mail.google.com/mail/#a"b' },
  ]);
  assert.ok(t.indexOf('Câmara de Y') < t.indexOf('Prefeitura de X'));
  assert.match(t, /2 avisos novos/);
  assert.match(t, /Recesso &lt;fim de ano&gt;/);
  assert.match(t, /05\/01\/2027,? 14:00/);
  assert.match(t, /#a&quot;b"/);
  assert.equal(mensagemDosAlertas([]), '');
});
