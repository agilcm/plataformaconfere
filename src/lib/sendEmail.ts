// Envio dos formulários do site para a caixa da Ágil CM, sem servidor próprio.
//
// CONTATO_URL é o App da Web de scripts/apps-script/contato.gs, publicado na conta contato@agilcm.com.br: ele manda a
// mensagem pela própria conta Google, na hora, e uma confirmação para o visitante. Enquanto estiver vazio, vale o FormSubmit
// (https://formsubmit.co), que manda a mensagem com cópia para o visitante. Em 28/12/2026 o FormSubmit confirmou um envio e
// não entregou: por isso a troca, e por isso o aviso de "enviada" pede para conferir a cópia.
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { origemTexto } from './origem.ts';

export const CONTATO_URL: string = '';
const FORMSUBMIT = `https://formsubmit.co/ajax/${COMPANY_PROFILE.email}`;

/** O que o visitante recebe por e-mail, para os textos da tela */
export const RECEBE = CONTATO_URL ? 'um e-mail de confirmação' : 'uma cópia da mensagem';
export const avisoDaCopia = (email: string) =>
  CONTATO_URL
    ? `Uma confirmação foi para ${email}.`
    : `Uma cópia deve chegar em ${email} em alguns minutos. Se não chegar, chame no WhatsApp, porque a mensagem pode ter se perdido.`;

export interface EmailPayload {
  subject: string;
  name: string;
  email: string; // e-mail do visitante (recebe a cópia)
  message: string;
  fields?: Record<string, string>;
}

/** Passado este tempo, a tela avisa que está demorando e oferece o WhatsApp, mas segue esperando */
const DEMORA = 8_000;
/** Depois disto, para de esperar. A mensagem pode ter chegado assim mesmo: ela já saiu, só não veio a confirmação */
const ESPERA_MAX = 150_000;

/** O pedido saiu, mas o serviço não respondeu a tempo: não dá para dizer nem que chegou, nem que falhou */
export class SemConfirmacao extends Error {}

/** Envia ou dá erro: só conta como enviada quando o serviço confirma */
export async function sendEmail({ subject, name, email, message, fields = {} }: EmailPayload, espera = ESPERA_MAX, url = CONTATO_URL) {
  const corta = new AbortController();
  const relogio = setTimeout(() => corta.abort(), espera);
  const campos = { ...fields, ...(origemTexto() ? { Origem: origemTexto() } : {}) };
  try {
    const res = url
      ? // corpo em texto puro: o navegador não precisa pedir licença antes (o Apps Script não responde a essa pergunta)
        await fetch(url, {
          method: 'POST',
          body: JSON.stringify({ assunto: subject, nome: name, email, campos, mensagem: message }),
          redirect: 'follow',
          signal: corta.signal,
        })
      : await fetch(FORMSUBMIT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            _subject: subject,
            _template: 'table',
            _captcha: 'false',
            _cc: email,
            _replyto: email,
            Nome: name,
            'E-mail': email,
            ...campos,
            Mensagem: message,
          }),
          signal: corta.signal,
        });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || String(url ? data.ok : data.success) !== 'true') throw new Error(data.message || data.erro || 'Falha no envio');
  } catch (e) {
    throw corta.signal.aborted ? new SemConfirmacao('O serviço de e-mail não confirmou o envio') : e;
  } finally {
    clearTimeout(relogio);
  }
}

/** Em que pé está o envio: parado, enviando, demorando (segue tentando), enviado, sem confirmação ou com erro */
export type EstadoEnvio = 'idle' | 'sending' | 'slow' | 'sent' | 'unconfirmed' | 'error';

/** Envia e vai contando à tela em que pé está */
export async function enviar(pedido: EmailPayload, mudar: (estado: EstadoEnvio) => void, { demora = DEMORA, espera = ESPERA_MAX, url = CONTATO_URL } = {}) {
  mudar('sending');
  const aviso = setTimeout(() => mudar('slow'), demora);
  try {
    await sendEmail(pedido, espera, url);
    mudar('sent');
  } catch (e) {
    mudar(e instanceof SemConfirmacao ? 'unconfirmed' : 'error');
  } finally {
    clearTimeout(aviso);
  }
}

// Plano B: abre o aplicativo de e-mail do visitante já com a mensagem pronta
export function openMailto(subject: string, body: string, cc?: string) {
  const params = new URLSearchParams({ subject, body });
  if (cc) params.set('cc', cc);
  window.location.href = `mailto:${COMPANY_PROFILE.email}?${params.toString().replace(/\+/g, '%20')}`;
}
