// Onde comprar: do link salvo na planilha de cotação ao pedido que chega meses depois. Tudo aqui é inventado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buscaDoProduto,
  comprasDoPedido,
  contaDaCompra,
  dataDaPesquisa,
  identificarAba,
  indexarPesquisas,
  juntarPesquisas,
  lojaDoLink,
  ondeComprar,
  outraUnidade,
  pesquisaDoItem,
  pesquisasDaPlanilha,
  quando,
  quandoPesquisou,
  semCopias,
  semRastreio,
  textoDaCompra,
  totalDaCompra,
} from '../src/lib/privado/ondeComprar.js';
import { montarCentral } from '../src/lib/privado/central.js';
import { criarPlanilhaCustos } from '../src/lib/privado/planilhaCustos.js';
import { lerCsv, lerXlsxAbas, textoCerto } from '../src/lib/planilhaLeitura.js';
import { zipar } from '../src/lib/xlsx.js';
import { abasParaSelar, impressao } from '../scripts/pesquisas.mjs';

const CAB = [
  'Número do lote',
  'Descrição do Lote',
  'Descrição do item',
  'Quantidade',
  'Unidade de medida',
  'Unitário referência',
  'LANCE INICIAL',
  'Marca',
  'Fabricante',
  'Modelo/versão/código',
  'referencia',
  'LANCE MÁXIMO',
  'VALOR GANHO',
  'QUANT.',
  'VALOR DE COMPRA',
];
/** Uma linha da planilha: { n, desc, un, marca, modelo, ref, lance, ganho, compra } */
const linha = ({ n, desc, un = 'UN', marca = '', modelo = '', ref = '', lance = '', ganho = '', compra = '' }) => [
  n,
  `LOTE ${n}`,
  desc,
  10,
  un,
  '',
  '',
  marca,
  '',
  modelo,
  ref,
  lance,
  ganho,
  10,
  compra,
];
const aba = (nome, linhas, { topo = [], links = {} } = {}) => ({ nome, links, linhas: [...topo, CAB, ...linhas.map(linha)] });
const planilha = (arquivo, abas, modificado = '2026-05-01T10:00:00Z', arquivoId = arquivo) =>
  pesquisasDaPlanilha(abas, { arquivo, arquivoId, link: `https://docs.google.com/spreadsheets/d/${arquivoId}/edit`, modificado });

const PROCESSO = {
  chave: 'prefeitura-municipal-de-vila-inventada|97|2026',
  situacao: 'homologado',
  orgao: 'Prefeitura Municipal de Vila Inventada',
  cnpjOrgao: '11.222.333/0001-81',
  processo: { numero: '97', ano: '2026' },
  edital: { numero: '55', ano: '2026' },
  modalidade: 'Pregão Eletrônico',
  amm: '900123',
  dataPregao: '2026-03-10',
  dataHomologacao: '2026-03-20',
  itens: [
    { lote: '4', descricao: 'FRALDA GERIÁTRICA TAMANHO XG COM BARREIRA', quantidade: 1000, medida: 'UN', unitario: 3, subtotal: 3000 },
    { lote: '9', descricao: 'LUVA DE LÁTEX PROCEDIMENTO TAMANHO M', quantidade: 200, medida: 'CX', unitario: 40, subtotal: 8000 },
    { lote: '12', descricao: 'MESA DE ESCRITÓRIO 1,20 M', quantidade: 5, medida: 'UN', unitario: 500, subtotal: 2500 },
  ],
};

test('de qual pregão é a aba: ID, processo, pregão e data no nome da aba (sem barra) e nas linhas de cima', () => {
  const a = identificarAba('VILA INVENTADA.xlsx', 'ID 900123- processo 0972026 - p', [
    ['ID: 900123', '', 'Número do processo:097/2026 \nNúmero do pregão: 055/2026', '', 'Data da disputa: 10/03/2026 - 09:00'],
  ]);
  assert.deepEqual([a.ids, a.processos, a.pregoes, a.datas], [['900123'], ['97/2026'], ['55/2026'], ['2026-03-10']]);
  // só o nome da aba, com os números grudados e a data sem separador
  const b = identificarAba('VILA INVENTADA', 'PROCESSO 0972026 PREG 0552026 010', []);
  assert.deepEqual([b.processos, b.pregoes], [['97/2026'], ['55/2026']]);
  assert.deepEqual(identificarAba('X', 'Pregao 10032026', []).datas, ['2026-03-10']);
  // a data da pesquisa é a da disputa, não a da última alteração do arquivo da cidade
  assert.equal(dataDaPesquisa(a, '2026-12-01T10:00:00Z'), '2026-03-10');
  assert.equal(dataDaPesquisa(identificarAba('X', 'processo 0122025', []), '2026-12-01T10:00:00Z'), '2025', 'sem o dia da disputa: só o ano do processo');
  assert.equal(dataDaPesquisa(identificarAba('X', 'processo 0122026', []), '2026-12-01T10:00:00Z'), '2026-12-01');
  assert.deepEqual([quando('2026-03-10'), quando('2025'), quando('')], ['10/03/2026', '2025', '']);
});

test('o que foi pesquisado: link em qualquer coluna, fornecedor sem link, valor ganho; linha sem pesquisa não entra', () => {
  const [p] = planilha('VILA INVENTADA', [
    aba(
      'ID 900123',
      [
        { n: 1, desc: 'ITEM COM LINK NA REFERENCIA', marca: 'A', ref: 'link do produto', compra: 2, ganho: 3.1 },
        { n: 2, desc: 'ITEM COM LINK NO MODELO', modelo: 'https://loja.exemplo/modelo' },
        { n: 3, desc: 'ITEM DE FORNECEDOR', marca: 'B', ref: 'ATACADO EXEMPLO', compra: 'R$ 1.234,50' },
        { n: 4, desc: 'ITEM SEM PESQUISA' },
        { n: 5, desc: 'ITEM COM LINK DE E-MAIL', marca: 'C' },
      ],
      { links: { K2: 'https://produto.mercadolivre.com.br/MLB-1', K6: 'mailto:alguem@exemplo.com' } },
    ),
  ]);
  assert.deepEqual(
    p.itens.map((q) => [q.numero, q.link, q.referencia, q.compra, q.ganho, q.un]),
    [
      ['1', 'https://produto.mercadolivre.com.br/MLB-1', '', 2, 3.1, 'UN'],
      ['2', 'https://loja.exemplo/modelo', '', null, null, 'UN'],
      ['3', '', 'ATACADO EXEMPLO', 1234.5, null, 'UN'],
      ['5', '', '', null, null, 'UN'],
    ],
  );
});

test('linha vazia da planilha (autofechada no xlsx) não engole a linha de baixo', async () => {
  const xml =
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>um</t></is></c></row><row r="2" spans="1:2"/><row r="3"><c r="A3" t="inlineStr"><is><t>tres</t></is></c></row></sheetData></worksheet>';
  const [a] = await lerXlsxAbas(
    zipar([
      { nome: 'xl/workbook.xml', dados: '<workbook xmlns:r="r"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { nome: 'xl/_rels/workbook.xml.rels', dados: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' },
      { nome: 'xl/worksheets/sheet1.xml', dados: xml },
    ]),
  );
  assert.equal(a.linhas[0][0], 'um');
  assert.equal(a.linhas[2][0], 'tres', 'fica na linha 3, onde estava');
});

test('cópias da mesma aba em outro arquivo saem, e da mesma aba vale a versão mais nova', () => {
  const itens = [
    { n: 1, desc: 'CANETA AZUL', marca: 'A', ref: 'https://loja.exemplo/1', compra: 1 },
    { n: 2, desc: 'CANETA PRETA', marca: 'A', ref: 'https://loja.exemplo/2', compra: 1.1 },
  ];
  const viva = planilha('VILA INVENTADA', [aba('processo 0972026', itens)], '2026-06-01T00:00:00Z', 'viva');
  const copia = planilha('VILA INVENTADA (cópia)', [aba('processo 0972026', itens)], '2026-01-01T00:00:00Z', 'copia');
  assert.deepEqual(
    semCopias([...copia, ...viva]).map((a) => a.arquivoId),
    ['viva'],
  );
  const mudou = planilha(
    'VILA INVENTADA',
    [aba('processo 0972026', [{ ...itens[0], ref: 'https://loja.exemplo/novo' }, itens[1]])],
    '2026-07-01T00:00:00Z',
    'viva',
  );
  const j = juntarPesquisas(viva, mudou);
  assert.equal(j.length, 1);
  assert.equal(j[0].itens[0].link, 'https://loja.exemplo/novo');
  assert.equal(juntarPesquisas(mudou, viva)[0].itens[0].link, 'https://loja.exemplo/novo', 'a ordem das listas não importa');
});

test('linha repetida de uma planilha antiga (a planilha criada já vem preenchida) fica com a data da pesquisa de verdade', () => {
  const velha = planilha(
    'VILA INVENTADA',
    [aba('10/03/2026', [{ n: 1, desc: 'CANETA ESFEROGRÁFICA AZUL', marca: 'A', ref: 'https://loja.exemplo/caneta', compra: 0.8 }])],
    '2026-03-01T00:00:00Z',
    'velha',
  );
  const topo = [['ID: 900777', 'Órgão: Prefeitura Municipal de Outra', 'Processo: 9/2027 · Pregão: 4/2027', 'Data da disputa: 14/01/2027 às 09:00']];
  const nova = planilha(
    'Pregão 4-2027 - Outra',
    [
      aba(
        'Cotação',
        [
          { n: 1, desc: 'CANETA AZUL ESFEROGRÁFICA PONTA MÉDIA', marca: 'A', ref: 'https://loja.exemplo/caneta', compra: 0.8 },
          { n: 2, desc: 'LAPIS PRETO NUMERO 2', marca: 'B', ref: 'https://loja.exemplo/lapis', compra: 0.5 },
          { n: 3, desc: 'BORRACHA BRANCA MACIA', marca: 'A', ref: 'https://loja.exemplo/borracha', compra: 0.3 },
        ],
        { topo },
      ),
    ],
    '2026-12-28T00:00:00Z',
    'nova',
  );
  const quandoDe = (abas, d) => pesquisaDoItem(d, indexarPesquisas(abas)).usar?.data;
  const abas = juntarPesquisas(velha, nova);
  assert.equal(quandoDe(abas, 'CANETA AZUL ESFEROGRÁFICA PONTA MÉDIA'), '2026-03-10', 'a compra é a mesma da planilha de março');
  assert.equal(quandoDe(abas, 'LAPIS PRETO NUMERO 2'), '2027-01-14', 'pesquisa nova fica com a data da planilha nova');
  // juntar de novo, já sem a planilha antiga, não perde a data
  assert.equal(quandoDe(juntarPesquisas(abas.filter((a) => a.arquivoId === 'nova')), 'CANETA AZUL ESFEROGRÁFICA PONTA MÉDIA'), '2026-03-10');
  // preço conferido de novo é pesquisa nova
  const conferida = structuredClone(nova);
  conferida[0].itens[0].compra = 0.95;
  assert.equal(quandoDe(juntarPesquisas(velha, conferida), 'CANETA AZUL ESFEROGRÁFICA PONTA MÉDIA'), '2027-01-14');
  // no pregão ganho, a linha continua a daquela planilha, com a data certa
  const ganho = { ...PROCESSO, chave: 'outra|9|2027', orgao: 'Prefeitura Municipal de Outra', amm: '900777', dataPregao: '2027-01-14', itens: [{ lote: '1', descricao: 'CANETA AZUL ESFEROGRÁFICA PONTA MÉDIA' }] };
  const c = ondeComprar([ganho], abas).get('outra|9|2027|1');
  assert.deepEqual([c.arquivoId, c.data, 'desde' in c], ['nova', '2026-03-10', false]);
  assert.deepEqual(nova[0].disputa, { orgao: 'Prefeitura Municipal de Outra', modalidade: 'Pregão', pregao: '4/2027', processo: '9/2027', idPortal: '900777', data: '2027-01-14', hora: '09:00' });
  assert.equal(velha[0].disputa, undefined);
});

test('item ganho → a pesquisa daquele pregão: pelo ID, pelo processo, pela data ou pelos mesmos itens', () => {
  const itens = [
    { n: 4, desc: 'Fralda geriátrica tamanho XG com barreira', marca: 'Exemplo', ref: 'https://www.magazineluiza.com.br/fralda', compra: 1.9 },
    { n: 9, desc: 'Luva de látex procedimento tamanho M', un: 'CX', marca: 'Luvex', ref: 'ATACADO EXEMPLO', compra: 25 },
    // mesmo número, outro produto: não é o item ganho
    { n: 12, desc: 'Cadeira giratória com braço', marca: 'X', ref: 'https://loja.exemplo/cadeira', compra: 300 },
  ];
  const de = (nome, arquivo = 'VILA INVENTADA', topo = []) => ondeComprar([PROCESSO], planilha(arquivo, [aba(nome, itens, { topo })]));
  for (const [nome, como] of [
    ['ID 900123', 'ID do portal'],
    ['900123', 'ID do portal'],
    ['processo 0972026', 'processo'],
    ['pregão 0552026', 'pregão'],
    ['disputa 10032026', 'data da disputa'],
  ]) {
    const m = de(nome);
    assert.equal(m.get(`${PROCESSO.chave}|4`)?.link, 'https://www.magazineluiza.com.br/fralda', nome);
    assert.equal(m.get(`${PROCESSO.chave}|4`).como, como, nome);
    assert.equal(m.get(`${PROCESSO.chave}|9`).referencia, 'ATACADO EXEMPLO');
    assert.equal(m.has(`${PROCESSO.chave}|12`), false, 'mesa ganha não recebe o link da cadeira');
  }
  assert.equal(de('processo 0972026', 'OUTRA CIDADE').size, 0, 'o mesmo número de processo em outra cidade é outro pregão');
  assert.equal(de('ID 900123', 'OUTRA CIDADE').size, 2, 'o ID do portal é único: vale sem a cidade');
  // "Vila" dentro de "Novavila" não é a mesma cidade (Ubá e Piraúba)
  const curta = { ...PROCESSO, orgao: 'Prefeitura Municipal de Vila' };
  const naCidade = (arquivo) => ondeComprar([curta], planilha(arquivo, [aba('processo 0972026', itens)])).size;
  assert.deepEqual([naCidade('NOVAVILA'), naCidade('VILA.xlsx'), naCidade('CUSTOS - VILA')], [0, 2, 2]);
  // aba sem número nenhum: vale quando os itens ganhos batem com número e descrição
  const semNome = ondeComprar([{ ...PROCESSO, itens: PROCESSO.itens.slice(0, 2) }], planilha('VILA INVENTADA', [aba('Folha3', itens)]));
  assert.equal(semNome.get(`${PROCESSO.chave}|4`).como, 'mesmos itens');
  // duas abas do mesmo pregão: a que tem o link do produto ganha da que só tem o fornecedor
  const duas = ondeComprar(
    [PROCESSO],
    planilha('VILA INVENTADA', [aba('ID 900123', [{ ...itens[0], ref: 'FORNECEDOR' }]), aba('processo 0972026', [itens[0]])]),
  );
  assert.equal(duas.get(`${PROCESSO.chave}|4`).link, 'https://www.magazineluiza.com.br/fralda');
});

test('termo novo: a mesma descrição entra sozinha (a mais recente); outro modelo ou outra unidade, não', () => {
  const idx = indexarPesquisas([
    ...planilha('CIDADE A', [
      aba('disputa 10012026', [{ n: 1, desc: 'Detergente líquido neutro 500 ml', marca: 'Velha', ref: 'https://loja.exemplo/a', compra: 1.89 }]),
    ]),
    ...planilha('CIDADE B', [
      aba('disputa 20042026', [{ n: 7, desc: 'DETERGENTE LÍQUIDO NEUTRO, 500 ML', marca: 'Nova', ref: 'https://loja.exemplo/b', compra: 2.19 }]),
    ]),
    ...planilha('CIDADE C', [
      aba('disputa 21042026', [
        { n: 1, desc: 'Toner compatível HP 85A preto', marca: 'T', ref: 'https://loja.exemplo/85a', compra: 30 },
        { n: 2, desc: 'Caneta esferográfica azul ponta média', un: 'CX', marca: 'C', ref: 'https://loja.exemplo/caneta', compra: 38 },
      ]),
    ]),
  ]);
  const r = pesquisaDoItem('Detergente liquido neutro - 500 ml', idx);
  assert.deepEqual([r.igual, r.usar.marca, r.usar.compra], [true, 'Nova', 2.19]);
  assert.deepEqual(
    r.parecidas.map((q) => q.marca),
    ['Velha'],
  );
  assert.equal(r.usar.data, '2026-04-20');
  assert.equal('tk' in r.usar, false, 'sem os campos de trabalho');
  // 80A não é 85A
  const t = pesquisaDoItem('Toner compatível HP 80A preto', idx);
  assert.deepEqual([t.usar, t.parecidas.length], [null, 0]);
  // mesma caneta, mas pesquisada por caixa: aparece para decidir, não preenche sozinha
  const c = pesquisaDoItem('Caneta esferográfica azul ponta média', idx, 'UN');
  assert.deepEqual([c.usar, c.parecidas.length], [null, 1]);
  assert.equal(pesquisaDoItem('Caneta esferográfica azul ponta média', idx, 'CAIXA').usar?.marca, 'C');
  assert.deepEqual([outraUnidade('UN', 'Unid.'), outraUnidade('UN', 'CX'), outraUnidade('PC', 'CX'), outraUnidade('KIT', 'UN')], [false, true, false, false]);
});

test('termo novo: o código do catálogo ou o número do item na frente da descrição não atrapalha, nem o acento quebrado do portal', () => {
  const indice = indexarPesquisas(
    [
      planilha('VILA INVENTADA', [
        aba('ID 900120', [
          { n: 1, desc: '400123 - TONER COMPATÍVEL PARA IMPRESSORA MODELO ABC123', marca: 'M1', ref: 'https://loja.exemplo/toner', compra: 30 },
          { n: 2, desc: '13032 Cabo de rede cat5e caixa com 305 metros', ref: 'https://loja.exemplo/cabo', compra: 200 },
          { n: 3, desc: '2. KIT MAQUIAGEM INFANTIL COM ESTOJO', ref: 'https://loja.exemplo/kit', compra: 15 },
          { n: 4, desc: 'COLCHÃ_x0083_O DE GINÃ_x0081_STICA COM PROTEÃ_x0087_Ã_x0083_O', ref: 'https://loja.exemplo/colchao', compra: 300 },
          { n: 5, desc: 'LIMPADOR 3-EM-1 PERFUMADO', ref: 'https://loja.exemplo/limpador', compra: 5 },
        ]),
      ]),
    ].flat(),
  );
  const acha = (d) => pesquisaDoItem(d, indice, 'UN');
  assert.equal(acha('Toner compatível para impressora modelo ABC123').usar.link, 'https://loja.exemplo/toner');
  assert.ok(acha('Toner compatível para impressora modelo ABC123').igual);
  assert.ok(acha('987654 - TONER COMPATÍVEL PARA IMPRESSORA MODELO ABC123').igual, 'outro órgão, outro código, o mesmo produto');
  assert.ok(acha('Cabo de rede cat5e caixa com 305 metros').igual);
  assert.ok(acha('ITEM 7 – Kit maquiagem infantil com estojo').igual);
  const c = acha('COLCHÃO DE GINÁSTICA COM PROTEÇÃO');
  assert.ok(c.igual);
  assert.equal(c.usar.descricao, 'COLCHÃO DE GINÁSTICA COM PROTEÇÃO', 'aparece escrita direito');
  // número que faz parte do produto fica
  assert.ok(!acha('LIMPADOR 2-EM-1 PERFUMADO').igual);
});

test('planilha com o acento quebrado é lida como foi escrita', () => {
  for (const [entrada, certo] of [
    ['LOCAÃ_x0087_Ã_x0083_O DE COLCHÃ_x0083_O', 'LOCAÇÃO DE COLCHÃO'],
    ['FrancÃªs, dimensÃµes 30Â°', 'Francês, dimensões 30°'],
    ['COLCHÃƒO â€“ 10 cm', 'COLCHÃO – 10 cm'],
    ['KIT _x0096_ ESTOJO', 'KIT – ESTOJO'],
    // o que já está certo não muda
    ['ALGODÃO CRU 30°C – AVELÃ– ÂNGULO, 5º ano, CÂMARA e pão', 'ALGODÃO CRU 30°C – AVELÃ– ÂNGULO, 5º ano, CÂMARA e pão'],
    ['VALOR R$ 5,00', 'VALOR R$ 5,00'],
  ])
    assert.equal(textoCerto(entrada), certo);
  assert.deepEqual(lerCsv(Buffer.from('Item;Descrição\n1;ColchÃ£o')), [
    ['Item', 'Descrição'],
    ['1', 'Colchão'],
  ]);
});

test('aba que não diz a data: "até" a última alteração do arquivo, e não passa na frente de pesquisa com data', () => {
  const desc = 'BORRACHA BRANCA ESCOLAR MACIA';
  const semData = planilha(
    'CUSTOS ANTIGOS',
    [aba('Folha4', [{ n: 1, desc, marca: 'Antiga', ref: 'https://loja.exemplo/1', compra: 1 }])],
    '2026-05-21T10:00:00Z',
  );
  const comData = planilha('CIDADE A', [aba('disputa 10022026', [{ n: 1, desc, marca: 'Certa', ref: 'https://loja.exemplo/2', compra: 2 }])]);
  const r = pesquisaDoItem(desc, indexarPesquisas([...semData, ...comData]));
  assert.deepEqual([r.usar.marca, r.usar.ate, quandoPesquisou(r.usar), quandoPesquisou(r.usar, true)], ['Certa', false, '10/02/2026', 'em 10/02/2026']);
  const [antiga] = r.parecidas;
  assert.deepEqual([antiga.marca, antiga.ate, quandoPesquisou(antiga), quandoPesquisou(antiga, true)], ['Antiga', true, 'até 21/05/2026', 'até 21/05/2026']);
  assert.deepEqual([quandoPesquisou({ data: '2025' }, true), quandoPesquisou(null), quandoPesquisou({ data: '' })], ['em 2025', '', '']);
  // item ganho: a pesquisa foi feita para aquele pregão, então vale a data dele
  const p = { ...PROCESSO, itens: [{ lote: '1', descricao: desc, quantidade: 5, medida: 'UN', unitario: 4 }] };
  const doPregao = planilha(
    'VILA INVENTADA',
    [aba('Folha4', [{ n: 1, desc, marca: 'Antiga', ref: 'https://loja.exemplo/1', compra: 1 }])],
    '2026-12-04T10:00:00Z',
  );
  const q = ondeComprar([p], doPregao).get(`${p.chave}|1`);
  assert.deepEqual([q.data, q.ate], ['2026-03-10', false]);
  assert.equal(ondeComprar([{ ...p, dataPregao: null }], doPregao).get(`${p.chave}|1`).ate, true);
});

test('a conta: 20% de despesas, 6% de imposto; pagar 70% do preço dá 10% de lucro', () => {
  const c = contaDaCompra(100, 70);
  assert.equal(c.custo, 90);
  assert.ok(Math.abs(c.margem - 0.1) < 1e-9);
  assert.deepEqual([c.ate10, c.empata], [70, 78.33]);
  assert.equal(contaDaCompra(100, null).custo, null, 'sem compra ainda diz até quanto pagar');
  assert.equal(contaDaCompra(null, 10), null);
});

test('pedido: caixa vira unidade, cada linha com o item ganho e o link, e o total só do que tem valor', () => {
  const processos = [PROCESSO];
  const pedido = {
    id: 'pd1',
    orgao: PROCESSO.orgao,
    cnpj: PROCESSO.cnpjOrgao,
    cidade: 'Vila Inventada',
    documento: { tipo: 'OF', nome: 'Ordem de Fornecimento', numero: '12/2026' },
    data: '2026-06-15',
    processo: '97/2026',
    modalidade: '',
    ata: '',
    empenho: [],
    solicitacao: '',
    refs: [],
    vigencia: null,
    itens: [
      { descricao: 'LUVA DE LÁTEX PROCEDIMENTO TAMANHO M', un: 'CX', quantidade: 10, unitario: 40, total: 400 },
      { descricao: 'FRALDA GERIÁTRICA TAMANHO XG COM BARREIRA - PCT C/ 8 UN', un: 'PCT', quantidade: 5, unitario: 24, total: 120 },
      { descricao: 'PRODUTO QUE NÃO É DA ATA', un: 'UN', quantidade: 1, unitario: 7, total: 7 },
    ],
    total: 527,
    exigencias: [],
  };
  const central = montarCentral(processos, [], [pedido], new Date('2026-06-20T12:00:00Z'));
  const ligados = central.pedidos.get('pd1').itens;
  assert.equal(ligados.length, 3, 'uma posição por linha do pedido');
  assert.equal(ligados[0].chave, `${PROCESSO.chave}#1`);
  assert.equal(ligados[1].k, 8, 'pacote com 8 → unidade da ata');
  assert.equal(ligados[2], null);
  const compras = ondeComprar(
    processos,
    planilha('VILA INVENTADA', [
      aba('ID 900123', [
        { n: 4, desc: 'Fralda geriátrica tamanho XG com barreira', marca: 'Exemplo', ref: 'https://www.amazon.com.br/dp/X', compra: 1.9 },
        { n: 9, desc: 'Luva de látex procedimento tamanho M', un: 'CX', marca: 'Luvex', ref: 'ATACADO EXEMPLO' },
      ]),
    ]),
  );
  const linhas = comprasDoPedido(pedido, ligados, new Map(processos.map((p) => [p.chave, p])), compras);
  assert.deepEqual([linhas[1].quantidade, linhas[1].un, linhas[1].preco], [40, 'UN', 3]);
  assert.equal(linhas[1].pesquisa.link, 'https://www.amazon.com.br/dp/X');
  assert.equal(linhas[0].pesquisa.referencia, 'ATACADO EXEMPLO');
  assert.deepEqual([linhas[2].ligado, linhas[2].pesquisa], [false, null]);
  const t = totalDaCompra(linhas);
  assert.deepEqual([t.itens, t.comLink, t.comValor, t.compra, t.venda], [3, 1, 1, 76, 120]);
  assert.equal(t.custo, 98.4, '40 × (1,90 × 1,2 + 3,00 × 6%)');
  assert.equal(t.lucro, 21.6);
  const texto = textoDaCompra('OF 12/2026 · Vila Inventada', linhas);
  assert.match(texto, /^COMPRAR · OF 12\/2026/);
  assert.match(texto, /2\) 40 UN · FRALDA/);
  assert.match(texto, /Pesquisado por R\$ 1,90 · pagar até R\$ 2,10 \(lucro de 10%\)/);
  assert.match(texto, /https:\/\/www\.amazon\.com\.br\/dp\/X/);
  assert.match(texto, /Onde: ATACADO EXEMPLO/);
  assert.match(texto, /Sem link salvo/);
});

test('nome da loja e busca do produto quando o anúncio saiu do ar', () => {
  assert.deepEqual(
    ['https://produto.mercadolivre.com.br/MLB-1', 'https://www.magazineluiza.com.br/p', 'https://www.lojaexemplo.com.br/x', 'nada'].map(lojaDoLink),
    ['Mercado Livre', 'Magalu', 'lojaexemplo.com.br', ''],
  );
  const u = new URL(buscaDoProduto({ descricao: 'Fralda geriátrica XG', marca: 'Exemplo', modelo: '' }));
  assert.equal(u.hostname, 'www.google.com');
  assert.equal(u.searchParams.get('q'), 'Fralda geriátrica XG Exemplo');
});

test('link sem os códigos de rastreio abre o mesmo produto; título do anúncio sem o enfeite da loja', () => {
  const casos = [
    [
      'https://produto.mercadolivre.com.br/MLB-1-kit-_JM?matt_tool=44747869&matt_word=&gad_source=1&gclid=abc#polycard',
      'https://produto.mercadolivre.com.br/MLB-1-kit-_JM#polycard',
    ],
    // o que escolhe o vendedor, a variação e a quantidade fica, com as letras como estavam
    [
      'https://www.mercadolivre.com.br/x/p/MLB9?pdp_filters=item_id:MLB5&utm_source=google&quantity=2&gbraid=0AAA',
      'https://www.mercadolivre.com.br/x/p/MLB9?pdp_filters=item_id:MLB5&quantity=2',
    ],
    ['https://www.amazon.com.br/dp/B0?tag=x-20&hvadid=1&hvpos=&psc=1', 'https://www.amazon.com.br/dp/B0?tag=x-20&psc=1'],
    ['https://loja.exemplo/p?sku=10&cor=azul%20claro', 'https://loja.exemplo/p?sku=10&cor=azul%20claro'],
    ['https://loja.exemplo/p', 'https://loja.exemplo/p'],
    ['', ''],
  ];
  for (const [de, para] of casos) assert.equal(semRastreio(de), para);
  const [p] = planilha('X', [
    aba(
      'ID 900123',
      [
        { n: 1, desc: 'BORRACHA', ref: '(9) Kit 60 Borrachas Verdes | Parcelamento sem juros' },
        { n: 2, desc: 'CADERNO', ref: 'ATACADO EXEMPLO | 32 99999-0000' },
      ],
      { links: { K2: 'https://produto.mercadolivre.com.br/MLB-1?gclid=1', K3: 'https://atacado.exemplo' } },
    ),
  ]);
  assert.deepEqual(
    p.itens.map((q) => [q.referencia, q.link]),
    [
      ['Kit 60 Borrachas Verdes', 'https://produto.mercadolivre.com.br/MLB-1'],
      ['ATACADO EXEMPLO | 32 99999-0000', 'https://atacado.exemplo'],
    ],
    'o telefone do fornecedor não é enfeite',
  );
});

test('planilha gerada → a central reconhece o pregão e lê de volta o link inteiro (até os que passam de 255 letras)', async () => {
  const longo = `https://produto.mercadolivre.com.br/MLB-1-fralda?${'parametro=valor&'.repeat(40)}fim=1`;
  assert.ok(longo.length > 600);
  const bytes = criarPlanilhaCustos({
    orgao: PROCESSO.orgao,
    pregao: '55/2026',
    processo: '97/2026',
    idPortal: '900123',
    data: '2026-03-10',
    destacarVazios: true,
    itens: [
      {
        numero: '4',
        produto: 'Lote 4',
        descricao: PROCESSO.itens[0].descricao,
        quantidade: 1000,
        unidade: 'UN',
        valorTermo: 3.4,
        base: { marca: 'Exemplo', modelo: 'XG', referencia: 'fralda', link: longo, compra: 1.9, arquivo: 'a', aba: 'b', data: '2026-01-02' },
      },
      // lance máximo de planilha antiga não vira valor de compra
      {
        numero: '9',
        produto: 'Lote 9',
        descricao: PROCESSO.itens[1].descricao,
        quantidade: 200,
        unidade: 'CX',
        valorTermo: 41,
        base: { marca: 'L', referencia: 'ATACADO', link: '', compra: 33, compraEhLance: true, arquivo: 'a', aba: 'b' },
      },
      {
        numero: '12',
        produto: 'Lote 12',
        descricao: 'LINK COM ESPAÇO',
        quantidade: 1,
        unidade: 'UN',
        valorTermo: 1,
        base: { marca: 'L', referencia: '', link: 'https://loja.exemplo/a b"c', compra: 1, arquivo: 'a', aba: 'b' },
      },
    ],
  });
  const texto = Buffer.from(bytes).toString('latin1');
  assert.doesNotMatch(texto, /HYPERLINK\(/, 'o Excel recusa a fórmula com mais de 255 letras');
  assert.match(texto, /Target="https:\/\/loja\.exemplo\/a%20b%22c"/);
  const abas = await lerXlsxAbas(bytes);
  const [p] = pesquisasDaPlanilha(abas, { arquivo: 'Pregão 55-2026 - Vila Inventada', arquivoId: 'nova', modificado: '2026-03-01T00:00:00Z' });
  assert.deepEqual([p.ident.ids, p.ident.processos, p.ident.pregoes, p.data], [['900123'], ['97/2026'], ['55/2026'], '2026-03-10']);
  assert.deepEqual(p.disputa, {
    orgao: PROCESSO.orgao,
    modalidade: 'Pregão',
    pregao: '55/2026',
    processo: '97/2026',
    idPortal: '900123',
    data: '2026-03-10',
    hora: '',
  });
  assert.equal(p.itens[0].link, longo);
  assert.deepEqual([p.itens[1].referencia, p.itens[1].compra], ['ATACADO', null]);
  const m = ondeComprar([PROCESSO], [p]);
  assert.equal(m.get(`${PROCESSO.chave}|4`).link, longo);
});

test('lista selada: uma entrada por aba, sem cópias, e no lote só o que mudou', () => {
  const itens = [{ n: 1, desc: `CANETA ${'AZUL '.repeat(600)}`, marca: 'A', ref: 'https://loja.exemplo/1', compra: 1 }];
  const abas = [
    ...planilha('VILA INVENTADA', [aba('processo 0972026', itens), aba('processo 0112026', [{ ...itens[0], compra: 2 }])], '2026-06-01T00:00:00Z', 'viva'),
    ...planilha('cópia', [aba('processo 0972026', itens)], '2026-01-01T00:00:00Z', 'copia'),
  ];
  const tudo = abasParaSelar(abas);
  assert.deepEqual(
    tudo.map((a) => a.id),
    ['viva#processo 0972026', 'viva#processo 0112026'],
  );
  assert.equal(tudo[0].itens[0].descricao.length, 2000, 'descrição enorme é cortada');
  assert.match(impressao(abas[0]), /^[0-9a-f]{12}$/);
  assert.equal(abasParaSelar(abas, new Set(abas.map(impressao))).length, 0, 'nada mudou: nada a selar');
  const mudou = planilha('VILA INVENTADA', [aba('processo 0972026', [{ ...itens[0], compra: 1.5 }])], '2026-07-01T00:00:00Z', 'viva');
  assert.deepEqual(
    abasParaSelar(mudou, new Set(abas.map(impressao))).map((a) => a.itens[0].compra),
    [1.5],
  );
});
