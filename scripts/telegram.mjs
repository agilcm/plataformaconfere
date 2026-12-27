// Envio de mensagens pelo bot do Telegram (alerta diário de editais, avisos das licitações, prospecção, DocPref...).
// Segredos no GitHub: TELEGRAM_BOT_TOKEN (token do bot, @BotFather) e TELEGRAM_CHAT_ID (conversa que recebe).
import net from 'node:net';

// O Node espera só 250 ms por endereço ao conectar, e as máquinas do GitHub não têm IPv6: bastava o Telegram demorar um
// pouco mais e o aviso do dia se perdia ("fetch failed", ETIMEDOUT). Vale para o programa todo, inclusive o PNCP.
net.setDefaultAutoSelectFamilyAttemptTimeout?.(5000);

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Limite do Telegram: 4096 caracteres por mensagem. Corta em quebra de linha para não partir uma tag HTML. */
export function emPartes(texto, limite = 3900) {
  const partes = [];
  let atual = '';
  for (const linha of texto.split('\n')) {
    if (atual && atual.length + linha.length + 1 > limite) {
      partes.push(atual);
      atual = '';
    }
    atual += (atual ? '\n' : '') + linha;
  }
  if (atual) partes.push(atual);
  return partes;
}

/** Antes das 7h (Brasília) a mensagem chega sem som */
export const semSom = (agora = new Date()) => Number(agora.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' })) < 7;

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Um envio, com novas tentativas (5, 10, 20 e 40 s) em falha de conexão, limite de envios (429) e erro do servidor (5xx) */
export async function mandar(token, corpo, { tentativas = 5, fetchImpl = fetch, espera = dormir } = {}) {
  for (let t = 1; ; t++) {
    let status = 0;
    let motivo = '';
    try {
      const r = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) return;
      status = r.status;
      motivo = (await r.text().catch(() => '')).slice(0, 200);
    } catch (e) {
      motivo = e?.cause?.code || e?.name || 'falha de conexão';
    }
    const erro = new Error(status ? `Telegram respondeu ${status}: ${motivo}` : `Telegram não respondeu (${motivo})`);
    if ((status && status !== 429 && status < 500) || t >= tentativas) throw erro;
    console.log(`${erro.message.slice(0, 80)}; tentando de novo (${t} de ${tentativas - 1}).`);
    const pedido = Number(/"retry_after":\s*(\d+)/.exec(motivo)?.[1] || 0);
    await espera(Math.max(pedido * 1000, 5000 * 2 ** (t - 1)));
  }
}

/** Manda o texto (HTML do Telegram); sem token ou conversa configurados, só mostra no log. */
export async function telegram(texto, opcoes) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) {
    console.log('[sem Telegram configurado]\n' + texto.replace(/<[^>]+>/g, ''));
    return;
  }
  for (const parte of emPartes(texto))
    await mandar(token, { chat_id: chat, text: parte, parse_mode: 'HTML', disable_web_page_preview: true, disable_notification: semSom() }, opcoes);
}
