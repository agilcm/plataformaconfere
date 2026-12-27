// Planilha de custos: termo, edital e planilha do portal juntados num pregão só. Dados inventados.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LISTA_DO_PNCP,
  TRABALHO_NOVO,
  apagarItem,
  compararComPncp,
  diferenca,
  faltando,
  idDoArquivo,
  juntarCompra,
  juntarDados,
  juntarItensDoPncp,
  mesmoValor,
  mudarDado,
  mudarItem,
  novoItem,
  outroPregao,
  precisaDoPncp,
  receberArquivo,
  recusarCompra,
  resolverPendente,
  usarOutro,
} from '../src/lib/privado/montagem.js';

const item = (numero, descricao, o = {}) => ({
  lote: '',
  loteNome: '',
  numero: String(numero),
  descricao,
  unidade: 'UN',
  quantidade: 10,
  valorUnit: 5,
  valorTotal: 50,
  marcaRef: '',
  codigo: '',
  ...o,
});
const DADOS = { orgao: '', cnpj: '', modalidade: '', pregao: '', processo: '', data: '', hora: '', portal: '', idPortal: '' };
const lido = (nome, tipo, dados = {}, itens = [], o = {}) => ({
  nome,
  tipo,
  itens: itens.map((i) => ({ ...i })),
  avisos: [],
  dados: { ...DADOS, ...dados },
  declarados: [],
  origem: tipo === 'planilha' ? 'planilha' : 'PDF',
  onde: '',
  ...o,
});
const EDITAL = {
  orgao: 'Prefeitura Municipal de Vila Inventada',
  cnpj: '11222333000181',
  modalidade: 'Pregão',
  pregao: '18/2026',
  processo: '67/2026',
  data: '2026-12-14',
  hora: '09:00',
  portal: 'AMM Licita',
};
const LISTA = [item(1, 'Caneta azul esferográfica'), item(2, 'Caderno brochura 96 folhas'), item(3, 'Borracha branca macia')];
const COMPRA = {
  cnpj: '11222333000181',
  ano: '2026',
  seq: '9',
  modalidade: 'Pregão',
  pregao: '18/2026',
  processo: '67/2026',
  data: '2026-12-14',
  hora: '08:59',
  portal: 'AMM Licita',
  idPortal: '900018',
  valores: [150],
  outras: [],
};
const semValores = (itens) => itens.map((i) => ({ ...i, valorUnit: null, valorTotal: null }));

test('termo e depois edital: os itens do termo, os dados do edital, sem repetir nada', () => {
  let t = receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', { orgao: 'Prefeitura Municipal de Vila Inventada' }, LISTA));
  assert.deepEqual(faltando(t.dados), ['pregao', 'processo', 'data']);
  // o edital repete a tabela sem os valores
  t = receberArquivo(t, lido('edital.pdf', 'edital', EDITAL, semValores(LISTA), { declarados: [150] }));
  assert.equal(t.itens.length, 3);
  assert.deepEqual(
    t.itens.map((i) => i.valorUnit),
    [5, 5, 5],
  );
  assert.deepEqual([t.dados.pregao, t.dados.processo, t.dados.data, t.dados.hora, t.dados.portal], ['18/2026', '67/2026', '2026-12-14', '09:00', 'AMM Licita']);
  assert.deepEqual(faltando(t.dados), []);
  assert.deepEqual(t.fonte, { orgao: 'termo', pregao: 'edital', processo: 'edital', data: 'edital' });
  assert.deepEqual(t.arquivos[1].preencheu, ['pregao', 'processo', 'data']);
  assert.equal(t.arquivos[1].acao, 'completou');
  assert.deepEqual(t.total, { bate: true, declarado: 150, soma: 150 });
  assert.equal(new Set(t.itens.map((i) => i.id)).size, 3, 'cada linha com o seu número');
  // o mesmo arquivo de novo não muda nada
  const de = receberArquivo(t, lido('edital.pdf', 'edital', EDITAL, LISTA));
  assert.equal(de.arquivos.length, 2);
  assert.equal(de.itens.length, 3);
});

test('o que a pessoa digitou não é trocado; quando os arquivos discordam, o outro valor fica à mão', () => {
  let t = receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', { orgao: EDITAL.orgao, processo: '45/2026' }, LISTA));
  t = mudarDado(t, 'pregao', '018/2026');
  t = receberArquivo(t, lido('edital.pdf', 'edital', EDITAL));
  assert.equal(t.dados.pregao, '018/2026', '018/2026 e 18/2026 são o mesmo número');
  assert.equal(diferenca(t, 'pregao'), null);
  // o edital manda mais que o termo
  assert.equal(t.dados.processo, '67/2026');
  assert.deepEqual(diferenca(t, 'processo'), { valor: '45/2026', junto: '', fonte: 'termo' });
  t = usarOutro(t, 'processo');
  assert.deepEqual([t.dados.processo, t.fonte.processo, diferenca(t, 'processo').valor], ['45/2026', 'termo', '67/2026']);
  // digitado: nem o PNCP troca, só avisa
  t = mudarDado(t, 'data', '2026-12-15');
  t = juntarDados(t, { data: '2026-12-16', hora: '10:00' }, 'pncp').trabalho;
  assert.equal(t.dados.data, '2026-12-15');
  assert.deepEqual(diferenca(t, 'data'), { valor: '2026-12-16', junto: '10:00', fonte: 'pncp' });
  // mesma data em outra hora também é diferença, menos no PNCP (a hora de lá é a do fim do prazo das propostas)
  const nove = { ...TRABALHO_NOVO, dados: { ...DADOS, data: '2026-12-14', hora: '09:00' }, fonte: { data: 'edital' } };
  const duas = { data: '2026-12-14', hora: '14:00' };
  assert.equal(diferenca(juntarDados(nove, duas, 'termo').trabalho, 'data').junto, '14:00');
  assert.equal(diferenca(juntarDados(nove, duas, 'pncp').trabalho, 'data'), null);
  // trocou o órgão à mão: o CNPJ do outro deixa de valer
  assert.equal(mudarDado(t, 'orgao', 'Prefeitura Municipal de Outra Cidade').dados.cnpj, '');
  assert.equal(mudarDado(t, 'orgao', 'PREFEITURA MUNICIPAL DE VILA INVENTADA').dados.cnpj, EDITAL.cnpj);
});

test('PNCP: completa o que falta, e "não é este" desfaz', () => {
  const base = receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', { orgao: EDITAL.orgao }, LISTA));
  const t = juntarCompra(base, COMPRA, 'valor');
  assert.deepEqual([t.dados.pregao, t.dados.data, t.dados.hora, t.dados.idPortal, t.fonte.data], ['18/2026', '2026-12-14', '08:59', '900018', 'pncp']);
  assert.deepEqual(t.total, { bate: true, declarado: 150, soma: 150, fonte: 'pncp' }, 'o termo não diz o total: confere com o do PNCP');
  // o edital chega depois e confirma: passa a valer o dele, com a hora da disputa
  const com = receberArquivo(t, lido('edital.pdf', 'edital', EDITAL));
  assert.deepEqual([com.fonte.data, com.dados.hora, com.fonte.idPortal, com.dados.idPortal], ['edital', '09:00', 'pncp', '900018']);
  assert.equal(diferenca(com, 'data'), null);
  const volta = recusarCompra({ ...t, compra: { ...t.compra, outras: [{ cnpj: '11222333000181', ano: '2026', seq: '4' }] } });
  assert.deepEqual([volta.dados.pregao, volta.dados.processo, volta.dados.idPortal, volta.dados.data], ['', '', '', '']);
  assert.deepEqual([volta.dados.orgao, volta.itens.length, volta.compra, volta.total], [EDITAL.orgao, 3, null, null]);
  assert.deepEqual(volta.recusadas, ['11222333000181/2026/9', '11222333000181/2026/4'], 'e não volta na próxima busca');
});

test('termo sem o nome do órgão: entra o do PNCP, e corrigir o número desfaz o vínculo com o Compras.gov.br', () => {
  const gov = '999767-190/2026';
  const comGov = (t, valor) => juntarDados(t, { ...DADOS, gov: valor }, 'edital').trabalho;
  let t = receberArquivo(TRABALHO_NOVO, lido('termo.docx', 'termo', { modalidade: 'Pregão', pregao: '93/2026', gov: '999767' }, LISTA));
  t = comGov(comGov(t, gov), '999767');
  assert.equal(t.dados.gov, gov, 'o número completo vale mais que só o código do órgão');
  assert.equal(mudarDado(t, 'data', '2027-01-13').dados.gov, gov);
  assert.equal(mudarDado(t, 'orgao', 'Prefeitura Municipal de Vila Inventada').dados.gov, gov, 'completar o que faltava não desfaz');
  assert.equal(mudarDado(t, 'pregao', '94/2026').dados.gov, '');
  t = juntarCompra(t, { ...COMPRA, orgao: 'Prefeitura Municipal de Vila Inventada' }, 'gov');
  assert.deepEqual([t.dados.orgao, t.fonte.orgao, t.dados.pregao], ['Prefeitura Municipal de Vila Inventada', 'pncp', '93/2026']);
});

test('pregão adiado: vale a data mais adiante do PNCP, e a do edital fica à mão', () => {
  const edital = receberArquivo(TRABALHO_NOVO, lido('edital.pdf', 'edital', EDITAL));
  const t = juntarCompra(edital, { ...COMPRA, data: '2027-01-11', hora: '09:00' }, 'numero');
  assert.deepEqual([t.dados.data, t.fonte.data, diferenca(t, 'data').valor], ['2027-01-11', 'pncp', '2026-12-14']);
  assert.equal(recusarCompra(t).dados.data, '2026-12-14', 'sem a licitação do PNCP, volta a do edital');
  // o mesmo na outra ordem, e data mais antiga no PNCP não troca a do edital
  assert.equal(receberArquivo(t, lido('edital 2.pdf', 'edital', EDITAL)).dados.data, '2027-01-11');
  assert.equal(juntarCompra(edital, { ...COMPRA, data: '2026-12-01' }, 'numero').dados.data, '2026-12-14');
});

test('edital sem a tabela: entram os itens do PNCP, e a lista do termo toma o lugar quando chega', () => {
  let t = juntarCompra(receberArquivo(TRABALHO_NOVO, lido('edital.pdf', 'edital', EDITAL)), COMPRA, 'numero');
  assert.ok(precisaDoPncp(t));
  const publicados = [...LISTA.slice(0, 2), item(3, 'Borracha')];
  t = juntarItensDoPncp(t, publicados);
  assert.deepEqual([t.itens.length, precisaDoPncp(t), t.total.bate, t.total.fonte], [3, false, true, 'pncp']);
  assert.deepEqual([t.arquivos.at(-1).nome, t.arquivos.at(-1).acao, t.arquivos.at(-1).itens], [LISTA_DO_PNCP, 'novos', 3]);
  assert.equal(recusarCompra(t).itens.length, 0);
  // a pesquisa já escolhida numa linha segue com ela
  t = { ...t, itens: t.itens.map((i) => (i.numero === '2' ? { ...i, base: { link: 'https://exemplo.com' }, decidido: true } : i)) };
  const id = t.itens[1].id;
  t = receberArquivo(t, lido('termo.pdf', 'termo', {}, semValores(LISTA)));
  assert.equal(t.pendentes.length, 0);
  assert.deepEqual([t.itens[2].descricao, t.itens[1].base.link, t.itens[1].id], ['Borracha branca macia', 'https://exemplo.com', id]);
  assert.deepEqual([t.itens[0].valorUnit, t.itens[0].valorDoPncp, t.arquivos.find((a) => a.tipo === 'pncp').acao], [5, ['valorUnit'], 'valores']);
  // com os valores no termo, nada mais vem do PNCP
  const cheio = receberArquivo(t, lido('termo 2.pdf', 'termo', {}, LISTA));
  assert.equal(cheio.itens.length, 3);
});

test('termo sem os valores: o PNCP completa pelo número ou, quando a numeração recomeça por lote, pela posição', () => {
  const junta = (itens, doPncp) => juntarItensDoPncp(receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', EDITAL, itens)), doPncp);
  const t = junta(semValores(LISTA), LISTA);
  assert.deepEqual(
    t.itens.map((i) => i.valorUnit),
    [5, 5, 5],
  );
  assert.equal(recusarCompra(t).itens[0].valorUnit, null, '"não é este" tira os valores');
  const nomes = [
    'Parafuso sextavado',
    'Prego com cabeça',
    'Tinta acrílica branca',
    'Rolo de pintura',
    'Pincel chato',
    'Lixa para parede',
    'Massa corrida',
    'Cal virgem',
  ];
  const corrido = [...nomes, 'Areia lavada', 'Desingripante'].map((d, k) => item(k + 1, d, { valorUnit: k + 1 }));
  const porLote = [...nomes, 'Areia lavada', 'Desengripante spray'].map((d, k) =>
    item(k < 4 ? k + 1 : k - 3, d, { lote: k < 4 ? '1' : '2', valorUnit: null, valorTotal: null }),
  );
  assert.deepEqual(
    junta(porLote, corrido).itens.map((i) => i.valorUnit),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    'até o que foi escrito diferente',
  );
  // a lista publicada é outra (só os lotes): não mexe em nada
  const lotes = [item(1, 'LOTE 01'), item(2, 'LOTE 02')];
  assert.equal(junta(semValores(LISTA), lotes).itens[0].valorUnit, null);
  // valor que a pessoa apagou não volta
  const apagou = mudarItem(receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', EDITAL, LISTA)), 1, 'valorUnit', null);
  assert.equal(juntarItensDoPncp(apagou, LISTA).itens[0].valorUnit, null);
});

test('a soma não é a do PNCP: só avisa quando pode faltar item, e a pessoa escolhe a lista', () => {
  const termo = receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', EDITAL, LISTA));
  assert.equal(juntarCompra(termo, { ...COMPRA, valores: [100] }, 'numero').total, null, 'há órgão que publica só parte dos itens');
  const t = juntarCompra(termo, { ...COMPRA, valores: [200] }, 'numero');
  assert.deepEqual(t.total, { bate: false, declarado: 200, soma: 150, fonte: 'pncp' });
  const p = compararComPncp(t, [...LISTA, item(4, 'Régua de 30 cm')]);
  assert.deepEqual([p.pendentes.length, p.itens.length], [1, 3]);
  const troca = resolverPendente(p, LISTA_DO_PNCP, 'trocar');
  assert.deepEqual([troca.itens.length, troca.total.bate, troca.arquivos.at(-1).acao, troca.pendentes.length], [4, true, 'escolhida', 0]);
  assert.equal(resolverPendente(p, LISTA_DO_PNCP, 'manter').itens.length, 3);
});

test('arquivo de outro pregão: espera a pessoa decidir', () => {
  const t = receberArquivo(TRABALHO_NOVO, lido('edital.pdf', 'edital', EDITAL, LISTA));
  const outro = lido('outro.pdf', 'edital', { ...EDITAL, pregao: '20/2026', processo: '70/2026' }, [item(1, 'Pneu aro 13')]);
  const p = receberArquivo(t, outro);
  assert.deepEqual([p.pendentes.length, p.pendentes[0].motivo, p.itens.length, p.dados.pregao], [1, 'outro', 3, '18/2026']);
  const novo = resolverPendente(p, 'outro.pdf', 'novo');
  assert.deepEqual([novo.dados.pregao, novo.itens.length, novo.arquivos.length, novo.pendentes.length], ['20/2026', 1, 1, 0]);
  assert.equal(resolverPendente(p, 'outro.pdf', 'ignorar').itens.length, 3);
  // "é o mesmo pregão": junta, e aí a lista diferente vira a próxima pergunta
  const junto = resolverPendente(p, 'outro.pdf', 'juntar');
  assert.equal(junto.pendentes[0].motivo, 'itens');
  assert.equal(outroPregao(EDITAL, { ...DADOS, orgao: 'Câmara Municipal de Vila Inventada' }), 'sim', 'câmara não é prefeitura');
  assert.equal(outroPregao(EDITAL, { ...DADOS, orgao: 'Município de Vila Inventada', processo: '45/2026' }), '', 'o termo pode trazer o número da requisição');
  assert.equal(outroPregao(EDITAL, { ...DADOS, pregao: '018/2026' }), 'nao');
});

test('lista de itens diferente: trocar, somar (vira lote) ou manter', () => {
  const t = receberArquivo(TRABALHO_NOVO, lido('lote1.pdf', 'termo', {}, LISTA));
  const p = receberArquivo(t, lido('lote2.pdf', 'termo', {}, [item(1, 'Mesa de reunião'), item(2, 'Cadeira giratória')]));
  assert.equal(p.pendentes[0].motivo, 'itens');
  assert.equal(p.itens.length, 3);
  assert.deepEqual(
    resolverPendente(p, 'lote2.pdf', 'trocar').itens.map((i) => i.descricao),
    ['Mesa de reunião', 'Cadeira giratória'],
  );
  const soma = resolverPendente(p, 'lote2.pdf', 'somar');
  assert.deepEqual(
    soma.itens.map((i) => `${i.lote}.${i.numero}`),
    ['1.1', '1.2', '1.3', '2.1', '2.2'],
  );
  assert.equal(new Set(soma.itens.map((i) => i.id)).size, 5);
  const fica = resolverPendente(p, 'lote2.pdf', 'manter');
  assert.deepEqual([fica.itens.length, fica.pendentes.length, fica.arquivos.length], [3, 0, 2]);
});

test('o que a pessoa corrigiu, apagou ou escolheu continua valendo com o próximo arquivo', () => {
  let t = receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', EDITAL, LISTA, { declarados: [150] }));
  assert.ok(t.total.bate);
  t = mudarItem(t, 1, 'quantidade', 12);
  t = apagarItem(t, 3);
  t = { ...t, itens: t.itens.map((i) => (i.id === 2 ? { ...i, base: { link: 'https://exemplo.com' }, decidido: true } : i)) };
  assert.equal(t.total, null, 'mexeu nas linhas: a soma já não é a do documento');
  // o edital tem mais itens: a lista dele vira a base
  const maior = [...LISTA, item(4, 'Régua de 30 cm'), item(5, 'Lápis preto nº 2')];
  t = receberArquivo(t, lido('edital.pdf', 'edital', EDITAL, maior));
  assert.deepEqual(
    t.itens.map((i) => [i.numero, i.quantidade]),
    [
      ['1', 12],
      ['2', 10],
      ['4', 10],
      ['5', 10],
    ],
  );
  assert.equal(t.itens[1].base.link, 'https://exemplo.com');
  assert.equal(new Set(t.itens.map((i) => i.id)).size, 4);
  const mais = novoItem(t);
  assert.deepEqual([mais.itens.at(-1).numero, mais.itens.at(-1).descricao], ['6', '']);
});

test('o ID da planilha do portal só vale junto com a lista dela: planilha de outro pregão não troca o ID deste', () => {
  const edital = lido('edital.pdf', 'edital', EDITAL, LISTA);
  // solta junto por engano: não diz de qual pregão é, só traz o ID e outros itens
  const alheia = lido('900086_1700000000.xlsx', 'planilha', { idPortal: '900086' }, [item(1, 'Instalação de bomba hidráulica'), item(2, 'Troca de registro')]);
  const comAlheia = receberArquivo(receberArquivo(TRABALHO_NOVO, edital), alheia);
  assert.equal(comAlheia.pendentes[0].motivo, 'itens');
  assert.equal(comAlheia.dados.idPortal, '', 'enquanto a pessoa não decide, o ID dela não entra');
  const ficou = resolverPendente(comAlheia, alheia.nome, 'manter');
  assert.deepEqual([ficou.itens.length, ficou.dados.idPortal], [3, '']);
  assert.equal(juntarCompra(ficou, COMPRA, 'valor').dados.idPortal, '900018');
  // na ordem contrária, a lista do edital entra no lugar da dela, e o ID sai junto
  const antes = receberArquivo(receberArquivo(TRABALHO_NOVO, alheia), edital);
  assert.equal(antes.dados.idPortal, '900086');
  assert.equal(resolverPendente(antes, edital.nome, 'trocar').dados.idPortal, '');
  // a planilha certa (os mesmos itens) dá o ID; somar as duas listas também
  const certa = lido('900018_1700000000.xlsx', 'planilha', { idPortal: '900018' }, LISTA);
  assert.equal(receberArquivo(receberArquivo(TRABALHO_NOVO, edital), certa).dados.idPortal, '900018');
  assert.equal(resolverPendente(comAlheia, alheia.nome, 'somar').dados.idPortal, '900086');
  // edital sem itens + planilha alheia: o ID que o órgão publicou no PNCP vale mais, e o da planilha fica à mão
  const semItens = juntarCompra(receberArquivo(receberArquivo(TRABALHO_NOVO, lido('edital.pdf', 'edital', EDITAL)), alheia), COMPRA, 'valor');
  assert.deepEqual([semItens.dados.idPortal, diferenca(semItens, 'idPortal').valor], ['900018', '900086']);
  assert.equal(receberArquivo(semItens, alheia).dados.idPortal, '900018');
});

test('planilha já criada: o próximo termo começa outro pregão, mas o edital que faltava entra no mesmo', () => {
  const feito = {
    ...receberArquivo(TRABALHO_NOVO, lido('termo.pdf', 'termo', { orgao: EDITAL.orgao, pregao: '18/2026' }, LISTA)),
    criado: { nome: 'x', link: 'y' },
  };
  const outro = receberArquivo(feito, lido('termo2.pdf', 'termo', {}, [item(1, 'Pneu aro 13')]));
  assert.deepEqual([outro.criado, outro.itens.length, outro.dados.pregao], [null, 1, '']);
  const mesmo = receberArquivo(feito, lido('edital.pdf', 'edital', EDITAL));
  assert.deepEqual([mesmo.criado.nome, mesmo.itens.length, mesmo.dados.data], ['x', 3, '2026-12-14']);
});

test('comparações e ID no nome do arquivo do portal', () => {
  assert.ok(mesmoValor('orgao', 'Município de Vila Inventada', 'PREFEITURA MUNICIPAL DE VILA INVENTADA'));
  assert.ok(!mesmoValor('orgao', 'Câmara Municipal de Vila Inventada', 'Prefeitura Municipal de Vila Inventada'));
  assert.ok(mesmoValor('processo', '067/2026', '67/26'));
  assert.equal(idDoArquivo('123456_1700000000.xlsx'), '123456');
  assert.equal(idDoArquivo('planilha 2026.xlsx'), '');
  // credenciamento não tem dia de disputa: a data não falta
  assert.deepEqual(faltando({ ...DADOS, orgao: 'X', modalidade: 'Credenciamento', pregao: '4/2026', processo: '1/2026' }), []);
});
