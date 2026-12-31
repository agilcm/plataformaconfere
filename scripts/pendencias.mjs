// Pendências anotadas: o que está esperando alguém da equipe e não sai dos pedidos nem das notas (guia da contabilidade, plano do
// portal, resposta para um órgão, documento a mandar). Aparecem no Painel e na Agenda da central, com o que a central já conta
// (src/lib/privado/pendencias.js), e no Telegram. São seladas para a equipe (dados/privado/pendencias--<data>.equipe) e a
// publicação junta os lotes em prospeccao/pendencias.bin (scripts/equipe.mjs).
//
//   node scripts/pendencias.mjs selar <pendencias.json> [equipe.json|URL]
//       [{ "chave": "guia-de-teste", "titulo": "Pagar a guia do imposto", "ate": "2027-03-15", "hora": "", "orgao": "...",
//          "detalhe": "uma ou duas frases", "valor": 0, "link": "https://mail.google.com/...", "pedidos": ["<id do pedido>"],
//          "mensagem": "<id do e-mail>" }]
//       chave: um apelido que não muda (o mesmo num lote novo troca o texto); sem "ate", fica como "sem data"; com "pedidos", sai
//       sozinha quando todos eles saírem da lista de entregas; "sobre": pedidos em que o órgão escreveu e esta pendência já trata;
//       "mensagem" (um id ou uma lista): anota o e-mail em dados/privado/pendencias-lidas.json, para ele não virar pendência de novo
//   node scripts/pendencias.mjs visto <id-do-email> [...]
//       lista os e-mails que ainda não viraram pendência, um por linha
//   node scripts/pendencias.mjs feita <chave> [...]
//       sela um lote que dá essas pendências por feitas (no site, qualquer um da equipe faz isso no botão "Feito")
//
// Nada do conteúdo vai para o repositório aberto: o arquivo é selado, os e-mails ficam só pelo SHA-256 do id e o log mostra só a
// quantidade.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { curto } from './alertas.mjs';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';

export const LIDAS = `${PASTA_SELOS}/pendencias-lidas.json`;
export const marcaDoEmail = (id) => createHash('sha256').update(`agilcm-pendencia-email:${id}`).digest('hex').slice(0, 20);
const emailsDe = (p) => [p?.mensagem || []].flat().map(String).filter(Boolean);
function lidas() {
  try {
    return JSON.parse(readFileSync(LIDAS, 'utf8'));
  } catch {
    return { versao: 1, sobre: 'E-mails que já viraram pendência (SHA-256 do id; nada do conteúdo).', lidasAte: '', emails: [] };
  }
}

export const idDaPendencia = (chave) => createHash('sha256').update(`agilcm-pendencia:${chave}`).digest('hex').slice(0, 16);

/** Só o que a central usa; sem título, ou com uma data que não existe, é erro de quem escreveu */
export function limparPendencias(entrada) {
  return (Array.isArray(entrada) ? entrada : entrada?.pendencias || []).map((p, i) => {
    const titulo = curto(p?.titulo, 120);
    if (!titulo) throw new Error(`a pendência ${i + 1} está sem título`);
    const ate = String(p.ate || '');
    if (ate && (!/^\d{4}-\d{2}-\d{2}$/.test(ate) || new Date(`${ate}T12:00:00Z`).toISOString().slice(0, 10) !== ate))
      throw new Error(`data que não existe: ${ate}`);
    const ids = (l) => (l || []).filter((id) => /^[0-9a-f]{16}$/.test(id));
    const [pedidos, sobre] = [ids(p.pedidos), ids(p.sobre)];
    return {
      id: idDaPendencia(p.chave || titulo),
      titulo,
      ...(ate ? { ate } : {}),
      ...(/^\d{2}:\d{2}$/.test(p.hora || '') ? { hora: p.hora } : {}),
      ...(p.orgao ? { orgao: curto(p.orgao, 90) } : {}),
      ...(p.detalhe ? { detalhe: curto(p.detalhe, 400) } : {}),
      ...(Number(p.valor) > 0 ? { valor: Number(p.valor) } : {}),
      ...(/^https:\/\//.test(String(p.link || '')) ? { link: String(p.link).slice(0, 300) } : {}),
      ...(pedidos.length ? { pedidos } : {}),
      ...(sobre.length ? { sobre } : {}),
    };
  });
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const hoje = new Date().toISOString().slice(0, 10);
  const l = lidas();
  const ja = new Set(l.emails);
  if (cmd === 'visto') {
    for (const id of args) if (!ja.has(marcaDoEmail(id))) console.log(id);
    return;
  }
  let pendencias;
  let origem;
  let emails = [];
  if (cmd === 'selar' && args[0]) {
    const entrada = JSON.parse(readFileSync(args[0], 'utf8'));
    // o e-mail que já virou pendência não vira outra
    const novas = (Array.isArray(entrada) ? entrada : entrada.pendencias || []).filter((p) => !emailsDe(p).some((id) => ja.has(marcaDoEmail(id))));
    pendencias = limparPendencias(novas);
    emails = novas.flatMap(emailsDe).map(marcaDoEmail);
    origem = args[1];
  } else if (cmd === 'feita' && args.length) pendencias = args.map((chave) => ({ id: idDaPendencia(chave), feita: hoje }));
  else throw new Error('use "visto <id> [...]", "selar <pendencias.json> [equipe.json|URL]" ou "feita <chave> [...]"');
  if (!pendencias.length) return console.log('Nenhuma pendência: nada selado.');
  mkdirSync(PASTA_SELOS, { recursive: true });
  let nome = `pendencias--${hoje}`;
  for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `pendencias--${hoje}-${k}`;
  const dados = { versao: 1, atualizadoEm: new Date().toISOString(), pendencias };
  const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), await chavePublicaDe(origem));
  writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
  console.log(`${PASTA_SELOS}/${nome}.equipe: ${pendencias.length} pendências, ${selo.length} bytes.`);
  if (!emails.length) return;
  l.emails = [...new Set([...l.emails, ...emails])].sort();
  l.lidasAte = hoje;
  writeFileSync(LIDAS, `${JSON.stringify(l, null, 1)}\n`);
  console.log(`${LIDAS}: ${l.emails.length} e-mails.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Pendências: ${e.message}`);
    process.exitCode = 1;
  });
