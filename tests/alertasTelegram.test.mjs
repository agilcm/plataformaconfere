import test from 'node:test';
import assert from 'node:assert/strict';
import { mensagemDosAlertas, valeAvisar } from '../scripts/alertas-telegram.mjs';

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

test('avisos no Telegram: o e-mail velho, achado numa varredura, só vai se a data dele ainda for chegar', () => {
  const agora = new Date('2027-01-05T12:00:00Z');
  const velho = '2026-12-20T12:00:00Z';
  assert.equal(valeAvisar({ data: '2027-01-04T12:00:00Z' }, agora), true);
  assert.equal(valeAvisar({ data: velho }, agora), false);
  assert.equal(valeAvisar({ data: velho, prazo: '2026-12-21T12:00:00Z' }, agora), false);
  assert.equal(valeAvisar({ data: velho, sessao: '2027-01-08T09:30:00-03:00' }, agora), true);
  assert.equal(valeAvisar({ data: '' }, agora), true, 'sem a data, melhor avisar');
});
