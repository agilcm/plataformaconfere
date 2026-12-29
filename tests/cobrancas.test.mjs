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
import { cobrancasDoGrupo, cobrancasPorNota, comoCobrou, ligarCobrancas, ultimaCobranca } from '../src/lib/privado/cobrancas.js';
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

// a central de mentira: dois pedidos da prefeitura (um deles em duas notas), um da câmara da mesma cidade e um de outra cidade
const PREF = 'Prefeitura Municipal de Vila Teste';
const CAMARA = 'Câmara Municipal de Vila Teste';
const pedido = (id, orgao, cidade, tipo, numero, empenho, conversa) => ({ id, orgao, cidade, documento: { tipo, numero }, empenho, solicitacao: '', email: { conversa } });
const nota = (numero, orgao, municipio, o = {}) => ({ numero, orgao, municipio, emissao: '2026-10-01', total: 10, ref: { empenho: [], ordem: [], solicitacao: [] }, ...o });
const DADOS = {
  pedidos: [
    pedido('p1', PREF, 'Vila Teste', 'OC', '701/2026', ['801/2026'], CONVERSA),
    pedido('p2', PREF, 'Vila Teste', 'OF', '43210', ['802/2026'], 'bbbbbbbbbbbb2222'),
    pedido('p3', CAMARA, 'Vila Teste', 'AF', '701/2026', ['701/2026'], 'cccccccccccc3333'),
    pedido('p4', 'Prefeitura Municipal de Outra Vila', 'Outra Vila', 'AF', '801/2026', ['801/2026'], 'dddddddddddd4444'),
  ],
  notas: [
    nota(60, 'MUNICIPIO DE VILA TESTE', 'Vila Teste-MG'),
    nota(61, 'MUNICIPIO DE VILA TESTE', 'Vila Teste-MG'),
    nota(62, 'MUNICIPIO DE VILA TESTE', 'Vila Teste-MG', { ref: { empenho: ['0802/2026'], ordem: [], solicitacao: [] } }),
    nota(63, 'CAMARA MUNICIPAL DE VILA TESTE', 'Vila Teste-MG'),
    nota(64, 'MUNICIPIO DE OUTRA VILA', 'Outra Vila-MG'),
    nota(65, 'MUNICIPIO DE VILA TESTE', 'Vila Teste-MG', { emissao: '2026-12-20' }),
    nota(66, 'MUNICIPIO DE VILA TESTE', 'Vila Teste-MG', { cancelado: true }),
    nota(67, 'MUNICIPIO DE VILA TESTE', 'Vila Teste-MG'),
  ],
  central: { pedidos: new Map([['p1', { notas: [60, 61] }], ['p2', { notas: [62] }], ['p3', { notas: [63] }], ['p4', { notas: [64] }]]) },
  pagamentos: {
    notas: new Map([
      [60, { situacao: 'aberto' }],
      [61, { situacao: 'pago', pagoEm: '2026-11-05' }],
      [62, { situacao: 'pago', pagoEm: '2026-12-01' }],
      [63, { situacao: 'aberto' }],
      [64, { situacao: 'aberto' }],
      [65, { situacao: 'aberto' }],
      [66, { situacao: 'aberto' }],
      [67, { situacao: 'perda' }],
    ]),
  },
};
const ligar = (c, o = {}) => ligarCobrancas([{ id: 'x', em: '2026-11-10T13:00:00Z', conversa: '', notas: [], ...c }], { ...DADOS, ...o });
const notasDe = (c) => ligar(c).ligadas[0]?.notas || [];

test('o e-mail de cobrança vai para as notas que estavam em aberto no dia', () => {
  // respondido na conversa do pedido, sem dizer número nenhum: a 61 já tinha sido paga
  assert.deepEqual(notasDe({ conversa: CONVERSA }), [60]);
  // pelo documento ou pelo empenho citado, com ou sem o ano; a 62 foi paga depois da cobrança
  assert.deepEqual(notasDe({ refs: ['OC 701/2026'], orgao: PREF }), [60]);
  assert.deepEqual(notasDe({ refs: ['EMPENHO 802'], orgao: PREF }), [62]);
  assert.deepEqual(notasDe({ refs: ['OF 43210'] }), [62], 'sem o órgão, o número que é de um lugar só basta');
  // o mesmo número em dois lugares: só com o órgão, e a câmara não é a prefeitura
  assert.deepEqual(notasDe({ refs: ['801/2026'] }), []);
  assert.deepEqual(notasDe({ refs: ['801/2026'], orgao: 'Prefeitura Municipal de Outra Vila' }), [64]);
  assert.deepEqual(notasDe({ refs: ['701/2026'], orgao: CAMARA }), [63]);
  // "as notas em aberto": as do órgão naquele dia, sem a que veio depois (65), a cancelada (66) e a perda (67)
  assert.deepEqual(notasDe({ todas: true, orgao: PREF }), [60, 62]);
  // a nota dita pelo número vale mais que a conversa; a que a central ainda não leu também entra
  assert.deepEqual(notasDe({ notas: [62, 99], conversa: CONVERSA }), [62, 99]);
});

test('o e-mail que não dá em nota em aberto aparece como solto, com o motivo; a resposta sai dos alertas', () => {
  const r = ligar({ notas: [61], conversa: CONVERSA, orgao: PREF });
  assert.deepEqual([r.ligadas.length, r.soltas], [0, [{ dia: '2026-11-10', link: `https://mail.google.com/mail/u/0/#all/${CONVERSA}`, orgao: PREF, pagas: [61] }]]);
  assert.deepEqual(ligar({ conversa: 'eeeeeeeeeeee5555' }).soltas[0].pagas, []);
  const alertas = [
    { conversa: CONVERSA, data: '2026-11-01T10:00:00Z' },
    { conversa: CONVERSA, data: '2026-11-15T10:00:00Z' },
    { conversa: CONVERSA, data: '2026-11-12T10:00:00Z' },
    { conversa: 'bbbbbbbbbbbb2222', data: '2026-11-11T10:00:00Z' },
  ];
  assert.equal(ligar({ conversa: CONVERSA }, { alertas }).ligadas[0].resposta, '2026-11-12T10:00:00Z', 'o primeiro e-mail do órgão depois da cobrança');
  assert.equal(ligar({ conversa: CONVERSA, resposta: '2026-11-11' }, { alertas }).ligadas[0].resposta, '2026-11-11');
  // antes de a central abrir, nada quebra
  assert.deepEqual(ligarCobrancas(undefined, {}), { ligadas: [], soltas: [] });
  assert.equal(ligarCobrancas([{ em: '2026-11-10', notas: [40] }]).ligadas[0].notas[0], 40);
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
  // o que o leitor de e-mails manda quando não sabe a nota: números de documento e o órgão, sem e-mail nem telefone de ninguém
  assert.deepEqual(limparCobrancas([{ mensagem: 'm5', em: '2026-11-11', refs: ['oc nº 0123/26', 'Empenho 456', '789/2026', '123.456.789-00', 'alguem@exemplo.com.br'], orgao: 'Prefeitura de Vila Teste (32) 99999-1234', todas: 'sim' }]), [
    { id: 'm5', em: '2026-11-11', notas: [], conversa: '', refs: ['OC 0123/26', 'EMPENHO 456', '789/2026'], orgao: 'Prefeitura de Vila Teste [telefone]' },
  ]);
  assert.deepEqual(limparCobrancas([{ mensagem: 'm6', em: '2026-11-11', todas: true }]), [], 'sem o órgão, "todas" não diz nada');
  const pasta = mkdtempSync(join(tmpdir(), 'cobrancas-'));
  const par = parDaEquipe(Buffer.alloc(32, 7));
  writeFileSync(join(pasta, 'equipe.json'), JSON.stringify({ versao: 1, chave: par.publicaBruta.toString('base64') }));
  mkdirSync(join(pasta, 'dados/privado'), { recursive: true });
  const rodar = (...args) => execFileSync('node', [fileURLToPath(new URL('../scripts/cobrancas.mjs', import.meta.url)), ...args], { cwd: pasta, encoding: 'utf8' });
  const selarLista = (l) => {
    writeFileSync(join(pasta, 'lista.json'), JSON.stringify(l));
    return rodar('selar', 'lista.json', 'equipe.json');
  };
  assert.equal(rodar('visto', 'm1', 'm9'), 'm1\nm9\n');
  assert.match(selarLista(lista), /2 cobranças, \d+ bytes/);
  assert.equal(rodar('visto', 'm1', 'm9', 'm10'), 'm10\n', 'o leitor só abre os que ainda não anotou');
  assert.match(selarLista(lista), /Nenhuma cobrança nova \(2 já anotadas\)/);
  selarLista({ lidoAte: '2026-12-06', cobrancas: [{ ...lista.cobrancas[0], notas: [40, 41], resposta: '2026-11-12T12:00:00Z' }] });
  assert.doesNotMatch(readFileSync(join(pasta, 'dados/privado/cobrancas-lidas.json'), 'utf8'), /m1|m9|aaaabbbb/, 'no repositório aberto, só o resumo do id');
  const arquivos = readdirSync(join(pasta, 'dados/privado'))
    .filter((a) => a.endsWith('.equipe'))
    .sort((a, b) => a.length - b.length);
  assert.equal(arquivos.length, 2, 'o segundo lote do dia não apaga o primeiro');
  const partes = arquivos.map((a) => gunzipSync(abrir(readFileSync(join(pasta, 'dados/privado', a)), par)).toString('utf8'));
  assert.doesNotMatch(partes.join(), /exemplo\.com|segredo|valor/);
  const junto = juntarLotes(partes.map((p) => JSON.parse(p)));
  assert.equal(junto.lidoAte, '2026-12-06');
  assert.deepEqual(junto.cobrancas.map((c) => [c.id, c.resposta || '']), [['m1', '2026-11-12T12:00:00Z'], ['m9', '']]);
});
