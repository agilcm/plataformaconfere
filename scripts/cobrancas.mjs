// Cobranças feitas por e-mail: os e-mails em que a Ágil perguntou pelo pagamento de uma nota. A central mostra a data embaixo do
// "Pago?" (src/lib/privado/cobrancas.js). Quem lê o Gmail prepara a lista; aqui ela é selada para a equipe
// (dados/privado/cobrancas--<data>.equipe) e a publicação junta os lotes em prospeccao/cobrancas.bin (scripts/equipe.mjs).
//
//   node scripts/cobrancas.mjs visto <id-do-email> [...]
//       lista os e-mails que ainda não foram anotados, um por linha
//   node scripts/cobrancas.mjs selar <lista.json> [equipe.json|URL]
//       lista.json: [{ "mensagem": "<id do e-mail>", "conversa": "<id da conversa>", "em": "2026-11-10T13:00:00Z",
//         "orgao": "Prefeitura Municipal de X", "refs": ["OC 123/2026", "456/2026"], "notas": [40, 51], "todas": false }]
//       ou { "lidoAte": "2026-11-30", "cobrancas": [...] }
//       refs: empenho, AF, OF ou OC citados no e-mail, no assunto ou no nome dos anexos; notas: só as que o e-mail diz pelo
//       número; todas: ele cobra "as notas em aberto", sem dizer quais. Nada disso é obrigatório: pela conversa, o site acha o
//       pedido, e o pedido leva às notas que estavam em aberto no dia (ligarCobrancas).
//       Sela só o que é novo e anota os e-mails em dados/privado/cobrancas-lidas.json. "resposta" (quando o órgão respondeu)
//       refaz uma cobrança já anotada; sem ela, vale o primeiro e-mail do órgão nessa conversa, pelos alertas.
//
// Só estes campos entram no selo: nada do texto, de quem escreveu ou de valores. Os e-mails lidos ficam só pelo SHA-256 do id.
// O que conta: pedir a previsão ou cobrar o pagamento. Mandar a nota pela primeira vez, com os dados do banco, não é cobrança.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { curto, limpo } from './alertas.mjs';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';

export const LIDAS = `${PASTA_SELOS}/cobrancas-lidas.json`;
export const marcaDaCobranca = (id) => createHash('sha256').update(`agilcm-cobranca:${id}`).digest('hex').slice(0, 20);
const data = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s || '')) && !Number.isNaN(Date.parse(s)) ? String(s) : '');
/** "oc  nº 0123/26" → "OC 0123/26"; o que não for um número de documento fica de fora */
const ref = (s) => {
  const m = String(s || '')
    .trim()
    .toUpperCase()
    .match(/^(?:(EMPENHO|AF|NAF|OF|OC|OS|SE|SF|AE)\s*)?(?:N[º°O.]*\s*)?(\d{1,7}(?:\s*\/\s*\d{2,4})?)$/);
  return m ? `${m[1] ? `${m[1]} ` : ''}${m[2].replace(/\s/g, '')}` : '';
};

/** Só o que a central usa de cada cobrança; o que não tem e-mail, data ou por onde achar a nota fica de fora */
export function limparCobrancas(entrada) {
  return (Array.isArray(entrada) ? entrada : entrada?.cobrancas || [])
    .map((c) => {
      const refs = [...new Set((c?.refs || []).map(ref).filter(Boolean))].slice(0, 40);
      const orgao = curto(limpo(c?.orgao), 90);
      return {
        id: String(c?.mensagem || ''),
        em: data(c?.em),
        notas: [...new Set((c?.notas || []).map(Number))].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b),
        conversa: /^[0-9a-f]{10,20}$/i.test(c?.conversa || '') ? c.conversa : '',
        ...(refs.length ? { refs } : {}),
        ...(orgao ? { orgao } : {}),
        ...(c?.todas === true ? { todas: true } : {}),
        ...(data(c?.resposta) ? { resposta: data(c.resposta) } : {}),
      };
    })
    .filter((c) => c.id && c.em && (c.notas.length || c.conversa || c.refs || (c.todas && c.orgao)));
}

function lidas() {
  try {
    return JSON.parse(readFileSync(LIDAS, 'utf8'));
  } catch {
    return { versao: 1, sobre: 'E-mails de cobrança já anotados (SHA-256 do id; nada do conteúdo).', lidasAte: '', emails: [] };
  }
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const l = lidas();
  const ja = new Set(l.emails);
  if (cmd === 'visto') {
    for (const id of args) if (!ja.has(marcaDaCobranca(id))) console.log(id);
    return;
  }
  const [arquivo, origem] = args;
  if (cmd !== 'selar' || !arquivo) throw new Error('use "visto <id> [...]" ou "selar <lista.json> [equipe.json|URL]"');
  const entrada = JSON.parse(readFileSync(arquivo, 'utf8'));
  const todas = limparCobrancas(entrada);
  const cobrancas = todas.filter((c) => !ja.has(marcaDaCobranca(c.id)) || c.resposta);
  if (!cobrancas.length) return console.log(`Nenhuma cobrança nova (${todas.length} já anotadas).`);
  const hoje = new Date().toISOString().slice(0, 10);
  mkdirSync(PASTA_SELOS, { recursive: true });
  let nome = `cobrancas--${hoje}`;
  for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `cobrancas--${hoje}-${k}`;
  const dados = { versao: 1, atualizadoEm: new Date().toISOString(), lidoAte: data(entrada?.lidoAte).slice(0, 10) || hoje, cobrancas };
  const rotina = curto(limpo(entrada?.rotina), 80);
  if (rotina) dados.rotina = rotina;
  const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), await chavePublicaDe(origem));
  writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
  l.emails = [...new Set([...l.emails, ...cobrancas.map((c) => marcaDaCobranca(c.id))])].sort();
  l.lidasAte = hoje;
  writeFileSync(LIDAS, `${JSON.stringify(l, null, 1)}\n`);
  console.log(`${PASTA_SELOS}/${nome}.equipe: ${cobrancas.length} ${cobrancas.length === 1 ? 'cobrança' : 'cobranças'}, ${selo.length} bytes.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Cobranças: ${e.message}`);
    process.exitCode = 1;
  });
