// Agenda da licitação e textos dos avisos do Telegram (dados sintéticos)
import assert from 'node:assert/strict';
import test from 'node:test';
import { daVespera, montarAgenda, proximoDiaUtil } from '../src/lib/privado/agenda.js';
import { atasVencendo, textoAtas, textoVespera } from '../scripts/avisos-licitacoes.mjs';

const agora = new Date('2026-12-18T10:00:00-03:00'); // sexta-feira
const disputas = [
  {
    chave: 'id:900002',
    orgao: 'Prefeitura Municipal de Vila Teste',
    processo: '82/2026',
    link: 'https://app2.ammlicita.org.br/pesquisa/900002',
    eventos: [
      { evento: 'documentos', prazo: '2026-12-21T23:59:00-03:00', resumo: 'O órgão pediu documentos complementares', link: 'https://mail.google.com/x' },
      { evento: 'sessao', sessao: '2026-12-19T09:00:00-03:00', resumo: 'Disputa marcada' },
      { evento: 'recurso-prazo', prazo: '2026-11-01T10:00:00-03:00', resumo: 'antigo' },
    ],
  },
];
const central = {
  pedidos: new Map([
    ['p1', { situacao: 'aberto', prazo: '2026-12-22' }],
    ['p2', { situacao: 'atrasado', prazo: '2026-12-10' }],
    ['p3', { situacao: 'faturado', prazo: '2026-12-22' }],
    // prazo passou, mas o pedido é mais novo que as notas lidas: a central não diz atrasado e a agenda não alarma
    ['p4', { situacao: 'aberto', prazo: '2026-11-20' }],
  ]),
  processos: new Map([
    ['ata-1', { saldo: 500, v: { validoAte: '2027-01-20', dias: 33 } }],
    ['ata-2', { saldo: 0, v: { validoAte: '2027-01-10', dias: 23 } }],
    ['ata-3', { saldo: 900, v: { validoAte: '2027-06-01', dias: 165 } }],
  ]),
};
const pedidos = [
  { id: 'p1', orgao: 'Prefeitura Municipal de Vila Teste', documento: { tipo: 'AF', numero: '10/2026' }, total: 120, empenho: ['10/2026'] },
  { id: 'p2', orgao: 'Câmara Municipal de Vila Teste', documento: { tipo: 'OF', numero: '7' }, total: 50, empenho: [] },
  { id: 'p3', orgao: 'Prefeitura Municipal de Vila Teste', documento: { tipo: 'AF', numero: '11/2026' }, total: 99, empenho: [] },
  { id: 'p4', orgao: 'Prefeitura Municipal de Vila Teste', documento: { tipo: 'AF', numero: '12/2026' }, total: 10, empenho: [] },
];
const processos = [
  { chave: 'ata-1', situacao: 'homologado', orgao: 'Prefeitura Municipal de Vila Teste', processo: { numero: '050', ano: '2026' } },
  { chave: 'ata-2', situacao: 'homologado', orgao: 'Prefeitura Municipal de Vila Teste', processo: { numero: 51, ano: 2026 } },
  { chave: 'ata-3', situacao: 'homologado', orgao: 'Câmara Municipal de Vila Teste', processo: { numero: 9, ano: 2026 } },
];

test('agenda: prazos e disputas do portal, entregas sem nota e atas com saldo, atrasadas primeiro', () => {
  const a = montarAgenda({ disputas, pedidos, central, processos }, agora);
  assert.deepEqual(
    a.map((e) => [e.tipo, e.dia, e.atrasado]),
    [
      ['entrega', '2026-12-10', true],
      ['disputa', '2026-12-19', false],
      ['prazo', '2026-12-21', false],
      ['entrega', '2026-12-22', false],
      ['ata', '2027-01-20', false],
      ['ata', '2027-06-01', false],
    ],
  );
  assert.equal(a[2].titulo, 'Documentos complementares');
  assert.equal(a[4].processo, '50/2026');
});

test('agenda: véspera de sexta vai até segunda (o próximo dia útil)', () => {
  assert.equal(proximoDiaUtil('2026-12-18'), '2026-12-21');
  assert.equal(
    proximoDiaUtil('2026-12-24', (d) => d === '2026-12-25'),
    '2026-12-28',
  );
  const a = montarAgenda({ disputas, pedidos, central, processos }, agora);
  assert.deepEqual(
    daVespera(a, '2026-12-18').map((e) => e.tipo),
    ['disputa', 'prazo'],
  );
});

test('avisos: texto da véspera e das atas vencendo, com as atas fora do prazo só como "a próxima"', () => {
  const a = montarAgenda({ disputas, pedidos, central, processos }, agora);
  const v = textoVespera(
    daVespera(a, '2026-12-18'),
    a.filter((e) => e.tipo === 'entrega' && e.atrasado),
    '2026-12-18',
  );
  assert.match(v, /sáb 19\/12\/2026/);
  assert.match(v, /09:00 · Disputa no portal · Prefeitura Municipal de Vila Teste 82\/2026/);
  assert.match(v, /1 entrega atrasada/);
  assert.equal(textoVespera([], [], '2026-12-18'), '');
  const atas = atasVencendo(processos, central);
  assert.deepEqual(
    atas.map((x) => [x.processo, x.dentro]),
    [
      ['50/2026', true],
      ['9/2026', false],
    ],
  );
  assert.match(textoAtas(atas), /Prefeitura Municipal de Vila Teste 50\/2026: vence em 20\/01\/2027 \(33 dias\), falta pedir <b>R\$\s?500,00<\/b>/);
  assert.match(textoAtas(atas.slice(1)), /Nenhuma ata vence nos próximos 60 dias/);
});

test('custos: a planilha vira a lista de custos, com número em formato brasileiro e só os itens preenchidos', async () => {
  const { custosDaTabela, linhasQueFaltam, numeroBr } = await import('../scripts/custos.mjs');
  assert.equal(numeroBr('R$ 1.234,56'), 1234.56);
  assert.equal(numeroBr('1,5'), 1.5);
  assert.equal(numeroBr(''), null);
  const tabela = [
    [
      'Chave (não alterar)',
      'Órgão',
      'Processo',
      'Lote',
      'Descrição do item',
      'Unidade',
      'Quantidade ganha',
      'Preço da ata (R$)',
      'Custo unitário (R$)',
      'Fornecedor',
      'Data da cotação',
    ],
    [
      'prefeitura-municipal-de-vila-teste|35|2026|18',
      'Prefeitura',
      '35/2026',
      '18',
      'CAPACITOR',
      'UN',
      '105',
      'R$ 6,69',
      'R$ 4,10',
      'Distribuidora Teste',
      '10/12/2026',
    ],
    ['prefeitura-municipal-de-vila-teste|35|2026|25', 'Prefeitura', '35/2026', '25', 'EXTENSÃO', 'UN', '62', 'R$ 148,98', '', '', ''],
  ];
  assert.deepEqual(custosDaTabela(tabela), [
    { chave: 'prefeitura-municipal-de-vila-teste|35|2026|18', custo: 4.1, fornecedor: 'Distribuidora Teste', data: '2026-12-10' },
  ]);
  const processos = [
    {
      chave: 'prefeitura-municipal-de-vila-teste|35|2026',
      situacao: 'homologado',
      orgao: 'Prefeitura Municipal de Vila Teste',
      processo: { numero: '035', ano: '2026' },
      dataHomologacao: '2026-06-01',
      itens: [
        { lote: 18, descricao: 'CAPACITOR', quantidade: 105, unitario: 6.69, medida: 'UN' },
        { lote: 30, descricao: 'COLHER DESCART\u00c3\u0081VEL', quantidade: 5, unitario: 9.9, medida: 'PCT' },
      ],
    },
  ];
  const faltam = linhasQueFaltam(processos, new Set(['prefeitura-municipal-de-vila-teste|35|2026|18']), 4, new Date('2026-12-24'));
  assert.equal(faltam.length, 1);
  assert.equal(faltam[0][0], "'prefeitura-municipal-de-vila-teste|35|2026|30");
  assert.equal(faltam[0][4], 'COLHER DESCARTÁVEL', 'acento dobrado consertado');
  assert.equal(faltam[0][11], '=IF(OR(I4="";H4=0);"";(H4-I4)/H4)');
});
