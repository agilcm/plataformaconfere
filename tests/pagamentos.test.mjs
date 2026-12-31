// Pago ou não pago: extrato do Conta Azul, notas que só ele conhece, quem cobrar e o que a equipe marca. Dados inventados.
import assert from 'node:assert/strict';
import test from 'node:test';
import { montarCentral, recadosDosPedidos } from '../src/lib/privado/central.js';
import {
  abrirParciais,
  aReceber,
  dataDoExtrato,
  impedeCobrar,
  juntarArquivos,
  lerExtrato,
  lerValor,
  montarPagamentos,
  notaDoLancamento,
  notasDoExtrato,
  novidades,
  pagamentosPorProcesso,
  pagasPeloPregao,
  prazoDePagamento,
  semLancamento,
  situacaoDaNota,
  situacaoDoLancamento,
  situacaoDoPedido,
  outrasPagas,
  soOQueMudou,
  textoDaCobranca,
} from '../src/lib/privado/pagamentos.js';
import { comOQueAEquipeDisse, lerEmpenhoEscrito, pagamentosDaEquipe } from '../src/lib/privado/pagamentosDaEquipe.js';

const HOJE = '2026-12-29';
const PREF = '11.222.333/0001-81';
const CAMARA = '44.555.666/0001-99';
const CAB = [
  'Data movimento',
  'Identificador do fornecedor/cliente',
  'Nome do fornecedor/cliente',
  'Descrição',
  'Tipo',
  'Origem do lançamento',
  'Valor (R$)',
  'Saldo conta (R$)',
  'Situação',
  'Valor original (R$)',
  'Data de competência',
  'Data original de vencimento',
  'Nota fiscal',
];
const linha = (descricao, situacao, valor, o = {}) => [
  o.movimento || '30/12/2026',
  o.cnpj ?? '11222333000181',
  o.cliente ?? 'VILA INVENTADA PREFEITURA GABINETE',
  descricao,
  o.tipo || 'Receita',
  o.origem || 'Venda',
  situacao === 'Perdido/Desconsiderado' ? 0 : (o.recebido ?? valor),
  9999.99,
  situacao,
  valor,
  o.emitida || '01/09/2026',
  o.vencimento || '01/10/2026',
  o.nf || '',
];
const extrato = (...linhas) => lerExtrato([{ nome: 'Extrato Financeiro', linhas: [CAB, ...linhas] }]);

test('lançamento: número da nota, data e situação do Conta Azul', () => {
  assert.equal(notaDoLancamento('NF 12'), 12);
  assert.equal(notaDoLancamento('NF 13 -Perda'), 13);
  assert.equal(notaDoLancamento('Venda 5 / NF-e:14'), 14);
  assert.equal(notaDoLancamento('Venda 6', 'NFE - 15'), 15);
  assert.equal(notaDoLancamento('Venda 7 / NFS-e:3', 'NFSE - 3'), 0, 'nota de serviço tem outra numeração');
  assert.equal(notaDoLancamento('Ref. a NF nº 1234 - Desconto'), 0, 'nota de fornecedor não é venda');
  assert.equal(notaDoLancamento('Pix recebido: "Fulano de Teste"'), 0);
  assert.deepEqual(['31/10/2025', '2026-01-02T00:00:00', 46023, ''].map(dataDoExtrato), ['2025-10-31', '2026-01-02', '2026-01-01', '']);
  assert.deepEqual(
    ['Conciliado', 'Quitado', 'Em aberto', 'Atrasado', 'Perdido/Desconsiderado', 'Transferido', 'Cancelado'].map(situacaoDoLancamento),
    ['pago', 'pago', 'aberto', 'aberto', 'perda', '', ''],
  );
});

test('extrato: só as notas de venda entram; o resto do banco fica de fora', () => {
  const e = extrato(
    linha('Venda 1 / NF-e:10', 'Conciliado', 100, { movimento: '20/09/2026', nf: 'NFE - 10' }),
    linha('NF 11', 'Em aberto', 50.5),
    linha('NF 12 -Perda', 'Perdido/Desconsiderado', 30, { cnpj: null, cliente: null }),
    linha('Venda 7', 'Em aberto', 56.2),
    linha('Venda 8 / NFS-e:3', 'Conciliado', 900),
    linha('Pix recebido: "Fulana de Teste"', 'Conciliado', 700, { origem: 'Lançamento Financeiro' }),
    linha('Aporte', 'Quitado', 5000, { origem: 'Lançamento Financeiro' }),
    linha('NF 9999 fornecedor', 'Conciliado', 80, { tipo: 'Despesa' }),
    linha('NF 13', 'Transferido', 10),
  );
  assert.deepEqual(
    e.notas.map((n) => [n.numero, n.situacao, n.valor, n.recebido, n.pagoEm]),
    [
      [10, 'pago', 100, 100, '2026-09-20'],
      [11, 'aberto', 50.5, 0, ''],
      [12, 'perda', 30, 0, ''],
    ],
  );
  assert.deepEqual(e.semNota, [{ venda: 7, valor: 56.2, vencimento: '2026-10-01', emitida: '2026-09-01', cnpj: PREF, cliente: 'VILA INVENTADA PREFEITURA GABINETE' }]);
  assert.doesNotMatch(JSON.stringify(e), /Fulana|Aporte|9999\.99|5000/, 'nem pessoa, nem aporte, nem saldo');
  assert.equal(lerExtrato([{ nome: 'Outra', linhas: [['Data', 'Valor'], ['01/01/2026', 3]] }]), null, 'outra planilha é recusada');
});

test('extrato: parcelas da mesma nota e os dois arquivos do mesmo dia', () => {
  const [n] = extrato(linha('NF 20', 'Conciliado', 60, { movimento: '10/10/2026' }), linha('NF 20', 'Em aberto', 40)).notas;
  assert.deepEqual([n.situacao, n.valor, n.recebido, n.falta], ['parte', 100, 60, 40]);
  const j = juntarArquivos([extrato(linha('NF 21', 'Em aberto', 10), linha('NF 22', 'Em aberto', 5)), extrato(linha('NF 21', 'Conciliado', 10, { movimento: '05/12/2026' })), null], '2026-12-29T12:00:00Z');
  assert.deepEqual(
    j.notas.map((x) => [x.numero, x.situacao]),
    [
      [21, 'pago'],
      [22, 'aberto'],
    ],
  );
  // recebida em partes: uma parcela em cada arquivo, e o que falta continua a receber
  const partes = (paga, aberta) => juntarArquivos([extrato(aberta), extrato(paga)], '2026-12-29T12:00:00Z').notas[0];
  const duas = partes(linha('NF 23', 'Conciliado', 60, { movimento: '10/10/2026' }), linha('NF 23', 'Em aberto', 40));
  assert.deepEqual([duas.situacao, duas.valor, duas.recebido, duas.falta], ['parte', 100, 60, 40]);
  // a que já veio em partes num arquivo só fica paga quando o outro diz que entrou tudo
  const emPartes = extrato(linha('NF 24', 'Conciliado', 60, { movimento: '10/10/2026' }), linha('NF 24', 'Em aberto', 40));
  const com = (...linhas) => juntarArquivos([emPartes, extrato(...linhas)], '2026-12-29T12:00:00Z').notas[0].situacao;
  assert.deepEqual([com(linha('NF 24', 'Conciliado', 60, { movimento: '10/10/2026' })), com(linha('NF 24', 'Conciliado', 100, { movimento: '20/12/2026' }))], ['parte', 'pago']);
});

const em = (d, ...linhas) => juntarArquivos([extrato(...linhas)], `${d}T12:00:00.000Z`);

test('vale o mais novo: extrato publicado, o importado no site e a nota marcada à mão', () => {
  const velho = em('2026-12-01', linha('NF 30', 'Em aberto', 100), linha('NF 31', 'Em aberto', 200), linha('Venda 5', 'Em aberto', 9));
  const novo = em('2026-12-20', linha('NF 30', 'Conciliado', 100, { movimento: '15/12/2026' }));
  const marcas = new Map([
    [30, { pago: '2026-12-02', em: '2026-12-02T10:00:00.000Z', por: 'Allan' }], // mais velha que o extrato novo: vale o extrato
    [31, { pago: '2026-12-28', em: '2026-12-28T10:00:00.000Z', por: 'Allan' }],
  ]);
  const p = montarPagamentos([novo, null, velho], marcas);
  assert.equal(p.em, '2026-12-20T12:00:00.000Z');
  assert.deepEqual([p.notas.get(30).pagoEm, p.notas.get(30).aMao], ['2026-12-15', undefined]);
  assert.deepEqual([p.notas.get(31).situacao, p.notas.get(31).pagoEm, p.notas.get(31).aMao, p.notas.get(31).recebido], ['pago', '2026-12-28', true, 200]);
  assert.deepEqual(p.semNota, [], 'a venda sem nota é a do extrato mais novo');
  // o extrato seguinte ainda diz em aberto (ninguém deu baixa no Conta Azul): a nota volta para a lista
  assert.equal(montarPagamentos([velho, em('2026-12-29', linha('NF 31', 'Em aberto', 200))], marcas).notas.get(31).situacao, 'aberto');
  assert.deepEqual(montarPagamentos([null, undefined]), { em: '', notas: new Map(), semNota: [] });

  const n = novidades(em('2026-12-29', linha('NF 31', 'Conciliado', 200), linha('NF 32', 'Em aberto', 7)), montarPagamentos([velho]));
  assert.deepEqual([n.pagas, n.valorPago, n.novas, n.faltaram], [[31], 200, [32], [30]]);
  assert.deepEqual(
    soOQueMudou(em('2026-12-29', linha('NF 30', 'Em aberto', 100), linha('NF 31', 'Conciliado', 200)), montarPagamentos([velho])).notas.map((x) => x.numero),
    [31],
    'para a planilha da equipe vai só o que mudou',
  );
});

test('pago parcialmente à mão: quanto entrou vem cifrado, falta o resto, e o extrato que ainda diz em aberto não apaga a marca', async () => {
  const velho = em('2026-12-01', linha('NF 33', 'Em aberto', 100));
  const fechadas = new Map([
    [33, { pago: '2026-12-10', em: '2026-12-10T10:00:00.000Z', por: 'Allan', cofre: 'x33' }],
    [34, { pago: '2026-12-10', em: '2026-12-10T10:00:00.000Z', por: '', cofre: 'estragado' }],
    [35, { pago: '2026-12-10', em: '2026-12-10T10:00:00.000Z', por: '' }],
  ]);
  const marcas = await abrirParciais(fechadas, async (c) => (c === 'x33' ? { recebido: 40 } : Promise.reject(new Error('outra chave'))));
  const n = { numero: 33, emissao: '2026-11-01', total: 100 };
  const s = situacaoDaNota(n, montarPagamentos([velho], marcas), '2026-12-29');
  assert.deepEqual([s.id, s.texto, s.falta, s.recebido, s.pagoEm, s.aMao, s.atrasada], ['parte', 'Pago parcialmente', 60, 40, '2026-12-10', true, true]);
  assert.match(s.detalhe, /faltam R\$\s60,00/);
  // sem abrir o valor, continua devendo tudo; a que não está no extrato usa o total da nota
  assert.deepEqual([situacaoDaNota({ ...n, numero: 34 }, montarPagamentos([velho], marcas), '2026-12-29').falta, montarPagamentos([velho], marcas).notas.get(35).situacao], [100, 'pago']);
  // um extrato mais novo que ainda mostra a nota inteira em aberto não sabe da parte que entrou; se ele diz que foi paga, foi paga
  assert.equal(montarPagamentos([em('2026-12-20', linha('NF 33', 'Em aberto', 100))], marcas).notas.get(33).situacao, 'parte');
  assert.equal(montarPagamentos([em('2026-12-20', linha('NF 33', 'Conciliado', 100, { movimento: '18/12/2026' }))], marcas).notas.get(33).situacao, 'pago');
  for (const [texto, valor] of [['1.234,56', 1234.56], ['500', 500], ['R$ 1.500', 1500], ['12.5', 12.5], ['12.50', 12.5], ['1.234.567,8', 1234567.8], ['', 0], ['abc', 0], ['-5', 0]])
    assert.equal(lerValor(texto), valor, texto);
});

const item = (descricao, quantidade, unitario) => ({ descricao, un: 'UN', quantidade, unitario, total: quantidade * unitario });
const nota = (numero, emissao, itens, o = {}) => ({
  numero,
  serie: '1',
  emissao,
  orgao: 'MUNICIPIO DE VILA INVENTADA',
  cnpj: PREF,
  municipio: 'Vila Inventada-MG',
  total: itens.reduce((s, i) => s + i.total, 0),
  obs: '',
  ref: { processo: [], empenho: [], ordem: [], solicitacao: [], pregao: [], parcial: false, ...(o.ref || {}) },
  itens,
  ...(o.nota || {}),
});
const pedido = (id, numero, data, itens, o = {}) => ({
  id,
  orgao: 'Prefeitura Municipal de Vila Inventada',
  cnpj: PREF,
  cidade: 'Vila Inventada',
  documento: { tipo: 'OC', nome: 'Ordem de compra', numero },
  data,
  processo: '',
  modalidade: '',
  ata: '',
  empenho: [],
  solicitacao: '',
  refs: [],
  prazo: null,
  itens,
  total: itens.reduce((s, i) => s + i.total, 0),
  exigencias: [],
  email: { data: `${data}T10:00:00Z`, conversa: id, assunto: '', arquivo: '' },
  ...o,
});

test('a receber: para cobrar, resolver a entrega antes, conferir, e a venda sem nota', () => {
  const pedidos = [
    pedido('p1', '1/2026', '2026-08-01', [item('CANETA AZUL', 10, 5)], { empenho: ['101/2026'] }),
    pedido('p2', '2/2026', '2026-08-02', [item('EXTENSAO 50 M', 2, 150)], { recados: [{ data: '2026-12-18T10:00:00Z', texto: 'A extensão veio errada.', conversa: 'p2' }] }),
    pedido('p3', '3/2026', '2026-08-03', [item('LIXEIRA 20 L', 4, 20)], { cancelado: true }),
    pedido('p4', '4/2026', '2026-08-04', [item('PILHA AA', 7, 8)]),
    pedido('p5', '5/2026', '2026-08-05', [item('TONER 85A', 1, 90)]),
  ];
  const lidas = [
    nota(40, '2026-09-01', [item('CANETA AZUL', 10, 5)], { ref: { ordem: ['1/2026'] } }),
    nota(42, '2026-09-03', [item('LIXEIRA 20 L', 4, 20)], { ref: { ordem: ['3/2026'] } }),
    nota(43, '2026-09-04', [item('TONER 85A', 1, 90)], { ref: { ordem: ['5/2026'] } }),
    nota(44, '2026-09-05', [item('TONER 85A', 1, 90)], { ref: { ordem: ['5/2026'] } }),
    nota(45, '2026-12-20', [item('GRAMPO', 3, 4)], { nota: { cnpj: CAMARA, orgao: 'CAMARA MUNICIPAL DE VILA INVENTADA' } }),
    nota(46, '2026-09-06', [item('COLA', 1, 11)]),
  ];
  const pg = montarPagamentos([
    em(
      HOJE,
      linha('NF 40', 'Em aberto', 50),
      linha('Venda 9 / NF-e:41', 'Em aberto', 300, { emitida: '02/12/2026' }),
      linha('NF 42', 'Em aberto', 80),
      linha('NF 43', 'Conciliado', 90, { movimento: '20/09/2026' }),
      linha('NF 44', 'Em aberto', 90),
      linha('NF 45', 'Em aberto', 12, { cnpj: '44555666000199' }),
      linha('Venda 7', 'Em aberto', 56),
    ),
  ]);
  const soDoExtrato = notasDoExtrato(pg, lidas);
  assert.deepEqual(
    soDoExtrato.map((n) => [n.numero, n.emissao, n.total, n.orgao, n.municipio, n.doExtrato]),
    [[41, '2026-12-02', 300, 'MUNICIPIO DE VILA INVENTADA', 'Vila Inventada-MG', true]],
  );
  const notas = [...lidas, ...soDoExtrato];
  const central = montarCentral([], notas, pedidos, new Date(`${HOJE}T12:00:00-03:00`));
  assert.equal(central.notas.get(41).pedido, 'p2', 'a nota sem os itens liga pelo valor');
  assert.equal(central.pedidos.get('p2').situacao, 'faturado');
  const recados = recadosDosPedidos(pedidos, [], central, notas);
  const r = aReceber({ notas, pedidos, central, pagamentos: pg, recados }, HOJE);
  assert.deepEqual([r.total, r.notas, r.valorCobrar], [532, 5, 62]);
  assert.deepEqual(
    r.cobrar.map((g) => [g.orgao, g.valor, g.notas.map((l) => l.numero), g.atrasadas]),
    [
      ['Prefeitura Municipal de Vila Inventada', 50, [40], 1],
      ['CAMARA MUNICIPAL DE VILA INVENTADA', 12, [45], 0],
    ],
  );
  assert.deepEqual(r.entrega.map((l) => [l.numero, l.porque]), [[41, 'A extensão veio errada.']]);
  assert.deepEqual(r.conferir.map((l) => l.numero), [42, 44]);
  assert.match(r.conferir[0].porque, /cancelou este pedido/);
  assert.match(r.conferir[1].porque, /nota 43/);
  assert.deepEqual(r.semNota.map((v) => [v.venda, v.pedido?.id]), [[7, 'p4']], 'a venda sem nota é o pedido de mesmo valor que está sem nota');
  assert.deepEqual(semLancamento(notas, central, pg, pedidos).map((x) => [x.nota.numero, x.porque]), [[46, '']]);

  const t = textoDaCobranca(r.cobrar[0], (pd) => `OC ${pd.documento.numero}`);
  assert.match(t, /Consta em aberto em nosso controle a nota fiscal abaixo, emitida para a Prefeitura Municipal de Vila Inventada:/);
  assert.match(t, /- NF-e 40, de 01\/09\/2026, R\$\s?50,00 \(OC 1\/2026, empenho 101\/2026\)/);
  assert.doesNotMatch(t, /Total:/, 'com uma nota só, sem total');
});

test('entrega em partes: a nota que ficou para trás, com as outras do pedido já pagas', () => {
  const linhas = [item('BALDE 10 L', 5, 10), item('RODO 40 CM', 4, 12), item('PANO DE CHAO', 10, 3)];
  const pedidos = [pedido('p1', '1/2026', '2026-08-01', linhas), pedido('p2', '2/2026', '2026-08-01', [item('TESOURA', 2, 9), item('REGUA', 3, 4)])];
  const deQual = (n) => ({ ref: { ordem: [n] } });
  const notas = [
    nota(70, '2026-08-10', [linhas[0]], deQual('1/2026')),
    nota(71, '2026-08-20', [linhas[1]], deQual('1/2026')),
    nota(72, '2026-08-25', [linhas[2]], deQual('1/2026')),
    nota(73, '2026-08-10', [item('TESOURA', 2, 9)], deQual('2/2026')),
    nota(74, '2026-12-20', [item('REGUA', 3, 4)], deQual('2/2026')),
  ];
  const pg = montarPagamentos([
    em(
      HOJE,
      linha('NF 70', 'Conciliado', 50, { movimento: '15/08/2026' }),
      linha('NF 71', 'Em aberto', 48),
      linha('NF 72', 'Conciliado', 30, { movimento: '10/09/2026' }),
      linha('NF 73', 'Conciliado', 18, { movimento: '30/08/2026' }),
      linha('NF 74', 'Em aberto', 12),
    ),
  ]);
  const central = montarCentral([], notas, pedidos, new Date(`${HOJE}T12:00:00-03:00`));
  const [g] = aReceber({ notas, pedidos, central, pagamentos: pg }, HOJE).cobrar;
  // a 74 é nova: a outra do pedido foi paga antes de ela existir, e ela não ficou para trás
  assert.deepEqual(g.notas.map((l) => [l.numero, l.irmas, l.porque]), [
    [71, [70, 72], 'as notas 70 e 72, do mesmo pedido, já foram pagas: esta ficou para trás'],
    [74, [], ''],
  ]);
  const t = textoDaCobranca(g, (pd) => `OC ${pd.documento.numero}`);
  assert.match(t, /- NF-e 71, .*\(OC 1\/2026; as notas 70 e 72, do mesmo pedido, já foram pagas\)/);
  assert.match(t, /- NF-e 74, .*\(OC 2\/2026\)/);
  assert.equal(outrasPagas([40]), 'a nota 40, do mesmo pedido, já foi paga');
});

test('situação da nota e do pedido para a tela', () => {
  const pg = montarPagamentos([em(HOJE, linha('NF 50', 'Conciliado', 10, { movimento: '10/10/2026' }), linha('NF 51', 'Em aberto', 20), linha('NF 52', 'Perdido/Desconsiderado', 5), linha('NF 54', 'Em aberto', 7))]);
  const n = (k, e = '2026-10-01') => nota(k, e, [item('X', 1, k)]);
  const s = (k, e) => situacaoDaNota(n(k, e), pg, HOJE);
  assert.deepEqual([s(50).id, s(50).detalhe], ['pago', 'em 10/10/2026']);
  assert.deepEqual([s(51).id, s(51).detalhe, s(51).atrasada, s(51).falta], ['aberto', 'há 89 dias', true, 20]);
  assert.deepEqual([s(54, '2026-12-28').detalhe, s(54, '2026-12-28').atrasada], ['há 1 dia', false], 'até 30 dias da nota não é atraso');
  assert.deepEqual([s(52).id, s(53).id], ['perda', 'sem']);
  assert.equal(situacaoDaNota(n(50), montarPagamentos([]), HOJE), null, 'sem extrato, nada a dizer');
  // emitida no dia do extrato, ou depois: ele não tinha como falar dela, e ela está por receber
  assert.deepEqual([s(60, HOJE).id, s(60, HOJE).detalhe, s(60, HOJE).falta, s(60, HOJE).depoisDoExtrato], ['aberto', 'emitida hoje', 60, true]);
  assert.deepEqual([situacaoDaNota(n(61, '2027-01-02'), pg, '2027-02-20').atrasada, s(51).depoisDoExtrato], [true, undefined]);
  const novas = [n(60, HOJE), n(53)];
  const daCentral = { notas: new Map([60, 53].map((k) => [k, { processos: [], estado: 'valida' }])), pedidos: new Map() };
  assert.deepEqual(semLancamento(novas, daCentral, pg).map((x) => x.nota.numero), [53], 'a nova não é nota esquecida');
  assert.deepEqual([aReceber({ notas: novas, central: daCentral, pagamentos: pg }, HOJE).total, aReceber({ notas: novas, central: daCentral, pagamentos: pg }, HOJE).notas], [60, 1]);
  const porNumero = new Map([50, 51, 52, 53, 54].map((k) => [k, n(k)]));
  const pd = (...k) => situacaoDoPedido(k, porNumero, pg, HOJE);
  assert.equal(pd(), null);
  assert.deepEqual([pd(50).id, pd(51).id, pd(51, 54).id, pd(50, 51).id, pd(50, 52).id], ['pago', 'aberto', 'aberto', 'parte', 'pago']);
  assert.deepEqual([pd(51, 52).id, pd(51, 53).id, pd(51, 53).falta], ['aberto', 'aberto', 20], 'uma em aberto e a outra perdida ou sem lançamento: nada entrou');
  assert.match(pd(50, 51).detalhe, /faltam R\$\s?20,00/);
});

test('por licitação: o que entrou e o que falta; prazo em que o órgão costuma pagar', () => {
  const notas = [60, 61, 62, 63].map((k, i) => nota(k, `2026-0${i + 1}-01`, [item('X', 1, 100)]));
  const pg = montarPagamentos([
    em(HOJE, linha('NF 60', 'Conciliado', 100, { movimento: '11/01/2026' }), linha('NF 61', 'Conciliado', 100, { movimento: '21/02/2026' }), linha('NF 62', 'Conciliado', 100, { movimento: '31/03/2026' }), linha('NF 63', 'Em aberto', 100)),
  ]);
  assert.deepEqual(prazoDePagamento(notas, pg).get('11222333000181'), { dias: 20, notas: 3 });
  const central = {
    notas: new Map([
      [60, { processos: ['a'] }],
      [61, { processos: ['a', 'b'] }],
      [62, { processos: [] }],
      [63, { processos: ['b'] }],
    ]),
    processos: new Map([
      ['a', { itens: [{ ligacoes: [{ tipo: 'nota', numero: 61, total: 25 }] }] }],
      ['b', { itens: [{ ligacoes: [{ tipo: 'nota', numero: 61, total: 75 }] }] }],
    ]),
  };
  const p = pagamentosPorProcesso(notas, central, pg, HOJE);
  assert.deepEqual([p.get('a').recebido, p.get('a').falta], [125, 0]);
  assert.deepEqual([p.get('b').recebido, p.get('b').falta, p.get('b').notasEmAberto], [75, 100, 1]);
});

test('o que a equipe marca: nota paga, cobrança e extrato ficam fora dos editais, do funil e do que foi removido', () => {
  const reg = (edital, o = {}) => ({ etapa: 'pedido', nota: '', por: 'Allan', atualizadoEm: '2026-12-29T10:00:00Z', edital, ...o });
  const p = pagamentosDaEquipe({
    'funil:nota:51': reg({ propostasAte: '2026-12-28' }),
    'funil:nota:52': reg({ propostasAte: '2026-12-28' }, { removido: true }),
    'funil:cobranca:11222333000181': reg({ objeto: 'NF 40, 51' }),
    'funil:extrato': reg({ cofre: 'abc' }, { nota: '2026-12-29T09:00:00Z' }),
    'funil:pedido:x': reg({}),
    'funil:11222333000181': reg({}, { etapa: 'contato' }),
  });
  assert.deepEqual([...p.notas], [[51, { pago: '2026-12-28', em: '2026-12-29T10:00:00Z', por: 'Allan' }]]);
  assert.deepEqual(p.cobrancas.get('11222333000181').notas, [40, 51]);
  assert.deepEqual(p.extrato, { em: '2026-12-29T09:00:00Z', cofre: 'abc' });
});

test('nota fora do extrato: refeita em outra, pedido já faturado, pedido cancelado ou, sem explicação, para conferir', () => {
  const itens = [item('APARADOR DE SOCO', 10, 100), item('BONECO DE TREINO', 1, 700)];
  const notas = [
    nota(70, '2026-09-14', itens),
    nota(71, '2026-09-15', [{ ...itens[0], total: 1000.4 }, itens[1]]), // a 70 refeita, com centavos de diferença
    nota(72, '2026-09-14', [item('DESINFETANTE', 10, 170.04)]), // o mesmo valor, outros itens: não é a 70
    nota(73, '2026-10-01', [item('FLIP CHART', 1, 1099)]),
    nota(74, '2026-10-02', [item('TONER', 1, 34)]),
    nota(75, '2026-10-03', [item('CARTUCHO', 5, 50)]),
    nota(76, '2026-10-04', [item('KIT COM 5 PANOS', 6, 45)]), // foi paga na 78, que escreveu os itens de outro jeito
    nota(78, '2026-10-20', [item('PANO DE PRATO', 30, 9)]),
    nota(79, '2026-10-05', [item('TRENA', 3, 20)]), // o pedido a equipe cancelou na aba Pedidos
  ];
  const pg = montarPagamentos([em(HOJE, linha('NF 71', 'Conciliado', 1700.4), linha('NF 72', 'Conciliado', 1700.4), linha('NF 78', 'Conciliado', 270))]);
  const doPedido = { 75: 'cancelado', 76: 'pano', 78: 'pano', 79: 'trena' };
  const central = {
    notas: new Map(notas.map((n) => [n.numero, { estado: 'valida', pedido: doPedido[n.numero] || '' }])),
    pedidos: new Map([
      ['p', { notas: [71, 72], aMais: [74] }],
      ['pano', { notas: [76, 78], situacao: 'faturado' }],
      ['trena', { notas: [79], situacao: 'cancelado', resolvido: { como: 'cancelado' } }],
    ]),
  };
  assert.deepEqual(
    semLancamento(notas, central, pg, [{ id: 'cancelado', cancelado: true }, { id: 'pano', total: 270 }, { id: 'trena', total: 60 }]).map((x) => [x.nota.numero, x.porque, x.tipo]),
    [
      [70, 'refeita na nota 71', 'refeita'],
      [73, '', ''],
      [74, 'o pedido já está todo nas notas 71 e 72', 'refeita'],
      [75, 'o órgão cancelou o pedido', 'cancelado'],
      [76, 'o pedido já foi pago na nota 78', 'refeita'],
      [79, 'o pedido foi cancelado', 'cancelado'],
    ],
  );
});

test('nota cancelada não se cobra, e de duas notas do mesmo pedido só a mais nova', () => {
  const pedidos = [pedido('p', '90/2026', '2026-05-01', [item('SUPORTE DE COPO', 2, 31.5)])];
  const notas = [
    nota(130, '2026-06-08', [item('SUPORTE PARA COPO', 2, 31.5)], { ref: { ordem: ['90/2026'] } }),
    nota(131, '2026-08-31', [item('SUPORTE COPO', 2, 31.5)], { ref: { ordem: ['90/2026'] } }),
    { ...nota(132, '2026-05-18', [item('BALDE', 5, 12.4)]), cancelado: true },
  ];
  const pg = montarPagamentos([em(HOJE, linha('NF 130', 'Em aberto', 63), linha('NF 131', 'Em aberto', 63), linha('NF 132', 'Em aberto', 62))]);
  assert.equal(situacaoDaNota(notas[2], pg, HOJE), null, 'o extrato ainda mostra em aberto, mas ela foi cancelada');
  const central = montarCentral([], notas, pedidos, new Date(`${HOJE}T12:00:00-03:00`));
  const r = aReceber({ notas, pedidos, central, pagamentos: pg }, HOJE);
  assert.deepEqual([r.notas, r.valorCobrar, r.cobrar[0].notas.map((l) => l.numero)], [2, 63, [131]]);
  assert.deepEqual(r.conferir.map((l) => l.numero), [130]);
  assert.match(r.conferir[0].porque, /nota 131 é do mesmo pedido/);
  assert.deepEqual([...impedeCobrar(r).keys()], [130], 'a que só espera o pagamento não tem nada impedindo');
});

test('o que resolver antes de cobrar: a entrega reclamada e a nota de um pedido que já foi pago em outra', () => {
  const pedidos = [pedido('p', '95/2026', '2026-05-01', [item('CAIXA ORGANIZADORA', 40, 22)])];
  const notas = [
    nota(140, '2026-05-21', [item('CAIXA ORGANIZADORA', 38, 22)], { ref: { ordem: ['95/2026'], empenho: ['95/2026'] } }),
    nota(141, '2026-06-15', [item('CAIXA ORGANIZADORA', 40, 22)], { ref: { ordem: ['95/2026'], empenho: ['95/2026'] } }),
  ];
  const pg = montarPagamentos([em(HOJE, linha('NF 140', 'Em aberto', 836), linha('NF 141', 'Conciliado', 880, { movimento: '24/07/2026' }))]);
  const central = montarCentral([], notas, pedidos, new Date(`${HOJE}T12:00:00-03:00`));
  const r = aReceber({ notas, pedidos, central, pagamentos: pg }, HOJE);
  assert.equal(impedeCobrar(r).get(140).motivo, 'conferir');
  assert.match(impedeCobrar(r).get(140).porque, /já está todo na nota 141, que já foi paga/);
  assert.deepEqual(impedeCobrar({ entrega: [{ numero: 9, motivo: 'entrega', porque: 'Veio o modelo errado.' }], conferir: [] }).get(9), { motivo: 'entrega', porque: 'Veio o modelo errado.' });
  assert.equal(impedeCobrar(null).size, 0);
  // pagas, com tudo do pregão: a 141 sim; a que ainda se espera, não
  const conferem = { notas: new Map([140, 141].map((k) => [k, { conferem: true }])) };
  assert.deepEqual([...pagasPeloPregao(notas, conferem, pg)], [141]);
  assert.deepEqual([...pagasPeloPregao(notas, { notas: new Map([[141, {}]]) }, pg)], []);
});

test('o que a equipe diz de uma nota: cancelada e o empenho escrito à mão', () => {
  assert.deepEqual(
    ['123/2026', '0123 / 26', '123', 'empenho nº 123/2026', 'of 456/2026', 'sem número', ''].map((t) => lerEmpenhoEscrito(t, '2026-03-11')),
    ['123/2026', '123/2026', '123/2026', '123/2026', 'OF 456/2026', '', ''],
  );
  const reg = (edital, o = {}) => ({ etapa: 'pedido', nota: '', por: 'Allan', atualizadoEm: '2026-12-29T10:00:00Z', edital, ...o });
  const p = pagamentosDaEquipe({
    'funil:nf-cancelada:51': reg({}),
    'funil:nf-cancelada:52': reg({}, { removido: true }),
    'funil:nf-empenho:53': reg({ objeto: '123/2026' }),
  });
  assert.deepEqual([[...p.canceladas.keys()], p.empenhos.get(53).empenho], [[51], '123/2026']);
  const notas = [{ numero: 51 }, { numero: 52 }, { numero: 53 }];
  const l = comOQueAEquipeDisse(notas, p);
  assert.deepEqual(l.map((n) => [n.numero, !!n.cancelado, n.empenhoEscrito || '']), [[51, true, ''], [52, false, ''], [53, false, '123/2026']]);
  assert.equal(comOQueAEquipeDisse(notas, pagamentosDaEquipe({})), notas);
});
