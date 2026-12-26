// Relatórios de desconto (preço inicial x valor ganho) e estimado de cada lote pelo PNCP (dados sintéticos)
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoria,
  desconto,
  filtrar,
  linhasDeEditais,
  linhasDeItens,
  lucroPrevisto,
  porCategoria,
  porcento,
  porOrgao,
  tipoDoOrgao,
  totais,
} from '../src/lib/privado/descontos.js';
import { estimadosDosItens, notaDaCompra, parecido } from '../scripts/privado-pncp.mjs';
import { criarXlsx } from '../src/lib/xlsx.js';

const proc = (orgao, numero, ano, estimado, ganho, itens = [], extra = {}) => ({
  chave: `${orgao.toLowerCase().replace(/\W+/g, '-')}|${numero}|${ano}`,
  situacao: 'homologado',
  orgao,
  processo: { numero, ano },
  edital: { numero: '1', ano },
  modalidade: 'Pregão',
  objeto: 'Aquisição de materiais de teste',
  linkAmm: 'https://app2.ammlicita.org.br/pesquisa/900001',
  dataHomologacao: `${ano}-05-10T10:00:00`,
  dataTermo: null,
  dataAdjudicacao: null,
  dataPregao: null,
  estimadoAgil: estimado,
  valorAgil: ganho,
  itens,
  ...extra,
});

const processos = [
  proc('Prefeitura Municipal de Vila Teste', '10', '2026', 1000, 900, [
    { lote: '1', descricao: 'CANETA ESFEROGRAFICA AZUL', quantidade: 100, unitario: 2, estimado: 2.5 },
    { lote: '2', descricao: 'HD EXTERNO 1TB', quantidade: 2, unitario: 350, estimado: 375 },
  ]),
  proc('Prefeitura Municipal de Vila Teste', '20', '2025', 2000, 1000),
  proc('Câmara Municipal de Serra Teste', '3', '2026', 500, 490),
  proc('SAAE de Rio Teste', '4', '2026', 800, 400),
  proc('Prefeitura Municipal de Vila Teste', '30', '2026', null, 300),
  { ...proc('Prefeitura Municipal de Vila Teste', '40', '2026', 900, 100), situacao: 'em-processo' },
];

test('desconto e porcentagem', () => {
  assert.equal(desconto(1000, 900), 0.1);
  assert.equal(desconto(1000, 1100), -0.1);
  assert.equal(desconto(0, 10), null);
  assert.equal(desconto(100, null), null);
  assert.equal(porcento(0.4016), '40,2%');
  assert.equal(porcento(null), '—');
});

test('lucro previsto: só nos itens com custo, e o relatório diz em quantos', () => {
  const vila = processos[0].chave;
  // caneta: compra de 1,00 → custo 1,32 (20% de despesas e 6% de 2,00); HD com custo digitado acima do preço
  const custos = new Map([
    [`${vila}|1`, { custo: 1.32, compra: 1 }],
    [`${vila}|2`, { custo: 360 }],
  ]);
  assert.deepEqual(lucroPrevisto(processos[0], custos), { comCusto: 2, estimados: 1, itens: 2, lucro: 48, ganho: 900 });
  assert.deepEqual(lucroPrevisto(processos[0], null), { comCusto: 0, estimados: 0, itens: 2, lucro: 0, ganho: 0 });
  const linhas = linhasDeEditais(processos, custos);
  const vilaOrgao = porOrgao(linhas).find((o) => o.orgao === 'Prefeitura Municipal de Vila Teste');
  assert.deepEqual([vilaOrgao.lucro, vilaOrgao.margem, vilaOrgao.comCusto, vilaOrgao.itens], [48, 0.0533, 2, 2]);
  const camara = porOrgao(linhas).find((o) => o.tipo === 'camara');
  assert.deepEqual([camara.lucro, camara.margem, camara.comCusto], [null, null, 0], 'sem custo não vira lucro zero');
  const t = totais(linhas);
  assert.deepEqual([t.lucro, t.margem, t.comCusto], [48, 0.0533, 2]);
  const itens = linhasDeItens(processos, custos);
  assert.deepEqual(
    itens.map((i) => [i.custo, i.lucro, i.margem]),
    [
      [1.32, 68, 0.34],
      [360, -20, -0.0286],
    ],
  );
  const papelaria = porCategoria(itens).find((c) => c.nome === 'Papelaria e escritório');
  assert.deepEqual([papelaria.lucro, papelaria.margem, papelaria.itens], [68, 0.34, 1]);
  assert.equal(totais(linhasDeEditais(processos)).lucro, null, 'sem a lista de custos, nada muda');
});

test('tipo do órgão', () => {
  assert.deepEqual(tipoDoOrgao('Prefeitura Municipal de Vila Teste'), { tipo: 'prefeitura', cidade: 'Vila Teste' });
  assert.deepEqual(tipoDoOrgao('Câmara Municipal de São Teste - MG'), { tipo: 'camara', cidade: 'São Teste' });
  assert.equal(tipoDoOrgao('SAAE de Rio Teste').tipo, 'saae');
  assert.equal(tipoDoOrgao('Consórcio Intermunicipal Teste').tipo, 'outro');
});

test('editais: só homologadas com estimado; órgãos da melhor margem para a pior', () => {
  const linhas = linhasDeEditais(processos);
  assert.equal(linhas.length, 4);
  assert.deepEqual(
    linhas.map((l) => [l.processo, l.desconto]),
    [
      ['010/2026', 0.1],
      ['020/2025', 0.5],
      ['003/2026', 0.02],
      ['004/2026', 0.5],
    ],
  );
  const t = totais(linhas);
  assert.equal(t.estimado, 4300);
  assert.equal(t.ganho, 2790);
  assert.equal(t.desconto, 0.3512);
  assert.equal(t.mediana, 0.3);
  const orgaos = porOrgao(linhas);
  assert.deepEqual(
    orgaos.map((o) => [o.orgao, o.editais, o.desconto]),
    [
      ['Câmara Municipal de Serra Teste', 1, 0.02],
      ['Prefeitura Municipal de Vila Teste', 2, 0.3667],
      ['SAAE de Rio Teste', 1, 0.5],
    ],
  );
  assert.equal(orgaos[1].menor, 0.1);
  assert.equal(orgaos[1].maior, 0.5);
  assert.equal(filtrar(linhas, { ano: '2026', tipo: 'prefeitura' }).length, 1);
  assert.equal(filtrar(linhas, { busca: 'serra' }).length, 1);
});

test('itens com estimado e tipo de produto', () => {
  const itens = linhasDeItens(processos);
  assert.equal(itens.length, 2);
  assert.deepEqual(
    itens.map((i) => [i.lote, i.desconto, i.categoria]),
    [
      ['1', 0.2, 'Papelaria e escritório'],
      ['2', 0.0667, 'Informática e eletrônicos'],
    ],
  );
  const cats = porCategoria(itens);
  assert.deepEqual(
    cats.map((c) => [c.nome, c.estimado, c.ganho]),
    [
      ['Informática e eletrônicos', 750, 700],
      ['Papelaria e escritório', 250, 200],
    ],
  );
  assert.equal(categoria('ESCORREDOR DE ARROZ ALUMINIO'), 'Cozinha e utensílios');
  assert.equal(categoria('ARROZArroz beneficiado tipo 1'), 'Alimentos');
  assert.equal(categoria('Tinta cor Preta para ImpressoraTinta líquida'), 'Informática e eletrônicos');
  assert.equal(categoria('BOLA DE FUTEBOL tamanho oficial'), 'Esporte');
  assert.equal(categoria('Objeto sem regra conhecida'), 'Outros');
});

test('estimado de cada lote pelo PNCP: lote = número do item, conferido com o termo', () => {
  const p = {
    estimadoAgil: 1325,
    itens: [
      { lote: '04', descricao: 'Cola bastão atóxica 40 g', quantidade: 24, unitario: 7.6 },
      { lote: '9', descricao: 'Grampeador para grampo 26/6', quantidade: 5, unitario: 39 },
      { lote: '12', descricao: 'Pasta suspensa marmorizada', quantidade: 50, unitario: 4 },
    ],
  };
  const pncp = [
    { numero: 4, descricao: 'Cola bastão atóxica 40 g, branca', quantidade: 24, valorUnitarioEstimado: 10 },
    { numero: 9, descricao: 'Grampeador para grampo tipo 26/6, metal', quantidade: 5, valorUnitarioEstimado: 89 },
    // o lote 12 do termo é o item 15 no PNCP (mesma quantidade e descrição)
    { numero: 12, descricao: 'Papel sulfite A4', quantidade: 10, valorUnitarioEstimado: 30 },
    { numero: 15, descricao: 'Pasta suspensa marmorizada com haste', quantidade: 50, valorUnitarioEstimado: 12.8 },
  ];
  assert.deepEqual(estimadosDosItens(p, pncp), { estimados: { '04': 10, 9: 89, 12: 12.8 }, conferido: true });
  // soma diferente do termo: guarda os estimados, mas não confere
  assert.equal(estimadosDosItens({ ...p, estimadoAgil: 2000 }, pncp).conferido, false);
  // sem item parecido: o lote fica sem estimado
  const sem = estimadosDosItens({ estimadoAgil: 10, itens: [{ lote: '7', descricao: 'Mesa de escritório', quantidade: 3 }] }, pncp);
  assert.deepEqual(sem, { estimados: {}, conferido: false });
  assert.ok(parecido('CANETA ESFEROGRÁFICA AZUL', 'Caneta esferográfica azul, ponta média') > 0.9);
});

test('compra do PNCP: link do portal, número do processo e do edital', () => {
  const p = { amm: '900123', processo: { numero: '86', ano: '2025' }, edital: { numero: '20', ano: '2025' } };
  assert.equal(notaDaCompra({ processo: '86/2025', numeroCompra: '20', anoCompra: 2025, linkSistemaOrigem: 'app2.ammlicita.org.br/pesquisa/900123' }, p), 3);
  // o órgão que publica com o número do edital e o do processo no mesmo campo
  assert.equal(notaDaCompra({ processo: '20', numeroCompra: '20 | Processo 86', anoCompra: 2025, linkSistemaOrigem: null }, p), 2);
  assert.equal(notaDaCompra({ processo: '86/2025', numeroCompra: '15', anoCompra: 2025, linkSistemaOrigem: '' }, p), 1);
  assert.equal(notaDaCompra({ processo: '86/2024', numeroCompra: '20', anoCompra: 2024, linkSistemaOrigem: 'app2.ammlicita.org.br/pesquisa/9001234' }, p), 0);
});

test('Excel com coluna de porcentagem', () => {
  const zip = criarXlsx([{ nome: 'Teste', colunas: [{ titulo: 'Desconto', tipo: 'porcentagem' }], linhas: [[0.253]] }]);
  const texto = new TextDecoder().decode(zip);
  assert.match(texto, /<c r="A2" s="7"><v>0.253<\/v><\/c>/);
  assert.match(texto, /formatCode="0.0%"/);
});
