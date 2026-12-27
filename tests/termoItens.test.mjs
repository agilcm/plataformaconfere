// Leitor do termo de referência (planilha de custos): PDF com e sem bordas, Word, planilha e dados do pregão.
// Tudo com termos inventados.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lerXlsxAbas } from '../src/lib/planilhaLeitura.js';
import { identificarAba } from '../src/lib/privado/ondeComprar.js';
import { criarPlanilhaCustos, nomePlanilha, orgaoCurto } from '../src/lib/privado/planilhaCustos.js';
import {
  campoDoRotulo,
  itensDaMatriz,
  itensDasPaginas,
  itensDoDocx,
  loteDoTexto,
  mesmoItem,
  numBr,
  numeroDoItem,
  textoDasPaginas,
  textoDoDocx,
} from '../src/lib/privado/termoItens.js';

const tr = (t, x, y, w = t.length * 5, h = 8) => ({ t, x, xf: x + w, y, h });
const COLS = [50, 80, 300, 350, 400, 460, 520];
const grade = (y0, y1, hs) => ({
  vs: COLS.map((x) => ({ x, y0, y1 })),
  hs: hs.map((y) => ({ x0: 50, x1: 520, y })),
});

test('números, número do item e rótulos do cabeçalho', () => {
  assert.equal(numBr('R$ 1.556,66'), 1556.66);
  assert.equal(numBr('1.200'), 1200);
  assert.equal(numBr('2,5'), 2.5);
  assert.equal(numBr('30.0000'), 30);
  assert.equal(numBr('UNIDADE'), null);
  assert.equal(numeroDoItem('01'), '1');
  assert.equal(numeroDoItem('Item 3'), '3');
  assert.equal(numeroDoItem('1.1'), '1.1');
  assert.equal(numeroDoItem('Arroz'), '');
  assert.equal(campoDoRotulo('VALOR UNITÁRIO ESTIMADO'), 'valor');
  assert.equal(campoDoRotulo('VALOR TOTAL ESTIMADO'), 'total');
  assert.equal(campoDoRotulo('UNIDADE DE MEDIDA'), 'unidade');
  assert.equal(campoDoRotulo('COMPL. DE MEDIDA'), 'unidade');
  assert.equal(campoDoRotulo('QUANT.'), 'quantidade');
  assert.equal(campoDoRotulo('MARCA DE REFERÊNCIA'), 'marca');
  assert.equal(campoDoRotulo('DETALHAMENTO'), 'descricao');
  assert.equal(campoDoRotulo('N° Item'), 'numero');
});

test('PDF com bordas: descrição em várias linhas, número no meio da célula e item cortado na virada da página', () => {
  const p1 = {
    numero: 1,
    largura: 595,
    altura: 842,
    trechos: [
      tr('LOTE 1 – GÊNEROS ALIMENTÍCIOS', 120, 80),
      tr('ITEM', 55, 110),
      tr('DESCRIÇÃO', 150, 110),
      tr('UNID.', 305, 110),
      tr('QUANT.', 355, 110),
      tr('VALOR', 405, 105),
      tr('UNITÁRIO', 405, 115),
      tr('VALOR', 465, 105),
      tr('TOTAL', 465, 115),
      // item 1: três linhas de descrição, o resto na linha do meio
      tr('Arroz tipo 1, longo fino,', 85, 126),
      tr('1', 60, 138, 5),
      tr('pacote de 5 kg, safra', 85, 138),
      tr('PCT', 305, 138),
      tr('300', 355, 138),
      tr('25,50', 405, 138),
      tr('7.650,00', 465, 138),
      tr('recente.', 85, 150),
      // item 2
      tr('Feijão carioca tipo 1, pacote', 85, 168),
      tr('2', 60, 174, 5),
      tr('PCT', 305, 174),
      tr('150', 355, 174),
      tr('8,90', 405, 174),
      tr('1.335,00', 465, 174),
      tr('de 1 kg.', 85, 180),
      // item 3 começa no pé da página e termina na próxima
      tr('3', 60, 200, 5),
      tr('Óleo de soja refinado,', 85, 200),
      tr('UN', 305, 200),
      tr('200', 355, 200),
      tr('7,49', 405, 200),
      tr('1.498,00', 465, 200),
    ],
    ...grade(100, 800, [100, 120, 160, 190]),
  };
  const p2 = {
    numero: 2,
    largura: 595,
    altura: 842,
    trechos: [
      tr('garrafa PET 900 ml.', 85, 60),
      tr('4', 60, 110, 5),
      tr('Açúcar cristal, pacote 5 kg', 85, 110),
      tr('PCT', 305, 110),
      tr('100', 355, 110),
      tr('18,00', 405, 110),
      tr('1.800,00', 465, 110),
      tr('Valor total estimado: R$ 12.283,00', 85, 200),
    ],
    ...grade(50, 130, [90, 130]),
  };
  const r = itensDasPaginas([p1, p2]);
  assert.equal(r.itens.length, 4, JSON.stringify(r.itens.map((i) => i.descricao)));
  const [a, b, c, d] = r.itens;
  assert.equal(a.descricao, 'Arroz tipo 1, longo fino, pacote de 5 kg, safra recente.');
  assert.deepEqual([a.lote, a.numero, a.unidade, a.quantidade, a.valorUnit, a.valorTotal], ['1', '1', 'PCT', 300, 25.5, 7650]);
  assert.equal(b.descricao, 'Feijão carioca tipo 1, pacote de 1 kg.');
  assert.equal(c.descricao, 'Óleo de soja refinado, garrafa PET 900 ml.', 'o pedaço da página 2 completa o item 3');
  assert.deepEqual([d.numero, d.quantidade, d.valorUnit], ['4', 100, 18]);
  assert.equal(a.loteNome, 'GÊNEROS ALIMENTÍCIOS');
  assert.deepEqual(r.avisos, []);
});

test('PDF: a linha do corpo com as bordas em outro lugar que o cabeçalho, e unidade grudada na quantidade', () => {
  const pg = {
    numero: 1,
    largura: 595,
    altura: 842,
    trechos: [
      tr('N° Item', 55, 110),
      tr('Descrição', 150, 110),
      tr('UND', 305, 110),
      tr('Quantidade', 355, 110),
      tr('Val. Unitário', 405, 110),
      tr('Val. Total', 465, 110),
    ],
    vs: [...COLS.map((x) => ({ x, y0: 100, y1: 120 })), ...[50, 80, 320, 370, 420, 480, 520].map((x) => ({ x, y0: 120, y1: 150 }))],
    hs: [100, 120, 150].map((y) => ({ x0: 50, x1: 520, y })),
  };
  // no corpo a coluna da unidade vai até 370: "PCT" (x 352) é da unidade e não da quantidade
  pg.trechos.push(
    tr('001', 55, 135, 15),
    tr('ARROZ - Arroz beneficiado tipo 1', 85, 135),
    tr('PCT', 352, 135, 15),
    tr('1300', 395, 135, 20),
    tr('30.0000', 425, 135),
    tr('39.000,00', 485, 135),
  );
  const r = itensDasPaginas([pg]);
  assert.equal(r.itens.length, 1);
  assert.deepEqual([r.itens[0].numero, r.itens[0].unidade, r.itens[0].quantidade, r.itens[0].valorUnit], ['1', 'PCT', 1300, 30]);
});

test('PDF: tabela repetida (modelo de proposta) não duplica, e o mapa de preços completa o valor que faltava', () => {
  const tabela = (numero, y0, comValor) => ({
    numero,
    largura: 595,
    altura: 842,
    trechos: [
      tr('ITEM', 55, y0 + 10),
      tr('DESCRIÇÃO', 150, y0 + 10),
      tr('UNID.', 305, y0 + 10),
      tr('QUANT.', 355, y0 + 10),
      tr('VALOR UNIT.', 405, y0 + 10),
      tr('VALOR TOTAL', 465, y0 + 10),
      tr('1', 60, y0 + 30, 5),
      tr('Caneta esferográfica azul', 85, y0 + 30),
      tr('CX', 305, y0 + 30),
      tr('10', 355, y0 + 30),
      ...(comValor ? [tr('45,00', 405, y0 + 30), tr('450,00', 465, y0 + 30)] : []),
      tr('2', 60, y0 + 50, 5),
      tr('Lápis preto nº 2', 85, y0 + 50),
      tr('CX', 305, y0 + 50),
      tr('20', 355, y0 + 50),
      ...(comValor ? [tr('12,00', 405, y0 + 50), tr('240,00', 465, y0 + 50)] : []),
    ],
    ...grade(y0, y0 + 60, [y0, y0 + 20, y0 + 40, y0 + 60]),
  });
  const r = itensDasPaginas([tabela(1, 100, false), tabela(5, 100, true), tabela(9, 100, false)]);
  assert.equal(r.itens.length, 2);
  assert.deepEqual(
    r.itens.map((i) => [i.numero, i.valorUnit]),
    [
      ['1', 45],
      ['2', 12],
    ],
  );
});

test('PDF sem bordas: cada número abre um item; frase do texto com "especificações" e "quantidades" não vira cabeçalho', () => {
  const pg = {
    numero: 1,
    largura: 595,
    altura: 842,
    trechos: [
      tr('As especificações técnicas e as quantidades estão no quadro abaixo, conforme o termo.', 50, 70, 430),
      tr('ITEM', 55, 100),
      tr('DESCRIÇÃO', 150, 100),
      tr('UNID', 305, 100),
      tr('QTD', 355, 100),
      tr('1', 60, 120, 5),
      tr('Papel sulfite A4 75g', 100, 120),
      tr('RESMA', 305, 120),
      tr('500', 355, 120),
      tr('2', 60, 135, 5),
      tr('Grampeador de mesa 26/6', 100, 135),
      tr('UN', 305, 135),
      tr('12', 355, 135),
    ],
    hs: [],
    vs: [],
  };
  const r = itensDasPaginas([pg]);
  assert.deepEqual(
    r.itens.map((i) => [i.numero, i.descricao, i.unidade, i.quantidade]),
    [
      ['1', 'Papel sulfite A4 75g', 'RESMA', 500],
      ['2', 'Grampeador de mesa 26/6', 'UN', 12],
    ],
  );
  assert.match(r.avisos.join(' '), /não traz valor de referência/);
});

test('planilha e Word: cabeçalho, lote, total, unidade junto da quantidade e células mescladas', () => {
  const m = itensDaMatriz([
    ['PLANILHA DE ITENS'],
    ['Item', 'Especificação', 'Unidade', 'Quantidade', 'Valor unitário', 'Valor total'],
    ['LOTE 02 - MATERIAL DE LIMPEZA'],
    [1, 'Detergente neutro 500 ml', 'UN', 120, 2.35, 282],
    [2, 'Água sanitária 1 litro', '', 'FD 30', '4,10', '123,00'],
    ['', 'Valor total do lote', '', '', '', '405,00'],
  ]);
  assert.deepEqual(
    m.itens.map((i) => [i.lote, i.loteNome, i.numero, i.unidade, i.quantidade, i.valorUnit]),
    [
      ['2', 'MATERIAL DE LIMPEZA', '1', 'UN', 120, 2.35],
      ['2', 'MATERIAL DE LIMPEZA', '2', 'FD', 30, 4.1],
    ],
  );
  const celula = (t, extra = '') => `<w:tc><w:tcPr>${extra}</w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const linha = (...cs) => `<w:tr>${cs.join('')}</w:tr>`;
  const xml =
    '<w:document><w:body>' +
    '<w:p><w:r><w:t>PREFEITURA MUNICIPAL DE VILA INVENTADA</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>PREGÃO ELETRÔNICO Nº 007/2026 - PROCESSO Nº 031/2026</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>LOTE 3 – INFORMÁTICA</w:t></w:r></w:p>' +
    '<w:tbl>' +
    linha(celula('ITEM'), celula('DESCRIÇÃO', '<w:gridSpan w:val="2"/>'), celula('UND'), celula('QTDE'), celula('VALOR UNIT.')) +
    linha(celula('1'), celula('Mouse óptico USB'), celula('preto'), celula('UN'), celula('15'), celula('R$ 29,90')) +
    linha(celula('2'), celula('Teclado ABNT2 USB'), celula(''), celula('UN'), celula('15'), celula('R$ 59,90')) +
    '</w:tbl></w:body></w:document>';
  const d = itensDoDocx(xml);
  assert.deepEqual(
    d.itens.map((i) => [i.lote, i.numero, i.descricao, i.unidade, i.quantidade, i.valorUnit]),
    [
      ['3', '1', 'Mouse óptico USB - preto', 'UN', 15, 29.9],
      ['3', '2', 'Teclado ABNT2 USB', 'UN', 15, 59.9],
    ],
  );
  assert.deepEqual(d.declarados, []);
  assert.equal(textoDoDocx(xml, 1), 'PREFEITURA MUNICIPAL DE VILA INVENTADA');
});

// ---- os modelos que chegam sempre: tabela longa do termo, edital com o termo anexo, credenciamento por lotes e planilha do portal

const pagina = (numero, trechos, bordas) => ({ numero, largura: 595, altura: 842, trechos, ...bordas });
const CABECALHO = (y) => [
  tr('ITEM', 55, y),
  tr('DESCRIÇÃO', 150, y),
  tr('UNID.', 305, y),
  tr('QUANT.', 355, y),
  tr('VALOR UNIT.', 405, y),
  tr('VALOR TOTAL', 465, y),
];
const linhaItem = (y, n, d, u, q, v, t) => [
  tr(String(n), 60, y, 5),
  tr(d, 85, y),
  tr(u, 305, y),
  tr(String(q), 355, y),
  ...(v ? [tr(v, 405, y), tr(t, 465, y)] : []),
];

test('PDF: cabeçalho em três linhas, papel timbrado e número da página não entram nos itens', () => {
  const timbre = (n) => [
    tr('PREFEITURA MUNICIPAL DE VILA INVENTADA', 180, 30),
    tr('Praça Central, 10 - Centro', 200, 42),
    tr(`Página ${n} de 3`, 270, 815),
    tr('www.vilainventada.exemplo', 240, 800),
  ];
  const cab = [
    tr('ITEM', 55, 112),
    tr('DESCRIÇÃO', 150, 112),
    tr('UNIDADE', 302, 104),
    tr('DE', 315, 112),
    tr('MEDIDA', 304, 120),
    tr('QUANT.', 355, 112),
    tr('VALOR', 405, 107),
    tr('UNIT.', 405, 117),
    tr('VALOR', 465, 107),
    tr('TOTAL', 465, 117),
  ];
  const p1 = pagina(
    1,
    [...timbre(1), ...cab, ...linhaItem(760, 1, 'Mesa escolar com tampo de MDF', 'UN', 10, '100,00', '1.000,00')],
    grade(98, 780, [98, 126, 740, 780]),
  );
  // o item 2 começa no pé da página 2, sem borda embaixo, e o texto termina na página 3
  const p2 = pagina(
    2,
    [
      ...timbre(2),
      ...linhaItem(70, 2, 'Cadeira escolar empilhável', 'UN', 20, '50,00', '1.000,00'),
      ...linhaItem(740, 3, 'Armário de aço com duas portas,', 'UN', 2, '900,00', '1.800,00'),
    ],
    grade(55, 780, [55, 85, 725, 780]),
  );
  const p3 = pagina(
    3,
    [
      ...timbre(3),
      tr('chapa 24, cor cinza', 85, 65),
      ...linhaItem(90, 4, 'Quadro branco 120 x 90 cm', 'UN', 5, '80,00', '400,00'),
      tr('VALOR TOTAL ESTIMADO', 85, 110),
      tr('4.200,00', 465, 110),
    ],
    grade(55, 120, [75, 100, 120]),
  );
  const r = itensDasPaginas([p1, p2, p3]);
  assert.deepEqual(
    r.itens.map((i) => [i.numero, i.descricao, i.unidade, i.quantidade, i.valorTotal]),
    [
      ['1', 'Mesa escolar com tampo de MDF', 'UN', 10, 1000],
      ['2', 'Cadeira escolar empilhável', 'UN', 20, 1000],
      ['3', 'Armário de aço com duas portas, chapa 24, cor cinza', 'UN', 2, 1800],
      ['4', 'Quadro branco 120 x 90 cm', 'UN', 5, 400],
    ],
  );
  assert.ok(r.declarados.includes(4200), 'o total do documento fica para conferir a soma');
  assert.match(textoDasPaginas([p1, p2, p3], 1), /VILA INVENTADA/);
  assert.doesNotMatch(textoDasPaginas([p1, p2, p3], 1), /Página 2/);
});

test('PDF: descrição que ocupa a página inteira é do item de antes, e o papel timbrado desenhado não corta a tabela', () => {
  // timbre num quadro com três bordas verticais, igual em todas as páginas
  const timbre = (n) => [tr('PREFEITURA MUNICIPAL DE VILA INVENTADA', 180, 30), tr('Praça Central, 10 - Centro', 200, 42), tr(`Página ${n} de 3`, 270, 815)];
  const quadro = (g) => ({
    vs: [...[50, 170, 520].map((x) => ({ x, y0: 15, y1: 60 })), ...g.vs],
    hs: [...[15, 60].map((y) => ({ x0: 50, x1: 520, y })), ...g.hs],
  });
  const texto = (y, t) => tr(t, 85, y);
  const p1 = pagina(
    1,
    [
      ...timbre(1),
      ...CABECALHO(110),
      ...linhaItem(130, 1, 'Mesa escolar com tampo de MDF', 'UN', 10, '100,00', '1.000,00'),
      texto(142, 'revestido em laminado,'),
      texto(154, 'pés em aço.'),
      ...linhaItem(180, 2, 'Rede de voleibol oficial,', 'UN', 2, '50,00', '100,00'),
      texto(770, 'com quatro lonas.'),
    ],
    quadro(grade(98, 780, [98, 120, 170, 780])),
  );
  const p2 = pagina(2, [...timbre(2), texto(100, 'Dimensões: 9,50 m por 1,00 m.'), texto(760, 'Acompanha bolsa.')], quadro(grade(80, 780, [80, 780])));
  const p3 = pagina(
    3,
    [
      ...timbre(3),
      // o item 2 acaba junto com a página 2: esta já começa no 3
      ...linhaItem(95, 3, 'Bola de vôlei', 'UN', 5, '80,00', '400,00'),
      ...linhaItem(125, 4, 'Apito', 'UN', 3, '10,00', '30,00'),
    ],
    quadro(grade(80, 135, [80, 110, 135])),
  );
  assert.deepEqual(
    itensDasPaginas([p1, p2, p3]).itens.map((i) => [i.numero, i.descricao]),
    [
      ['1', 'Mesa escolar com tampo de MDF revestido em laminado, pés em aço.'],
      ['2', 'Rede de voleibol oficial, com quatro lonas. Dimensões: 9,50 m por 1,00 m. Acompanha bolsa.'],
      ['3', 'Bola de vôlei'],
      ['4', 'Apito'],
    ],
  );
});

test('PDF: a quantidade grudada na unidade, ou só na conta do total', () => {
  const cab = CABECALHO(110).map((t) => (t.t === 'QUANT.' ? { ...t, t: 'QNTD' } : t));
  const p = pagina(
    1,
    [
      ...cab,
      ...linhaItem(130, 1, 'Arroz agulhinha tipo 1', 'KG 4.500', '', '2,00', '9.000,00'),
      ...linhaItem(150, 2, 'Feijão carioca', 'KG', '', '3,00', '36,00'),
      ...linhaItem(170, 3, 'Óleo de soja 900 ml', 'UN', 7, '8,00', '56,00'),
    ].filter((t) => t.t),
    grade(98, 180, [98, 120, 140, 160, 180]),
  );
  assert.deepEqual(
    itensDasPaginas([p]).itens.map((i) => [i.numero, i.unidade, i.quantidade, i.valorUnit]),
    [
      ['1', 'KG', 4500, 2],
      ['2', 'KG', 12, 3],
      ['3', 'UN', 7, 8],
    ],
  );
  assert.equal(campoDoRotulo('QNTD'), 'quantidade');
});

test('PDF por lotes: linha do lote com o total dela, e a segunda tabela sem cabeçalho', () => {
  const inteira = (y0, y1) => [50, 520].map((x) => ({ x, y0, y1 }));
  const p1 = pagina(
    1,
    [
      ...CABECALHO(110),
      tr('LOTE -> 0001 - SERVIÇOS DE PINTURA', 85, 130),
      tr('1.500,00', 465, 130),
      ...linhaItem(150, 1, 'Pintura de parede interna', 'M2', 100, '10,00', '1.000,00'),
      ...linhaItem(170, 2, 'Pintura de teto', 'M2', 50, '10,00', '500,00'),
      // outra tabela, colada embaixo, só com o título do lote entre as duas
      tr('LOTE II - SERVIÇOS DE PEDREIRO', 85, 200),
      ...linhaItem(230, 1, 'Assentamento de piso', 'M2', 30, '20,00', '600,00'),
      tr('Total Geral ==> 2.100,00', 85, 300),
    ],
    {
      vs: [...COLS.flatMap((x) => [120, 160, 220].map((y) => ({ x, y0: y === 120 ? 100 : y - 20 + 20, y1: y === 120 ? 120 : y + 20 }))), ...inteira(120, 140)],
      hs: [100, 120, 140, 160, 180, 220, 240].map((y) => ({ x0: 50, x1: 520, y })),
    },
  );
  // as bordas das linhas 140-180 e 220-240
  p1.vs = [
    ...COLS.map((x) => ({ x, y0: 100, y1: 120 })),
    ...inteira(120, 140),
    ...COLS.map((x) => ({ x, y0: 140, y1: 180 })),
    ...COLS.map((x) => ({ x, y0: 220, y1: 240 })),
  ];
  const r = itensDasPaginas([p1]);
  assert.deepEqual(
    r.itens.map((i) => [i.lote, i.loteNome, i.numero, i.descricao]),
    [
      ['1', 'SERVIÇOS DE PINTURA', '1', 'Pintura de parede interna'],
      ['1', 'SERVIÇOS DE PINTURA', '2', 'Pintura de teto'],
      ['2', 'SERVIÇOS DE PEDREIRO', '1', 'Assentamento de piso'],
    ],
  );
  assert.deepEqual(r.declarados, [2100]);
  assert.deepEqual(loteDoTexto('LOTE ÚNICO: Material elétrico'), { lote: '1', nome: 'Material elétrico' });
  assert.deepEqual(loteDoTexto('LOTE -> 0004 - SERVIÇOS DE JARDINAGEM 67.662,00'), { lote: '4', nome: 'SERVIÇOS DE JARDINAGEM' });
  assert.equal(loteDoTexto('Loteamento Vila Nova'), null);
});

test('PDF: a lista parcial do estudo técnico não entra, e a lista só de preços completa a dos itens', () => {
  const tabela = (numero, linhas, total) =>
    pagina(
      numero,
      [...CABECALHO(110), ...linhas.flatMap((l, k) => linhaItem(130 + k * 20, ...l)), ...(total ? [tr(`VALOR TOTAL ESTIMADO: R$ ${total}`, 85, 400)] : [])],
      grade(100, 120 + linhas.length * 20, [100, ...linhas.map((_, k) => 120 + k * 20), 120 + linhas.length * 20]),
    );
  const completa = tabela(
    7,
    [
      [1, 'Caneta azul esferográfica', 'CX', 10, '40,00', '400,00'],
      [2, 'Caderno brochura', 'UN', 20, '5,00', '100,00'],
      [3, 'Cola branca 90 g', 'UN', 30, '2,00', '60,00'],
    ],
    '560,00',
  );
  // quantidades de uma secretaria, com outra numeração e sem os valores
  const parcial = tabela(2, [
    [1, 'Tesoura sem ponta para uso infantil', 'UN', 4],
    [2, 'Caderno brochura', 'UN', 6],
  ]);
  const r = itensDasPaginas([parcial, completa]);
  assert.deepEqual(
    r.itens.map((i) => i.descricao),
    ['Caneta azul esferográfica', 'Caderno brochura', 'Cola branca 90 g'],
  );
  // "ITEM | ESPECIFICAÇÃO | VALOR UNITÁRIO", sem quantidade: só completa
  const precos = itensDaMatriz([
    ['ITEM', 'ESPECIFICAÇÃO', 'VALOR UNITÁRIO MÉDIO'],
    ['1', 'Caneta azul esferográfica', 'R$ 41,50'],
  ]).itens;
  assert.deepEqual([precos[0].quantidade, precos[0].valorUnit], [null, 41.5]);
  assert.ok(mesmoItem(precos[0], r.itens[0]));
  assert.ok(!mesmoItem(r.itens[0], r.itens[1]));
});

test('planilha de itens do portal: um item por lote, por lotes com vários itens, ID do pregão e colunas de controle', () => {
  const CAB = ['Número do lote', 'Descrição do Lote', 'Descrição do item', 'Quantidade', 'Unidade de medida', 'Unitário referência', 'Valor proposto'];
  // as colunas escondidas que o portal deixa no fim (e o ID do pregão solto no cabeçalho)
  const controle = ['lotId', 'itemId', 'sameDescription', 'requireDocuments', 'markIsRequired', 'itemSkits', 900123];
  const fim = [1, 2, 'Texto repetido da descrição', 'false', 'false', ''];
  const porItem = itensDaMatriz([
    [...CAB, ...controle],
    [1, 'Lote 1', 'Caneta azul esferográfica', 10, 'CX', 40, '', ...fim],
    [2, 'Lote 2', 'Caderno brochura', 20, 'UN', '5,00', '', ...fim],
    [3, 'Cola branca 90 g', '-', 30, 'UN', 2, '', ...fim],
  ]);
  assert.deepEqual([porItem.portal, porItem.idPortal], [true, '900123']);
  assert.deepEqual(
    porItem.itens.map((i) => [i.lote, i.numero, i.descricao, i.quantidade, i.valorUnit]),
    [
      ['', '1', 'Caneta azul esferográfica', 10, 40],
      ['', '2', 'Caderno brochura', 20, 5],
      ['', '3', 'Cola branca 90 g', 30, 2],
    ],
    'disputa por item: o número do lote é o número do item',
  );
  const porLote = itensDaMatriz([
    [...CAB, ...controle],
    [1, 'SERVIÇOS DE PINTURA', 'Pintura de parede', 100, 'M2', 10, '', ...fim],
    [1, 'SERVIÇOS DE PINTURA', 'Pintura de teto', 50, 'M2', 10, '', ...fim],
    [2, 'SERVIÇOS DE PEDREIRO', 'Assentamento de piso', 30, 'M2', 20, '', ...fim],
  ]);
  assert.deepEqual(
    porLote.itens.map((i) => [i.lote, i.loteNome, i.numero, i.descricao]),
    [
      ['1', 'SERVIÇOS DE PINTURA', '1', 'Pintura de parede'],
      ['1', 'SERVIÇOS DE PINTURA', '2', 'Pintura de teto'],
      ['2', 'SERVIÇOS DE PEDREIRO', '1', 'Assentamento de piso'],
    ],
  );
  assert.equal(campoDoRotulo('sameDescription'), null);
  assert.equal(campoDoRotulo('Número do lote'), 'lote');
  assert.equal(campoDoRotulo('Descrição do Lote'), 'loteNome');
});

test('planilha gerada: nome com o pregão, pregão na primeira linha, lance inicial e marca de referência', async () => {
  assert.equal(nomePlanilha({ orgao: 'Prefeitura Municipal de Vila Inventada', pregao: '18/2026' }), 'Pregão 18-2026 - Vila Inventada');
  assert.equal(nomePlanilha({ orgao: 'Órgão X', processo: '1/2026', data: '2026-01-02' }), 'Órgão X - 1-2026 - 02-01-2026', 'sem pregão, o nome de antes');
  assert.equal(orgaoCurto('Câmara Municipal de Cidade Nova'), 'Câmara de Cidade Nova');
  const bytes = criarPlanilhaCustos({
    orgao: 'Prefeitura Municipal de Vila Inventada',
    processo: '45/2026',
    data: '2026-03-05',
    pregao: '18/2026',
    itens: [
      {
        numero: '1',
        produto: 'Lote 1',
        especificacao: 'Mouse óptico USB',
        quantidade: 15,
        unidade: 'UN',
        valorTermo: 29.9,
        lanceInicial: true,
        marcaRef: 'Logitech ou similar',
      },
      { numero: '2', produto: 'Lote 2', especificacao: 'Teclado ABNT2', quantidade: 15, unidade: 'UN', valorTermo: null, lanceInicial: true },
    ],
  });
  const [aba] = await lerXlsxAbas(bytes);
  assert.deepEqual(aba.linhas[0].slice(1, 4), [
    'Órgão: Prefeitura Municipal de Vila Inventada',
    'Processo: 45/2026 · Pregão: 18/2026',
    'Data da disputa: 05/03/2026',
  ]);
  const cab = aba.linhas[1];
  assert.equal(cab[14], 'VALOR DE COMPRA');
  const iMarca = cab.indexOf('Marca de referência (termo)');
  assert.ok(iMarca > 33, 'coluna extra depois das contas e dos parâmetros');
  assert.equal(aba.linhas[2][iMarca], 'Logitech ou similar');
  assert.equal(aba.linhas[2][2], 'Mouse óptico USB');
  // com destacarVazios: marca, link e valor de compra sem pesquisa saem em amarelo, e a linha 1 explica
  const amarela = criarPlanilhaCustos({
    orgao: 'Órgão X',
    processo: '',
    data: '',
    pregao: '3/2026',
    destacarVazios: true,
    itens: [
      { numero: '1', produto: 'Lote 1', especificacao: 'Sem pesquisa', quantidade: 1, unidade: 'UN', valorTermo: 5 },
      {
        numero: '2',
        produto: 'Lote 2',
        especificacao: 'Já pesquisado',
        quantidade: 1,
        unidade: 'UN',
        valorTermo: 5,
        base: { marca: 'M', link: 'https://e.com', compra: 2, arquivo: 'a', aba: 'b' },
      },
    ],
  });
  const xml = Buffer.from(amarela).toString('latin1');
  assert.deepEqual(
    xml.match(/<c r="[A-Z]+\d+" s="(8|9)"\/>/g),
    ['<c r="H3" s="8"/>', '<c r="K3" s="8"/>', '<c r="O3" s="9"/>'],
    'só o item sem pesquisa fica em amarelo',
  );
  const [aba2] = await lerXlsxAbas(amarela);
  assert.match(aba2.linhas[0][7], /Preencha as células amarelas/);
});

test('planilha gerada de credenciamento por lotes: modalidade, hora e o número do item numa coluna a mais', async () => {
  assert.equal(
    nomePlanilha({ orgao: 'Prefeitura Municipal de Vila Inventada', pregao: '04/2026', modalidade: 'Credenciamento' }),
    'Credenciamento 04-2026 - Vila Inventada',
  );
  const bytes = criarPlanilhaCustos({
    orgao: 'Prefeitura Municipal de Vila Inventada',
    processo: '118/2026',
    data: '2026-03-05',
    hora: '09:30',
    pregao: '04/2026',
    modalidade: 'Credenciamento',
    idPortal: '900004',
    itens: [
      { numero: '1', itemDoLote: '1', produto: 'SERVIÇOS DE PINTURA', especificacao: 'Pintura de parede', quantidade: 100, unidade: 'M2', valorTermo: 10 },
      { numero: '1', itemDoLote: '2', produto: 'SERVIÇOS DE PINTURA', especificacao: 'Pintura de teto', quantidade: 50, unidade: 'M2', valorTermo: 10 },
      { numero: '2', itemDoLote: '1', produto: 'SERVIÇOS DE PEDREIRO', especificacao: 'Assentamento de piso', quantidade: 30, unidade: 'M2', valorTermo: 20 },
    ],
  });
  const [aba] = await lerXlsxAbas(bytes);
  assert.deepEqual(aba.linhas[0].slice(0, 4), [
    'ID: 900004',
    'Órgão: Prefeitura Municipal de Vila Inventada',
    'Processo: 118/2026 · Credenciamento: 04/2026',
    'Data da disputa: 05/03/2026 às 09:30',
  ]);
  const col = aba.linhas[1].indexOf('Nº do item no lote');
  assert.ok(col > 33);
  assert.deepEqual(
    aba.linhas.slice(2, 5).map((l) => [String(l[0]), l[1], String(l[col])]),
    [
      ['1', 'SERVIÇOS DE PINTURA', '1'],
      ['1', 'SERVIÇOS DE PINTURA', '2'],
      ['2', 'SERVIÇOS DE PEDREIRO', '1'],
    ],
  );
  // a central acha o pregão pela primeira linha, também em credenciamento e com a hora junto da data
  const id = identificarAba('Credenciamento 04-2026 - Vila Inventada', aba.nome, aba.linhas);
  assert.deepEqual([id.ids, id.processos, id.pregoes, id.datas], [['900004'], ['118/2026'], ['4/2026'], ['2026-03-05']]);
  // e a planilha gerada pode voltar como arquivo: os lotes e os itens são lidos de novo
  const volta = itensDaMatriz(aba.linhas);
  assert.equal(volta.itens.length, 3);
});
