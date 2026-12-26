// Prospecto em PDF: o link do site abre um arquivo que existe, e os QR codes impressos levam ao telefone e ao site atuais.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { COMPANY_PROFILE } from '../src/data/servicesData.ts';

const raiz = new URL('../', import.meta.url);
const ler = (caminho) => fs.readFileSync(new URL(caminho, raiz));

test('o link do prospecto aponta para um PDF que existe em public/ e cabe no WhatsApp', () => {
  const nome = ler('src/lib/routes.ts')
    .toString()
    .match(/PROSPECTO_PDF = `\$\{import\.meta\.env\.BASE_URL\}([^`]+)`/)?.[1];
  assert.equal(nome, 'prospecto-agil-cm.pdf');
  const pdf = ler(`public/${nome}`);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length < 2_000_000, `prospecto com ${pdf.length} bytes`);
});

test('QR codes do prospecto usam o telefone e o endereço do site do cadastro da empresa', () => {
  const qr = JSON.parse(ler('scripts/prospecto/qr.json'));
  assert.ok(qr.whatsapp.url.startsWith(`https://wa.me/${COMPANY_PROFILE.phoneRaw}?text=`), qr.whatsapp.url);
  for (const nome of ['site', 'licitacoes']) {
    assert.ok(qr[nome].url.startsWith(`${COMPANY_PROFILE.siteUrl}/`), qr[nome].url);
    assert.match(qr[nome].url, /utm_source=prospecto/);
  }
});
