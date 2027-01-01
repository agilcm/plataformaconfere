// As porcentagens da planilha de custos: custo, lucro e imposto que a pessoa escolhe antes de criar (dados inventados)
import assert from 'node:assert/strict';
import test from 'node:test';
import { abasParaSelar, impressao } from '../scripts/pesquisas.mjs';
import { lerXlsxAbas, lerZip } from '../src/lib/planilhaLeitura.js';
import { TRABALHO_NOVO } from '../src/lib/privado/montagem.js';
import {
  contaDaCompra,
  indexarPesquisas,
  ondeComprar,
  pesquisaDoItem,
  pesquisasDaPlanilha,
  taxasDoPedido,
  textoDaCompra,
  totalDaCompra,
} from '../src/lib/privado/ondeComprar.js';
import { CELULA_DA_TAXA, criarPlanilhaCustos } from '../src/lib/privado/planilhaCustos.js';
import { conferirTaxas, lerPorcentagem, porcentagem, precoDeVenda, TAXAS_PADRAO, taxasDaPlanilha, taxasDigitadas } from '../src/lib/privado/taxas.js';

const PREGAO = { orgao: 'Prefeitura Municipal de Vila Inventada', processo: '45/2027', data: '2027-03-05', pregao: '18/2027', destacarVazios: true };
const item = (numero, compra, quantidade = 10) => ({
  numero,
  produto: `Lote ${numero}`,
  descricao: `PRODUTO INVENTADO NÚMERO ${numero}`,
  quantidade,
  unidade: 'UN',
  valorTermo: 500,
  base: { marca: 'Exemplo', referencia: '', link: `https://loja.exemplo/${numero}`, compra, arquivo: 'a', aba: 'b' },
});
const planilha = (taxas, itens = [item('1', 80), item('2', 33.47, 3)]) => criarPlanilhaCustos({ ...PREGAO, itens, ...(taxas ? { taxas } : {}) });

/** Refaz as contas da planilha como o Excel e o Google fazem: lê as fórmulas do arquivo e calcula cada célula */
async function calcular(bytes, troca = {}) {
  const arq = await lerZip(bytes, (n) => n === 'xl/worksheets/sheet1.xml');
  const xml = new TextDecoder().decode(arq['xl/worksheets/sheet1.xml']);
  const limpo = (s) =>
    s
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  const celulas = new Map();
  for (const [, ref, , corpo] of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)>([\s\S]*?)<\/c>/g)) {
    const f = corpo.match(/<f>([\s\S]*?)<\/f>/)?.[1];
    const v = corpo.match(/<v>([\s\S]*?)<\/v>/)?.[1];
    const t = corpo.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1];
    celulas.set(ref, f != null ? { f: limpo(f) } : { v: t != null ? limpo(t) : Number(v) });
  }
  for (const [ref, v] of Object.entries(troca)) celulas.set(ref, { v });
  const emTexto = (v) => (typeof v === 'number' ? String(v).replace('.', ',') : String(v));
  const valor = (ref) => {
    const c = celulas.get(ref);
    if (!c) return 0;
    if (!('f' in c)) return c.v;
    // título: pedaços de texto e a célula da porcentagem, juntados com &
    if (/&/.test(c.f))
      return c.f
        .split('&')
        .map((p) => (p === 'CHAR(10)' ? '\n' : p.startsWith('"') ? p.slice(1, -1) : emTexto(valor(p))))
        .join('');
    const js = c.f
      .replace(/\$?([A-Z]+)\$?(\d+)/g, (_, col, lin) => `V("${col}${lin}")`)
      .replace(/\bIF\(([^,]+),([^,]+),([^)]+(?:\([^)]*\))?)\)/g, '(($1)?($2):($3))');
    assert.match(js, /^[\dV()"A-Z*/+\-.>?: ]+$/, `fórmula que o teste não conhece: ${c.f}`);
    return new Function('V', `return ${js}`)(valor);
  };
  return valor;
}
const perto = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} ≠ ${b}`);

test('porcentagem digitada: vírgula, ponto e o sinal de %; texto, vazio e negativo não valem', () => {
  assert.deepEqual(['20', '12,5', '12.5', ' 7,33 % ', '12,', '0'].map(lerPorcentagem), [20, 12.5, 12.5, 7.33, 12, 0]);
  assert.deepEqual(['', null, undefined, 'vinte', '-5', '1.000,5', '1e3', '12,55555'].map(lerPorcentagem), Array(8).fill(null));
  assert.equal(porcentagem(12.5), '12,5%');
  assert.deepEqual(taxasDigitadas({ despesas: 20, lucro: 12.5, imposto: 7.33 }), { despesas: '20', lucro: '12,5', imposto: '7,33' });
});

test('o padrão é o de sempre, cada planilha nova começa dele, e o que falta acertar diz qual campo é', () => {
  assert.deepEqual({ ...TAXAS_PADRAO }, { despesas: 20, lucro: 10, imposto: 6 });
  assert.deepEqual(TRABALHO_NOVO.taxas, { despesas: '20', lucro: '10', imposto: '6' });
  assert.deepEqual(conferirTaxas(TRABALHO_NOVO.taxas), { taxas: { despesas: 20, lucro: 10, imposto: 6 }, erro: '', campo: '' });
  const falta = conferirTaxas({ despesas: '20', lucro: '', imposto: '6' });
  assert.deepEqual([falta.taxas, falta.campo], [null, 'lucro']);
  assert.match(falta.erro, /porcentagem de lucro/);
  assert.equal(conferirTaxas({ despesas: 'x', lucro: '10', imposto: '6' }).campo, 'despesas');
  // o preço é dividido pelo que sobra depois do lucro e do imposto: com 100% não há preço que resolva
  const demais = conferirTaxas({ despesas: '20', lucro: '94', imposto: '6' });
  assert.equal(demais.taxas, null);
  assert.match(demais.erro, /somam 100%.*abaixo de 100%/);
  assert.ok(conferirTaxas({ despesas: '0', lucro: '0', imposto: '0' }).taxas, 'zero vale');
});

test('planilha no padrão: as mesmas contas de antes (÷ 0,84 e 6% do preço de venda)', async () => {
  for (const bytes of [planilha(), planilha({ ...TAXAS_PADRAO })]) {
    const v = await calcular(bytes);
    assert.deepEqual([v('AA2'), v('AC2'), v('AE2'), v('AG2')], [20, 10, 6, 1]);
    for (const [r, compra, qtd] of [
      [3, 80, 10],
      [4, 33.47, 3],
    ]) {
      const venda = (compra * 1.2) / 0.84;
      perto(v(`P${r}`), compra * 0.2, 'despesas');
      perto(v(`Q${r}`), compra * 1.2, 'custo da compra');
      perto(v(`R${r}`), venda, 'valor de venda');
      perto(v(`S${r}`), venda * 0.06, 'imposto');
      perto(v(`L${r}`), venda * 1.05, 'lance máximo');
      perto(v(`U${r}`), venda * 0.1, 'lucro por unidade');
      perto(v(`V${r}`), qtd * venda * 1.05, 'venda total');
      perto(v(`X${r}`), qtd * (venda * 1.05 - (compra * 1.2 + venda * 0.06)), 'lucro do item');
    }
    assert.deepEqual(
      [v('P2'), v('R2'), v('S2')],
      ['20% Despesas adicionais \n(frete, Difal e outras)', 'Valor de venda para lucrar 10%', '6% imposto sobre valor de venda'],
    );
  }
});

test('planilha com outras porcentagens: o lucro que sobra é o que foi digitado, e os títulos dizem quais são', async () => {
  const taxas = { despesas: 15, lucro: 12.5, imposto: 7.3 };
  const bytes = planilha(taxas);
  const v = await calcular(bytes);
  assert.deepEqual([v(CELULA_DA_TAXA.despesas), v(CELULA_DA_TAXA.lucro), v(CELULA_DA_TAXA.imposto)], [15, 12.5, 7.3]);
  for (const r of [3, 4]) {
    perto(v(`U${r}`) / v(`R${r}`), 0.125, 'lucro sobre a venda');
    perto(v(`S${r}`) / v(`R${r}`), 0.073, 'imposto sobre a venda');
    perto(v(`P${r}`) / v(`O${r}`), 0.15, 'despesas sobre a compra');
    // o exemplo da tela faz a mesma conta
    const c = precoDeVenda(v(`O${r}`), taxas);
    perto(c.venda, v(`R${r}`));
    perto(c.custo, v(`Q${r}`));
    perto(c.imposto, v(`S${r}`));
    perto(c.lucro, v(`U${r}`));
  }
  // quem abre sem recalcular já vê os títulos certos
  const [aba] = await lerXlsxAbas(bytes);
  assert.deepEqual(
    [aba.linhas[1][15], aba.linhas[1][17], aba.linhas[1][18]],
    ['15% Despesas adicionais \n(frete, Difal e outras)', 'Valor de venda para lucrar 12,5%', '7,3% imposto sobre valor de venda'],
  );
  assert.deepEqual([v('P2'), v('R2'), v('S2')], [aba.linhas[1][15], aba.linhas[1][17], aba.linhas[1][18]]);
  assert.match(aba.linhas[0][25], /Porcentagens desta planilha/);
});

test('trocar o número na própria planilha refaz os preços e os títulos', async () => {
  const v = await calcular(planilha(), { AA2: 30, AC2: 5, AE2: 8 });
  perto(v('U3') / v('R3'), 0.05);
  perto(v('S3') / v('R3'), 0.08);
  perto(v('Q3'), 80 * 1.3);
  assert.equal(v('R2'), 'Valor de venda para lucrar 5%');
});

test('a planilha lida de volta traz as porcentagens, só quando não são as de sempre', async () => {
  const origem = { arquivo: 'Pregão 18-2027 - Vila Inventada', arquivoId: 'A1', modificado: '2027-03-01T10:00:00Z' };
  const ler = async (taxas) => pesquisasDaPlanilha(await lerXlsxAbas(planilha(taxas)), origem);
  const [padrao] = await ler();
  assert.equal('taxas' in padrao, false);
  const taxas = { despesas: 15, lucro: 12.5, imposto: 7.3 };
  const [outra] = await ler(taxas);
  assert.deepEqual(outra.taxas, taxas);
  // vão junto da pesquisa de cada item, no item ganho e na busca do termo novo
  const p = {
    chave: 'p1',
    orgao: PREGAO.orgao,
    cidade: 'Vila Inventada',
    processo: '45/2027',
    dataPregao: '2027-03-05',
    itens: [{ lote: '1', descricao: 'PRODUTO INVENTADO NÚMERO 1' }],
  };
  assert.deepEqual(ondeComprar([p], [outra]).get('p1|1').taxas, taxas);
  assert.equal('taxas' in ondeComprar([p], [padrao]).get('p1|1'), false);
  assert.deepEqual(pesquisaDoItem('PRODUTO INVENTADO NÚMERO 2', indexarPesquisas([outra])).usar.taxas, taxas);
  // trocar só as porcentagens conta como planilha mudada; no padrão, a impressão digital é a de antes
  assert.equal(impressao(padrao), impressao({ itens: padrao.itens }));
  assert.equal(abasParaSelar([outra], new Set([impressao(padrao)])).length, 1);
  assert.deepEqual(abasParaSelar([outra])[0].taxas, taxas);
});

test('porcentagens na planilha de outro molde, com vírgula ou com conta que não fecha', () => {
  const linha = (a, b, c) => [
    ['x'],
    ['Descrição do item', 'Despesas adicionais (%)', a, 'Margem de lucro pretendida (%)', b, 'Simples Nacional  (%)', c, 'Markup', 1],
  ];
  assert.deepEqual(taxasDaPlanilha(linha('12,5', 10, 7.33333)), { despesas: 12.5, lucro: 10, imposto: 7.3333 });
  assert.equal(taxasDaPlanilha(linha('', 10, 6)), null);
  assert.equal(taxasDaPlanilha(linha(20, 95, 6)), null);
  assert.equal(taxasDaPlanilha([['Descrição do item', '20% Despesas adicionais \n(frete, Difal e outras)']]), null);
  assert.equal(taxasDaPlanilha(undefined), null);
});

test('na hora do pedido: "pague até" usa o lucro da planilha daquele pregão', () => {
  const taxas = { despesas: 15, lucro: 12.5, imposto: 7.3 };
  const c = contaDaCompra(100, 60, taxas);
  perto(c.custo, 60 * 1.15 + 7.3);
  assert.equal(c.ate, 69.73, '100 × (1 − 0,125 − 0,073) ÷ 1,15, sem passar do teto');
  assert.equal(c.empata, 80.6);
  // comprar pelo teto dá o lucro pedido; um centavo a mais, já não
  assert.ok(contaDaCompra(100, c.ate, taxas).margem >= 0.125 - 1e-9 && contaDaCompra(100, c.ate + 0.01, taxas).margem < 0.125);
  // a ida e a volta: o preço que a planilha sugere para uma compra de R$ 60 deixa pagar R$ 60
  perto(contaDaCompra(precoDeVenda(60, taxas).venda, 60, taxas).margem, 0.125);
  assert.deepEqual(contaDaCompra(100, 60), contaDaCompra(100, 60, TAXAS_PADRAO));
  const linha = (preco, compra, t) => ({
    descricao: 'Produto inventado',
    quantidade: 2,
    un: 'UN',
    preco,
    pesquisa: compra ? { compra, link: 'https://loja.exemplo/1', ...(t ? { taxas: t } : {}) } : null,
  });
  const so = [linha(100, 60, taxas), linha(50, 20, taxas)];
  assert.deepEqual([taxasDoPedido(so), totalDaCompra(so).taxas], [taxas, taxas]);
  perto(totalDaCompra(so).custo, Math.round(2 * (60 * 1.15 + 7.3 + 20 * 1.15 + 3.65) * 100) / 100);
  assert.match(textoDaCompra('OF 1/2027', so), /pagar até R\$ 69,73 \(lucro de 12,5%\)/);
  // itens de planilhas com porcentagens diferentes: a tela não diz uma só
  const misto = [linha(100, 60, taxas), linha(50, 20)];
  assert.deepEqual([taxasDoPedido(misto), totalDaCompra(misto).taxas], [null, null]);
  // item sem valor de compra não entra na conta, nem nas porcentagens dela
  assert.deepEqual(totalDaCompra([linha(100, 60, taxas), linha(50, null)]).taxas, taxas);
  assert.deepEqual([totalDaCompra([]).taxas, taxasDoPedido([])], [TAXAS_PADRAO, TAXAS_PADRAO]);
});
