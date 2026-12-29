// Agenda da licitação e textos dos avisos do Telegram (dados sintéticos)
import assert from 'node:assert/strict';
import test from 'node:test';
import { daVespera, deHoje, montarAgenda, proximoDiaUtil } from '../src/lib/privado/agenda.js';
import { atasVencendo, textoAtas, textoSemana, textoVespera } from '../scripts/avisos-licitacoes.mjs';

const agora = new Date('2026-12-18T10:00:00-03:00'); // sexta-feira
const disputas = [
  {
    chave: 'id:900002',
    idPortal: '900002',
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
    // prazo passou, mas o pedido é mais novo que as notas lidas: a central não diz atrasado; a agenda mostra sem alarmar
    ['p4', { situacao: 'aberto', prazo: '2026-11-20' }],
    // faturado em parte: falta entregar o resto; o que está parado há meses fica em "a conferir"
    ['p5', { situacao: 'parcial', prazo: '2026-12-23', falta: 30 }],
    ['p6', { situacao: 'parcial', prazo: '2026-02-23', falta: 30, antigo: true }],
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
  { id: 'p5', orgao: 'Prefeitura Municipal de Vila Teste', documento: { tipo: 'AF', numero: '13/2026' }, total: 90, empenho: [] },
  { id: 'p6', orgao: 'Prefeitura Municipal de Vila Teste', documento: { tipo: 'AF', numero: '14/2026' }, total: 90, empenho: [] },
];
const processos = [
  { chave: 'ata-1', situacao: 'homologado', orgao: 'Prefeitura Municipal de Vila Teste', processo: { numero: '050', ano: '2026' } },
  { chave: 'ata-2', situacao: 'homologado', orgao: 'Prefeitura Municipal de Vila Teste', processo: { numero: 51, ano: 2026 } },
  { chave: 'ata-3', situacao: 'homologado', orgao: 'Câmara Municipal de Vila Teste', processo: { numero: 9, ano: 2026 } },
];

test('agenda: prazos e disputas do portal, entregas sem nota e atas com saldo, atrasadas primeiro', () => {
  const a = montarAgenda({ disputas, pedidos, central, processos }, agora);
  assert.deepEqual(
    a.map((e) => [e.tipo, e.dia, e.atrasado, !!e.semNota]),
    [
      ['entrega', '2026-12-10', true, false],
      ['entrega', '2026-11-20', false, true],
      ['disputa', '2026-12-19', false, false],
      ['prazo', '2026-12-21', false, false],
      ['entrega', '2026-12-22', false, false],
      ['entrega', '2026-12-23', false, false],
      ['ata', '2027-01-20', false, false],
      ['ata', '2027-06-01', false, false],
    ],
  );
  assert.equal(a[3].titulo, 'Documentos complementares');
  assert.match(a[5].detalhe, /^faltam R\$\s?30,00/);
  assert.equal(a[6].processo, '50/2026');
});

test('avisos: resumo da semana com o que o órgão cobrou, os pedidos em aberto e as licitações a concorrer', () => {
  const recado = { data: '2026-12-15T10:00:00Z', texto: 'Falta entregar os itens <1> da ordem.' };
  const recados = new Map([
    ['p1', [recado]],
    ['p2', [{ ...recado, texto: 'Outra cobrança.' }]],
    ['p4', [recado]],
  ]);
  const t = textoSemana({
    recados,
    cobrados: [pedidos[0], pedidos[1], pedidos[3]],
    entregar: { abertos: [pedidos[0], pedidos[1]], antigos: [pedidos[5]], atrasados: 1, valor: 170 },
    concorrer: { concorrer: [{ passo: { id: 'sem-data' } }, { passo: { id: 'proposta' } }], resultado: [{}], estudo: [], fechadas: [] },
    receber: { valorCobrar: 60, cobrar: [{ orgao: 'Câmara de Vila <Teste>', valor: 60, dias: 41, notas: [{}, {}] }] },
  });
  assert.match(t, /<b>Para cobrar: R\$\s?60,00<\/b>\n• Câmara de Vila &lt;Teste&gt;: <b>R\$\s?60,00<\/b> em 2 notas, a mais antiga há 41 dias/);
  assert.match(t, /• AF 10\/2026, AF 12\/2026 · Prefeitura Municipal de Vila Teste, em 15\/12\/2026: Falta entregar os itens &lt;1&gt; da ordem\./);
  assert.equal((t.match(/em 15\/12\/2026/g) || []).length, 2, 'o mesmo recado para duas ordens é uma linha só');
  assert.match(t, /<b>2<\/b> pedidos para entregar e faturar \(R\$\s?170,00\), 1 com o prazo vencido/);
  assert.match(t, /1 pedido antigo sem nota, para dizer como ficou/);
  assert.match(t, /<b>2<\/b> licitações a concorrer, 1 sem a data da disputa/);
  assert.match(t, /1 disputa que já passou, sem o resultado/);
  assert.equal(textoSemana({}), '');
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

test('agenda: a licitação com planilha de custos entra como disputa, e a que o portal também avisou não repete', () => {
  const vai = (id, edital) => ({ id, etapa: 'participar', edital: { titulo: 'Pregão 18/2026', orgao: 'Prefeitura Municipal de Vila Inventada', ...edital } });
  const participacoes = [
    vai('11222333000181-1-000009/2026', {
      propostasAte: '2026-12-22T09:00',
      itens: 3,
      valor: 150,
      processo: '67/2026',
      planilha: 'https://planilha/1',
      linkLocal: 'https://portal/1',
    }),
    // a mesma disputa que o portal avisou: pelo ID e, noutro caso, pelo órgão e o processo
    vai('b', {
      titulo: 'Pregão 40/2026',
      orgao: 'Prefeitura Municipal de Vila Teste',
      propostasAte: '2026-12-19T08:59',
      idPortal: '900002',
      planilha: 'https://planilha/2',
    }),
    vai('c', { propostasAte: '2026-12-01T09:00' }), // passou há mais de 7 dias
    vai('d', { propostasAte: null }),
    vai('e', { titulo: 'Dispensa 5/2026', propostasAte: '2026-12-23' }),
  ];
  const a = montarAgenda({ disputas, participacoes }, agora);
  assert.deepEqual(
    a.filter((e) => e.tipo === 'disputa').map((e) => [e.titulo, e.data, e.participacao, e.planilha]),
    [
      ['Pregão 40/2026', '2026-12-19T09:00:00-03:00', 'b', 'https://planilha/2'],
      ['Pregão 18/2026', '2026-12-22T09:00:00-03:00', '11222333000181-1-000009/2026', 'https://planilha/1'],
      ['Dispensa 5/2026', '2026-12-23T12:00:00-03:00', 'e', ''],
    ],
  );
  const [doPortal, nova] = a.filter((e) => e.tipo === 'disputa');
  assert.equal(doPortal.doPortal, true);
  assert.deepEqual([nova.detalhe.replace(/\s/g, ' '), nova.processo, nova.link], ['3 itens · referência R$ 150,00', 'processo 67/2026', 'https://portal/1']);
  const peloProcesso = montarAgenda(
    { disputas, participacoes: [vai('f', { orgao: 'Município de Vila Teste', processo: '082/2026', propostasAte: '2026-12-19T10:00' })] },
    agora,
  );
  assert.equal(peloProcesso.filter((e) => e.tipo === 'disputa').length, 1);
  // o portal avisou outro dia: as duas aparecem, para a pessoa conferir
  assert.equal(
    montarAgenda({ disputas, participacoes: [vai('g', { idPortal: '900002', propostasAte: '2026-12-20T09:00' })] }, agora).filter((e) => e.tipo === 'disputa')
      .length,
    2,
  );
});

test('avisos: o que é de hoje também vai, enquanto não passou', () => {
  const vai = (id, propostasAte) => ({ id, etapa: 'participar', edital: { titulo: id, orgao: 'Prefeitura Municipal de Vila Inventada', propostasAte } });
  const a = montarAgenda(
    { disputas, participacoes: [vai('cedo', '2026-12-18T09:00'), vai('tarde', '2026-12-18T14:00'), vai('sem hora', '2026-12-18')] },
    agora,
  );
  const hoje = deHoje(a, '2026-12-18', agora);
  assert.deepEqual(
    hoje.map((e) => e.titulo),
    ['sem hora', 'tarde'],
  );
  assert.match(textoVespera(hoje, [], '2026-12-18'), /sex 18\/12\/2026<\/b> \(hoje\)\n• sem hora · [^\n]+\n• 14:00 · tarde/);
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
  const faltam = linhasQueFaltam(processos, new Set(['prefeitura-municipal-de-vila-teste|35|2026|18']), 4);
  assert.equal(faltam.length, 1);
  assert.equal(faltam[0][0], "'prefeitura-municipal-de-vila-teste|35|2026|30");
  assert.equal(faltam[0][4], 'COLHER DESCARTÁVEL', 'acento dobrado consertado');
  assert.equal(faltam[0][11], '=IF(OR(I4="";H4=0);"";(H4-I4)/H4)');
});
