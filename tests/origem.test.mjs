// De onde veio o visitante: link marcado, Google Ads/Meta, site de origem; e o texto acrescentado ao link do WhatsApp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comOrigem, origemDe } from '../src/lib/origem.ts';

const H = 'www.agilcm.com.br';
test('origem: link marcado tem prioridade sobre o site de onde veio', () => {
  assert.equal(origemDe('https://www.agilcm.com.br/?origem=instagram', 'https://l.instagram.com/', H), 'instagram');
  assert.equal(origemDe('https://www.agilcm.com.br/?utm_source=facebook&utm_medium=pago&utm_campaign=dezembro', '', H), 'facebook (pago / dezembro)');
  assert.equal(origemDe('https://www.agilcm.com.br/?gclid=abc', '', H), 'Google Ads');
  assert.equal(origemDe('https://www.agilcm.com.br/?fbclid=abc', '', H), 'Facebook/Instagram');
  assert.equal(origemDe('https://www.agilcm.com.br/?origem=<script>alert(1)</script>', '', H), 'scriptalert1/script');
});

test('origem: pelo site de onde clicou; o próprio site e a entrada direta não contam', () => {
  assert.equal(origemDe('https://www.agilcm.com.br/', 'https://l.instagram.com/', H), 'Instagram');
  assert.equal(origemDe('https://www.agilcm.com.br/', 'https://www.google.com.br/', H), 'Google');
  assert.equal(origemDe('https://www.agilcm.com.br/', 'https://lm.facebook.com/', H), 'Facebook');
  assert.equal(origemDe('https://www.agilcm.com.br/', 'https://www.agilcm.com.br/licitacoes/', H), '');
  assert.equal(origemDe('https://www.agilcm.com.br/', '', H), '');
  assert.equal(origemDe('https://www.agilcm.com.br/', 'https://portal.exemplo.gov.br/x', H), 'portal.exemplo.gov.br');
});

test('origem: acrescentada uma vez só ao texto do WhatsApp', () => {
  const href = 'https://wa.me/5532999217912?text=Ol%C3%A1!%20Quero%20um%20or%C3%A7amento.';
  const novo = comOrigem(href, 'Instagram');
  assert.equal(decodeURIComponent(novo.split('text=')[1]), 'Olá! Quero um orçamento.\n\n(Origem: Instagram)');
  assert.equal(comOrigem(novo, 'Instagram'), novo);
  assert.equal(comOrigem(href, ''), href);
  assert.equal(decodeURIComponent(comOrigem('https://wa.me/5532999217912', 'Google').split('text=')[1]), '(Origem: Google)');
});
