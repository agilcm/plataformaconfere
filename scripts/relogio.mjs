// Relógio dos avisos (workflow "Relógio dos avisos"): confere quais avisos do dia ainda não saíram e manda rodar os que
// faltam. O GitHub não garante a hora marcada: desde 22/11/2026 ele costuma começar os agendados umas 9 horas depois, e o
// alerta das 7h45 chegava à tarde ou à noite. O relógio passa toda vez que outro robô termina, então basta um deles rodar
// de madrugada ou de manhã para os avisos saírem. O que falhou (Telegram ou PNCP fora do ar) é tentado de novo depois.
// Também pede a publicação do site quando a última tem mais de 3 horas, para as pastas do Drive serem relidas, e o monitor dos
// pregões no PNCP quando o último tem mais de 1 hora (o horário dele o GitHub só cumpre umas 4 vezes por dia).
//
//   GITHUB_TOKEN (com actions: write) e GITHUB_REPOSITORY   vêm do próprio Actions
//   --so-ver                                                mostra o que faria, sem mandar rodar nada

/** Os avisos do dia. uteis: só de segunda a sexta (feriado, cada um confere); campos: o que marcar ao rodar */
export const AVISOS = [
  { arquivo: 'avisos-licitacoes.yml', uteis: true },
  { arquivo: 'alerta-diario.yml' },
  { arquivo: 'funil-retorno.yml', uteis: true, campos: { teste: 'false' } },
  { arquivo: 'docpref-alerta.yml' },
];
/**
 * Horário (Brasília) em que os avisos podem sair; antes das 7h chegam sem som (scripts/telegram.mjs). Abre às 4h porque,
 * pelas horas em que os robôs rodaram de 22/11 a 27/12, assim eles saem antes das 8h em 32 de 36 dias (às 5h30, em 24).
 */
const ABRE = '04:00';
const FECHA = '20:00';
/** Quantas vezes insistir no dia num aviso que falha, e quanto esperar entre uma e outra */
const TENTATIVAS = 3;
const ESPERA_FALHA = 20 * 60e3;
/** Os robôs que não têm hora, só um intervalo: rodam quando a última execução é mais antiga que ele */
export const DE_TEMPOS_EM_TEMPOS = [
  // o que mudou no PNCP nas licitações em que a Ágil vai entrar
  { arquivo: 'monitor-pregoes.yml', cada: 3600e3, campos: { teste: 'false' } },
  // o site relê as pastas do Drive quando é publicado
  { arquivo: 'pages.yml', cada: 3 * 3600e3 },
];

/** Dia, hora e dia da semana (0 = domingo) em Brasília */
export function emBrasilia(data) {
  const d = new Date(new Date(data).getTime() - 3 * 3600e3).toISOString();
  return { dia: d.slice(0, 10), hora: d.slice(11, 16), semana: new Date(`${d.slice(0, 10)}T12:00:00Z`).getUTCDay() };
}

/** Os workflows dos avisos põem "(teste)" no nome da execução quando é só uma mensagem de teste: não conta como o aviso do dia */
const ehTeste = (e) => /\(teste\)/i.test(e.display_title || '');

/**
 * O aviso deve rodar agora?
 * @param {{ uteis?: boolean }} aviso
 * @param {{ status: string, conclusion: string | null, created_at: string, display_title?: string }[]} execucoes  as últimas dele
 * @returns {{ rodar: boolean, porque: string, desistiu?: boolean }}  desistiu: não tenta mais hoje
 */
export function conferirAviso(aviso, execucoes, agora = new Date()) {
  const { dia, hora, semana } = emBrasilia(agora);
  const nao = (porque) => ({ rodar: false, porque });
  if (hora < ABRE) return nao('ainda é cedo');
  if (hora >= FECHA) return nao('já é tarde, fica para amanhã');
  if (aviso.uteis && (semana === 0 || semana === 6)) return nao('só de segunda a sexta');
  const hoje = execucoes.filter((e) => emBrasilia(e.created_at).dia === dia && !ehTeste(e));
  if (hoje.some((e) => e.status !== 'completed')) return nao('está rodando');
  if (hoje.some((e) => e.conclusion === 'success')) return nao('já saiu hoje');
  if (hoje.length >= TENTATIVAS) return { ...nao(`falhou ${hoje.length} vezes hoje`), desistiu: true };
  const ultima = Math.max(0, ...hoje.map((e) => Date.parse(e.created_at)));
  if (new Date(agora).getTime() - ultima < ESPERA_FALHA) return nao('falhou há pouco, espera a próxima passada');
  return { rodar: true, porque: hoje.length ? 'falhou, tentando de novo' : 'ainda não saiu hoje' };
}

/** O relógio já falhou hoje? (ele falha uma vez por dia quando desiste de um aviso, para o GitHub mandar o e-mail de erro) */
export const jaFalhouHoje = (execucoes, agora = new Date()) =>
  execucoes.some((e) => e.conclusion === 'failure' && emBrasilia(e.created_at).dia === emBrasilia(agora).dia);

/**
 * O robô de tempos em tempos deve rodar agora? (a última execução, terminada ou não, é mais antiga que o intervalo dele)
 * @param {{ cada: number }} robo
 */
export function conferirIntervalo({ cada }, execucoes, agora = new Date()) {
  const ultima = Math.max(0, ...execucoes.filter((e) => !ehTeste(e)).map((e) => Date.parse(e.created_at)));
  const rodar = new Date(agora).getTime() - ultima >= cada;
  const horas = `${cada / 3600e3} ${cada === 3600e3 ? 'hora' : 'horas'}`;
  return { rodar, porque: rodar ? `a última execução tem mais de ${horas}` : `rodou há menos de ${horas}` };
}

async function github(caminho, opcoes = {}) {
  const r = await fetch(`${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/${caminho}`, {
    ...opcoes,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}

async function main() {
  const soVer = process.argv.includes('--so-ver');
  let mandados = 0;
  let desistiu = 0;
  for (const item of [...AVISOS, ...DE_TEMPOS_EM_TEMPOS]) {
    try {
      const { workflow_runs: execucoes = [] } = await github(`${item.arquivo}/runs?branch=main&per_page=20`);
      const { rodar, porque, desistiu: parou } = item.cada ? conferirIntervalo(item, execucoes) : conferirAviso(item, execucoes);
      if (parou) desistiu++;
      console.log(`${item.arquivo}: ${porque}${rodar ? (soVer ? ' (rodaria agora)' : ' → rodando') : ''}`);
      if (!rodar || soVer) continue;
      await github(`${item.arquivo}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: item.campos || {} }) });
      mandados++;
    } catch (e) {
      // a próxima passada confere de novo; sem derrubar o relógio, que roda muitas vezes por dia
      console.log(`::warning::Relógio: ${item.arquivo} não conferido (${e.message}).`);
    }
  }
  // a execução nova leva alguns segundos para aparecer na lista: espera, para a passada seguinte não mandar de novo
  if (mandados) await new Promise((ok) => setTimeout(ok, 20_000));
  if (desistiu) {
    const { workflow_runs: minhas = [] } = await github('relogio.yml/runs?status=failure&per_page=5').catch(() => ({}));
    if (!jaFalhouHoje(minhas)) process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
