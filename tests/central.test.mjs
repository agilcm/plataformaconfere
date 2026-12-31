// Central das licitações ganhas: nota/pedido → item ganho, PEDIDO, Falta Pedir, SITUAÇÃO, avisos e o leitor de pedidos.
// Dados inventados (órgãos, números e produtos de exemplo).
import assert from 'node:assert/strict';
import test from 'node:test';
import { avisosDaCentral, casarItens, conferirEmpenhos, estadoDaNotaNoControle, estadoDoPregao, fino, montarCentral, notasRepetidas, numeroProcesso, pacote, pedidosCobrados, pedidosParaEntregar, recadosDosPedidos, refChave, situacaoItem, situacaoNaTela } from '../src/lib/privado/central.js';
import { cancelamentoEm, dataIso, lerPedido, numero } from '../src/lib/privado/pedidos.js';
import { juntarLotes, juntarPedido } from '../scripts/equipe.mjs';
import { documentosDoPdf, idDoPedido } from '../scripts/pedidos.mjs';

const HOJE = new Date('2026-12-24T12:00:00');
const proc = (chave, extra = {}) => ({
  chave,
  situacao: 'homologado',
  orgao: 'Prefeitura Municipal de Vila Exemplo',
  cnpjOrgao: '11.111.111/0001-11',
  processo: { numero: chave.split('|')[1], ano: chave.split('|')[2] },
  edital: null,
  dataHomologacao: '2026-06-01T10:00:00',
  valorAgil: null,
  itens: [],
  ...extra,
});
const nota = (numero, itens, extra = {}) => ({
  numero,
  emissao: '2026-07-10',
  cnpj: '11.111.111/0001-11',
  orgao: 'MUNICIPIO DE VILA EXEMPLO',
  municipio: 'Vila Exemplo-MG',
  total: itens.reduce((s, it) => s + it.total, 0),
  itens,
  ref: { processo: [], empenho: [], ordem: [], solicitacao: [], pregao: [], parcial: false },
  obs: '',
  ...extra,
});
const item = (descricao, quantidade, unitario) => ({ descricao, quantidade, unitario, total: Math.round(quantidade * unitario * 100) / 100 });

test('números de processo e empenho escritos de jeitos diferentes', () => {
  assert.equal(refChave('001782/2024'), '1782/2024');
  assert.equal(refChave('Processo 0125 / 24'), '125/2024');
  assert.equal(refChave('sem número'), '');
});

test('embalagem na descrição: caixa, fardo e C/50', () => {
  assert.equal(pacote('OLEO SOJA 900ML - CAIXA COM 20 U'), 20);
  assert.equal(pacote('ARROZ 5KG - FARDO COM 6 UNIDADES'), 6);
  assert.equal(pacote('BALAO 8 LISO ROXO C/50'), 50);
  assert.equal(pacote('Caneta azul'), 1);
});

test('cor, tamanho e código colados pelo PDF ainda distinguem os itens', () => {
  assert.ok(
    fino('CANETA 0,7 VERMELHA', 'CANETA ESFEROGRÁFICA 0,7 VERMELHACAIXA COM 50 UNIDADES') >
      fino('CANETA 0,7 VERMELHA', 'CANETA ESFEROGRÁFICA 0,7 AZULCAIXA COM 50'),
  );
  assert.ok(fino('SHORT TAM P', 'SHORT PARA FUTEBOL TAM PShort com sunga') > fino('SHORT TAM P', 'SHORT PARA FUTEBOL TAM MShort com sunga'));
  assert.ok(
    fino('PILHA ALCALINA AA', 'Pilha Alcalina AAAcondicionadas, tamanho médio (AA)') > fino('PILHA ALCALINA AA', 'Pilha Alcalina AAAAcondicionadas (AAA)'),
  );
  assert.equal(fino('Tn750', 'CARTUCHO DE TONER BROTHER NOVO TN 750'), 1);
});

test('numa nota, três itens iguais no preço vão para os três itens da ata (cada um uma vez)', () => {
  const p = proc('pm-vila|10|2026', {
    itens: [
      { descricao: 'CANETA ESFEROGRÁFICA 0,7 AZULCAIXA COM 50 UNIDADES', quantidade: 20, unitario: 26, subtotal: 520 },
      { descricao: 'CANETA ESFEROGRÁFICA 0,7 PRETACAIXA COM 50 UNIDADES', quantidade: 20, unitario: 26, subtotal: 520 },
      { descricao: 'CANETA ESFEROGRÁFICA 0,7 VERMELHACAIXA COM 50 UNIDADES', quantidade: 20, unitario: 26, subtotal: 520 },
    ],
  });
  const c = montarCentral(
    [p],
    [
      nota(1, [
        item('CANETA 0,7 PRETA - CAIXA COM 50', 2, 26),
        item('CANETA 0,7 VERMELHA - CAIXA COM 50', 3, 26),
        item('CANETA 0,7 AZUL - CAIXA COM 50', 4, 26),
      ]),
    ],
    [],
    HOJE,
  );
  const linhas = c.processos.get(p.chave).itens;
  assert.deepEqual(
    linhas.map((l) => l.pedido),
    [4, 2, 3],
  );
  assert.deepEqual(
    linhas.map((l) => l.falta),
    [16, 18, 17],
  );
});

test('caixa na nota e unidade na ata (e o contrário) convertem a quantidade', () => {
  const p = proc('pm-vila|11|2026', {
    itens: [
      { descricao: 'OLEO DE SOJA 900 ML', quantidade: 390, unitario: 7.28, subtotal: 2839.2 },
      { descricao: 'Protetor de quina em EVA, pacote com 6 unidades', quantidade: 20, unitario: 65.58, subtotal: 1311.6 },
    ],
  });
  const n = nota(2, [item('OLEO SOJA 900ML - CAIXA COM 20 U', 2.5, 145.6), item('Protetor de quina, cantoneira em E.V.A', 48, 10.93)]);
  const [oleo, quina] = montarCentral([p], [n], [], HOJE).processos.get(p.chave).itens;
  assert.equal(oleo.pedido, 50);
  assert.equal(quina.pedido, 8);
});

test('nota que cita o processo liga mesmo com a descrição diferente', () => {
  const p = proc('pm-vila|107|2026', { itens: [{ descricao: '- Banheira para bebê em polipropileno', quantidade: 22, unitario: 99.99, subtotal: 2199.78 }] });
  const sem = nota(3, [item('KIT ENXOVAL PARA GESTANTES', 12, 99.99)]);
  const com = nota(4, [item('KIT ENXOVAL PARA GESTANTES', 12, 99.99)], { obs: 'PROCESSO LICITATORIO No. 0107 / 2026' });
  assert.equal(montarCentral([p], [sem], [], HOJE).notas.get(3).semProcesso, true);
  const c = montarCentral([p], [com], [], HOJE);
  assert.deepEqual(c.notas.get(4).processos, [p.chave]);
  assert.equal(c.processos.get(p.chave).itens[0].situacao.id, 'parcial');
});

test('nota com outro detalhamento liga pelo valor total do processo', () => {
  const p = proc('cm-vila|5|2026', {
    valorAgil: 6780,
    itens: [{ descricao: 'Computador com monitor para transmissão', quantidade: 1, unitario: 6780, subtotal: 6780 }],
  });
  const n = nota(5, [item('Monitor 24 polegadas', 2, 629), item('PC Ryzen 5 16GB', 1, 5492)]);
  const c = montarCentral([p], [n], [], HOJE);
  assert.equal(c.notas.get(5).modo, 'total');
  assert.equal(c.processos.get(p.chave).itens[0].situacao.id, 'esgotado');
});

test('notas repetidas: o mesmo empenho conta uma vez; empenhos ou entregas diferentes contam todas', () => {
  const base = [item('TV 43 POLEGADAS', 3, 1645)];
  const ref = (empenho) => ({ processo: [], empenho: [empenho], ordem: [], solicitacao: [], pregao: [], parcial: false });
  const notas = [
    nota(10, base, { ref: ref('100/2026'), obs: 'Empenho: No: 100/2026' }),
    nota(11, base, { ref: ref('100/2026'), obs: 'Empenho: No: 100/2026' }),
    nota(12, base, { ref: ref('101/2026'), obs: 'Empenho: No: 101/2026' }),
    nota(13, base, { ref: ref('100/2026'), obs: 'Empenho: No: 100/2026 (Escola B)' }),
  ];
  assert.deepEqual([...notasRepetidas(notas)], [[11, 10]]);
});

test('situação do item: a pedir, parcial, pediu tudo, vencido, acima e vencendo', () => {
  const valendo = { situacao: 'vigente', dias: 200 };
  assert.equal(situacaoItem({ ganho: 10, pedido: 0 }, valendo).id, 'a-pedir');
  assert.equal(situacaoItem({ ganho: 10, pedido: 4 }, valendo).texto, 'Está válido · 40% pedido');
  assert.equal(situacaoItem({ ganho: 10, pedido: 10 }, valendo).id, 'esgotado');
  assert.equal(situacaoItem({ ganho: 10, pedido: 12 }, valendo).id, 'acima');
  assert.equal(situacaoItem({ ganho: 10, pedido: 3 }, { situacao: 'vencido', dias: -3 }).texto, 'Vencido · 30% pedido');
  assert.equal(situacaoItem({ ganho: 10, pedido: 0 }, { situacao: 'vencendo', dias: 9 }).texto, 'Está válido · a pedir · vence em 9 dias');
  assert.equal(situacaoItem({ ganho: 10, pedido: 0 }, valendo, 'em-processo').id, 'aguardando');
});

test('pedido do e-mail: baixa o saldo, liga à nota pelo empenho e a vigência final prorroga a ata', () => {
  const p = proc('pm-vila|20|2025', {
    dataHomologacao: '2025-03-01T10:00:00',
    itens: [{ descricao: 'CARTUCHO DE TONER TN 2370', quantidade: 100, unitario: 50, subtotal: 5000 }],
  });
  const pedido = {
    id: 'p1',
    orgao: 'Prefeitura Municipal de Vila Exemplo',
    cnpj: '11.111.111/0001-11',
    cidade: 'Vila Exemplo',
    documento: { tipo: 'AF', nome: 'Autorização de fornecimento', numero: '4321/2026' },
    data: '2026-08-27',
    processo: '20/2025',
    modalidade: '',
    ata: '',
    empenho: ['4321/2026'],
    refs: [],
    vigencia: { inicio: '2025-03-01', fim: '2027-02-28' },
    prazo: { texto: '01/09/2026', ate: '2026-09-01' },
    itens: [{ descricao: 'CARTUCHO DE TONER BROTHER TN 2370', un: 'UN', quantidade: 16, unitario: 50, total: 800 }],
    total: 800,
    exigencias: [],
  };
  const semNota = montarCentral([p], [], [pedido], HOJE);
  assert.equal(semNota.pedidos.get('p1').situacao, 'atrasado');
  assert.equal(semNota.processos.get(p.chave).v.prorrogada, true);
  assert.equal(semNota.processos.get(p.chave).itens[0].pedido, 16);
  assert.equal(semNota.processos.get(p.chave).itens[0].emAberto, 16);
  const n = nota(30, [item('TONER TN2370', 16, 50)], {
    emissao: '2026-09-01',
    obs: 'Empenho: No: 4321/2026',
    ref: { processo: [], empenho: ['4321/2026'], ordem: [], solicitacao: [], pregao: [], parcial: false },
  });
  const comNota = montarCentral([p], [n], [pedido], HOJE);
  assert.equal(comNota.pedidos.get('p1').situacao, 'faturado');
  assert.deepEqual(comNota.pedidos.get('p1').notas, [30]);
  const linha = comNota.processos.get(p.chave).itens[0];
  assert.equal(linha.pedido, 16, 'a nota do pedido não soma de novo');
  assert.equal(linha.faturado, 16);
  assert.equal(linha.emAberto, 0);
  const avisos = avisosDaCentral([p], semNota, [], [pedido]);
  assert.equal(avisos[0].tipo, 'atrasado');
});

test('pedido sem nota: depois da última nota lida não é atraso; nota sem referência liga pelo valor; OC sem ano liga', () => {
  const p = proc('pm-vila|21|2026', { itens: [{ descricao: 'MICROFONE SEM FIO DUPLO', quantidade: 5, unitario: 310, subtotal: 1550 }] });
  const base = {
    orgao: 'Prefeitura Municipal de Vila Exemplo',
    cnpj: '11.111.111/0001-11',
    cidade: 'Vila Exemplo',
    processo: '21/2026',
    modalidade: '',
    ata: '',
    empenho: [],
    refs: [],
    exigencias: [],
    itens: [{ descricao: 'MICROFONE SEM FIO DUPLO', un: 'UN', quantidade: 1, unitario: 310, total: 310 }],
    total: 310,
  };
  const se = { ...base, id: 'se', documento: { tipo: 'SE', nome: 'Solicitação de empenho', numero: '3141/2026' }, data: '2026-11-19' };
  const oc = {
    ...base,
    id: 'oc',
    documento: { tipo: 'OC', nome: 'Ordem de compra', numero: '777/2026' },
    data: '2026-08-03',
    prazo: { texto: '', ate: '2026-08-20' },
  };
  const velha = nota(50, [item('PAPEL A4', 1, 30)], { emissao: '2026-11-30' });
  // OC sem nota: o prazo passou antes da última nota lida → atrasado; SE mais nova: aberto, e os dias contam até a última nota
  const c1 = montarCentral([p], [velha], [se, oc], HOJE);
  assert.equal(c1.notasAte, '2026-11-30');
  assert.equal(c1.pedidos.get('oc').situacao, 'atrasado');
  assert.equal(c1.pedidos.get('se').situacao, 'aberto');
  assert.equal(c1.pedidos.get('se').diasSemNota, 11);
  const av = avisosDaCentral([p], c1, [velha], [se, oc]);
  assert.equal(av.find((a) => a.pedido === 'se').nivel, 'info');
  // prazo depois da última nota lida: ainda não é atraso
  const ocNova = { ...oc, prazo: { texto: '', ate: '2026-12-10' }, data: '2026-11-25' };
  assert.equal(montarCentral([p], [velha], [ocNova], HOJE).pedidos.get('oc').situacao, 'aberto');
  // sem prazo e parado há mais de 30 dias (dentro do período das notas) → atenção
  const semPrazo = { ...oc, prazo: null, data: '2026-09-01' };
  const c2 = montarCentral([p], [velha], [semPrazo], HOJE);
  assert.equal(avisosDaCentral([p], c2, [velha], [semPrazo]).find((a) => a.pedido === 'oc').nivel, 'medio');
  // a nota não cita nada, mas é do mesmo órgão, depois do pedido e com o mesmo valor
  const muda = nota(51, [item('MICROFONE S/ FIO', 1, 310)], { emissao: '2026-11-30' });
  const c3 = montarCentral([p], [muda], [se], HOJE);
  assert.deepEqual(c3.pedidos.get('se').notas, [51]);
  // dois pedidos iguais e uma nota só: um fica faturado e o outro continua para entregar
  const outra = { ...se, id: 'se2', documento: { ...se.documento, numero: '3142/2026' } };
  const doisIguais = montarCentral([p], [muda], [se, outra], HOJE);
  assert.deepEqual(
    ['se', 'se2'].map((id) => doisIguais.pedidos.get(id).situacao).sort(),
    ['aberto', 'faturado'],
  );
  // o mesmo valor com outro produto, e dois pedidos para uma nota: não dá para dizer que é dele
  const semPar = nota(53, [item('CADEIRA GIRATORIA', 2, 155)], { emissao: '2026-11-30' });
  assert.deepEqual(montarCentral([p], [semPar], [se, outra], HOJE).pedidos.get('se').notas, []);
  // "ORDEM DE COMPRA NUMERO: 777" na nota liga à OC 777/2026
  const daOc = nota(52, [item('MICROFONE', 1, 310)], {
    emissao: '2026-08-17',
    obs: 'ORDEM DE COMPRA NUMERO: 777',
    ref: { processo: [], empenho: [], ordem: ['777'], solicitacao: [], pregao: [], parcial: false },
  });
  assert.deepEqual(montarCentral([p], [daOc], [oc], HOJE).pedidos.get('oc').notas, [52]);
});

test('nota de dispensa: pela planilha, pelo processo ou pelo pedido; sem empenho, não há o que procurar', () => {
  const itens = [{ descricao: 'NOTEBOOK 15 POLEGADAS', quantidade: 2, unitario: 3000, subtotal: 6000 }];
  const dispensa = proc('camara-vila|5|2026', { modalidade: 'Dispensa', itens });
  const pregao = proc('pm-vila|22|2026', { modalidade: 'Pregão', itens: [{ descricao: 'LIXEIRA COM PEDAL 20 LITROS', quantidade: 10, unitario: 40, subtotal: 400 }] });
  const ref = { processo: [], empenho: [], ordem: [], solicitacao: [], pregao: [], parcial: false };
  const nota = (numero, p, i, total) => ({ numero, serie: 1, emissao: '2026-08-15', orgao: p.orgao, cnpj: p.cnpjOrgao, municipio: 'Vila Exemplo-MG', total, itens: [i], ref, obs: '' });
  const notas = [
    nota(71, dispensa, { descricao: 'NOTEBOOK 15 POLEGADAS', un: 'UN', quantidade: 2, unitario: 3000, total: 6000 }, 6000),
    nota(72, pregao, { descricao: 'LIXEIRA COM PEDAL 20 LITROS', un: 'UN', quantidade: 1, unitario: 40, total: 40 }, 40),
    nota(73, pregao, { descricao: 'CAFE EM PO', un: 'UN', quantidade: 1, unitario: 9, total: 9 }, 9),
  ];
  const controle = { licitacoes: [], itens: [], itensNota: [], notas: [{ numero: 73, status: 'Autorizadas', processo: 'DISPENSA' }] };
  const c = montarCentral([dispensa, pregao], notas, [], HOJE, controle);
  assert.deepEqual([71, 72, 73].map((k) => !!c.notas.get(k).dispensa), [true, false, true]);
  const dispensas = new Set([71, 73]);
  assert.deepEqual([71, 72].map((k) => conferirEmpenhos(notas, [], [dispensa, pregao], null, null, dispensas).get(k).situacao), ['dispensa', 'sem-empenho']);
  // a dispensa que cita o empenho é conferida como as outras
  const cita = [{ ...notas[0], ref: { ...ref, empenho: ['9/2026'] } }];
  assert.notEqual(conferirEmpenhos(cita, [], [dispensa], null, null, dispensas).get(71).situacao, 'dispensa');
});

test('pedido e nota: número trocado, entrega em partes, empenho com várias ordens, nota a mais, nota refeita e pedido antigo', () => {
  const p = proc('pm-vila|22|2026', {
    itens: [
      { descricao: 'EXTENSAO ELETRICA 30 METROS', quantidade: 100, unitario: 150, subtotal: 15000 },
      { descricao: 'LIXEIRA COM PEDAL 20 LITROS', quantidade: 100, unitario: 40, subtotal: 4000 },
      { descricao: 'CESTO DE LIXO TELADO', quantidade: 100, unitario: 12.5, subtotal: 1250 },
    ],
  });
  const pedido = (id, tipo, numero, itens, extra = {}) => ({
    id,
    orgao: 'Prefeitura Municipal de Vila Exemplo',
    cnpj: '11.111.111/0001-11',
    cidade: 'Vila Exemplo',
    documento: { tipo, nome: tipo, numero },
    data: '2026-08-10',
    processo: '22/2026',
    modalidade: '',
    ata: '',
    empenho: [numero],
    refs: [],
    exigencias: [],
    itens,
    total: Math.round(itens.reduce((s, i) => s + i.total, 0) * 100) / 100,
    ...extra,
  });
  const cita = (empenho, obs = '') => ({ obs, emissao: '2026-09-10', ref: { processo: [], empenho, ordem: [], solicitacao: [], pregao: [], parcial: false } });
  const central = (notas, pedidos) => montarCentral([p], notas, pedidos, HOJE).pedidos;
  const dois = [item('EXTENSAO 30M', 2, 150), item('LIXEIRA PEDAL 20L', 5, 40)];

  // a nota cita um empenho que não existe, com o mesmo valor e os mesmos itens
  let c = central([nota(60, dois, cita(['8111/2026']))], [pedido('a', 'AF', '811/2026', dois)]);
  assert.deepEqual([c.get('a').situacao, c.get('a').pelosItens, c.get('a').notas], ['faturado', true, [60]]);
  // "Empenho: 2324", sem o ano
  c = central([nota(61, [item('LIXEIRA PEDAL 20L', 1, 40)], cita(['2324'], 'Empenho: 2324'))], [pedido('a', 'AF', '2324/2026', dois)]);
  assert.deepEqual([c.get('a').situacao, c.get('a').falta, c.get('a').notas], ['parcial', 460, [61]]);
  assert.deepEqual(
    c.get('a').itensFaltando.map((i) => [i.quantidade, i.total]),
    [
      [2, 300],
      [4, 160],
    ],
  );
  // o empenho tem duas ordens: cada nota vai para a do valor dela
  const o1 = pedido('o1', 'OC', '901/2026', [item('CESTO DE LIXO TELADO', 4, 12.5)], { empenho: ['77/2026'], data: '2026-08-01' });
  const o2 = pedido('o2', 'OC', '902/2026', [item('CESTO DE LIXO TELADO', 10, 12.5)], { empenho: ['77/2026'], data: '2026-08-20' });
  c = central([nota(62, [item('CESTO TELADO', 10, 12.5)], cita(['77/2026'])), nota(63, [item('CESTO TELADO', 4, 12.5)], cita(['77/2026']))], [o1, o2]);
  assert.deepEqual([c.get('o1').notas, c.get('o2').notas], [[63], [62]]);
  // entrega em partes, com o número trocado nas duas notas
  c = central(
    [nota(64, [dois[0]], cita(['7555/2026'])), nota(65, [dois[1]], { ...cita(['7555/2026']), emissao: '2026-09-20' })],
    [pedido('a', 'OF', '755/2026', dois)],
  );
  assert.deepEqual([c.get('a').situacao, c.get('a').notas], ['faturado', [64, 65]]);
  // a nota errada (2 no lugar de 20) e a refeita: vale a que fecha o pedido, a outra é nota a mais
  const vinte = [item('LIXEIRA PEDAL 20L', 20, 40)];
  const notas = [
    nota(66, [item('LIXEIRA PEDAL 20L', 2, 40)], cita(['88/2026'])),
    nota(67, vinte, { ...cita(['88/2026']), emissao: '2026-09-12' }),
  ];
  const lote = [pedido('a', 'AF', '88/2026', vinte)];
  const cc = montarCentral([p], notas, lote, HOJE);
  assert.deepEqual([cc.pedidos.get('a').notas, cc.pedidos.get('a').aMais], [[67], [66]]);
  assert.match(avisosDaCentral([p], cc, notas, lote).find((a) => a.tipo === 'nota-a-mais').texto, /nota 66 .* na nota 67/);
  // a nota do valor de um pedido cancelado fica nele, e ele continua cancelado
  c = central([nota(68, dois, cita(['12/2026']))], [pedido('x', 'OC', '13/2026', dois, { cancelado: true })]);
  assert.deepEqual([c.get('x').situacao, c.get('x').notas], ['cancelado', [68]]);
  // a solicitação que virou AF é o mesmo pedido; sem nota há mais de seis meses é para conferir; o que a equipe resolveu sai da lista
  const se = pedido('se', 'SE', '5/2026', dois, { empenho: [] });
  const af = pedido('af', 'AF', '6/2026', dois, { solicitacao: '5/2026' });
  const velho = pedido('velho', 'OF', '43001', [item('CESTO DE LIXO TELADO', 1, 12.5)], { data: '2026-01-10', empenho: ['9/2026'] });
  c = central([], [se, af, velho]);
  assert.deepEqual([c.get('se').situacao, c.get('se').outro, c.get('af').situacao, c.get('velho').situacao], ['substituido', 'af', 'aberto', 'conferir']);
  // a nota cita o empenho de um pedido e, copiada de outra, a solicitação do vizinho igual: vale o empenho
  const p1 = pedido('p1', 'AF', '31/2026', dois, { solicitacao: '41/2026' });
  const p2 = pedido('p2', 'AF', '32/2026', dois, { solicitacao: '42/2026', data: '2026-08-12' });
  const copiada = { emissao: '2026-09-10', ref: { processo: [], empenho: ['31/2026'], ordem: [], solicitacao: ['42/2026'], pregao: [], parcial: false } };
  c = central([nota(76, dois, copiada), nota(77, dois, { ...cita(['32/2026']), emissao: '2026-09-12' })], [p1, p2]);
  assert.deepEqual([c.get('p1').notas, c.get('p2').notas], [[76], [77]]);
  // só com a solicitação, ela ainda diz de qual pedido é
  c = central([nota(78, dois, { ...copiada, ref: { ...copiada.ref, empenho: [] } })], [p1, p2]);
  assert.deepEqual([c.get('p1').notas, c.get('p2').notas], [[], [78]]);
  // virou o ano: a ordem sem nota saiu de novo com o empenho do ano seguinte, e a nota é da nova
  const doAno = (id, data, o = {}) => pedido(id, 'AF', `${id.length}${data.slice(5, 7)}/${data.slice(0, 4)}`, dois, { data, ...o });
  const nova = (numero, pd) => nota(numero, dois, { ...cita([pd.documento.numero]), emissao: '2026-02-10' });
  const deNovembro = doAno('nov', '2025-11-10');
  const deJaneiro = doAno('janeiro', '2026-01-20');
  c = central([nova(80, deJaneiro)], [deNovembro, deJaneiro]);
  assert.deepEqual([c.get('nov').situacao, c.get('nov').outro, c.get('janeiro').notas], ['substituido', 'janeiro', [80]]);
  // no mesmo ano são dois pedidos; de outro processo também; e com duas ordens velhas iguais não dá para saber qual saiu de novo
  const deMarco = doAno('marco', '2026-01-05');
  assert.equal(central([nova(81, deJaneiro)], [deMarco, deJaneiro]).get('marco').situacao, 'conferir');
  const doOutro = doAno('outro', '2025-11-10', { processo: '99/2025' });
  assert.equal(central([nova(82, deJaneiro)], [doOutro, deJaneiro]).get('outro').situacao, 'conferir');
  c = central([nova(83, deJaneiro)], [deNovembro, doAno('gemea', '2025-11-12'), deJaneiro]);
  assert.deepEqual([c.get('nov').situacao, c.get('gemea').situacao], ['conferir', 'conferir']);
  const daEquipe = montarCentral([p], [], [af, velho], HOJE, null, new Map([['af', { como: 'nao-vai' }]]));
  assert.equal(daEquipe.pedidos.get('af').situacao, 'resolvido');
  assert.equal(daEquipe.processos.get(p.chave).itens[0].pedido, 0, 'o que não vai ser entregue não conta como pedido');
  assert.equal(montarCentral([p], [], [af], HOJE).processos.get(p.chave).itens[0].pedido, 2);
  // parado há meses, mas a equipe diz que continua em aberto: volta para o que entregar; com o prazo vencido, em destaque
  const comPrazo = { ...velho, id: 'prazo', documento: { tipo: 'OF', numero: '43002' }, prazo: { texto: '', ate: '2026-02-10' } };
  const abertos = montarCentral([p], [], [velho, comPrazo], HOJE, null, new Map([['velho', { como: 'aberto' }], ['prazo', { como: 'aberto' }]]), '2026-12-01');
  assert.deepEqual([abertos.pedidos.get('velho').situacao, abertos.pedidos.get('velho').antigo, abertos.pedidos.get('prazo').situacao], ['aberto', false, 'atrasado']);
  assert.deepEqual(pedidosParaEntregar([velho, comPrazo], abertos).abertos.map((x) => x.id).sort(), ['prazo', 'velho']);
  assert.equal(pedidosParaEntregar([velho, comPrazo], abertos).antigos.length, 0);
  // faturado em parte e cancelado à mão: o que saiu em nota fica, o resto deixa de faltar e volta para o saldo da ata
  const parte = nota(69, [dois[0]], cita(['12/2026']));
  const emParte = pedido('ep', 'SF', '12/2026', dois, { empenho: ['12/2026'], data: '2026-08-25' });
  const antes = montarCentral([p], [parte], [emParte], HOJE);
  const depois = montarCentral([p], [parte], [emParte], HOJE, null, new Map([['ep', { como: 'cancelado' }]]));
  assert.deepEqual([antes.pedidos.get('ep').situacao, antes.pedidos.get('ep').falta > 0], ['parcial', true]);
  assert.deepEqual([depois.pedidos.get('ep').situacao, depois.pedidos.get('ep').falta, depois.pedidos.get('ep').notas], ['cancelado', undefined, [69]]);
  const pedida = (c) => c.processos.get(p.chave).itens.reduce((x, l) => x + l.pedido, 0);
  const faturada = (c) => c.processos.get(p.chave).itens.reduce((x, l) => x + l.faturado, 0);
  assert.ok(pedida(depois) < pedida(antes) && pedida(depois) === faturada(depois) && faturada(depois) === faturada(antes));
  // na aba Pedidos, o faturado em parte é "A conferir"; marcado "Continua em aberto", volta para "Em aberto" (atrasado, se o prazo passou)
  const comMarca = (pd) => situacaoNaTela(montarCentral([p], [parte], [pd], HOJE, null, new Map([['ep', { como: 'aberto' }]]), '2026-12-01').pedidos.get('ep'));
  assert.equal(situacaoNaTela(antes.pedidos.get('ep')), 'conferir');
  assert.deepEqual([comMarca(emParte), comMarca({ ...emParte, prazo: { texto: '', ate: '2026-09-25' } })], ['aberto', 'atrasado']);
  assert.deepEqual([depois, abertos].map((c) => [...c.pedidos.values()].map(situacaoNaTela)), [['cancelado'], ['aberto', 'atrasado']]);
});

test('nota sem empenho que traz tudo o que falta de um pedido faturado em parte completa o pedido, mesmo com outro produto junto', () => {
  const linhas = [item('ADOÇANTE ASPECTO FÍSICO: LÍQUIDO, FRASCO DE 100 ML', 3, 6.3), item('BISCOITO SALGADO, PACOTE DE 400 G', 40, 5)];
  const p = proc('pm-vila|33|2026', { itens: linhas.map((i) => ({ descricao: i.descricao, quantidade: 100, unitario: i.unitario, subtotal: 100 * i.unitario })) });
  const pd = {
    id: 'of',
    orgao: 'Prefeitura Municipal de Vila Exemplo',
    cnpj: '11.111.111/0001-11',
    cidade: 'Vila Exemplo-MG',
    documento: { tipo: 'OF', numero: '40010' },
    data: '2026-08-10',
    processo: '33/2026',
    empenho: ['510/2026'],
    itens: linhas,
    total: 218.9,
  };
  const biscoito = nota(70, [linhas[1]], { emissao: '2026-09-01' });
  const resto = (numero, quantidade = 3, empenho = []) =>
    nota(numero, [item('MARGARINA COM SAL 1 KG', 5, 9), item('ADOC.LIQ.BOM DIA 100ML FR', quantidade, 6.3)], {
      emissao: '2026-08-20',
      ref: { processo: [], empenho, ordem: [], solicitacao: [], pregao: [], parcial: false },
    });
  const como = (...notas) => {
    const s = montarCentral([p], notas, [pd], HOJE).pedidos.get('of');
    return [s.situacao, [...s.notas].sort()];
  };
  assert.deepEqual(como(biscoito), ['parcial', [70]]);
  assert.deepEqual(como(biscoito, resto(71)), ['faturado', [70, 71]]);
  // outra quantidade, outro empenho citado ou duas notas que servem: fica para a equipe dizer
  assert.deepEqual(como(biscoito, resto(71, 2)), ['parcial', [70]]);
  assert.deepEqual(como(biscoito, resto(71, 3, ['999/2026'])), ['parcial', [70]]);
  assert.deepEqual(como(biscoito, resto(71), resto(72)), ['parcial', [70]]);
});

test('cobranças do órgão no pedido: a mesma conversa, o número da ordem no texto e o recado do lote', () => {
  const pd = {
    id: 'a',
    cidade: 'Vila Exemplo',
    documento: { tipo: 'OC', numero: '2740/2026' },
    data: '2026-06-17',
    email: { conversa: 'c1', data: '2026-07-09T13:00:00Z' },
    recados: [{ data: '2026-10-20', texto: 'Pediu previsão de entrega' }],
  };
  const alerta = (id, data, extra) => ({ id, tipo: 'orgao', data, assunto: '', resumo: '', conversa: '', orgao: 'Prefeitura de Vila Exemplo', ...extra });
  const alertas = [
    alerta('1', '2026-11-13T17:25:00Z', { conversa: 'c1', resumo: 'Reitera o pedido de entrega' }),
    alerta('2', '2026-11-26T16:45:00Z', { resumo: 'Notificação: a OC 2740/2026 não foi entregue' }),
    alerta('3', '2026-11-27T10:00:00Z', { resumo: 'A OC 2741/2026 foi entregue' }),
    alerta('4', '2026-11-28T10:00:00Z', { resumo: 'OC 2740/2026 atrasada', orgao: 'Prefeitura de Outra Cidade' }),
    alerta('5', '2026-06-30T10:00:00Z', { conversa: 'c1', resumo: 'antes do pedido chegar' }),
  ];
  const central = { pedidos: new Map([['a', { notas: [345] }]]) };
  const r = recadosDosPedidos([pd], alertas, central, [nota(345, [], { emissao: '2026-11-01' })]).get('a');
  assert.deepEqual(
    r.map((x) => [x.data.slice(0, 10), x.depoisDaNota]),
    [
      ['2026-11-26', true],
      ['2026-11-13', true],
      ['2026-10-20', false],
    ],
  );
  assert.equal(recadosDosPedidos([{ ...pd, recados: undefined }], []).size, 0);
});

test('avisos: ata parada, sem pedido e nota sem processo', () => {
  const p = proc('pm-vila|30|2026', { itens: [{ descricao: 'PAPEL A4', quantidade: 100, unitario: 30, subtotal: 3000 }] });
  const fora = nota(40, [item('MICROFONE SEM FIO', 1, 400)], { cnpj: '99.999.999/0001-99', orgao: 'MUNICIPIO DE OUTRA CIDADE', municipio: 'Outra Cidade-MG' });
  const c = montarCentral([p], [fora], [], HOJE);
  const tipos = avisosDaCentral([p], c, [fora], []).map((a) => a.tipo);
  assert.ok(tipos.includes('parado'));
  assert.ok(tipos.includes('sem-processo'));
});

test('linha da nota com nome abreviado vai para o item da linha do pedido (mesma quantidade e preço)', () => {
  const tinta = (cor, quantidade) => ({ descricao: `Tinta para recarga de impressora, na cor ${cor}, frasco de 1 litro`, quantidade, unitario: 30, subtotal: quantidade * 30 });
  const p = proc('pm-vila|32|2026', { itens: [tinta('preto', 10), tinta('ciano', 10), tinta('amarelo', 15)] });
  const pd = {
    id: 'AF|32/2026',
    orgao: 'Prefeitura Municipal de Vila Exemplo',
    cnpj: '11.111.111/0001-11',
    cidade: 'Vila Exemplo-MG',
    documento: { tipo: 'AF', numero: '32/2026' },
    data: '2026-07-01',
    processo: '32/2026',
    empenho: ['32/2026'],
    itens: [item(p.itens[0].descricao, 6, 30), item(p.itens[1].descricao, 6, 30), item(p.itens[2].descricao, 9, 30)],
    total: 630,
  };
  const linhas = [item('Tinta de impressora - Amarela', 9, 30), item('Tinta de impressora - Ciano', 6, 30), item('Tinta de impressora - Preta', 6, 30)];
  const n = nota(41, linhas, { ref: { processo: [], empenho: ['32/2026'], ordem: [], solicitacao: [], pregao: [], parcial: false } });
  const c = montarCentral([p], [n], [pd], HOJE);
  assert.equal(c.notas.get(41).pedido, pd.id);
  assert.deepEqual(
    [0, 1, 2].map((i) => c.itens.get(`${p.chave}#${i}`).faturado),
    [6, 6, 9],
  );
  // o nome do produto continua mandando quando o pedido só coincide na quantidade
  const candidato = { p, v: { base: '2026-06-01', validoAte: '2027-06-01' } };
  const [m] = casarItens([item('Tinta de impressora - Ciano', 9, 30)], [candidato], '2026-07-01', new Set(), () => new Set([`${p.chave}#2`]));
  assert.equal(m.chave, `${p.chave}#1`);
});

test('casarItens devolve null para item sem par', () => {
  const p = proc('pm-vila|31|2026', { itens: [{ descricao: 'PAPEL A4', quantidade: 10, unitario: 30, subtotal: 300 }] });
  const c = { p, v: { base: '2026-06-01', validoAte: '2027-06-01' } };
  assert.deepEqual(casarItens([item('CADEIRA GIRATÓRIA', 1, 500)], [c], '2026-07-01'), [null]);
});

// ---------------------------------------------------------------- leitor de pedidos (layouts de exemplo)

const AF = `
  PREFEITURA MUNICIPAL DE                                Autorização de Fornecimento / Serviço
  VILA EXEMPLO                                     AF/AS        Data AF/AS       Página
  PRAÇA CENTRAL , Nº 1                             000001       21/08/2026       1/1
  CNPJ: 11.111.111/0001-11
  Solicitação Nº: 1234/2026      Empenhos Nº: 4321/2026 - 3.3.90.30 - MANUTENÇÃO
  Processo Nº: 0055 / 2024       Contrato N°: 0031 / 2025     Ata RP:          Vigência Inicial:03/03/2025
  Forma Licitação: 3 - Licitação Núm. Modalidade: 17   Modalidade: 7 - Pregão Eletrônico     Vigência Final: 02/03/2027
  Nome:   Agil CM Soluções Integradas          Banco/Agência/Conta: Banco Exemplo - 1 - 9 - 0000000 - 1
  CPF/CNPJ: 51.328.978/0001-18
  Prazo de entrega:   01/09/2026
  Dados para entrega:   PRÉDIO CENTRO ADMINISTRATIVO.
  Quantitativo
  Quantidade   Unidade   Código    Descrição                                        Valor Unitário        Total
                                   CARTUCHO DE TONER BROTHER NOVO TN 2370 - CARTUCHO DE TONER
  16,0000      UN        1001      BROTHER NOVO TN 2370                                    50,0000      800,0000
                                   Marca: Marca Exemplo -
                                                                                        Total         800,00
  FAVOR INCLUIR NA NOTA:
  NÚMERO DO EMPENHO
  NÚMERO DA AF
  SiplanWeb - Planejar Consultores Associados
`;

const OC = `
  Prefeitura de Vila Exemplo                                                   Página
  CNPJ: 11.111.111/0001-11 - Tel.: (00) 0000-0000                              1 de 1
                          ORDEM DE COMPRA Nº.: 1357/2026
Processo:     44/2025                     Modalidade: 12/2025 - Pregão
Fornecedor: 10001 - AGIL CM PRODUTOS ALIMENTICIOS LTDA - CNPJ: 51.328.978/0001-18
Setor:          02     0207 - SECRETARIA MUNICIPAL DE SAUDE
                                    DISCRIMINAÇÃO DO MATERIAL
 Lote   Item    Und     Cód.     Descrição                       Qtde.     Marca        Vlr. Unitário     Vlr. Total
 15       1     UN      10002    Lixeira plástica, resistente,   6,00      MarcaX           31,9000        191,4000
                                 com tampa e pedal na cor
                                 branco, capacidade 20 litros
Nº do Empenho: 2468/2026                                                           TOTAL     R$ 191,40
Observação:     ATA 99/2025
Data da Ordem de Compra: 09/06/2026
Data de Entrega:    9/6/2026
A(s) Nota(s) Fiscal(is) deverá (ão) vir acompanhada(s) de cópia desta autorização ou preenchida com os devidos campos: Modalidade
de Licitações e Número, Número de Autorização, Número do Empenho.
`;

test('leitor de pedidos: AF do SiplanWeb', () => {
  const p = lerPedido(AF);
  assert.equal(p.orgao, 'Prefeitura Municipal de Vila Exemplo');
  assert.equal(p.cnpj, '11.111.111/0001-11');
  assert.deepEqual(p.documento, { tipo: 'AF', nome: 'Autorização de fornecimento', numero: '4321/2026' });
  assert.equal(p.data, '2026-08-21');
  assert.equal(p.processo, '55/2024');
  assert.equal(p.modalidade, 'Pregão Eletrônico 17/2024');
  assert.deepEqual(p.empenho, ['4321/2026']);
  assert.equal(p.solicitacao, '1234/2026');
  assert.deepEqual(p.vigencia, { inicio: '2025-03-03', fim: '2027-03-02' });
  assert.deepEqual(p.prazo, { texto: '01/09/2026', ate: '2026-09-01' });
  assert.equal(p.itens.length, 1);
  assert.deepEqual(
    { ...p.itens[0], descricao: p.itens[0].descricao.slice(0, 38) },
    { descricao: 'CARTUCHO DE TONER BROTHER NOVO TN 2370', un: 'UN', quantidade: 16, unitario: 50, total: 800, marca: 'Marca Exemplo' },
  );
  assert.equal(p.total, 800);
  assert.equal(p.conferir, false);
  assert.deepEqual(p.exigencias, ['Incluir na nota: número do empenho, número da af']);
  assert.ok(!JSON.stringify(p).includes('Banco'), 'dados bancários ficam de fora');
});

test('leitor de pedidos: Ordem de Compra com descrição em várias linhas', () => {
  const p = lerPedido(OC);
  assert.equal(p.documento.tipo, 'OC');
  assert.equal(p.documento.numero, '1357/2026');
  assert.equal(p.data, '2026-06-09');
  assert.equal(p.processo, '44/2025');
  assert.equal(p.modalidade, 'Pregão 12/2025');
  assert.equal(p.ata, '99/2025');
  assert.deepEqual(p.empenho, ['2468/2026']);
  assert.equal(p.setor, 'SECRETARIA MUNICIPAL DE SAUDE');
  assert.equal(p.itens[0].quantidade, 6);
  assert.equal(p.itens[0].unitario, 31.9);
  assert.match(p.itens[0].descricao, /^Lixeira plástica, resistente, com tampa e pedal na cor branco, capacidade 20 litros/);
  assert.match(p.exigencias[0], /^A\(s\) Nota\(s\) Fiscal\(is\)/);
});

test('leitor de pedidos: exigências do corpo do e-mail e número da ordem', () => {
  const corpo = [
    '> Solicitamos, por gentileza, que conste na Nota Fiscal o número da',
    '> respectiva Ordem de Fornecimento.',
    '*AS NOTAS FISCAIS DEVEM SER TIRADAS DE ACORDO COM A MERCADORIA ENVIADA.*',
    'Ligue para (32) 0000-0000 ou escreva para compras@exemplo.gov.br para falar da nota fiscal.',
  ].join('\n');
  const p = lerPedido(OC, { extra: corpo });
  assert.ok(p.exigencias.includes('Solicitamos, por gentileza, que conste na Nota Fiscal o número da respectiva Ordem de Fornecimento.'));
  assert.ok(p.exigencias.includes('As notas fiscais devem ser tiradas de acordo com a mercadoria enviada.'));
  assert.ok(!p.exigencias.some((e) => /@|0000-0000/.test(e)), 'telefone e e-mail ficam de fora');
  // "ORDEM DE FORNECIMENTO 000001/2026" é sequência: vale a "Ordem de Serviço / Compra"
  const os = lerPedido(
    OC.replace(/ORDEM DE COMPRA Nº\.: 1357\/2026/, 'ORDEM DE FORNECIMENTO                    000001/2026') +
      '\n Ordem de Serviço / Compra                 Número do Empenho\n           006543/2026                         007654/2026\n',
  );
  assert.equal(os.documento.numero, '6543/2026');
});

test('leitor de pedidos: NAF, autorização de empenho, ordem de fornecimento nº, solicitação de fornecimento e nota de empenho', () => {
  const naf = lerPedido(`               UF:        MG                                                   Folha: 1
               Município: VILA EXEMPLO                                         Emitida por Fulano
               Entidade: PREFEITURA MUNICIPAL
                        NOTA DE AUTORIZAÇÃO DE FORNECIMENTO - PARCIAL
                   Número da NAF: 001833 / 0001 - Ordinária Data: 09/05/2025       Empenho: 003738 de 09/05/2025
C.N.P.J.: 11.111.111/0001-11          Inscrição Estadual:
Número Processo:      000076 / 2025
Data:                 11/04/2025         Modalidade: PREGÃO ELETRÔNICO          Sequencial: 000070 / 2025
Fornecedor: 090783 - AGIL CM PRODUTOS ALIMENTICIOS LTDA
CNPJ        51.328.978/0001-18                I.E.:
Item      Código       Descrição do Material / Serviço               Unidade      Quantidade           Valor Unitário           Valor Total
00002 000039358 CARREGADOR DE PAREDE:                                UN             2,0000                  165,0000                 330,00
                Carregador adaptador de energia USB-C de
                20w
Especificação:
Marca: Exemplo
00007 00049720        HEADSET                                        UND            6,0000                   79,0000                 474,00
Marca: Outra
Valor Total:                    804,00 (Oitocentos e quatro reais.)
Local de Entrega: Praça Central, 1. Das 7h às 12h.`);
  assert.deepEqual([naf.documento.tipo, naf.documento.numero, naf.data, naf.empenho, naf.processo], ['NAF', '1833/2025', '2025-05-09', ['3738/2025'], '76/2025']);
  assert.deepEqual([naf.orgao, naf.cidade, naf.modalidade, naf.total, naf.conferir], ['Prefeitura Municipal de Vila Exemplo', 'Vila Exemplo', 'Pregão Eletrônico 70/2025', 804, false]);
  assert.deepEqual(
    naf.itens.map((i) => [i.descricao, i.un, i.quantidade, i.marca]),
    [
      ['CARREGADOR DE PAREDE: Carregador adaptador de energia USB-C de 20w', 'UN', 2, 'Exemplo'],
      ['HEADSET', 'UND', 6, 'Outra'],
    ],
  );

  // duas páginas com o cabeçalho repetido, quantidade sem casas decimais e os números no meio da descrição
  const topo = `                                  PREFEITURA MUNICIPAL DE VILA EXEMPLO
                       Praça Central, 1, Centro - CNPJ 11.111.111/0001-11
                                              Autorização de Empenho
                                        Nº 002708/2025          20/10/2025
  Secretaria    Secretaria Municipal de Educação                            Processo          000167/2025
   Origem       Pregão Eletrônico Nº 000050/2025                            Termo         000185/2025
 Fornecedor     Agil Cm Produtos Alimenticios LTDA                          CNPJ         51.328.978/0001-18
 Item    Lote   Especificação                                          Unidade Quantidade       Marca         Unitário Valor Total
`;
  const rodape = `Autorizo a Entrega do(s) material(is)/Execução de Serviço(s):
MATERIAL PEDAGOGICO
Prazo de Entrega/Execução:       5 dia(s)              Condição de Pagamento:
`;
  const ae = lerPedido(`${topo}                BOLA DE FUTEBOL Tamanho: 5 (oficial)
                Circunferência: 68-70 cm
00001 00007                                                            UND          10                       53,2700       532,70
                costura interna reforçada
                para atividades recreativas
                JOGO DE SEQUÊNCIA LÓGICA Jogo de sequência
00002 00029                                                            UNIDA           3                     47,0000       141,00
                composto por cartas ou blocos, confeccionados em madeira
${rodape}                                                    1/2
\f${topo}                ou plástico resistente.
                JOGO DE XADREZ TABULEIRO EM MDF
00003 00032                                                            UNIDA           5                     43,0000       215,00
                26X26CM, COM FECHO METÁLICO
Total Geral                                                                                                                888,70
${rodape}`);
  assert.deepEqual([ae.documento.tipo, ae.documento.numero, ae.data, ae.empenho, ae.processo, ae.prazo.ate], ['AE', '2708/2025', '2025-10-20', ['2708/2025'], '167/2025', '2025-10-25']);
  assert.deepEqual([ae.total, ae.conferir, ae.modalidade], [888.7, false, 'Pregão Eletrônico 50/2025']);
  assert.deepEqual(
    ae.itens.map((i) => [i.quantidade, i.unitario, i.descricao]),
    [
      [10, 53.27, 'BOLA DE FUTEBOL Tamanho: 5 (oficial) Circunferência: 68-70 cm costura interna reforçada para atividades recreativas'],
      [3, 47, 'JOGO DE SEQUÊNCIA LÓGICA Jogo de sequência composto por cartas ou blocos, confeccionados em madeira ou plástico resistente.'],
      [5, 43, 'JOGO DE XADREZ TABULEIRO EM MDF 26X26CM, COM FECHO METÁLICO'],
    ],
  );

  const of = lerPedido(`                                                MUNICIPIO DE VILA EXEMPLO - MG
                                             CNPJ:11.111.111/0001-11
                              ORDEM DE FORNECIMENTO Nº 4539                                          Página 1 de1
FORNECEDOR: 151306: AGIL CM PRODUTOS ALIMENTICIOS LTDA
CNPJ: 51.328.978/0001-18                                                                 TELEFONE:
Processo: 96/2025 - Pregão Eletrônico (14.133/21) 23/2025 - Homologado em 24/06/2025 | Ata nº 206/2025 - De 27/06/2025
     Nº EMPENHO : 8025/Ordinaria                          Cod. SE : 5452                     DATA: 14/07/2025
          Descrição do Material/Serviço               UND           Qtde.           Vlr. Unitário         Subtotal
13779 - BANDEJA INOX                                unidade         10,0000           103,0000            1.030,00
32613 - CAIXA ORGANIZADORA 30 LITROS, EM PLASTICO
VIRGEM, DIMENSOES 48,7X33,1X27,6 CM, unidade              100,0000          35,0000             3.500,00
MARCA: Exemplo
38508 - PANELA ALUMINIO REPUXADO 26CM MARCA: Outra
              unidade              10,0000           95,0000              950,00
                                                      Valor Total:       5.480,00
Entregar até o dia 28/08/2025`);
  assert.deepEqual([of.documento.tipo, of.documento.numero, of.data, of.empenho, of.ata], ['OF', '4539/2025', '2025-07-14', ['8025/2025'], '206/2025']);
  assert.deepEqual([of.total, of.conferir, of.modalidade, of.prazo.ate], [5480, false, 'Pregão Eletrônico 23/2025', '2025-08-28']);
  assert.deepEqual(
    of.itens.map((i) => [i.descricao.slice(0, 22), i.un, i.quantidade, i.marca || '']),
    [
      ['BANDEJA INOX', 'UNIDADE', 10, ''],
      ['CAIXA ORGANIZADORA 30 ', 'UNIDADE', 100, 'Exemplo'],
      ['PANELA ALUMINIO REPUXA', 'UNIDADE', 10, 'Outra'],
    ],
  );

  const sf = lerPedido(`          ESTADO DE MINAS GERAIS                                                         SOLICITAÇÃO DE FORNECIMENTO
          MUNICIPIO DE VILA EXEMPLO                                                               Nr.: 345/2025
          CEP: 35590-000 CNPJ: 11.111.111/0001-11                        Processo Administrativo:          103/2024
                                                                         Data da Solicitação:            22/01/2025
Fornecedor: AGIL CM PRODUTOS ALIMENTICIOS LTDA
CPF/CNPJ: 51.328.978/0001-18
Item   Quantidade     Unid. Cod.            Especificação do material                   Marca         Preço Un.        Preço Total
14            3,000   UN   45018 Monitor: Tipo: LED Widescreen. Tamanho da tela: 23     AOC            637,9700            1.913,91
                                 polegadas ou superior. Tensão de entrada: 110
Total Geral:                                                                                                        1.913,91`);
  assert.deepEqual([sf.documento.tipo, sf.documento.numero, sf.data, sf.processo, sf.total], ['SF', '345/2025', '2025-01-22', '103/2024', 1913.91]);
  assert.match(sf.itens[0].descricao, /^Monitor: Tipo: LED/);

  const ne = lerPedido(`          PREFEITURA MUNICIPAL DE VILA EXEMPLO                              Nota Empenho
          CNPJ: 11.111.111/0001-11          Número da NE        Cód. Conta    Data Empenho          Página
          003961          000709           09/12/2025          1/1
          Fornecedor:        AGIL CM PRODUTOS ALIMENTICIOS LTDA - 10683
          Processo N°:         133 / 2024          CPF/CNPJ: 51.328.978/0001-18
          Quantitativo
          Quant.          Unid.          Descrição                                    Valor Unitário          Total
          6,0000          UNIDADE        PERFURADOR DE PAPEL, ABERTURA 10 MM          79,5000                 477,0000
          Total          477,00`);
  assert.deepEqual([ne.documento.tipo, ne.documento.numero, ne.data, ne.empenho, ne.processo], ['Empenho', '3961/2025', '2025-12-09', ['3961/2025'], '133/2024']);
  assert.deepEqual([ne.itens[0].descricao, ne.itens[0].quantidade, ne.conferir], ['PERFURADOR DE PAPEL, ABERTURA 10 MM', 6, false]);

  // a ata da sessão do pregão cita empenho e requisição, mas não é pedido
  assert.equal(lerPedido('ATA PREGÃO ELETRÔNICO Nº 213/2024\nAGIL CM PRODUTOS ALIMENTICIOS LTDA 51.328.978/0001-18\nNota de Empenho'), null);
});

test('PDF de pedidos: várias ordens num arquivo, ordem de duas páginas, segunda via e a segunda AF do mesmo empenho', () => {
  const pagina = (numero, linhas, fim) => `          PREFEITURA MUNICIPAL DE VILA EXEMPLO (ESTADO DE MINAS GERAIS)
          CNPJ: 11.111.111/0001-11
          ORDEM DE FORNECIMENTO DE MATERIAL OU SERVICOS - OFMS          22/07/2025
CNPJ/CPF :  51.328.978/0001-18    Empenho : 3340/2025
FORNECEDOR : AGIL CM PRODUTOS ALIMENTICIOS LTDA 6249
Processo :          272/2025          Pregão          18/2025          Nº O.F.          ${numero}
Item      Codigo           Descrição                 MARCA          Qtde          Unidade     Preço Unitário       %Desc      Preço Contratado
${linhas}
${fim ? `          TOTAL BRUTO R$          ${fim}\n          TOTAL LIQUIDO R$          ${fim}\n` : ''}          Autorizo Fornecimento de Bens e Serviço
     22/07/2025          ___________________________
Copyright © SISTEMA - Emitido em 22/08/2025 às 13:44:07          Pagina`;
  const l1 = '     1      396460 BOBINA DE PAPEL PARDO 120CM            Exemplo          2,00 BOBINA          157,0000        0,00          314,00';
  const l2 = '     2      396462 COLA BRANCA 90 GRS                     Exemplo          6    UNID.           18,0000        0,00          108';
  const l3 = '     1      400000 CADERNO BROCHURAO                      Exemplo        2 0 , 0 0  UNID.        4,9400        0,00          9 8 , 8 0';
  const pdf = [pagina('042735', l1, ''), pagina('042735', l2, '422,00'), pagina('042735', l2, '422,00'), pagina('042736', l3, '98,80')].join('\f');
  const docs = documentosDoPdf(pdf);
  assert.equal(docs.length, 2);
  const [a, b] = docs.map((d) => lerPedido(d));
  assert.deepEqual([a.documento.numero, a.total, a.conferir, a.itens.map((i) => [i.quantidade, i.total])], ['42735', 422, false, [[2, 314], [6, 108]]]);
  assert.deepEqual([b.documento.numero, b.itens[0].quantidade, b.itens[0].total, b.conferir], ['42736', 20, 98.8, false]);

  const af = (sequencia, data) =>
    lerPedido(AF.replace(/(AF\/AS\s+Data AF\/AS[^\n]*\n[^\n]*?)0*1(\s+)\d{2}\/\d{2}\/\d{4}/, (_, x, y) => `${x}${sequencia}${y}${data}`));
  const [primeira, segunda] = [af('000001', '14/01/2026'), af('000002', '25/11/2026')];
  assert.equal(primeira.documento.numero, segunda.documento.numero);
  assert.equal(segunda.documento.parte, 2);
  assert.notEqual(idDoPedido(primeira), idDoPedido(segunda), 'são dois pedidos');
});

test('leitor de pedidos: o que não é pedido para a AGIL fica de fora', () => {
  assert.equal(lerPedido('Solicitamos cotação de preços para a coleta 610/2026'), null);
  assert.equal(lerPedido(AF.replace(/51\.328\.978\/0001-18/g, '22.222.222/0001-22').replace(/Agil CM/g, 'Outra')), null);
});

test('leitor de pedidos: números, datas e cancelamento', () => {
  assert.equal(numero('9.000,0000'), 9000);
  assert.equal(dataIso('20 de Agosto de 2026'), '2026-08-20');
  assert.equal(dataIso('17/6/2026'), '2026-06-17');
  assert.ok(cancelamentoEm('informamos que o respectivo empenho foi cancelado'));
  assert.ok(cancelamentoEm('Bom dia. Fica cancelada a Ordem de Compra 1234/2026.'));
  assert.ok(cancelamentoEm('Comunicamos a anulação do empenho nº 5555/2026'));
  assert.ok(!cancelamentoEm('segue o empenho para entrega'));
  assert.ok(!cancelamentoEm('Entregar no prazo, sob pena de ter o empenho cancelado.'));
  assert.ok(!cancelamentoEm('O atraso poderá acarretar o cancelamento do empenho.'));
  assert.ok(!cancelamentoEm('Em caso de não entrega, o empenho será anulado.'));
  assert.ok(!cancelamentoEm('Solicitamos o cancelamento da nota fiscal 12 emitida com erro.'));
});

test('o mesmo pedido mandado de novo: conteúdo do mais novo, chegada do primeiro e cancelado continua', () => {
  const primeiro = { id: 'x', total: 10, email: { data: '2026-11-26T18:00:00Z', assunto: 'AF' }, cancelado: true };
  const lembrete = { id: 'x', total: 12, email: { data: '2026-12-09T10:00:00Z', assunto: 'Lembrete: AF' } };
  for (const junto of [juntarPedido(primeiro, lembrete), juntarPedido(lembrete, primeiro)]) {
    assert.equal(junto.total, 12);
    assert.equal(junto.email.data, '2026-11-26T18:00:00Z');
    assert.equal(junto.reenviadoEm, '2026-12-09T10:00:00Z');
    assert.equal(junto.cancelado, true);
  }
  const lotes = juntarLotes([{ pedidos: [primeiro] }, { pedidos: [lembrete] }]);
  assert.equal(lotes.pedidos.length, 1);
  assert.equal(lotes.pedidos[0].email.data, '2026-11-26T18:00:00Z');
});

test('lotes de pedidos: o mais novo vale e "cancelados" marca', () => {
  const junto = juntarLotes([
    {
      versao: 1,
      atualizadoEm: '2026-12-01',
      pedidos: [
        { id: 'a', total: 1 },
        { id: 'b', total: 2 },
      ],
    },
    { versao: 1, atualizadoEm: '2026-12-02', pedidos: [{ id: 'b', total: 3 }], cancelados: ['a'] },
  ]);
  assert.equal(junto.atualizadoEm, '2026-12-02');
  assert.deepEqual(
    junto.pedidos.map((p) => [p.id, p.total, !!p.cancelado]),
    [
      ['a', 1, true],
      ['b', 3, false],
    ],
  );
  assert.equal(junto.lotes, 2);
});

test('situação do pregão: válido, passível de verificar, em análise, pediu tudo e vencido', () => {
  const linha = (falta, id = 'a-pedir') => ({ falta, situacao: { id } });
  const vigente = { situacao: 'vigente', dias: 200, validoAte: '2027-07-12' };
  const vencido = { situacao: 'vencido', dias: -10, validoAte: '2026-12-14' };
  const e = (x) => estadoDoPregao({ hoje: HOJE, ...x });
  assert.equal(e({ situacao: 'em-processo', linhas: [linha(5)], v: vigente }).id, 'analise');
  assert.equal(e({ linhas: [linha(0, 'esgotado'), linha(0, 'esgotado')], v: vencido }).id, 'pediu-tudo');
  assert.equal(e({ linhas: [linha(0, 'acima')], v: vigente }).id, 'verificar', 'pedido acima do ganho pede conferência');
  assert.equal(e({ linhas: [linha(5)], v: vigente, dataPregao: '2026-07-01' }).id, 'valido');
  assert.equal(e({ linhas: [linha(5)], v: vencido, dataPregao: '2025-12-01' }).id, 'vencido');
  // um ano do pregão (a conta da planilha) já passou, mas a homologação foi depois e a ata ainda vale
  const confere = e({ linhas: [linha(5)], v: { situacao: 'vencendo', dias: 20, validoAte: '2027-01-13' }, dataPregao: '2025-12-10' });
  assert.equal(confere.id, 'verificar');
  assert.match(confere.motivos[0], /Um ano do pregão venceu em 10\/12\/2026/);
  // a vigência que veio no pedido do órgão vale por si
  assert.equal(e({ linhas: [linha(5)], v: { ...vigente, pedido: true }, dataPregao: '2025-06-01' }).id, 'valido');
  assert.equal(e({ linhas: [linha(5)], v: { situacao: 'sem-data' } }).id, 'verificar');
});

test('planilha de controle: situação da nota e número do processo', () => {
  assert.equal(estadoDaNotaNoControle({ status: 'Canceladas', processo: 'Canceladas' }).id, 'cancelada');
  assert.equal(estadoDaNotaNoControle({ status: 'Inutilizada', processo: '' }).id, 'inutilizada');
  assert.equal(estadoDaNotaNoControle({ status: 'Autorizadas', processo: 'anulada' }).conta, false);
  assert.equal(estadoDaNotaNoControle({ status: 'Autorizadas', processo: 'DUPLICADA' }).id, 'duplicada');
  assert.equal(estadoDaNotaNoControle({ status: 'Autorizadas', processo: 'PERDA' }).id, 'perda');
  assert.deepEqual(estadoDaNotaNoControle({ status: 'Autorizadas', processo: 'DISPENSA' }), { id: 'dispensa', texto: 'Dispensa', conta: true });
  assert.deepEqual(estadoDaNotaNoControle({ status: 'Carta de correção', processo: '0080/2024' }), {
    id: 'valida',
    texto: 'Carta de correção',
    conta: true,
    processo: '80/2024',
  });
  assert.equal(estadoDaNotaNoControle(undefined), null);
  assert.equal(numeroProcesso('Processo 007-2025'), '7/2025');
});

test('planilha de controle: nota cancelada não conta, o processo e o item vêm da planilha, e o pregão fica conferido', () => {
  // processo 140/2026, pregão 33/2026: a planilha usa o número do pregão
  const p = proc('pm-vila|140|2026', {
    edital: { numero: '33', ano: '2026' },
    dataHomologacao: '2026-03-20T10:00:00',
    valorAgil: 1350,
    itens: [
      { lote: '4', descricao: 'GARRAFA TERMICA 1 LITRO EM ACO INOX', quantidade: 20, unitario: 45, subtotal: 900 },
      { lote: '9', descricao: 'CAFETEIRA ELETRICA 30 XICARAS', quantidade: 3, unitario: 150, subtotal: 450 },
    ],
  });
  const outro = proc('pm-vila|141|2026', { itens: [{ lote: '1', descricao: 'GARRAFA TERMICA 1 LITRO', quantidade: 50, unitario: 45, subtotal: 2250 }] });
  const notas = [
    // a central sozinha poderia pôr esta garrafa no 141; a planilha diz que é do 33/2026 (o 140)
    nota(501, [item('GARRAFA TERM. INOX 1L MARCA EXEMPLO', 5, 45), item('BRINDE SEM EDITAL', 1, 10)]),
    // cancelada: não conta
    nota(502, [item('CAFETEIRA ELETRICA 30 XICARAS', 3, 150)]),
    // depois da planilha: a central liga sozinha
    nota(510, [item('CAFETEIRA ELETRICA 30 XICARAS', 1, 150)], { emissao: '2026-09-01' }),
  ];
  const controle = {
    licitacoes: [{ processo: '0033/2026', orgao: 'Prefeitura Municipal De Vila Exemplo', cnpj: '', valor: 1350 }],
    itens: [
      {
        processo: '0033/2026',
        orgao: 'Prefeitura Municipal De Vila Exemplo',
        cnpj: '',
        dataPregao: '2026-03-02',
        item: 4,
        descricao: 'GARRAFA TÉRMICA',
        quantidade: 20,
        unitario: 45,
      },
      {
        processo: '0033/2026',
        orgao: 'Prefeitura Municipal De Vila Exemplo',
        cnpj: '',
        dataPregao: '2026-03-02',
        item: 9,
        descricao: 'CAFETEIRA',
        quantidade: 3,
        unitario: 150,
      },
    ],
    notas: [
      { numero: 501, status: 'Autorizadas', processo: '0033/2026' },
      { numero: 502, status: 'Canceladas', processo: 'Canceladas' },
    ],
    itensNota: [
      {
        numero: 501,
        descricao: 'GARRAFA TERM. INOX 1L MARCA EXEMPLO',
        quantidade: 5,
        unitario: 45,
        itemEdital: 'GARRAFA TÉRMICA',
        processo: '0033/2026',
        noGanho: true,
      },
      { numero: 501, descricao: 'BRINDE SEM EDITAL', quantidade: 1, unitario: 10, itemEdital: 'DISPENSA', processo: '0033/2026', noGanho: false },
    ],
  };
  const c = montarCentral([p, outro], notas, [], HOJE, controle);
  const linhas = c.processos.get('pm-vila|140|2026').itens;
  assert.equal(linhas[0].pedido, 5, 'a garrafa da nota 501 foi para o item 4 do pregão 33/2026');
  assert.equal(c.processos.get('pm-vila|141|2026').itens[0].pedido, 0);
  assert.equal(linhas[1].pedido, 1, 'a nota 502 (cancelada) não conta; a 510 entra pela central');
  assert.equal(c.notas.get(502).estado, 'cancelada');
  assert.deepEqual(c.notas.get(501).processos, ['pm-vila|140|2026']);
  assert.equal(c.notas.get(501).modo, 'planilha');
  assert.equal(c.notas.get(510).planilha, false);
  const pc = c.processos.get('pm-vila|140|2026');
  assert.equal(pc.conferido, true);
  assert.equal(pc.numeroPlanilha, '33/2026');
  assert.equal(pc.dataPregao, '2026-03-02');
  assert.equal(pc.estado.id, 'valido', 'um ano do pregão (02/03/2027) e da homologação (20/03/2027): os dois ainda valem');
});

test('empenho da nota conferido com o e-mail: confere, OC no lugar do empenho, ano errado, dígito trocado, processo, outro órgão e sem empenho', () => {
  const doc = (extra) => ({
    orgao: 'Prefeitura Municipal de Vila Exemplo',
    cnpj: '11.111.111/0001-11',
    cidade: 'Vila Exemplo',
    data: '2026-03-01',
    tipo: 'AF',
    numero: '',
    empenho: [],
    solicitacao: '',
    refs: [],
    total: null,
    ...extra,
  });
  const documentos = [
    doc({ empenho: ['1500/2026'] }),
    doc({ tipo: 'OC', numero: '321/2026', empenho: ['2468/2026'] }),
    doc({ empenho: ['4784/2024'], data: '2024-10-01' }),
    doc({ empenho: ['755/2026'], data: '2026-05-02' }),
    doc({ empenho: ['900/2026'], total: 150, data: '2026-04-01' }),
    doc({ orgao: 'Câmara Municipal de Vila Exemplo', cnpj: '22.222.222/0001-22', empenho: ['77/2026'] }),
    // para as notas que trocaram o número e o e-mail prova o certo
    doc({ empenho: ['3100/2025'], data: '2025-08-01', total: 1560 }),
    doc({ tipo: 'OF', numero: '9001', empenho: ['1399/2026'], data: '2026-06-01', total: 500 }),
    doc({ tipo: 'SE', numero: '650/2026', solicitacao: '650/2026', data: '2026-06-01', total: 90 }),
    doc({ tipo: 'AF', numero: '7223/2026', refs: ['3954/2026'], empenho: ['7223/2026'], data: '2026-08-01', total: 800 }),
    doc({ empenho: ['5131/2026'], data: '2026-05-02', total: 777 }),
    doc({ empenho: ['7001/2026'], data: '2026-05-02', total: 333 }),
    // empenhos vizinhos, do mesmo dia
    doc({ tipo: 'OC', numero: '91/2026', empenho: ['4001/2026'], data: '2026-07-10', total: 16 }),
    doc({ tipo: 'OC', numero: '92/2026', empenho: ['4002/2026'], data: '2026-07-10', total: 312 }),
    // o órgão cancelou estes dois
    doc({ tipo: 'OC', numero: '95/2026', empenho: ['4050/2026'], data: '2026-07-10', total: 71, cancelado: true }),
    doc({ tipo: 'OC', numero: '96/2026', empenho: ['4060/2026'], data: '2026-07-10', total: 503, cancelado: true }),
    doc({ tipo: 'OC', numero: '93/2026', empenho: ['4003/2026'], data: '2026-07-10', total: 24 }),
    doc({ tipo: 'OC', numero: '94/2026', empenho: ['4004/2026'], data: '2026-07-10', total: 24 }),
  ];
  const ref = (empenho) => ({ processo: [], empenho, ordem: [], solicitacao: [], pregao: [], parcial: false });
  const notas = [
    nota(601, [item('CANETA', 10, 2)], { emissao: '2026-03-10', ref: ref(['1500/2026']) }),
    nota(602, [item('CANETA', 10, 2)], { emissao: '2026-03-10', ref: ref(['321/2026']) }),
    nota(603, [item('CANETA', 10, 2)], { emissao: '2024-10-20', ref: ref(['4784/2022']) }),
    nota(604, [item('CANETA', 10, 2)], { emissao: '2026-05-20', ref: ref(['7555/2026']) }),
    nota(605, [item('CANETA', 10, 2)], { emissao: '2026-05-20', ref: ref(['140/2026']) }),
    nota(606, [item('LAPIS', 100, 1.5)], { emissao: '2026-04-10' }),
    nota(607, [item('CANETA', 10, 2)], {
      emissao: '2026-03-10',
      ref: ref(['1500/2026']),
      orgao: 'CAMARA MUNICIPAL DE VILA EXEMPLO',
      cnpj: '22.222.222/0001-22',
    }),
    nota(608, [item('CANETA', 10, 2)], {
      emissao: '2026-03-10',
      ref: ref(['55/2026']),
      orgao: 'MUNICIPIO DE OUTRA CIDADE',
      cnpj: '33.333.333/0001-33',
      municipio: 'Outra Cidade-MG',
    }),
    nota(609, [item('CANETA', 10, 2)], { emissao: '2026-03-10', ref: ref(['1/2026']) }),
    nota(610, [item('TENIS', 10, 156)], { emissao: '2025-08-20', ref: ref(['3100/2023']) }),
    nota(611, [item('BOLA', 10, 30)], { emissao: '2026-06-10', ref: ref(['13999/2026']) }),
    nota(612, [item('BOLA', 10, 20)], { emissao: '2026-06-20', ref: ref(['13999/2026']) }),
    nota(613, [item('REDE', 1, 90)], { emissao: '2026-06-10', ref: ref(['650/2026']) }),
    nota(614, [item('REDE', 8, 100)], { emissao: '2026-08-10', ref: ref(['3954/2026']) }),
    nota(615, [item('APITO', 7, 111)], { emissao: '2026-05-20', ref: ref(['140/2026']) }),
    nota(619, [item('CLIPS', 2, 8)], { emissao: '2026-07-17', ref: ref(['4001/2026']) }),
    nota(620, [item('CLIPS', 39, 8)], { emissao: '2026-07-17', ref: ref(['4001/2026']) }),
    nota(621, [item('CLIPS', 3, 8)], { emissao: '2026-07-17', ref: ref(['4001/2026']) }),
    nota(622, [item('CLIPS', 50, 8)], { emissao: '2026-07-17', ref: ref(['4001/2026']) }),
    nota(623, [item('COLA', 1, 71)], { emissao: '2026-07-17', ref: ref(['4050/2026']) }),
    nota(624, [item('COLA', 1, 503)], { emissao: '2026-07-17', ref: ref(['4001/2026']) }),
    nota(618, [item('MESA', 1, 333)], { emissao: '2026-05-20', ref: { ...ref(['140/2026']), processo: ['7001/2026'] } }),
    nota(616, [item('CANETA', 10, 2)], { emissao: '2026-03-10', ref: ref(['1500/2026', '321/2026']) }),
    nota(617, [item('CANETA', 10, 2)], { emissao: '2026-03-10', ref: ref(['321/2026', '888888/2026']) }),
  ];
  const processos = [proc('pm-vila|140|2026', { edital: { numero: '33', ano: '2026' } })];
  const controle = { notas: [{ numero: 609, status: 'Canceladas', processo: 'Canceladas' }], itensNota: [], itens: [], licitacoes: [] };
  const c = conferirEmpenhos(notas, documentos, processos, controle);
  const sit = (n) => c.get(n)?.situacao;
  assert.equal(sit(601), 'confere');
  assert.equal(sit(602), 'confere-certo', 'cita a OC, e o e-mail da OC traz o empenho');
  assert.deepEqual([c.get(602).itens[0].certo, c.get(602).itens[0].erro], ['2468/2026', 'nº da OC']);
  assert.equal(sit(603), 'ano');
  assert.equal(c.get(603).itens[0].sugestao, '4784/2024');
  assert.ok(!c.get(603).itens[0].certo, 'sem o valor do empenho não há prova: continua a corrigir');
  assert.equal(sit(604), 'perto');
  assert.equal(c.get(604).itens[0].sugestao, '755/2026');
  assert.equal(sit(605), 'processo');
  assert.equal(sit(606), 'sem-empenho');
  assert.equal(c.get(606).itens[0].sugestao, '900/2026', 'o empenho provável pelo valor');
  assert.equal(sit(607), 'outro-orgao', 'a nota da câmara cita um empenho da prefeitura');
  assert.equal(sit(608), 'sem-email');
  assert.equal(c.has(609), false, 'nota cancelada não entra');

  // o e-mail prova o empenho certo: confere, dizendo qual é
  assert.equal(sit(610), 'confere-certo');
  assert.deepEqual([c.get(610).itens[0].certo, c.get(610).itens[0].erro], ['3100/2025', 'ano trocado'], 'o ano trocado, com o mesmo valor');
  for (const n of [611, 612])
    assert.deepEqual([sit(n), c.get(n).itens[0].certo], ['confere-certo', '1399/2026'], 'entrega em partes: as notas somam o empenho');
  assert.equal(c.get(611).itens[0].erro, 'dígito trocado');
  assert.deepEqual([sit(614), c.get(614).itens[0].certo, c.get(614).itens[0].erro], ['confere-certo', '7223/2026', 'outro nº da AF 7223/2026']);
  assert.deepEqual(
    [sit(618), c.get(618).itens[0].certo, c.get(618).itens[0].erro],
    ['confere-certo', '7001/2026', 'nº do processo'],
    'campos trocados na nota',
  );
  assert.equal(sit(616), 'confere-certo', 'um empenho certo e outro trocado');
  // o número existe, mas é do pedido vizinho: a nota passa do valor dele e só um empenho sem nota tem o valor dela
  assert.equal(sit(619), 'confere');
  assert.deepEqual([sit(620), c.get(620).itens[0].certo, c.get(620).itens[0].erro], ['confere-certo', '4002/2026', 'de outro pedido, de R$ 16,00']);
  assert.equal(sit(623), 'cancelado', 'o número está certo, mas o órgão cancelou o empenho');
  assert.deepEqual([sit(624), c.get(624).itens[0].certo], ['cancelado', '4060/2026'], 'o empenho certo da nota foi cancelado: não pode aparecer como confere');
  assert.equal(sit(621), 'confere', 'dois empenhos com o mesmo valor: não dá para saber qual');
  assert.equal(sit(622), 'confere', 'nenhum com o valor da nota: podem faltar documentos no e-mail');
  // sem prova, continua a corrigir
  assert.deepEqual([sit(613), c.get(613).itens[0].documento], ['so-ordem', 'SE 650/2026'], 'a solicitação veio sem o empenho: vale o número dela');
  assert.ok(!c.get(613).itens[0].certo);
  assert.deepEqual([sit(615), c.get(615).itens[0].sugestao], ['processo', '5131/2026'], 'cita o processo: o empenho provável pelo valor');
  assert.equal(sit(617), 'nao-achado', 'basta um número sem explicação para a nota não conferir');
});

test('pedidos para entregar: atrasado primeiro, depois o prazo vencido sem nota lida, os com prazo e o resto do mais novo para o mais velho', () => {
  const pd = (id, data, total = 10) => ({ id, total, data, email: { data: `${data}T10:00:00Z` }, orgao: 'Prefeitura Municipal de Vila Exemplo', documento: { tipo: 'AF', numero: id } });
  const pedidos = ['novo', 'velho', 'prazo', 'venceu', 'atrasado2', 'atrasado1', 'parado', 'faturado', 'parte'].map((id, i) => pd(id, `2026-0${i === 1 ? 6 : 9}-1${i}`));
  const central = {
    pedidos: new Map([
      ['novo', { situacao: 'aberto', prazo: '' }],
      ['velho', { situacao: 'aberto', prazo: '' }],
      ['prazo', { situacao: 'aberto', prazo: '2026-12-30' }],
      ['venceu', { situacao: 'aberto', prazo: '2026-12-11', prazoPassou: true }],
      ['atrasado2', { situacao: 'atrasado', prazo: '2026-10-19', prazoPassou: true, atrasou: true }],
      ['atrasado1', { situacao: 'atrasado', prazo: '2026-10-13', prazoPassou: true, atrasou: true }],
      ['parado', { situacao: 'conferir', prazo: '' }],
      ['faturado', { situacao: 'faturado', prazo: '' }],
      ['parte', { situacao: 'parcial', falta: 4, prazo: '', antigo: false }],
    ]),
  };
  const r = pedidosParaEntregar(pedidos, central);
  assert.deepEqual(r.abertos.map((x) => x.id), ['atrasado1', 'atrasado2', 'venceu', 'prazo', 'parte', 'novo', 'velho']);
  assert.deepEqual([r.antigos.map((x) => x.id), r.atrasados, r.valor], [['parado'], 2, 64]);
  assert.equal(pedidosParaEntregar(pedidos, central, (x) => x.id === 'novo').abertos.length, 6);

  // o que o órgão escreveu: só o recente, o que ainda pede resposta e, com nota, o que veio depois dela
  const em = (data, depoisDaNota = false) => [{ data, texto: 'x', depoisDaNota }];
  const recados = new Map([
    ['novo', em('2026-12-01T10:00:00Z')],
    ['velho', em('2026-05-01T10:00:00Z')],
    ['faturado', em('2026-12-10T10:00:00Z', true)],
    ['parado', em('2026-11-30T10:00:00Z')],
  ]);
  const cobrados = (rec) => pedidosCobrados(pedidos, rec, central, new Date('2026-12-28T12:00:00Z')).map((x) => x.id);
  assert.deepEqual(cobrados(recados), ['faturado', 'novo', 'parado']);
  assert.deepEqual(cobrados(new Map([...recados, ['faturado', em('2026-12-10T10:00:00Z')]])), ['novo', 'parado']);
});

test('empenho da nota pelo pedido que a central ligou: número solto e nota sem empenho', () => {
  const pd = { id: 'a', empenho: ['729/2026'] };
  const doc = { orgao: 'Prefeitura Municipal de Vila Exemplo', cnpj: '11.111.111/0001-11', cidade: 'Vila Exemplo', tipo: 'AF', numero: '1/2026', empenho: ['1/2026'], total: 5, data: '2026-07-01' };
  const ref = (empenho) => ({ processo: [], empenho, ordem: [], solicitacao: [], pregao: [], parcial: false });
  const notas = [
    nota(86, [item('TONER', 2, 43.4)], { ref: ref(['206']) }),
    nota(87, [item('TONER', 2, 43.4)]),
    nota(88, [item('TONER', 2, 43.4)], { ref: ref(['729/2026']) }),
  ];
  const c = conferirEmpenhos(notas, [doc], [], null, new Map(notas.map((n) => [n.numero, pd])));
  assert.deepEqual([c.get(86).situacao, c.get(86).itens[0].certo], ['confere-certo', '729/2026']);
  assert.deepEqual([c.get(87).situacao, c.get(87).itens[0].certo], ['pelo-pedido', '729/2026'], 'a nota não diz o empenho: vale o do pedido');
  assert.equal(c.get(88).itens[0].certo, undefined, 'a nota já cita o empenho do pedido');
  assert.equal(conferirEmpenhos(notas, [doc], [], null).get(86).situacao, 'nao-achado');
});

test('hora com fuso sai no horário de Brasília; a que vem sem fuso (data do pregão) fica como está', async () => {
  const { dataBR } = await import('../src/lib/privado/relatorios.js');
  assert.equal(dataBR('2026-12-21T16:45:11Z', true), '21/12/2026 13:45', 'e-mail do portal: o prazo de 30 minutos acaba às 14:16');
  assert.equal(dataBR('2026-12-27T01:30:00.000Z', true), '26/12/2026 22:30', 'de noite, o dia também muda');
  assert.equal(dataBR('2026-12-21T03:00:00Z', true), '21/12/2026 00:00');
  assert.equal(dataBR('2026-12-21T14:16:00-03:00', true), '21/12/2026 14:16');
  assert.equal(dataBR('2026-06-15T09:00', true), '15/06/2026 09:00');
  assert.equal(dataBR('2026-06-15', true), '15/06/2026');
  assert.equal(dataBR('2026-12-21T16:45:11Z'), '21/12/2026');
  assert.equal(dataBR('', true), '');
});

// ---------------------------------------------------------------- nota sem empenho: sequência, OF e pedido avulso

const pedidoOF = (id, numeroDoc, empenho, itens, extra = {}) => ({
  id,
  orgao: 'Prefeitura Municipal de Vila Exemplo',
  cnpj: '11.111.111/0001-11',
  cidade: 'Vila Exemplo',
  documento: { tipo: 'OF', nome: 'Ordem de fornecimento', numero: numeroDoc },
  data: '2026-07-01',
  processo: '',
  modalidade: '',
  ata: '',
  empenho,
  solicitacao: '',
  refs: [],
  prazo: null,
  itens,
  total: Math.round(itens.reduce((t, i) => t + i.total, 0) * 100) / 100,
  exigencias: [],
  email: { data: '2026-07-08T10:00:00Z', conversa: 'c1', assunto: '', arquivo: '' },
  ...extra,
});
const citando = (empenho) => ({ processo: [], empenho, ordem: [], solicitacao: [], pregao: [], parcial: false });

test('notas seguidas do mesmo órgão são do mesmo e-mail: a que ficou sem pedido é a do pedido que falta na sequência', () => {
  const biscoito = (q) => [item('BISCOITO DE POLVILHO 200G', q, 7)];
  const pedidos = [
    pedidoOF('a', '4001', ['501/2026'], biscoito(20)),
    pedidoOF('b', '4002', ['502/2026'], biscoito(8)),
    pedidoOF('c', '4003', ['503/2026'], biscoito(20)),
    // o mesmo valor, mas de outro e-mail
    pedidoOF('d', '3900', ['480/2026'], biscoito(20), { data: '2026-06-01', email: { data: '2026-06-02T10:00:00Z', conversa: 'c0' } }),
  ];
  const notas = [
    nota(70, biscoito(20), { ref: citando(['501/2026']) }),
    nota(71, biscoito(20)),
    nota(72, biscoito(8), { ref: citando(['502/2026']) }),
    // a que já saiu antes para o pedido "c", e foi refeita na 71
    nota(60, biscoito(20), { emissao: '2026-07-09', ref: citando(['503/2026']) }),
    nota(50, biscoito(20), { emissao: '2026-06-10', ref: citando(['480/2026']) }),
  ];
  const c = montarCentral([], notas, pedidos, HOJE);
  assert.equal(c.notas.get(71).pedido, 'c', 'dos três de R$ 140, é o do mesmo e-mail que falta entre a 70 e a 72');
  assert.deepEqual(c.pedidos.get('c').notas, [60, 71]);
  assert.equal(c.pedidos.get('c').pelaSequencia, true);
  // longe na numeração, ou com dois candidatos, não dá para saber
  const longe = notas.map((n) => (n.numero === 71 ? { ...n, numero: 90 } : n));
  assert.equal(montarCentral([], longe, pedidos, HOJE).notas.get(90).pedido, '');
  const dois = [...pedidos, pedidoOF('e', '4004', ['504/2026'], biscoito(20))];
  const comDois = montarCentral([], [...notas, nota(61, biscoito(20), { emissao: '2026-07-09', ref: citando(['504/2026']) })], dois, HOJE);
  assert.equal(comDois.notas.get(71).pedido, '');
  // dois pedidos iguais ainda sem nota: fica com o do e-mail das vizinhas, e não com o mais novo
  const novo = pedidoOF('n', '4090', ['590/2026'], biscoito(20), { data: '2026-07-09', email: { data: '2026-07-09T18:00:00Z', conversa: 'c9' } });
  const semNotas = notas.filter((n) => n.numero >= 70);
  assert.equal(montarCentral([], semNotas, [...pedidos, novo], HOJE).notas.get(71).pedido, 'c');
});

test('nota sem empenho com as mesmas linhas de um pedido só; e a que repete parte de um pedido já todo faturado', () => {
  const pedidos = [
    pedidoOF('m', '4010', ['510/2026'], [item('GELEIA DE UVA 400G', 12, 15), item('FERMENTO EM PO', 1, 4.3)], {
      email: { data: '2026-07-02T10:00:00Z', conversa: 'c2' },
      reenviadoEm: '2026-07-08T10:00:00Z',
    }),
    pedidoOF('l', '4011', ['511/2026'], [item('AVEIA EM FLOCOS', 30, 11.5), item('GRANOLA COM MEL', 6, 25)]),
  ];
  const notas = [
    nota(80, [item('GELEIA UVA DA CASA', 12, 15)]),
    nota(81, [item('GRANOLA MEL', 6, 25)]),
    nota(95, [item('AVEIA', 30, 11.5), item('GRANOLA MEL', 6, 25)], { emissao: '2026-09-01', ref: citando(['511/2026']) }),
    // outro produto com a mesma quantidade e o mesmo preço não é do pedido
    nota(96, [item('FERMENTO EM PO', 2, 4.3)], { emissao: '2026-09-20' }),
  ];
  const c = montarCentral([], notas, pedidos, HOJE);
  assert.equal(c.notas.get(80).pedido, 'm', 'as 12 geleias são a linha inteira de um pedido só');
  assert.deepEqual([c.pedidos.get('m').situacao, c.pedidos.get('m').falta], ['parcial', 4.3]);
  assert.deepEqual([c.notas.get(81).pedido, c.notas.get(81).aMais], ['', 'l'], 'o pedido já está todo na 95: não conta nele, mas a tela diz de qual é');
  assert.deepEqual(c.pedidos.get('l').notas, [95]);
  assert.equal(c.notas.get(96).pedido, '');
});

test('documento sem empenho: vale o número da OF; associação e caixa escolar: pedido avulso', () => {
  const sf = pedidoOF('s', '123/2026', [], [item('NOBREAK', 2, 200)], { documento: { tipo: 'SF', nome: 'Solicitação de fornecimento', numero: '123/2026' } });
  const p = proc('pm-vila|60|2026', { itens: [{ descricao: 'COPO DESCARTAVEL', quantidade: 500, unitario: 5, subtotal: 2500 }] });
  const associacao = { cnpj: '55.555.555/0001-55', orgao: 'ASSOCIACAO CULTURAL DE VILA EXEMPLO' };
  const notas = [
    nota(101, [item('NOBREAK', 2, 200)], { ref: citando(['3123/2026']) }),
    nota(102, [item('COPO DESCARTAVEL', 200, 5)], associacao),
    nota(103, [item('NOTEBOOK', 1, 3000)], { cnpj: '66.666.666/0001-66', orgao: 'CAIXA ESCOLAR EXEMPLO' }),
    nota(104, [item('PASTA', 3, 9)], { ref: { ...citando([]), ordem: ['40123'] } }),
    nota(105, [item('PASTA', 4, 9)]),
    nota(106, [item('PASTA', 5, 9)], { empenhoEscrito: '77/2026' }),
    nota(107, [item('PASTA', 6, 9)], { cancelado: true }),
  ];
  const c = montarCentral([p], notas, [sf], HOJE);
  assert.deepEqual([c.notas.get(102).avulso, c.notas.get(102).processos, c.notas.get(102).semProcesso], [true, [], false], 'não é da licitação da prefeitura da mesma cidade');
  assert.equal(c.itens.has('pm-vila|60|2026#0'), false);
  const porId = new Map([['s', sf]]);
  const conf = conferirEmpenhos(notas, [], [], null, new Map(notas.map((n) => [n.numero, porId.get(c.notas.get(n.numero)?.pedido)])));
  const resumo = (n) => [conf.get(n)?.situacao, conf.get(n)?.itens[0]?.certo || conf.get(n)?.itens[0]?.documento || ''];
  assert.deepEqual(resumo(101), ['so-ordem', 'SF 123/2026'], 'a nota trocou o número, mas é deste pedido');
  assert.deepEqual(resumo(102), ['avulso', '']);
  assert.deepEqual(resumo(103), ['avulso', '']);
  assert.deepEqual(resumo(104), ['so-ordem', 'OF 40123'], 'a ordem não veio por e-mail, mas a nota diz qual é');
  assert.deepEqual(resumo(105), ['sem-empenho', '']);
  assert.deepEqual(resumo(106), ['a-mao', '77/2026']);
  assert.equal(conf.has(107), false, 'cancelada não se confere');
});

test('o empenho provável pelo valor não pode ser o de outra nota', () => {
  const doc = { orgao: 'Prefeitura Municipal de Vila Exemplo', cnpj: '11.111.111/0001-11', cidade: 'Vila Exemplo', tipo: 'AF', numero: '8/2026', empenho: ['880/2026'], total: 330, data: '2026-07-01' };
  const duas = [nota(110, [item('VENTILADOR', 3, 110)], { ref: citando(['880/2026']) }), nota(111, [item('VENTILADOR', 3, 110)])];
  assert.equal(conferirEmpenhos(duas, [doc]).get(111).itens[0].sugestao, '');
  assert.equal(conferirEmpenhos(duas.slice(1), [doc]).get(111).itens[0].sugestao, '880/2026');
});

test('nota que a planilha dá como autorizada e depois foi cancelada: não conta', () => {
  const controle = { notas: [{ numero: 120, status: 'Autorizadas', processo: '' }], itensNota: [], itens: [], licitacoes: [] };
  const n = nota(120, [item('PASTA', 3, 9)]);
  assert.equal(montarCentral([], [n], [], HOJE, controle).notas.get(120).estado, 'valida');
  const c = montarCentral([], [{ ...n, cancelado: true }], [], HOJE, controle).notas.get(120);
  assert.deepEqual([c.estado, c.estadoTexto], ['cancelada', 'Cancelada']);
});

test('duas versões do mesmo pedido: vale a impressa por último, mesmo que o lembrete reenvie a velha', () => {
  const velha = { id: 'p', total: 100.1, emitido: '2026-02-10 09:15:00', email: { data: '2026-03-20T12:00:00Z', conversa: 'b' } };
  const nova = { id: 'p', total: 300.3, emitido: '2026-02-12 16:40:00', email: { data: '2026-02-12T18:00:00Z', conversa: 'a' } };
  for (const j of [juntarPedido(velha, nova), juntarPedido(nova, velha)])
    assert.deepEqual([j.total, j.email.conversa, j.reenviadoEm], [300.3, 'a', '2026-03-20T12:00:00Z'], 'o conteúdo da nova e a primeira chegada');
  // sem o carimbo dos dois, vale o envio mais novo
  assert.equal(juntarPedido({ ...nova, emitido: undefined }, velha).total, 100.1);
  // o lote só com cancelamentos não apaga a lista, tenha ela a chave de acesso ou só o número
  assert.deepEqual(juntarLotes([{ notas: [{ serie: 1, numero: 7 }, { serie: 1, numero: 8 }] }, { notas: [], cancelados: ['nf:1|7'] }]).notas, [
    { serie: 1, numero: 7, cancelado: true },
    { serie: 1, numero: 8 },
  ]);
  // uma lista vazia no lote do dia não derruba a publicação
  assert.deepEqual(juntarLotes([{ faltando: [12, 15], notas: [{ chave: 'x', numero: 1 }] }, { faltando: [], notas: [], cancelados: ['x'] }]).notas, [{ chave: 'x', numero: 1, cancelado: true }]);
});

test('o extrato do Conta Azul diz até quando as notas são conhecidas: o pedido que venceu antes dele está atrasado', () => {
  const pd = pedidoOF('v', '4500', ['550/2026'], [item('PASTA', 3, 9)], { data: '2026-12-01', prazo: { texto: '', ate: '2026-12-11' }, email: { data: '2026-12-01T10:00:00Z' } });
  const notas = [nota(200, [item('CANETA', 1, 2)], { emissao: '2026-12-05' })];
  const s = (ate) => montarCentral([], notas, [pd], HOJE, null, null, ate).pedidos.get('v');
  assert.deepEqual([s('').situacao, s('').prazoPassou], ['aberto', true], 'pode ter saído nota depois da última lida');
  assert.equal(s('2026-12-20T15:00:00Z').situacao, 'atrasado');
  assert.equal(s('2027-01-20T15:00:00Z').situacao, 'aberto', 'data no futuro não vale');
});

test('duas notas com o mesmo empenho: a que tem os itens de outro pedido copiou o número da outra', () => {
  const cnpj = '11.222.333/0001-81';
  const pedido = (id, empenho, total) => ({ id, cnpj, orgao: 'Prefeitura Municipal de Vila Teste', cidade: 'Vila Teste', data: '2026-02-01', documento: { tipo: 'AF', numero: empenho }, empenho: [empenho], total, itens: [] });
  const [a, b] = [pedido('a', '701/2026', 90), pedido('b', '702/2026', 100)];
  const docs = [a, b].map((p) => ({ ...p, tipo: 'AF', numero: p.documento.numero }));
  const nota = (numero, total) => ({ numero, emissao: '2026-03-01', cnpj, orgao: 'MUNICIPIO DE VILA TESTE', municipio: 'Vila Teste-MG', total, itens: [], ref: { processo: [], empenho: ['702/2026'], ordem: [], solicitacao: [], pregao: [] } });
  const notas = [nota(31, 100), nota(32, 90)];
  const c = conferirEmpenhos(notas, docs, [], null, new Map([[31, b], [32, a]]));
  assert.deepEqual([c.get(31).situacao, c.get(31).itens[0].certo], ['confere', undefined]);
  assert.deepEqual([c.get(32).situacao, c.get(32).itens[0].certo, c.get(32).itens[0].erro], ['confere-certo', '701/2026', 'da nota 31']);
  // sem outra nota para o empenho, quem cita está certo: vale o que a nota diz
  assert.equal(conferirEmpenhos([notas[1]], docs, [], null, new Map([[32, a]])).get(32).situacao, 'confere');
});

test('a nota inteira bate com o pregão: cada linha é um item ganho, no preço dele, para o próprio órgão', () => {
  const p = proc('pm-vila|21|2026', {
    itens: [
      { descricao: 'LANTERNA DE CABEÇA RECARREGÁVEL', quantidade: 8, unitario: 47, subtotal: 376 },
      { descricao: 'CORDA DE NYLON 10MM', quantidade: 100, unitario: 3.2, subtotal: 320 },
    ],
  });
  const notas = [
    nota(301, [item('LANTERNA DE CABECA', 2, 47), item('CORDA NYLON 10MM', 20, 3.2)]),
    nota(302, [item('LANTERNA DE CABECA RECARREGAVEL', 2, 46)]), // é o item, mas o preço não é o dele
    nota(303, [item('LANTERNA DE CABECA', 1, 47), item('PILHA', 4, 5)]), // a pilha não é do pregão
    nota(304, [item('LANTERNA DE CABECA', 3, 47)], { cnpj: '22.222.222/0001-22', orgao: 'FUNDO MUNICIPAL DE VILA EXEMPLO' }), // outro CNPJ da cidade
  ];
  const c = montarCentral([p], notas, [], HOJE);
  assert.deepEqual(
    notas.map((n) => [n.numero, !!c.notas.get(n.numero).conferem, c.notas.get(n.numero).processos.length]),
    [
      [301, true, 1],
      [302, false, 1],
      [303, false, 1],
      [304, false, 1],
    ],
  );
});

test('nota paga com os itens do pregão não tem empenho a acertar; e o empenho de outro órgão que sobrou na nota', () => {
  const so = nota(311, [item('LANTERNA DE CABECA', 2, 47)], { ref: { processo: ['21/2026'], empenho: [], ordem: [], solicitacao: [], pregao: [] } });
  const trocado = nota(312, [item('LANTERNA DE CABECA', 1, 47)], { ref: { processo: [], empenho: ['9911/2026'], ordem: [], solicitacao: [], pregao: [] } });
  const pd = (id, empenho, o = {}) => ({ id, cnpj: so.cnpj, orgao: 'Prefeitura Municipal de Vila Exemplo', cidade: 'Vila Exemplo', data: '2026-07-01', tipo: 'AF', numero: empenho, documento: { tipo: 'AF', numero: empenho }, empenho: [empenho], total: 47, itens: [item('LANTERNA DE CABEÇA RECARREGÁVEL', 1, 47)], ...o });
  const docs = [pd('a', '640/2026')];
  const ver = (n, pagas, pedidos = null, d = docs) => conferirEmpenhos([n], d, [], null, pedidos, null, pagas).get(n.numero);
  assert.equal(ver(so, new Set()).situacao, 'sem-empenho', 'sem pagamento, ainda é preciso o empenho para cobrar');
  assert.equal(ver(so, new Set([311])).situacao, 'pelo-pregao');
  assert.deepEqual([ver(trocado, new Set([312])).situacao, ver(trocado, new Set([312])).itens[0].citado], ['pelo-pregao', '9911/2026'], 'o que a nota diz continua à vista');
  // o empenho que o órgão cancelou não some, mesmo pago
  const cancelada = nota(313, [item('LANTERNA DE CABECA', 1, 47)], { ref: { processo: [], empenho: ['640/2026'], ordem: [], solicitacao: [], pregao: [] } });
  assert.equal(ver(cancelada, new Set([313]), null, [pd('a', '640/2026', { cancelado: true })]).situacao, 'cancelado');

  // cita o empenho do pedido dela e outro, da câmara: vale o do pedido, se os itens são os dele
  const camara = pd('c', '7755/2026', { cnpj: '33.333.333/0001-33', orgao: 'Câmara Municipal de Vila Exemplo' });
  const dois = nota(314, [item('LANTERNA DE CABECA', 1, 47)], { ref: { processo: [], empenho: ['640/2026', '7755/2026'], ordem: [], solicitacao: [], pregao: [] } });
  const c = ver(dois, null, new Map([[314, docs[0]]]), [...docs, camara]);
  assert.deepEqual([c.situacao, c.itens.map((i) => [i.citado, i.certo, i.erro])], ['confere-certo', [['640/2026', undefined, undefined], ['7755/2026', '640/2026', 'de outro órgão']]]);
  const outros = { ...dois, itens: [item('CADEIRA', 1, 90)] };
  assert.equal(ver(outros, null, new Map([[314, docs[0]]]), [...docs, camara]).situacao, 'outro-orgao', 'itens de outra compra: alguém confere');
});
