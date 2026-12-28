// Central das licitações ganhas: nota/pedido → item ganho, PEDIDO, Falta Pedir, SITUAÇÃO, avisos e o leitor de pedidos.
// Dados inventados (órgãos, números e produtos de exemplo).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  avisosDaCentral,
  casarItens,
  conferirEmpenhos,
  estadoDaNotaNoControle,
  estadoDoPregao,
  fino,
  montarCentral,
  notasRepetidas,
  numeroProcesso,
  pacote,
  refChave,
  situacaoItem,
} from '../src/lib/privado/central.js';
import { cancelamentoEm, dataIso, lerPedido, numero } from '../src/lib/privado/pedidos.js';
import { juntarLotes, juntarPedido } from '../scripts/equipe.mjs';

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
    data: '2026-02-02',
    prazo: { texto: '', ate: '2026-02-20' },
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
  // dois pedidos do mesmo valor: não dá para saber qual, fica sem ligar
  const outra = { ...se, id: 'se2', documento: { ...se.documento, numero: '3142/2026' } };
  assert.deepEqual(montarCentral([p], [muda], [se, outra], HOJE).pedidos.get('se').notas, []);
  // "ORDEM DE COMPRA NUMERO: 777" na nota liga à OC 777/2026
  const daOc = nota(52, [item('MICROFONE', 1, 310)], {
    emissao: '2026-03-17',
    obs: 'ORDEM DE COMPRA NUMERO: 777',
    ref: { processo: [], empenho: [], ordem: ['777'], solicitacao: [], pregao: [], parcial: false },
  });
  assert.deepEqual(montarCentral([p], [daOc], [oc], HOJE).pedidos.get('oc').notas, [52]);
});

test('avisos: ata parada, sem pedido e nota sem processo', () => {
  const p = proc('pm-vila|30|2026', { itens: [{ descricao: 'PAPEL A4', quantidade: 100, unitario: 30, subtotal: 3000 }] });
  const fora = nota(40, [item('MICROFONE SEM FIO', 1, 400)], { cnpj: '99.999.999/0001-99', orgao: 'CAIXA ESCOLAR EXEMPLO', municipio: 'Outra Cidade-MG' });
  const c = montarCentral([p], [fora], [], HOJE);
  const tipos = avisosDaCentral([p], c, [fora], []).map((a) => a.tipo);
  assert.ok(tipos.includes('parado'));
  assert.ok(tipos.includes('sem-processo'));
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
  assert.equal(sit(613), 'outro-campo', 'a solicitação veio sem o empenho');
  assert.ok(!c.get(613).itens[0].certo);
  assert.deepEqual([sit(615), c.get(615).itens[0].sugestao], ['processo', '5131/2026'], 'cita o processo: o empenho provável pelo valor');
  assert.equal(sit(617), 'nao-achado', 'basta um número sem explicação para a nota não conferir');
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
