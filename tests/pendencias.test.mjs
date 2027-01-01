// Pendências da semana e do mês (dados inventados)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { textoSemana } from '../scripts/avisos-licitacoes.mjs';
import { abrir, juntarLotes, parDaEquipe } from '../scripts/equipe.mjs';
import { idDaPendencia, limparPendencias } from '../scripts/pendencias.mjs';
import { retornosDoFunil } from '../src/lib/funilAviso.js';
import { daVespera, deHoje, montarAgenda } from '../src/lib/privado/agenda.js';
import { linhasDaSemana, montarPendencias, pendenciasAbertas, pendenciasFeitas, PREFIXO_PENDENCIA, retornosPorDia } from '../src/lib/privado/pendencias.js';

const hoje = '2027-03-10'; // quarta
const agora = new Date('2027-03-10T09:00:00-03:00');
const pedido = (id, numero, orgao = 'Prefeitura Municipal de Vila Exemplo', total = 100) => ({ id, orgao, total, documento: { tipo: 'OF', numero } });
const compromisso = (e) => ({ orgao: 'Prefeitura Municipal de Vila Teste', processo: '7/2027', detalhe: '', link: '', atrasado: false, chave: 'c', ...e });

test('pendências: o que venceu, o que vence na semana, no mês e o que não tem data', () => {
  const anotadas = [
    { id: 'a', titulo: 'Responder a notificação', ate: '2027-03-01' },
    { id: 'b', titulo: 'Pagar a guia', ate: '2027-03-10', valor: 55 },
    { id: 'c', titulo: 'Renovar o plano', ate: '2027-03-17' },
    { id: 'd', titulo: 'Mandar o inventário', ate: '2027-04-09' },
    { id: 'e', titulo: 'Trocar a senha' },
    { id: 'f', titulo: 'Longe demais', ate: '2027-06-01' },
  ];
  const agenda = [
    compromisso({ tipo: 'disputa', dia: '2027-03-12', data: '2027-03-12T09:30:00-03:00', titulo: 'Disputa no portal' }),
    compromisso({ tipo: 'disputa', dia: '2027-03-15', data: '2027-03-15T12:00:00-03:00', titulo: 'O processo volta' }),
    // o prazo do portal que passou não tem mais o que fazer
    compromisso({ tipo: 'prazo', dia: '2027-03-09', data: '2027-03-09T10:00:00-03:00', titulo: 'Documentos complementares', atrasado: true }),
    compromisso({ tipo: 'ata', dia: '2027-04-01', data: '2027-04-01T12:00:00-03:00', titulo: 'Ata vence' }),
    compromisso({ tipo: 'tarefa', dia: '2027-03-17', data: '2027-03-17T12:00:00-03:00', titulo: 'Renovar o plano', chave: 'c' }),
  ];
  const contas = [
    { id: 'cobrar', quando: 'ja', titulo: 'Cobrar 3 notas', valor: 900 },
    { id: 'notas', quando: 'sem-data', titulo: 'Acertar 2 notas' },
  ];
  const l = montarPendencias({ agenda, anotadas, contas }, hoje);
  assert.deepEqual(
    l.map((p) => [p.quando, p.dia, p.hora, p.titulo]),
    [
      ['ja', '2027-03-01', '', 'Responder a notificação'],
      ['ja', '', '', 'Cobrar 3 notas'],
      ['semana', '2027-03-10', '', 'Pagar a guia'],
      ['semana', '2027-03-12', '09:30', 'Disputa no portal'],
      ['semana', '2027-03-15', '', 'O processo volta'],
      ['semana', '2027-03-17', '', 'Renovar o plano'],
      ['mes', '2027-04-01', '', 'Ata vence'],
      ['mes', '2027-04-09', '', 'Mandar o inventário'],
      ['sem-data', '', '', 'Trocar a senha'],
      ['sem-data', '', '', 'Acertar 2 notas'],
    ],
  );
  assert.equal(l.find((p) => p.titulo === 'Disputa no portal').orgao, 'Prefeitura Municipal de Vila Teste, processo 7/2027');
  assert.deepEqual(montarPendencias({}, hoje), []);
});

test('pendências: o lembrete da mesma guia não vira outra linha; guia diferente, outro vencimento ou outro valor, sim', () => {
  const orgao = 'Contabilidade Exemplo';
  const guia = { id: 'g1', titulo: 'Pagar a guia do Imposto XY de entrada', ate: '2027-03-15', orgao, detalhe: 'primeiro aviso' };
  const lembrete = { id: 'g2', titulo: 'Pagar a guia de imposto XY Entrada', ate: '2027-03-15', orgao, detalhe: 'ainda não foi aberta' };
  const outras = [
    { id: 'g3', titulo: 'Pagar a guia do Imposto XY', ate: '2027-03-15', orgao },
    { id: 'g4', titulo: 'Pagar a guia do Imposto XY de entrada', ate: '2027-04-15', orgao },
    { id: 'g5', titulo: 'Pagar a guia do Imposto XY de entrada', ate: '2027-03-15', orgao: 'Outro remetente' },
    { id: 'g6', titulo: 'Pagar a guia do Imposto XY de entrada', ate: '2027-03-15', orgao, valor: 80 },
  ];
  const ids = (l) => l.map((p) => p.id);
  assert.deepEqual(ids(pendenciasAbertas([guia, lembrete, ...outras])), ['g2', 'g3', 'g4', 'g5', 'g6'], 'fica o aviso mais novo');
  // quem marca uma como feita resolve o lembrete também, antes ou depois dele
  const feita = (id) => new Map([[id, { em: '', por: '' }]]);
  assert.deepEqual(ids(pendenciasAbertas([guia, lembrete], feita('g1'))), []);
  assert.deepEqual(ids(pendenciasAbertas([guia, lembrete], feita('g2'))), []);
  assert.deepEqual(ids(pendenciasAbertas([guia, ...outras], feita('g1'))), ['g3', 'g4', 'g5', 'g6']);
  // sem data, a que voltou meses depois é outra: aparece, mesmo com a antiga feita
  const semData = [
    { id: 's1', titulo: 'Renovar o plano', orgao },
    { id: 's2', titulo: 'Renovar o plano', orgao },
  ];
  assert.deepEqual(ids(pendenciasAbertas(semData)), ['s2']);
  assert.deepEqual(ids(pendenciasAbertas(semData, feita('s1'))), ['s2']);
});

test('pendências: entregas do mesmo órgão e prazo numa linha, e a anotada que dá a data de um pedido', () => {
  const abertos = [
    pedido('0000000000000001', '10'),
    pedido('0000000000000002', '11'),
    pedido('0000000000000003', '12', 'Câmara Municipal de Vila Teste', 30),
    pedido('0000000000000004', '13'),
  ];
  const agenda = [compromisso({ tipo: 'entrega', dia: '2027-03-12', data: '2027-03-12T12:00:00-03:00', chave: '0000000000000003', titulo: 'Entregar OF 12' })];
  const falta = (pd) => (pd.id.endsWith('2') ? 40 : pd.total);
  let l = montarPendencias({ agenda, abertos, falta }, hoje);
  assert.deepEqual(
    l.map((p) => [p.quando, p.dia, p.titulo, p.valor, p.detalhe, p.pedidos.length]),
    [
      ['ja', '', 'Entregar 3 pedidos', 240, 'OF 10, OF 11 e OF 13.', 3],
      ['semana', '2027-03-12', 'Entregar OF 12', 30, '', 1],
    ],
  );
  // o órgão só recebe a partir do dia 15: a anotada leva os pedidos com ela
  const anotada = { id: 'x', titulo: 'Entregar em Vila Exemplo', ate: '2027-03-15', detalhe: 'Só recebe depois do recesso.', pedidos: ['0000000000000001', '0000000000000002'] };
  l = montarPendencias({ agenda, abertos, falta, anotadas: [anotada] }, hoje);
  assert.deepEqual(
    l.map((p) => [p.titulo, p.valor, p.detalhe]),
    [
      ['Entregar OF 13', 100, ''],
      ['Entregar OF 12', 30, ''],
      ['Entregar em Vila Exemplo', 140, 'Só recebe depois do recesso. OF 10 e OF 11.'],
    ],
  );
});

test('pendências: a feita sai (no site ou num lote novo) e a dos pedidos sai com o último deles', () => {
  const anotadas = [
    { id: 'a', titulo: 'Uma' },
    { id: 'b', titulo: 'Duas' },
    { id: 'c', feita: '2027-03-09' },
    { id: 'd', titulo: 'Entregar', pedidos: ['p1', 'p2'] },
    { id: 'e', titulo: 'Entregar outro', pedidos: ['p3'] },
  ];
  const editais = {
    [`${PREFIXO_PENDENCIA}a`]: { etapa: 'pedido', atualizadoEm: '2027-03-10T10:00:00Z', por: 'Equipe' },
    // desfeita: volta para a lista
    [`${PREFIXO_PENDENCIA}b`]: { etapa: 'pedido', removido: true },
    'funil:pedido:zz': { etapa: 'pedido', nota: 'entregue' },
  };
  const feitas = pendenciasFeitas(editais);
  assert.deepEqual([...feitas], [['a', { em: '2027-03-10T10:00:00Z', por: 'Equipe' }]]);
  const abertas = pendenciasAbertas(anotadas, feitas, new Set(['p2']));
  assert.deepEqual(
    abertas.map((p) => [p.id, p.pedidos]),
    [
      ['b', undefined],
      ['d', ['p2']],
    ],
  );
  // enquanto não se sabe quais pedidos estão abertos, não esconde nada
  assert.equal(pendenciasAbertas(anotadas, feitas).length, 3);
  assert.deepEqual(pendenciasAbertas(undefined), []);
});

test('pendências: retornos da prospecção, com as mesmas etapas do lembrete do Telegram', () => {
  const r = (etapa, propostasAte, extra = {}) => ({ etapa, edital: { propostasAte, titulo: 'EMPRESA TESTE' }, ...extra });
  const funil = {
    'funil:00000000000101': r('contato', '2027-03-10'),
    'funil:00000000000102': r('respondeu', '2027-03-10'),
    'funil:00000000000103': r('fechou', '2027-03-10'),
    'funil:00000000000104': r('naoquis', '2027-03-08'),
    'funil:00000000000105': r('reuniao', '2027-03-08'),
    'funil:00000000000106': r('contato', '2027-03-10', { removido: true }),
    'funil:00000000000107': r('diagnostico', null),
  };
  assert.deepEqual(retornosPorDia(funil), [
    ['2027-03-08', 1],
    ['2027-03-10', 2],
  ]);
  const doTelegram = retornosDoFunil(funil, hoje);
  assert.deepEqual([doTelegram.atrasados.length, doTelegram.hoje.length], [1, 2]);
  // a marca de "feito" não é uma empresa do funil
  assert.equal(retornosDoFunil({ [`${PREFIXO_PENDENCIA}a`]: { etapa: 'pedido', edital: { propostasAte: hoje } } }, hoje).noFunil.size, 0);
  assert.deepEqual(
    montarPendencias({ funil }, hoje).map((p) => [p.quando, p.titulo, p.abrir]),
    [
      ['ja', 'Dar retorno a 1 empresa da prospecção', 'funil'],
      ['semana', 'Dar retorno a 2 empresas da prospecção', 'funil'],
    ],
  );
});

test('pendências: na agenda e no Telegram, até o dia; a vencida fica no Painel e no resumo da semana', () => {
  const pendencias = [
    { id: 'a', titulo: 'Já venceu', ate: '2027-03-09' },
    { id: 'b', titulo: 'É hoje', ate: '2027-03-10', link: 'https://mail.google.com/mail/#all/1' },
    { id: 'c', titulo: 'É amanhã', ate: '2027-03-11', hora: '08:30', orgao: 'Câmara Municipal de Vila Teste' },
    { id: 'd', titulo: 'Sem data' },
  ];
  const ag = montarAgenda({ pendencias }, agora);
  assert.deepEqual(
    ag.map((e) => [e.tipo, e.dia, e.titulo, e.data]),
    [
      ['tarefa', '2027-03-10', 'É hoje', '2027-03-10T12:00:00-03:00'],
      ['tarefa', '2027-03-11', 'É amanhã', '2027-03-11T08:30:00-03:00'],
    ],
  );
  assert.deepEqual(
    [...deHoje(ag, hoje, agora), ...daVespera(ag, hoje)].map((e) => e.titulo),
    ['É hoje', 'É amanhã'],
  );
  const linhas = linhasDaSemana(pendencias, hoje);
  assert.deepEqual(linhas, [
    { quando: 'venceu em 09/03', texto: 'Já venceu' },
    { quando: 'até 10/03', texto: 'É hoje' },
    { quando: 'até 11/03', texto: 'É amanhã · Câmara Municipal de Vila Teste' },
    { quando: '', texto: 'Sem data' },
  ]);
  const t = textoSemana({ pendencias: linhas });
  assert.match(t, /<b>Pendências da semana<\/b>\n• <b>venceu em 09\/03<\/b>: Já venceu\n/);
  assert.match(t, /• Sem data/);
  assert.equal(textoSemana({ pendencias: [] }), '');
});

test('pendências: o lote leva só os campos da central, com id que não muda, e recusa data que não existe', () => {
  const [p] = limparPendencias([
    {
      chave: 'guia',
      titulo: '  Pagar   a guia ',
      ate: '2027-03-15',
      hora: '25h',
      valor: '12.5',
      link: 'javascript:alert(1)',
      pedidos: ['0123456789abcdef', 'x'],
      quem: 'não vai',
    },
  ]);
  assert.deepEqual(p, { id: idDaPendencia('guia'), titulo: 'Pagar a guia', ate: '2027-03-15', valor: 12.5, pedidos: ['0123456789abcdef'] });
  assert.match(p.id, /^[0-9a-f]{16}$/);
  assert.throws(() => limparPendencias([{ titulo: 'X', ate: '2027-02-30' }]), /não existe/);
  assert.throws(() => limparPendencias([{ ate: '2027-02-28' }]), /sem título/);
});

test('pendências: sela para a equipe, não repete o e-mail já lido, e a feita num lote novo sai da lista', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'pendencias-'));
  const par = parDaEquipe(Buffer.alloc(32, 7));
  writeFileSync(join(pasta, 'equipe.json'), JSON.stringify({ versao: 1, chave: par.publicaBruta.toString('base64') }));
  mkdirSync(join(pasta, 'dados/privado'), { recursive: true });
  const rodar = (...args) => execFileSync('node', [fileURLToPath(new URL('../scripts/pendencias.mjs', import.meta.url)), ...args], { cwd: pasta, encoding: 'utf8' });
  const lista = [
    { chave: 'm1', mensagem: ['m1', 'm2'], titulo: 'Pagar a guia de teste', ate: '2027-03-15' },
    { chave: 'plano', titulo: 'Renovar o plano', sobre: ['0123456789abcdef', 'x'] },
  ];
  writeFileSync(join(pasta, 'lista.json'), JSON.stringify(lista));
  assert.equal(rodar('visto', 'm1', 'm3'), 'm1\nm3\n');
  const saida = rodar('selar', 'lista.json', 'equipe.json');
  assert.match(saida, /2 pendências, \d+ bytes/);
  assert.doesNotMatch(saida, /guia|plano/, 'o log é público');
  assert.equal(rodar('visto', 'm1', 'm2', 'm3'), 'm3\n');
  writeFileSync(join(pasta, 'lista.json'), JSON.stringify([lista[0]]));
  assert.match(rodar('selar', 'lista.json', 'equipe.json'), /nada selado/);
  assert.doesNotMatch(readFileSync(join(pasta, 'dados/privado/pendencias-lidas.json'), 'utf8'), /"m1"|guia/);
  const lotes = () =>
    readdirSync(join(pasta, 'dados/privado'))
      .filter((a) => a.endsWith('.equipe'))
      .sort((a, b) => a.length - b.length)
      .map((a) => JSON.parse(gunzipSync(abrir(readFileSync(join(pasta, 'dados/privado', a)), par)).toString('utf8')));
  assert.deepEqual(lotes()[0].pendencias[1], { id: idDaPendencia('plano'), titulo: 'Renovar o plano', sobre: ['0123456789abcdef'] });
  // a mesma chave num lote novo dá por feita
  const feito = { ...lotes()[0], pendencias: [{ id: idDaPendencia('plano'), feita: hoje }] };
  assert.deepEqual(
    pendenciasAbertas(juntarLotes([lotes()[0], feito]).pendencias).map((p) => p.titulo),
    ['Pagar a guia de teste'],
  );
  assert.throws(() => rodar('outra'), /visto <id>/);
});
