// Caixa de pedidos: lê os PDFs de pedido baixados do e-mail (AF, OF, OC, solicitação de empenho...) e grava um lote
// selado para a equipe (dados/privado/pedidos--<data>.equipe). O GitHub Actions junta os lotes em
// public/prospeccao/pedidos.bin, cifrado com a senha do Privado (scripts/equipe.mjs publicar).
//
//   node scripts/pedidos.mjs ler <pasta> <manifesto.json> [lote.json]
//       manifesto: [{ "arquivo": "x.pdf", "mensagem": "<id do e-mail>", "conversa": "<id da conversa>",
//                     "data": "2026-12-21T17:36:28Z", "assunto": "...", "corpo": "texto do e-mail", "cancelado": false }]
//       quando o PDF não diz o órgão (o cabeçalho é uma imagem), o manifesto pode levar "orgao", "cnpj" e "cidade"
//       grava o lote (JSON, fica só na máquina de quem roda) e mostra o que leu
//   node scripts/pedidos.mjs selar <lote.json> [equipe.json|URL]
//       sela o lote com a chave pública da equipe (a do site, se não disser outra) e anota os e-mails lidos em dados/privado/pedidos-lidos.json.
//       Os PDFs que o "ler" leu vão junto (scripts/arquivos-pedidos.mjs): no site, o clique no número do empenho baixa o arquivo
//   node scripts/pedidos.mjs arquivos <pasta> <lote.json> [equipe.json|URL]
//       sela só os PDFs dos pedidos do lote (os que já foram publicados sem o arquivo)
//   node scripts/pedidos.mjs lido <id-do-email>
//       diz se o e-mail já foi lido (para a leitura diária pular)
//   node scripts/pedidos.mjs marcar <id-do-email> [...]
//       anota como lidos e-mails que não são pedido (lembrete, reenvio, notificação, comprovante)
//   node scripts/pedidos.mjs cancelar <lote.json> <cnpj-do-órgão> <tipo> <número>
//       põe no lote o cancelamento de um pedido já publicado (ex.: OC 2894/2026 com o empenho cancelado); depois, "selar"
//
// Os e-mails lidos ficam anotados só pelo SHA-256 do id (nada do conteúdo vai para o repositório aberto).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { cancelamentoEm, lerPedido } from '../src/lib/privado/pedidos.js';
import { arquivosDaPasta, dividirPacote, empacotar } from './arquivos-pedidos.mjs';
import { chavePublicaDe, juntarPedido, PASTA_SELOS, selar } from './equipe.mjs';

export const LIDOS = `${PASTA_SELOS}/pedidos-lidos.json`;
export const marcaDoEmail = (id) => createHash('sha256').update(`agilcm-pedido:${id}`).digest('hex').slice(0, 20);
/**
 * O id do pedido sai do órgão, do tipo e do número do documento: o mesmo pedido mandado de novo (lembrete, "Fwd") tem
 * o mesmo id e, nos lotes, o mais novo vale. Sem número, vale o e-mail e o arquivo.
 */
export function idDoPedido(p, mensagem, arquivo, k) {
  const parte = p.documento?.parte > 1 ? `|${p.documento.parte}` : '';
  const chave = p.documento?.numero ? `${String(p.cnpj).replace(/\D/g, '')}|${p.documento.tipo}|${p.documento.numero}${parte}` : `${mensagem}#${arquivo}#${k}`;
  return createHash('sha256').update(chave).digest('hex').slice(0, 16);
}

export function lidos() {
  try {
    return JSON.parse(readFileSync(LIDOS, 'utf8'));
  } catch {
    return { versao: 1, sobre: 'E-mails de pedido já lidos (SHA-256 do id; nada do conteúdo).', lidosAte: '', emails: [] };
  }
}

const TITULO_DE_PEDIDO =
  /(Solicita[çc][ãa]o\s+de\s+(?:Empenho|Fornecimento)|Autoriza[çc][ãa]o\s+de\s+(?:Fornecimento|Empenho)|ORDEM\s+DE\s+(?:COMPRA|FORNECIMENTO|SERVI[ÇC]O)|REQUISI[ÇC][ÃA]O|Nota\s+(?:de\s+)?Empenho)/i;
/**
 * Os documentos de um PDF: um arquivo pode juntar vários pedidos (Rodeiro manda várias OFs num só), um pedido pode ter
 * várias páginas (com o cabeçalho repetido) e a mesma folha pode vir duas vezes (as vias). As páginas de um pedido
 * saem juntas, separadas por \f.
 */
export function documentosDoPdf(texto, corpo = '') {
  const docs = [];
  const folha = (p) => p.replace(/\d{2}:\d{2}(?::\d{2})?|\s+/g, '');
  for (const p of texto.split('\f').filter((x) => x.trim())) {
    const lido = lerPedido(p, { extra: corpo || '' });
    const id = lido?.documento.numero ? idDoPedido(lido) : '';
    const antes = docs.at(-1);
    const doMesmo = antes && (!TITULO_DE_PEDIDO.test(p.slice(0, 1500)) || !lido?.itens.length || (id && id === antes.id));
    if (!doMesmo) docs.push({ id, texto: p, folhas: new Set([folha(p)]) });
    else if (!antes.folhas.has(folha(p))) {
      antes.texto += `\f${p}`;
      antes.folhas.add(folha(p));
      antes.id ||= id;
    }
  }
  return docs.map((d) => d.texto);
}

/** Lê os PDFs do manifesto e devolve o lote */
export function lerLote(pasta, manifesto) {
  const pedidos = [];
  const naoPedidos = [];
  for (const m of manifesto) {
    const caminho = join(pasta, m.arquivo);
    let texto = '';
    try {
      texto = execFileSync('pdftotext', ['-layout', caminho, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    } catch {
      naoPedidos.push({ arquivo: m.arquivo, motivo: 'PDF ilegível' });
      continue;
    }
    const docs = documentosDoPdf(texto, m.corpo);
    let achou = 0;
    docs.forEach((g, k) => {
      const p = lerPedido(g, { extra: m.corpo || '' });
      if (!p) return;
      achou++;
      // o cabeçalho com o nome do órgão é uma imagem: vale o que o manifesto disser
      if (!p.cnpj && m.cnpj) Object.assign(p, { cnpj: m.cnpj, orgao: m.orgao || p.orgao, cidade: m.cidade || p.cidade });
      const id = idDoPedido(p, m.mensagem, m.arquivo, k);
      const novo = {
        id,
        ...p,
        email: { conversa: m.conversa || m.mensagem, data: m.data || '', assunto: String(m.assunto || '').slice(0, 140), arquivo: basename(m.arquivo) },
        ...(m.cancelado || cancelamentoEm(m.corpo) ? { cancelado: true } : {}),
      };
      // o mesmo documento em outro e-mail do lote (lembrete, reenvio): um pedido só, com a primeira chegada
      const i = pedidos.findIndex((x) => x.id === id);
      if (i >= 0) pedidos[i] = juntarPedido(pedidos[i], novo);
      else pedidos.push(novo);
    });
    if (!achou) naoPedidos.push({ arquivo: m.arquivo, motivo: 'não é um pedido para a AGIL' });
  }
  return { versao: 1, atualizadoEm: new Date().toISOString(), pedidos, emails: [...new Set(manifesto.map((m) => marcaDoEmail(m.mensagem)))], naoPedidos };
}

/** Grava o próximo lote de pedidos do dia: pedidos--2026-12-29, pedidos--2026-12-29-2... */
async function gravarLote(dados, publica) {
  mkdirSync(PASTA_SELOS, { recursive: true });
  const hoje = new Date().toISOString().slice(0, 10);
  let nome = `pedidos--${hoje}`;
  for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `pedidos--${hoje}-${k}`;
  const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), publica);
  writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
  return { arquivo: `${PASTA_SELOS}/${nome}.equipe`, bytes: selo.length };
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'ler') {
    const [pasta, manifestoArq, saida = 'pedidos-lote.json'] = args;
    const lote = { ...lerLote(pasta, JSON.parse(readFileSync(manifestoArq, 'utf8'))), pasta: resolve(pasta) };
    writeFileSync(saida, JSON.stringify(lote, null, 1));
    for (const p of lote.pedidos)
      console.log(
        `${p.data} ${p.orgao} · ${p.documento.tipo} ${p.documento.numero} · proc ${p.processo || '—'} · emp ${p.empenho.join(', ') || '—'} · ${p.itens.length} itens · R$ ${p.total.toFixed(2)}${p.conferir ? ' · CONFERIR' : ''}${p.cancelado ? ' · CANCELADO' : ''}`,
      );
    for (const n of lote.naoPedidos) console.log(`(fora) ${n.arquivo}: ${n.motivo}`);
    console.log(`${lote.pedidos.length} pedidos em ${saida}`);
  } else if (cmd === 'selar') {
    const [arquivo, origem] = args;
    const lote = JSON.parse(readFileSync(arquivo, 'utf8'));
    const { naoPedidos: _fora, emails, pasta, ...dados } = lote;
    mkdirSync(PASTA_SELOS, { recursive: true });
    const hoje = new Date().toISOString().slice(0, 10);
    if (dados.pedidos.length || dados.cancelados?.length) {
      const { lista, fora } = arquivosDaPasta(pasta || dirname(arquivo), dados.pedidos);
      const g = await gravarLote({ ...dados, ...(lista.length ? empacotar(lista) : {}) }, await chavePublicaDe(origem));
      console.log(`${g.arquivo}: ${dados.pedidos.length} pedidos, ${lista.length} PDFs, ${g.bytes} bytes.`);
      if (fora.length) console.log(`${fora.length} pedidos sem o PDF (não está na pasta, ou é grande demais): o arquivo fica só no e-mail.`);
    } else console.log('Nenhum pedido novo: nada selado.');
    const l = lidos();
    l.emails = [...new Set([...l.emails, ...(emails || [])])].sort();
    l.lidosAte = hoje;
    writeFileSync(LIDOS, `${JSON.stringify(l, null, 1)}\n`);
    console.log(`${LIDOS}: ${l.emails.length} e-mails lidos.`);
  } else if (cmd === 'arquivos') {
    const [pasta, arquivo, origem] = args;
    if (!pasta || !arquivo) throw new Error('uso: node scripts/pedidos.mjs arquivos <pasta> <lote.json>');
    const { lista, fora } = arquivosDaPasta(pasta, JSON.parse(readFileSync(arquivo, 'utf8')).pedidos, Infinity);
    const publica = await chavePublicaDe(origem);
    for (const lote of dividirPacote(empacotar(lista))) {
      const g = await gravarLote(lote, publica);
      console.log(`${g.arquivo}: ${lote.arquivos.length} PDFs, ${g.bytes} bytes.`);
    }
    console.log(`${lista.length} PDFs selados; ${fora.length} pedidos sem o PDF.`);
  } else if (cmd === 'lido') {
    console.log(lidos().emails.includes(marcaDoEmail(args[0])) ? 'sim' : 'não');
  } else if (cmd === 'marcar') {
    if (!args.length) throw new Error('uso: node scripts/pedidos.mjs marcar <id-do-email> [...]');
    const l = lidos();
    const antes = l.emails.length;
    l.emails = [...new Set([...l.emails, ...args.map(marcaDoEmail)])].sort();
    writeFileSync(LIDOS, `${JSON.stringify(l, null, 1)}\n`);
    console.log(`${LIDOS}: ${l.emails.length - antes} marcados, ${l.emails.length} e-mails lidos.`);
  } else if (cmd === 'cancelar') {
    const [arquivo, cnpj, tipo, numeroDoc] = args;
    if (!arquivo || !cnpj || !tipo || !numeroDoc) throw new Error('uso: node scripts/pedidos.mjs cancelar <lote.json> <cnpj> <tipo> <número>');
    const lote = existsSync(arquivo)
      ? JSON.parse(readFileSync(arquivo, 'utf8'))
      : { versao: 1, atualizadoEm: new Date().toISOString(), pedidos: [], emails: [], naoPedidos: [] };
    const id = idDoPedido({ cnpj, documento: { tipo: tipo.toUpperCase(), numero: numeroDoc } });
    lote.cancelados = [...new Set([...(lote.cancelados || []), id])];
    writeFileSync(arquivo, `${JSON.stringify(lote, null, 1)}\n`);
    console.log(`${arquivo}: ${tipo.toUpperCase()} ${numeroDoc} cancelado (id ${id}).`);
  } else throw new Error('use "ler", "selar", "arquivos", "lido", "marcar" ou "cancelar"');
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Pedidos: ${e.message}`);
    process.exitCode = 1;
  });
