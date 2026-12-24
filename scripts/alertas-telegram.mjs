// Avisos do monitor de e-mail no Telegram (roda no GitHub Actions quando um lote novo de alertas chega ao main).
//
//   node scripts/alertas-telegram.mjs dados/privado/alertas--<data>.equipe [...]
//
//   PRIVADO_SENHA                                  abre o selo (scripts/equipe.mjs)
//   TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID          os mesmos do alerta de editais
//
// O log do Actions é público: nada do conteúdo dos alertas pode ser escrito nele.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { chaveDaSenha, chaveParaTexto } from '../src/lib/cofre.js';
import { abrir, parDaEquipe } from './equipe.mjs';
import { esc, telegram } from './telegram.mjs';

const TITULOS = { empenho: '🟢 Empenho/pedido', licitacao: '⚖️ Licitação', nota: '🧾 Nota fiscal', orgao: '🏛️ Órgão público' };
const ORDEM = Object.keys(TITULOS);
const dataHora = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
};

/** Texto (HTML do Telegram) dos alertas: empenho primeiro e, em cada tipo, o que tem prazo antes; '' sem alertas */
export function mensagemDosAlertas(alertas) {
  if (!alertas.length) return '';
  const vez = (a) => (ORDEM.includes(a.tipo) ? ORDEM.indexOf(a.tipo) : ORDEM.length);
  const lista = [...alertas].sort((a, b) => vez(a) - vez(b) || String(a.prazo || '9').localeCompare(String(b.prazo || '9')));
  const blocos = lista.map((a) => {
    const quem = a.orgao || a.origem;
    return [
      `<b>${TITULOS[a.tipo] || TITULOS.orgao}</b>${quem ? ` · ${esc(quem)}` : ''}`,
      a.assunto ? esc(a.assunto) : '',
      a.resumo ? esc(a.resumo) : '',
      a.prazo ? `⏰ Prazo: ${dataHora(a.prazo)}` : '',
      a.link ? `<a href="${esc(a.link).replace(/"/g, '&quot;')}">Abrir o e-mail</a>` : '',
    ]
      .filter(Boolean)
      .join('\n');
  });
  return [`📬 <b>Monitor de e-mail</b>: ${lista.length} ${lista.length === 1 ? 'aviso novo' : 'avisos novos'}`, ...blocos].join('\n\n');
}

async function main() {
  const arquivos = process.argv.slice(2);
  if (!arquivos.length) return console.log('Nenhum lote novo de alertas.');
  const { PRIVADO_SENHA, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env;
  // sem os segredos o telegram() escreveria o texto no log: para antes de abrir
  if (!PRIVADO_SENHA || !TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) throw new Error('faltam PRIVADO_SENHA, TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID');
  const par = parDaEquipe(Buffer.from(await chaveParaTexto(await chaveDaSenha(PRIVADO_SENHA)), 'hex'));
  const alertas = arquivos.flatMap((n) => JSON.parse(gunzipSync(abrir(readFileSync(n), par)).toString('utf8')).alertas || []);
  const texto = mensagemDosAlertas(alertas);
  if (texto) await telegram(texto);
  console.log(`Telegram: ${alertas.length} alertas enviados.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Alertas no Telegram: ${e.message}`);
    process.exitCode = 1;
  });
