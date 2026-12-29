// Notas emitidas pelo e-mail: lê o XML das NF-e da AGIL (o arquivo que o Conta Azul manda com a DANFE quando a nota é
// enviada por e-mail, ou um e-mail encaminhado com esse XML) e grava um lote selado para a equipe
// (dados/privado/notas--<data>.equipe). A publicação do site junta os lotes com dados/privado/notas.equipe (as notas do
// relatório de NF-e) em public/prospeccao/notas.bin, cifrado com a senha do Privado (scripts/equipe.mjs publicar): a
// mesma chave de acesso vale a do lote mais novo, e o cancelamento marca a nota como cancelada.
//
//   node scripts/notas.mjs ler <pasta> <manifesto.json> [lote.json]
//       manifesto: [{ "arquivo": "NFe3126....xml", "mensagem": "<id do e-mail>" }]; sem o XML, serve a DANFE em PDF (o do Conta
//       Azul, com uma ou várias notas), e "mensagem" só quando veio por e-mail
//       grava o lote (JSON, fica só na máquina de quem roda) e mostra só contagens e números de nota
//   node scripts/notas.mjs selar <lote.json> [equipe.json|URL]
//       sela o lote com a chave pública da equipe (a do site, se não disser outra) e anota os e-mails em
//       dados/privado/notas-lidas.json. "correcoes" no lote ([{ numero, itens, ref, obs }]) acerta, pelo número, uma nota do
//       relatório que a primeira leitura pegou pela metade (a de duas páginas, por exemplo). A DANFE que estiver na mesma pasta,
//       com a chave de acesso no nome (NFe<chave>.pdf), vai junto: no site, o clique no número da nota baixa o PDF
//   node scripts/notas.mjs arquivos <pasta> [equipe.json|URL]
//       sela só as DANFEs da pasta, uma por nota, com o número no nome ("325.pdf")
//   node scripts/notas.mjs lida <id-do-email>
//       diz se o e-mail já foi lido ("sim" ou "não")
//   node scripts/notas.mjs marcar <id-do-email> [...]
//       anota como lidos e-mails que não têm nota da AGIL
//
// Os e-mails lidos ficam anotados só pelo SHA-256 do id. Dados de pagamento das informações complementares não entram.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { lerDanfe, lerNfeXml } from '../src/lib/privado/notas.js';
import { danfesDaPasta, dividirPacote, empacotar } from './arquivos-pedidos.mjs';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';

export const LIDAS = `${PASTA_SELOS}/notas-lidas.json`;
export const marcaDoEmail = (id) => createHash('sha256').update(`agilcm-nota:${id}`).digest('hex').slice(0, 20);

export function lidas() {
  try {
    return JSON.parse(readFileSync(LIDAS, 'utf8'));
  } catch {
    return { versao: 1, sobre: 'E-mails de NF-e já lidos (SHA-256 do id; nada do conteúdo).', lidosAte: '', emails: [] };
  }
}

/** As notas de um PDF: as folhas com a mesma chave são da mesma nota. A que não fecha a conta fica de fora, para ninguém confiar nela */
function lerPdf(caminho) {
  let texto = '';
  try {
    texto = execFileSync('pdftotext', ['-layout', caminho, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return [{ fora: 'PDF ilegível' }];
  }
  const notas = new Map();
  const fora = [];
  for (const folha of texto.split('\f').filter((x) => x.trim())) {
    const r = lerDanfe(folha);
    const antes = notas.get(r.chave);
    if (r.fora) fora.push(r);
    else if (antes) {
      antes.itens.push(...r.itens);
      antes.total ??= r.total;
      if (r.obs) Object.assign(antes, { obs: r.obs, ref: r.ref });
    } else notas.set(r.chave, r);
  }
  const fecha = (n) => n.itens.length && n.emissao && n.orgao && Math.abs(n.itens.reduce((s, i) => s + i.total, 0) - n.total) < 0.01;
  return [...fora, ...[...notas.values()].map((n) => (fecha(n) ? n : { fora: `nota ${n.numero}: a soma dos itens não bateu com o total` }))];
}

/**
 * Lê os XML do manifesto e devolve o lote: as notas da AGIL (uma por chave de acesso), os cancelamentos (chaves) e o
 * que ficou de fora (nota de outro emitente, de entrada, XML ilegível).
 * @param {string} pasta
 * @param {{ arquivo: string, mensagem?: string }[]} manifesto
 */
export function lerLote(pasta, manifesto) {
  const porChave = new Map();
  const cancelados = new Set();
  const fora = [];
  for (const m of manifesto) {
    if (/\.pdf$/i.test(m.arquivo)) {
      for (const r of lerPdf(join(pasta, m.arquivo))) {
        if (r.fora) fora.push({ arquivo: basename(m.arquivo), motivo: r.fora });
        // o XML da mesma nota vale mais que o PDF
        else if (!porChave.has(r.chave)) porChave.set(r.chave, r);
      }
      continue;
    }
    let xml = '';
    try {
      xml = readFileSync(join(pasta, m.arquivo), 'utf8');
    } catch {
      fora.push({ arquivo: basename(m.arquivo), motivo: 'arquivo ilegível' });
      continue;
    }
    const r = lerNfeXml(xml);
    if (r.fora) fora.push({ arquivo: basename(m.arquivo), motivo: r.fora });
    else if (r.cancelamento) cancelados.add(r.cancelamento);
    else porChave.set(r.chave, r);
  }
  return {
    versao: 1,
    atualizadoEm: new Date().toISOString(),
    notas: [...porChave.values()].sort((a, b) => a.numero - b.numero),
    cancelados: [...cancelados],
    emails: [...new Set(manifesto.filter((m) => m.mensagem).map((m) => marcaDoEmail(m.mensagem)))],
    fora,
  };
}

/** Grava o próximo lote de notas do dia: notas--2026-12-29, notas--2026-12-29-2... */
function gravarLote(dados, publica) {
  mkdirSync(PASTA_SELOS, { recursive: true });
  const hoje = new Date().toISOString().slice(0, 10);
  let nome = `notas--${hoje}`;
  for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `notas--${hoje}-${k}`;
  const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), publica);
  writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
  return { arquivo: `${PASTA_SELOS}/${nome}.equipe`, bytes: selo.length };
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'ler') {
    const [pasta, manifestoArq, saida = 'notas-lote.json'] = args;
    if (!pasta || !manifestoArq) throw new Error('uso: node scripts/notas.mjs ler <pasta> <manifesto.json> [lote.json]');
    const lote = { ...lerLote(pasta, JSON.parse(readFileSync(manifestoArq, 'utf8'))), pasta: resolve(pasta) };
    writeFileSync(saida, JSON.stringify(lote, null, 1));
    for (const n of lote.notas) console.log(`NF ${n.numero} · ${n.emissao} · ${n.itens.length} itens · empenho ${n.ref.empenho.join(', ') || '—'}`);
    for (const c of lote.cancelados) console.log(`cancelamento da nota de chave terminada em ${c.slice(-6)}`);
    for (const f of lote.fora) console.log(`(fora) ${f.arquivo}: ${f.motivo}`);
    console.log(`${lote.notas.length} notas e ${lote.cancelados.length} cancelamentos em ${saida}`);
  } else if (cmd === 'selar') {
    const [arquivo, origem] = args;
    if (!arquivo) throw new Error('uso: node scripts/notas.mjs selar <lote.json> [equipe.json|URL]');
    const { fora: _fora, emails, pasta, ...dados } = JSON.parse(readFileSync(arquivo, 'utf8'));
    mkdirSync(PASTA_SELOS, { recursive: true });
    const hoje = new Date().toISOString().slice(0, 10);
    if (dados.notas?.length || dados.cancelados?.length || dados.correcoes?.length) {
      const { lista, fora } = danfesDaPasta(pasta || dirname(arquivo), dados.notas || []);
      const g = gravarLote({ ...dados, ...(lista.length ? empacotar(lista) : {}) }, await chavePublicaDe(origem));
      console.log(
        `${g.arquivo}: ${dados.notas?.length || 0} notas e ${dados.cancelados?.length || 0} cancelamentos${dados.correcoes?.length ? `, ${dados.correcoes.length} correções` : ''}, ${lista.length} PDFs, ${g.bytes} bytes.`,
      );
      if (fora.length) console.log(`Sem o PDF na pasta: ${fora.join(', ')}.`);
    } else console.log('Nenhuma nota nova: nada selado.');
    const l = lidas();
    l.emails = [...new Set([...l.emails, ...(emails || [])])].sort();
    l.lidosAte = hoje;
    writeFileSync(LIDAS, `${JSON.stringify(l, null, 1)}\n`);
    console.log(`${LIDAS}: ${l.emails.length} e-mails lidos.`);
  } else if (cmd === 'arquivos') {
    const [pasta, origem] = args;
    if (!pasta) throw new Error('uso: node scripts/notas.mjs arquivos <pasta> [equipe.json|URL]');
    const { lista, fora } = danfesDaPasta(pasta, null, Infinity);
    const publica = await chavePublicaDe(origem);
    for (const lote of dividirPacote(empacotar(lista))) {
      const g = gravarLote(lote, publica);
      console.log(`${g.arquivo}: ${lote.arquivos.length} PDFs, ${g.bytes} bytes.`);
    }
    console.log(`${lista.length} PDFs de notas selados${fora.length ? `; de fora: ${fora.join(', ')}` : ''}.`);
  } else if (cmd === 'lida') {
    if (!args[0]) throw new Error('uso: node scripts/notas.mjs lida <id-do-email>');
    console.log(lidas().emails.includes(marcaDoEmail(args[0])) ? 'sim' : 'não');
  } else if (cmd === 'marcar') {
    if (!args.length) throw new Error('uso: node scripts/notas.mjs marcar <id-do-email> [...]');
    const l = lidas();
    const antes = l.emails.length;
    l.emails = [...new Set([...l.emails, ...args.map(marcaDoEmail)])].sort();
    mkdirSync(PASTA_SELOS, { recursive: true });
    writeFileSync(LIDAS, `${JSON.stringify(l, null, 1)}\n`);
    console.log(`${LIDAS}: ${l.emails.length - antes} marcados, ${l.emails.length} e-mails lidos.`);
  } else throw new Error('use "ler", "selar", "arquivos", "lida" ou "marcar"');
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Notas: ${e.message}`);
    process.exitCode = 1;
  });
