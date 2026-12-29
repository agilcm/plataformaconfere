// Quando cada nota foi cobrada: os e-mails, o que a equipe marca no site, os lotes selados e o resumo da semana. Dados inventados.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { textoSemana } from '../scripts/avisos-licitacoes.mjs';
import { limparCobrancas } from '../scripts/cobrancas.mjs';
import { abrir, juntarLotes, parDaEquipe } from '../scripts/equipe.mjs';
import { cobrancasDoGrupo, cobrancasPorNota, comoCobrou, ultimaCobranca } from '../src/lib/privado/cobrancas.js';
import { pagamentosDaEquipe } from '../src/lib/privado/pagamentosDaEquipe.js';

const CONVERSA = 'aaaabbbbcccc1111';
const EMAILS = [
  { id: 'm1', em: '2026-11-10T13:00:00Z', notas: [40, 41], conversa: CONVERSA, resposta: '2026-11-12T12:00:00Z' },
  // 23h de Brasília: o dia é o de lá, e não o de Londres
  { id: 'm2', em: '2026-12-03T02:00:00Z', notas: [41], conversa: 'ddddeeeeffff2222' },
];
const reg = (edital, em, o = {}) => ({ etapa: 'pedido', nota: '', por: 'Equipe', atualizadoEm: em, edital, ...o });

test('cobranças de cada nota: a mais nova primeiro, com o e-mail, a resposta e o que a equipe marcou', () => {
  const daEquipe = pagamentosDaEquipe({
    'funil:nf-cobrada:42': reg({}, '2026-12-20T15:00:00Z'),
    'funil:nf-cobrada:43': reg({}, '2026-12-20T15:00:00Z', { removido: true }),
    'funil:cobranca:11222333000181': reg({ objeto: 'NF 40, 44' }, '2026-12-22T15:00:00Z'),
    // no mesmo dia do e-mail da nota 41
    'funil:nf-cobrada:41': reg({}, '2026-12-02T18:00:00Z'),
  });
  assert.deepEqual([...daEquipe.cobradas.keys()], [42, 41]);
  const c = cobrancasPorNota(EMAILS, daEquipe);
  assert.deepEqual([...c.keys()].sort(), [40, 41, 42, 44]);
  assert.deepEqual(
    c.get(40).map((x) => [comoCobrou(x), x.dia, x.resposta, x.por, x.marca]),
    [
      ['cobrado', '2026-12-22', '', 'Equipe', 'orgao'],
      ['e-mail cobrando', '2026-11-10', '2026-11-12', '', ''],
    ],
  );
  assert.equal(c.get(40)[1].link, `https://mail.google.com/mail/u/0/#all/${CONVERSA}`);
  assert.deepEqual(
    c.get(41).map((x) => [x.email, x.dia, x.por, x.marca]),
    [
      [true, '2026-12-02', 'Equipe', 'nota'],
      [true, '2026-11-10', '', ''],
    ],
    'o e-mail e a marca do mesmo dia são uma cobrança só, que a equipe ainda pode desfazer',
  );
  assert.equal(cobrancasPorNota(undefined, {}).size, 0, 'a lista ainda não publicada não derruba a tela');
  // o pedido mostra a mais nova entre as notas dele
  assert.equal(ultimaCobranca([41, 40], c).dia, '2026-12-22');
  assert.equal(ultimaCobranca([50], c), null);
  assert.equal(ultimaCobranca(undefined, c), null);
});

test('cobranças de um órgão: as notas do mesmo e-mail ficam juntas, e as que ninguém cobrou aparecem', () => {
  const { feitas, faltam } = cobrancasDoGrupo([39, 40, 41, 44], cobrancasPorNota([{ id: 'm1', em: '2026-11-10T13:00:00Z', notas: [40, 41], conversa: CONVERSA }, { id: 'm3', em: '2026-12-10', notas: [44] }]));
  assert.deepEqual(
    feitas.map((x) => [x.dia, x.notas]),
    [
      ['2026-12-10', [44]],
      ['2026-11-10', [40, 41]],
    ],
  );
  assert.deepEqual(faltam, [39]);
});

test('resumo da semana: quando cada órgão foi cobrado', () => {
  const cobradas = cobrancasPorNota(EMAILS);
  const grupo = (orgao, numeros) => ({ orgao, valor: 10, dias: 50, notas: numeros.map((numero) => ({ numero })) });
  const t = textoSemana({ receber: { valorCobrar: 30, cobrar: [grupo('Órgão A', [40]), grupo('Órgão B', [39, 40]), grupo('Órgão C', [39])] }, cobradas });
  assert.match(t, /Órgão A: .* há 50 dias; e-mail cobrando em 10\/11\/2026$/m);
  assert.match(t, /Órgão B: .* há 50 dias; e-mail cobrando em 10\/11\/2026 \(só a nota 40\)$/m);
  assert.match(t, /Órgão C: .* há 50 dias$/m);
});

test('cobrancas.mjs: só a data, as notas e a conversa entram no selo; o lote seguinte completa a resposta', async () => {
  const lista = {
    lidoAte: '2026-12-05',
    cobrancas: [
      { mensagem: 'm1', conversa: CONVERSA, em: '2026-11-10T13:00:00Z', notas: ['41', 40, 40, 0, 'x'], para: 'alguem@exemplo.com.br', texto: 'segredo', valor: 10 },
      { mensagem: '', conversa: CONVERSA, em: '2026-11-10T13:00:00Z', notas: [1] },
      { mensagem: 'm9', conversa: 'javascript:alert(1)', em: '2026-11-11', notas: [9] },
      { mensagem: 'm8', em: 'ontem', notas: [8] },
      { mensagem: 'm7', em: '2026-11-11', notas: [] },
    ],
  };
  assert.deepEqual(limparCobrancas(lista), [
    { id: 'm1', em: '2026-11-10T13:00:00Z', notas: [40, 41], conversa: CONVERSA },
    { id: 'm9', em: '2026-11-11', notas: [9], conversa: '' },
  ]);
  const pasta = mkdtempSync(join(tmpdir(), 'cobrancas-'));
  const par = parDaEquipe(Buffer.alloc(32, 7));
  writeFileSync(join(pasta, 'equipe.json'), JSON.stringify({ versao: 1, chave: par.publicaBruta.toString('base64') }));
  mkdirSync(join(pasta, 'dados/privado'), { recursive: true });
  const selarLista = (l) => {
    writeFileSync(join(pasta, 'lista.json'), JSON.stringify(l));
    return execFileSync('node', [fileURLToPath(new URL('../scripts/cobrancas.mjs', import.meta.url)), 'selar', 'lista.json', 'equipe.json'], { cwd: pasta, encoding: 'utf8' });
  };
  assert.match(selarLista(lista), /2 cobranças de 3 notas/);
  selarLista({ lidoAte: '2026-12-06', cobrancas: [{ ...lista.cobrancas[0], notas: [40, 41], resposta: '2026-11-12T12:00:00Z' }] });
  const arquivos = readdirSync(join(pasta, 'dados/privado')).sort((a, b) => a.length - b.length);
  assert.equal(arquivos.length, 2, 'o segundo lote do dia não apaga o primeiro');
  const partes = arquivos.map((a) => gunzipSync(abrir(readFileSync(join(pasta, 'dados/privado', a)), par)).toString('utf8'));
  assert.doesNotMatch(partes.join(), /exemplo\.com|segredo|valor/);
  const junto = juntarLotes(partes.map((p) => JSON.parse(p)));
  assert.equal(junto.lidoAte, '2026-12-06');
  assert.deepEqual(junto.cobrancas.map((c) => [c.id, c.resposta || '']), [['m1', '2026-11-12T12:00:00Z'], ['m9', '']]);
});
