// Cobranças feitas por e-mail: os e-mails em que a Ágil perguntou pelo pagamento de uma nota. A central mostra a data embaixo do
// "Pago?" (src/lib/privado/cobrancas.js). Quem lê o Gmail prepara a lista; aqui ela é selada para a equipe
// (dados/privado/cobrancas--<data>.equipe) e a publicação junta os lotes em prospeccao/cobrancas.bin (scripts/equipe.mjs).
//
//   node scripts/cobrancas.mjs selar <lista.json> [equipe.json|URL]
//       lista.json: { "lidoAte": "2026-11-30", "cobrancas": [{ "mensagem": "<id do e-mail>", "conversa": "<id da conversa>",
//         "em": "2026-11-10T13:00:00Z", "notas": [40, 51], "resposta": "2026-11-12T12:00:00Z" }] }
//       lidoAte: até que dia os e-mails enviados foram lidos; resposta: quando o órgão respondeu (pode faltar, e entrar depois
//       num lote com a mesma mensagem). Só estes campos entram no selo: nada do texto, de quem escreveu ou de valores.
//
// O que conta: pedir a previsão ou cobrar o pagamento. Mandar a nota pela primeira vez, com os dados do banco, não é cobrança.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';

const data = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s || '')) && !Number.isNaN(Date.parse(s)) ? String(s) : '');

/** Só o que a central usa de cada cobrança; o que não tem e-mail, data ou nota fica de fora */
export function limparCobrancas(entrada) {
  return (Array.isArray(entrada) ? entrada : entrada?.cobrancas || [])
    .map((c) => ({
      id: String(c?.mensagem || ''),
      em: data(c?.em),
      notas: [...new Set((c?.notas || []).map(Number))].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b),
      conversa: /^[0-9a-f]{10,20}$/i.test(c?.conversa || '') ? c.conversa : '',
      ...(data(c?.resposta) ? { resposta: data(c.resposta) } : {}),
    }))
    .filter((c) => c.id && c.em && c.notas.length);
}

async function main() {
  const [cmd, arquivo, origem] = process.argv.slice(2);
  if (cmd !== 'selar' || !arquivo) throw new Error('uso: node scripts/cobrancas.mjs selar <lista.json> [equipe.json|URL]');
  const entrada = JSON.parse(readFileSync(arquivo, 'utf8'));
  const cobrancas = limparCobrancas(entrada);
  const hoje = new Date().toISOString().slice(0, 10);
  const lidoAte = data(entrada?.lidoAte).slice(0, 10) || hoje;
  mkdirSync(PASTA_SELOS, { recursive: true });
  let nome = `cobrancas--${hoje}`;
  for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `cobrancas--${hoje}-${k}`;
  const dados = { versao: 1, atualizadoEm: new Date().toISOString(), lidoAte, cobrancas };
  const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), await chavePublicaDe(origem));
  writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
  console.log(
    `${PASTA_SELOS}/${nome}.equipe: ${cobrancas.length} cobranças de ${new Set(cobrancas.flatMap((c) => c.notas)).size} notas, ${selo.length} bytes.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Cobranças: ${e.message}`);
    process.exitCode = 1;
  });
