// Leitor do termo de referência (planilha de custos): PDF com e sem bordas, Word, planilha e dados do pregão.
// Tudo com termos inventados.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lerXlsxAbas } from '../src/lib/planilhaLeitura.js';
import { criarPlanilhaCustos, nomePlanilha, orgaoCurto } from '../src/lib/privado/planilhaCustos.js';
import { campoDoRotulo, dadosDoTexto, itensDaMatriz, itensDasPaginas, itensDoDocx, numBr, numeroDoItem, orgaoDoTexto } from '../src/lib/privado/termoItens.js';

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
});

test('dados do pregão no texto do termo', () => {
  const d = dadosDoTexto(
    'PREFEITURA MUNICIPAL DE SÃO JOÃO DO TESTE Praça Central, 10 - CNPJ 00.000.000/0001-00\nEDITAL DE PREGÃO ELETRÔNICO Nº 018/2026\nPROCESSO LICITATÓRIO Nº 45/2026\nData da sessão pública: 05/03/2026 às 9h',
  );
  assert.deepEqual(d, { orgao: 'Prefeitura Municipal de São João do Teste', pregao: '18/2026', processo: '45/2026', data: '2026-03-05' });
  assert.equal(orgaoDoTexto('o MUNICÍPIO DE VILA INVENTADA, pessoa jurídica de direito público'), 'Prefeitura Municipal de Vila Inventada');
  assert.equal(orgaoDoTexto('CÂMARA MUNICIPAL DE CIDADE NOVA Pç. da Matriz, 1'), 'Câmara Municipal de Cidade Nova');
  assert.equal(orgaoDoTexto('Câmara Municipal de Cidade Nova Objeto Aquisição de material'), 'Câmara Municipal de Cidade Nova');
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
  assert.deepEqual(aba.linhas[0].slice(0, 4), [
    'Pregão: 18/2026',
    'Processo: 45/2026',
    'Data da disputa: 05/03/2026',
    'Órgão: Prefeitura Municipal de Vila Inventada',
  ]);
  const cab = aba.linhas[1];
  assert.equal(cab[13], 'VALOR DE COMPRA');
  const iMarca = cab.indexOf('Marca de referência (termo)');
  assert.ok(iMarca > 23, 'coluna extra depois das contas');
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
    ['<c r="H3" s="8"/>', '<c r="K3" s="8"/>', '<c r="N3" s="9"/>'],
    'só o item sem pesquisa fica em amarelo',
  );
  const [aba2] = await lerXlsxAbas(amarela);
  assert.match(aba2.linhas[0][4], /Preencha as células amarelas/);
});

test('pregão ganho: o valor de compra da planilha do pregão vai para os custos dos itens ganhos (sem apagar o que já tem)', async () => {
  const { custosDoPregao } = await import('../scripts/custos.mjs');
  const processos = [
    {
      situacao: 'homologado',
      chave: 'prefeitura-municipal-de-vila-inventada|45|2026',
      orgao: 'Prefeitura Municipal de Vila Inventada',
      edital: { numero: '18', ano: '2026' },
    },
    { situacao: 'homologado', chave: 'prefeitura-municipal-de-outra|9|2026', orgao: 'Prefeitura Municipal de Outra', edital: { numero: '18', ano: '2026' } },
  ];
  const custos = [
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
    ['prefeitura-municipal-de-vila-inventada|45|2026|1', 'Prefeitura Municipal de Vila Inventada', '45/2026', '1', 'MOUSE OPTICO USB', 'UN', '15', 'R$ 25,00'],
    [
      'prefeitura-municipal-de-vila-inventada|45|2026|2',
      'Prefeitura Municipal de Vila Inventada',
      '45/2026',
      '2',
      'TECLADO ABNT2',
      'UN',
      '15',
      'R$ 50,00',
      'R$ 30,00',
      'já tinha',
    ],
    [
      'prefeitura-municipal-de-vila-inventada|45|2026|3',
      'Prefeitura Municipal de Vila Inventada',
      '45/2026',
      '3',
      'MONITOR 21 POLEGADAS',
      'UN',
      '2',
      'R$ 700,00',
    ],
    ['prefeitura-municipal-de-outra|9|2026|1', 'Prefeitura Municipal de Outra', '9/2026', '1', 'MOUSE OPTICO USB', 'UN', '5', 'R$ 20,00'],
  ];
  const planilha = [
    ['Pregão: 18/2026', 'Processo: 45/2026', 'Data da disputa: 05/03/2026', 'Órgão: Prefeitura Municipal de Vila Inventada'],
    [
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
      'QUANT.',
      'VALOR DE COMPRA',
    ],
    ['1', 'Lote 1', 'Mouse óptico USB, 1000 dpi', '15', 'UN', 'R$ 29,90', '', 'Logi', '', '', 'https://exemplo.com/mouse', '', '15', 'R$ 12,50'],
    ['2', 'Lote 2', 'Teclado ABNT2 USB', '15', 'UN', 'R$ 59,90', '', '', '', '', '', '', '15', 'R$ 28,00'],
    ['3', 'Lote 3', 'Cadeira giratória', '2', 'UN', 'R$ 800,00', '', '', '', '', '', '', '2', 'R$ 400,00'],
  ];
  const r = custosDoPregao(custos, planilha, processos, '2026-03-20');
  assert.equal(r.pregao, '18/2026');
  assert.equal(r.chave, 'prefeitura-municipal-de-vila-inventada|45|2026', 'o órgão da planilha separa os dois pregões 18/2026');
  assert.deepEqual(r.atualizacoes, [
    { celula: "'Custos'!I2", valor: 12.5 },
    { celula: "'Custos'!J2", valor: 'Logi · https://exemplo.com/mouse' },
    { celula: "'Custos'!K2", valor: '20/03/2026' },
  ]);
  assert.equal(r.semPar.length, 1, 'item 3: monitor no ganho, cadeira na planilha → não preenche');
  assert.match(r.semPar[0], /item 3/);
  assert.match(custosDoPregao(custos, [['Pregão: 7/2026'], ...planilha.slice(1)], processos).erro, /ainda não está homologado/);
});

test('o que já foi pesquisado: mesma descrição primeiro e, entre pesquisas equivalentes, a mais recente', async () => {
  const { extrairCotacoes, indexar, pesquisaRecente } = await import('../src/lib/privado/baseCustos.js');
  const cab = [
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
    'QUANT.',
    'VALOR DE COMPRA',
  ];
  const aba = (linhas) => ({ nome: 'Cotação', links: {}, linhas: [['Pregão: 1/2026'], cab, ...linhas] });
  const linha = (desc, marca, link, compra, lote = 'Lote 1') => ['1', lote, desc, '10', 'UN', '', '', marca, '', '', link, '', '10', compra];
  const antiga = extrairCotacoes([aba([linha('Detergente líquido neutro 500 ml', 'Limpol', 'https://exemplo.com/a', 1.89)])], {
    arquivo: 'Pregão 3-2026 - Cidade A',
    modificado: '2026-02-01T10:00:00Z',
  });
  const nova = extrairCotacoes([aba([linha('Detergente líquido neutro 500 ml', 'Ypê', 'https://exemplo.com/b', 2.19)])], {
    arquivo: 'Pregão 9-2026 - Cidade B',
    modificado: '2026-11-20T10:00:00Z',
  });
  const comLote = extrairCotacoes([aba([linha('Cabo de rede UTP Cat6', 'Furukawa', 'https://exemplo.com/c', 2.5, 'Lote 2 - EQUIPAMENTOS DE INFORMÁTICA')])], {
    arquivo: 'x',
    modificado: '2026-10-01T00:00:00Z',
  });
  assert.equal(comLote[0].descricao, 'Cabo de rede UTP Cat6', '"Lote 2 - ..." é rótulo do lote, não vai para a frente da descrição');
  const base = indexar([...antiga, ...nova, ...comLote]);
  // mesma descrição (com outra pontuação): a pesquisa mais recente, mesmo sendo mais cara
  const r = pesquisaRecente({ produto: 'DETERGENTE', descricao: 'DETERGENTE LÍQUIDO, NEUTRO - 500 ML' }, base);
  assert.equal(r.confiavel, true);
  assert.equal(r.melhor.criterio, 'mesma descrição');
  assert.deepEqual([r.melhor.marca, r.melhor.compra, r.melhor.arquivo], ['Ypê', 2.19, 'Pregão 9-2026 - Cidade B']);
  // descrição parecida (não igual): entre as equivalentes, a mais recente
  const p = pesquisaRecente(
    { produto: 'Detergente', especificacao: 'Detergente líquido neutro 500 ml biodegradável', descricao: 'Detergente líquido neutro 500 ml biodegradável' },
    base,
  );
  assert.equal(p.melhor?.marca, 'Ypê');
});
