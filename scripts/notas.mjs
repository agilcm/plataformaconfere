// Notas emitidas pelo e-mail: lê o XML das NF-e da AGIL (o arquivo que o Conta Azul manda com a DANFE quando a nota é
// enviada por e-mail, ou um e-mail encaminhado com esse XML) e grava um lote selado para a equipe
// (dados/privado/notas--<data>.equipe). A publicação do site junta os lotes com dados/privado/notas.equipe (as notas do
// relatório de NF-e) em public/prospeccao/notas.bin, cifrado com a senha do Privado (scripts/equipe.mjs publicar): a
// mesma chave de acesso vale a do lote mais novo, e o cancelamento marca a nota como cancelada.
//
//   node scripts/notas.mjs ler <pasta> <manifesto.json> [lote.json]
//       manifesto: [{ "arquivo": "NFe3126....xml", "mensagem": "<id do e-mail>" }]
//       grava o lote (JSON, fica só na máquina de quem roda) e mostra só contagens e números de nota
//   node scripts/notas.mjs selar <lote.json> [equipe.json|URL]
//       sela o lote com a chave pública da equipe (a do site, se não disser outra) e anota os e-mails em
//       dados/privado/notas-lidas.json. "correcoes" no lote ([{ numero, itens, ref, obs }]) acerta, pelo número, uma nota do
//       relatório que a primeira leitura pegou pela metade (a de duas páginas, por exemplo)
//   node scripts/notas.mjs lida <id-do-email>
//       diz se o e-mail já foi lido ("sim" ou "não")
//   node scripts/notas.mjs marcar <id-do-email> [...]
//       anota como lidos e-mails que não têm nota da AGIL
//
// Os e-mails lidos ficam anotados só pelo SHA-256 do id. Dados de pagamento das informações complementares não entram.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { lerNfeXml } from '../src/lib/privado/notas.js';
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

/**
 * Lê os XML do manifesto e devolve o lote: as notas da AGIL (uma por chave de acesso), os cancelamentos (chaves) e o
 * que ficou de fora (nota de outro emitente, de entrada, XML ilegível).
 * @param {string} pasta
 * @param {{ arquivo: string, mensagem: string }[]} manifesto
 */
export function lerLote(pasta, manifesto) {
  const porChave = new Map();
  const cancelados = new Set();
  const fora = [];
  for (const m of manifesto) {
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
    emails: [...new Set(manifesto.map((m) => marcaDoEmail(m.mensagem)))],
    fora,
  };
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'ler') {
    const [pasta, manifestoArq, saida = 'notas-lote.json'] = args;
    if (!pasta || !manifestoArq) throw new Error('uso: node scripts/notas.mjs ler <pasta> <manifesto.json> [lote.json]');
    const lote = lerLote(pasta, JSON.parse(readFileSync(manifestoArq, 'utf8')));
    writeFileSync(saida, JSON.stringify(lote, null, 1));
    for (const n of lote.notas) console.log(`NF ${n.numero} · ${n.emissao} · ${n.itens.length} itens · empenho ${n.ref.empenho.join(', ') || '—'}`);
    for (const c of lote.cancelados) console.log(`cancelamento da nota de chave terminada em ${c.slice(-6)}`);
    for (const f of lote.fora) console.log(`(fora) ${f.arquivo}: ${f.motivo}`);
    console.log(`${lote.notas.length} notas e ${lote.cancelados.length} cancelamentos em ${saida}`);
  } else if (cmd === 'selar') {
    const [arquivo, origem] = args;
    if (!arquivo) throw new Error('uso: node scripts/notas.mjs selar <lote.json> [equipe.json|URL]');
    const { fora: _fora, emails, ...dados } = JSON.parse(readFileSync(arquivo, 'utf8'));
    mkdirSync(PASTA_SELOS, { recursive: true });
    const hoje = new Date().toISOString().slice(0, 10);
    let nome = `notas--${hoje}`;
    for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `notas--${hoje}-${k}`;
    if (dados.notas?.length || dados.cancelados?.length || dados.correcoes?.length) {
      const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), await chavePublicaDe(origem));
      writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
      console.log(
        `${PASTA_SELOS}/${nome}.equipe: ${dados.notas?.length || 0} notas e ${dados.cancelados?.length || 0} cancelamentos${dados.correcoes?.length ? `, ${dados.correcoes.length} correções` : ''}, ${selo.length} bytes.`,
      );
    } else console.log('Nenhuma nota nova: nada selado.');
    const l = lidas();
    l.emails = [...new Set([...l.emails, ...(emails || [])])].sort();
    l.lidosAte = hoje;
    writeFileSync(LIDAS, `${JSON.stringify(l, null, 1)}\n`);
    console.log(`${LIDAS}: ${l.emails.length} e-mails lidos.`);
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
  } else throw new Error('use "ler", "selar", "lida" ou "marcar"');
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Notas: ${e.message}`);
    process.exitCode = 1;
  });
