// Envio de e-mail sem servidor próprio, usando o FormSubmit (https://formsubmit.co).
// A mensagem vai para o e-mail da Ágil CM e uma cópia (CC) vai para o e-mail que o visitante digitou.
//
// IMPORTANTE: no primeiro envio, o FormSubmit manda um e-mail de ativação para
// contato@agilcm.com.br. É só clicar em "Activate Form" uma vez e pronto.
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { origemTexto } from './origem.ts';

const ENDPOINT = `https://formsubmit.co/ajax/${COMPANY_PROFILE.email}`;

export interface EmailPayload {
  subject: string;
  name: string;
  email: string; // e-mail do visitante (recebe a cópia)
  message: string;
  fields?: Record<string, string>;
}

/** O FormSubmit pode levar até dois minutos para entregar e confirmar. Passado este tempo, a tela avisa e oferece o WhatsApp, mas segue esperando */
const DEMORA = 8_000;
/** Depois disto, para de esperar. A mensagem pode ter chegado assim mesmo: ela já saiu, só não veio a confirmação */
const ESPERA_MAX = 150_000;

/** O pedido saiu, mas o FormSubmit não respondeu a tempo: não dá para dizer nem que chegou, nem que falhou */
export class SemConfirmacao extends Error {}

/** Envia ou dá erro: só conta como enviada quando o FormSubmit confirma (sem a ativação ele responde "false" ou nem responde) */
export async function sendEmail({ subject, name, email, message, fields = {} }: EmailPayload, espera = ESPERA_MAX) {
  const corta = new AbortController();
  const relogio = setTimeout(() => corta.abort(), espera);
  try {
    const res = await fetch(ENDPOINT, {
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
        ...fields,
        ...(origemTexto() ? { Origem: origemTexto() } : {}),
        Mensagem: message,
      }),
      signal: corta.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || String(data.success) !== 'true') throw new Error(data.message || 'Falha no envio');
  } catch (e) {
    throw corta.signal.aborted ? new SemConfirmacao('O serviço de e-mail não confirmou o envio') : e;
  } finally {
    clearTimeout(relogio);
  }
}

/** Em que pé está o envio: parado, enviando, demorando (segue tentando), enviado, sem confirmação ou com erro */
export type EstadoEnvio = 'idle' | 'sending' | 'slow' | 'sent' | 'unconfirmed' | 'error';

/** Envia e vai contando à tela em que pé está */
export async function enviar(pedido: EmailPayload, mudar: (estado: EstadoEnvio) => void, { demora = DEMORA, espera = ESPERA_MAX } = {}) {
  mudar('sending');
  const aviso = setTimeout(() => mudar('slow'), demora);
  try {
    await sendEmail(pedido, espera);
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
