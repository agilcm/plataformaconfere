// Prospecto da Ágil CM em PDF (A4, 4 páginas: cabe numa folha A3 dobrada ou em duas folhas A4 frente e verso).
// Uso: node scripts/prospecto/gerar.mjs [arquivo de saída]   (padrão: public/prospecto-agil-cm.pdf)
// Os números de "onde já vencemos" vêm de src/data/ondeAtuamos.json (rode antes scripts/onde-atuamos.mjs para atualizar).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY_PROFILE as EMPRESA } from '../../src/data/servicesData.ts';
import { paginas } from './paginas.mjs';

// O Playwright não é dependência do site. Se faltar na máquina: npm install --no-save playwright
const { chromium } = createRequire(import.meta.url)('playwright');

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const saida = path.resolve(process.argv[2] || path.join(RAIZ, 'public/prospecto-agil-cm.pdf'));
const onde = JSON.parse(fs.readFileSync(path.join(RAIZ, 'src/data/ondeAtuamos.json'), 'utf8'));
const qr = JSON.parse(fs.readFileSync(path.join(RAIZ, 'scripts/prospecto/qr.json'), 'utf8'));
const estilo = fs.readFileSync(path.join(RAIZ, 'scripts/prospecto/prospecto.css'), 'utf8');

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Ágil CM: serviços para prefeituras e empresas</title>
<meta name="author" content="Ágil CM Soluções Integradas">
<meta name="description" content="Prospecto de serviços da Ágil CM: terceirização, suprimentos, folha de pagamento, consultoria para prefeituras e assessoria em licitações.">
<style>${estilo.replaceAll('{{RAIZ}}', `file://${RAIZ}`)}</style></head><body>${await paginas({ EMPRESA, onde, qr, RAIZ })}</body></html>`;

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'prospecto-'));
fs.writeFileSync(path.join(pasta, 'prospecto.html'), html);
const navegador = await chromium.launch();
try {
  const pg = await navegador.newPage();
  await pg.goto(`file://${pasta}/prospecto.html`);
  await pg.emulateMedia({ media: 'print' });
  await pg.evaluate(() => document.fonts.ready);
  // Nada pode vazar da folha nem ser cortado
  const sobras = await pg.evaluate(() =>
    [...document.querySelectorAll('.pagina')].map((p, i) => {
      const r = p.getBoundingClientRect();
      const fundo = Math.max(...[...p.querySelectorAll('.miolo > *')].map((e) => e.getBoundingClientRect().bottom), r.top);
      const pe = p.querySelector('.pe, .fale')?.getBoundingClientRect().top ?? r.bottom;
      return { pagina: i + 1, folga_mm: Math.round(((pe - fundo) / 96) * 25.4), largura_ok: p.scrollWidth <= Math.ceil(r.width) };
    }),
  );
  console.log(JSON.stringify(sobras));
  await pg.pdf({ path: saida, preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
} finally {
  await navegador.close();
  fs.rmSync(pasta, { recursive: true, force: true });
}
console.log(`${saida}: ${(fs.statSync(saida).size / 1024).toFixed(0)} KB`);
