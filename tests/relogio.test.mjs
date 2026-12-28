// Relógio dos avisos (scripts/relogio.mjs) e envio ao Telegram (scripts/telegram.mjs): cada aviso sai uma vez por dia, o que
// falha é tentado de novo e uma falha de conexão não perde a mensagem.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AVISOS, conferirAviso, conferirIntervalo, DE_TEMPOS_EM_TEMPOS, emBrasilia, jaFalhouHoje } from '../scripts/relogio.mjs';
import { emPartes, mandar, semSom } from '../scripts/telegram.mjs';

const DIARIO = { arquivo: 'alerta-diario.yml' };
const UTIL = { arquivo: 'avisos-licitacoes.yml', uteis: true };
/** Uma execução na hora de Brasília dada (o GitHub devolve em UTC) */
const exec = (quando, conclusion = 'success', extra = {}) => ({
  created_at: new Date(`${quando}:00-03:00`).toISOString(),
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  display_title: 'Alerta diário de editais',
  ...extra,
});
const em = (quando) => new Date(`${quando}:00-03:00`);
const roda = (...a) => conferirAviso(...a).rodar;

test('relógio: hora de Brasília, inclusive na virada do dia', () => {
  assert.deepEqual(emBrasilia('2026-12-28T02:59:00Z'), { dia: '2026-12-27', hora: '23:59', semana: 0 });
  assert.deepEqual(emBrasilia('2026-12-28T03:00:00Z'), { dia: '2026-12-28', hora: '00:00', semana: 1 });
});

test('relógio: o aviso sai uma vez por dia, a partir das 4h, e só nos dias úteis quando é o caso', () => {
  const ontem = exec('2026-12-27T14:00');
  assert.equal(roda(DIARIO, [ontem], em('2026-12-28T07:20')), true, 'o de ontem não conta');
  assert.equal(roda(DIARIO, [exec('2026-12-28T07:20'), ontem], em('2026-12-28T10:00')), false, 'já saiu hoje');
  assert.equal(roda(DIARIO, [exec('2026-12-28T07:20', null)], em('2026-12-28T07:25')), false, 'está rodando');
  assert.equal(roda(DIARIO, [ontem], em('2026-12-28T03:50')), false, 'cedo demais');
  assert.equal(roda(DIARIO, [ontem], em('2026-12-28T04:00')), true);
  assert.equal(roda(DIARIO, [ontem], em('2026-12-28T21:00')), false, 'tarde demais: amanhã sai completo');
  assert.equal(roda(DIARIO, [exec('2026-12-27T23:50')], em('2026-12-28T06:00')), true, 'o de ontem à noite não vale pelo de hoje');
  // 27/12/2026 é domingo e 26/12 é sábado
  assert.equal(roda(UTIL, [], em('2026-12-27T08:00')), false);
  assert.equal(roda(UTIL, [], em('2026-12-26T08:00')), false);
  assert.equal(roda(UTIL, [], em('2026-12-28T08:00')), true);
  assert.equal(roda(DIARIO, [], em('2026-12-27T08:00')), true, 'o alerta de editais sai também no fim de semana');
});

test('relógio: mensagem de teste não vale pelo aviso do dia', () => {
  const teste = exec('2026-12-28T06:30', 'success', { display_title: 'Alerta diário de editais (teste)' });
  assert.equal(roda(DIARIO, [teste], em('2026-12-28T07:20')), true);
});

test('relógio: o que falhou é tentado de novo, com espera e no máximo 3 vezes no dia', () => {
  const f = (h) => exec(`2026-12-28T${h}`, 'failure');
  assert.equal(roda(DIARIO, [f('07:20')], em('2026-12-28T07:30')), false, 'falhou há 10 minutos');
  assert.equal(roda(DIARIO, [f('07:20')], em('2026-12-28T07:45')), true);
  assert.equal(roda(DIARIO, [f('09:00'), f('07:20')], em('2026-12-28T11:00')), true);
  const tres = [f('11:00'), f('09:00'), f('07:20')];
  // a terceira falha derruba também o relógio, para chegar o e-mail de erro do GitHub, mas uma vez só no dia
  assert.deepEqual(conferirAviso(DIARIO, tres, em('2026-12-28T12:00')), { rodar: false, porque: 'falhou 3 vezes hoje', desistiu: true });
  assert.equal(jaFalhouHoje([f('11:30')], em('2026-12-28T12:00')), true);
  assert.equal(jaFalhouHoje([exec('2026-12-28T11:30')], em('2026-12-28T12:00')), false);
  assert.equal(jaFalhouHoje([f('11:30')], em('2026-12-29T12:00')), false);
  assert.equal(roda(DIARIO, tres, em('2026-12-29T07:20')), true, 'amanhã recomeça');
  assert.equal(roda(DIARIO, [exec('2026-12-28T08:00'), f('07:20')], em('2026-12-28T11:00')), false, 'falhou e depois saiu');
});

test('relógio: a publicação do site de 3 em 3 horas e o monitor dos pregões de hora em hora', () => {
  const [monitor, site] = ['monitor-pregoes.yml', 'pages.yml'].map((a) => DE_TEMPOS_EM_TEMPOS.find((x) => x.arquivo === a));
  assert.equal(conferirIntervalo(site, [exec('2026-12-28T06:00')], em('2026-12-28T08:59')).rodar, false);
  assert.deepEqual(conferirIntervalo(site, [exec('2026-12-28T06:00')], em('2026-12-28T09:00')), { rodar: true, porque: 'a última execução tem mais de 3 horas' });
  assert.equal(conferirIntervalo(site, [exec('2026-12-28T08:50', null), exec('2026-12-28T02:00')], em('2026-12-28T09:00')).rodar, false, 'já tem uma rodando');
  assert.deepEqual(conferirIntervalo(monitor, [exec('2026-12-28T08:30')], em('2026-12-28T09:00')), { rodar: false, porque: 'rodou há menos de 1 hora' });
  assert.equal(conferirIntervalo(monitor, [exec('2026-12-28T08:00')], em('2026-12-28T09:00')).rodar, true);
  assert.equal(conferirIntervalo(monitor, [], em('2026-12-28T09:00')).rodar, true);
});

test('relógio: os workflows que ele chama e os que o chamam existem com esses nomes', () => {
  const ler = (f) => fs.readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8');
  const nomes = fs.readdirSync(new URL('../.github/workflows/', import.meta.url)).map((f) => /^name: (.+)$/m.exec(ler(f))[1].trim());
  const chamam = /workflows: \[(.+)\]/
    .exec(ler('relogio.yml'))[1]
    .match(/'[^']+'/g)
    .map((s) => s.slice(1, -1));
  assert.equal(chamam.length, 3);
  for (const n of chamam) assert.ok(nomes.includes(n), `não há workflow "${n}"`);
  for (const a of AVISOS) {
    const y = ler(a.arquivo);
    assert.match(y, /workflow_dispatch:/, `${a.arquivo} precisa poder ser chamado`);
    assert.doesNotMatch(y, /^ {2}schedule:/m, `${a.arquivo} com horário próprio sairia duas vezes`);
    assert.match(y, /^run-name: .*\(teste\)/m, `${a.arquivo} precisa marcar a execução de teste`);
    for (const campo of Object.keys(a.campos || {})) assert.match(y, new RegExp(`^ {6}${campo}:`, 'm'));
  }
  for (const a of DE_TEMPOS_EM_TEMPOS) {
    const y = ler(a.arquivo);
    assert.match(y, /workflow_dispatch:/, `${a.arquivo} precisa poder ser chamado`);
    for (const campo of Object.keys(a.campos || {})) assert.match(y, new RegExp(`^ {6}${campo}:`, 'm'));
  }
});

test('Telegram: falha de conexão, limite e erro do servidor são tentados de novo; erro da mensagem não', async () => {
  const enviar = async (respostas) => {
    const esperas = [];
    const feitos = [];
    const fetchImpl = async (url, o) => {
      feitos.push(JSON.parse(o.body).text);
      const r = respostas.shift();
      if (r instanceof Error) throw r;
      return new Response(r.corpo || '{}', { status: r.status });
    };
    let erro = '';
    await mandar('TOKEN', { text: 'oi' }, { fetchImpl, espera: async (ms) => esperas.push(ms) }).catch((e) => (erro = e.message));
    return { vezes: feitos.length, esperas, erro };
  };
  const semRede = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } });
  assert.deepEqual(await enviar([{ status: 200 }]), { vezes: 1, esperas: [], erro: '' });
  assert.deepEqual(await enviar([semRede(), semRede(), { status: 200 }]), { vezes: 3, esperas: [5000, 10000], erro: '' });
  assert.deepEqual(await enviar([{ status: 429, corpo: '{"ok":false,"parameters":{"retry_after": 30}}' }, { status: 502 }, { status: 200 }]), {
    vezes: 3,
    esperas: [30000, 10000],
    erro: '',
  });
  const ruim = await enviar([{ status: 400, corpo: "can't parse entities" }]);
  assert.equal(ruim.vezes, 1);
  assert.match(ruim.erro, /Telegram respondeu 400: can't parse entities/);
  const fora = await enviar([semRede(), semRede(), semRede(), semRede(), semRede()]);
  assert.deepEqual([fora.vezes, fora.erro], [5, 'Telegram não respondeu (ETIMEDOUT)']);
});

test('Telegram: texto longo vai em partes, cortado em quebra de linha; antes das 7h chega sem som', () => {
  const linhas = Array.from({ length: 200 }, (_, i) => `<b>linha ${i}</b> ${'x'.repeat(40)}`);
  const partes = emPartes(linhas.join('\n'));
  assert.ok(partes.length > 1);
  assert.ok(partes.every((p) => p.length <= 3900));
  assert.equal(partes.join('\n'), linhas.join('\n'), 'nada se perde');
  assert.equal(semSom(em('2026-12-28T06:59')), true);
  assert.equal(semSom(em('2026-12-28T07:00')), false);
  assert.equal(semSom(em('2026-12-28T00:10')), true);
});
