// A licitação no PNCP, pelo navegador: pelo número, pelo valor total, pelo processo ou por escolha da pessoa.
// Órgãos, números e links inventados; o PNCP é uma função de mentira.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  combinaComItens,
  compraDaBusca,
  dadosDaCompra,
  itensDaCompra,
  linkNoPncp,
  linkNoPortal,
  mesmoOrgao,
  numerosDaCompra,
  portalDoLink,
  procurarNoPncp,
  tipoECidade,
} from '../src/lib/privado/pncpDoPregao.js';

const CNPJ = '11222333000181';
const item = (o) => ({
  item_url: `/compras/${o.cnpj || CNPJ}/${o.ano || '2026'}/${o.seq}`,
  orgao_cnpj: o.cnpj || CNPJ,
  orgao_nome: o.orgao || 'MUNICIPIO DE VILA INVENTADA',
  municipio_nome: o.cidade || 'Vila Inventada',
  modalidade_licitacao_nome: o.modalidade || 'Pregão - Eletrônico',
  numero: o.numero,
  ano: o.ano || '2026',
  data_fim_vigencia: o.data || null,
  link_sistema_origem: o.link || (o.id ? `https://app2.ammlicita.org.br/pesquisa/${o.id}` : ''),
  description: o.objeto || 'Aquisição de material',
  valor_total_estimado: o.valor ?? null,
  unidade_codigo: o.uasg || '1',
  cancelado: !!o.cancelado,
});
const LISTA = [
  item({ seq: 9, numero: '018', data: '2026-12-14T09:00', id: 900018, objeto: 'Registro de preços para mobiliário escolar', valor: 5000 }),
  item({ seq: 8, numero: '018', modalidade: 'Dispensa', data: '2026-06-01T08:00', id: 900008 }),
  item({ seq: 7, numero: '017', data: '2027-01-20T09:00', id: 900017, objeto: 'Aquisição de toners e tintas para impressoras', valor: 3958.75 }),
  item({ seq: 6, numero: '018', orgao: 'CAMARA MUNICIPAL DE VILA INVENTADA', cnpj: '11444777000161', id: 900006 }),
  item({ seq: 5, numero: '016', data: '2026-08-01T09:00', id: 900016, objeto: 'Aquisição de gêneros alimentícios' }),
  item({ seq: 4, numero: '004', modalidade: 'Credenciamento', data: '2027-12-09T23:59:59', id: 900004 }),
  item({ seq: 3, numero: '003', modalidade: 'Inexigibilidade', id: 900003 }),
];
const PROCESSOS = { 9: '067/2026', 7: '134/2026', 5: '99/2026', 4: '118/2026' };
/** O PNCP de mentira: a busca devolve a lista (pelo CNPJ, só as dele) e o detalhe, o processo. */
const pncp =
  (lista = LISTA, visto = [], processos = PROCESSOS) =>
  async (url) => {
    visto.push(String(url));
    const m = String(url).match(/orgaos\/(\d+)\/compras\/(\d+)\/(\d+)/);
    const q = new URL(url).searchParams.get('q');
    const corpo = m
      ? { processo: processos[m[3]], linkSistemaOrigem: lista.find((i) => i.item_url.endsWith(`/${m[3]}`))?.link_sistema_origem }
      : { items: /^\d{14}$/.test(q) ? lista.filter((i) => i.orgao_cnpj === q) : lista };
    return { ok: true, status: 200, text: async () => JSON.stringify(corpo) };
  };
const agora = new Date('2026-12-27T12:00:00Z');

test('pelo número: a mesma modalidade e o mesmo órgão, com o ID, a data, a hora e o processo', async () => {
  const r = await procurarNoPncp({ cnpj: CNPJ, modalidade: 'Pregão', pregao: '18/2026' }, { fetchImpl: pncp(), agora });
  assert.equal(r.como, 'numero');
  const { idPortal, data, hora, processo, portal, seq } = r.compra;
  assert.deepEqual([idPortal, data, hora, processo, portal, seq], ['900018', '2026-12-14', '09:00', '67/2026', 'AMM Licita', '9']);
  // sem CNPJ, pelo nome do órgão: a câmara da mesma cidade tem outro pregão 18
  const camara = await procurarNoPncp({ orgao: 'Câmara Municipal de Vila Inventada', modalidade: 'Pregão', pregao: '18/2026' }, { fetchImpl: pncp(), agora });
  assert.equal(camara.compra.idPortal, '900006');
  // número que não existe: não inventa
  assert.deepEqual(await procurarNoPncp({ cnpj: CNPJ, orgao: 'Prefeitura Municipal de Vila Inventada', pregao: '44/2026' }, { fetchImpl: pncp(), agora }), {
    compra: null,
    como: '',
    sugestoes: [],
  });
});

test('pelo valor: o termo não diz o número, mas a soma dos itens é a do pregão publicado', async () => {
  const itens = [{ descricao: 'Toner preto para impressora' }, { descricao: 'Tinta azul 70 ml' }];
  const r = await procurarNoPncp({ cnpj: CNPJ }, { itens, totais: [3958.75], fetchImpl: pncp(), agora });
  assert.deepEqual([r.como, r.compra.pregao, r.compra.processo, r.compra.data], ['valor', '17/2026', '134/2026', '2027-01-20']);
  // pregão deserto publicado de novo com o mesmo valor: vale o que ainda não aconteceu
  const repetido = [...LISTA, item({ seq: 2, numero: '010', data: '2026-05-05T09:00', id: 900010, valor: 3958.75 })];
  assert.equal((await procurarNoPncp({ cnpj: CNPJ }, { itens, totais: [3958.75], fetchImpl: pncp(repetido), agora })).compra.pregao, '17/2026');
});

test('pelo processo, ou por escolha da pessoa quando não dá para ter certeza', async () => {
  const p = await procurarNoPncp({ cnpj: CNPJ, processo: '99/2026' }, { fetchImpl: pncp(), agora });
  assert.deepEqual([p.como, p.compra.pregao], ['processo', '16/2026']);
  const s = await procurarNoPncp({ cnpj: CNPJ }, { itens: [{ descricao: 'Toner preto para impressora' }], fetchImpl: pncp(), agora });
  assert.equal(s.compra, null);
  assert.equal(s.sugestoes[0].pregao, '17/2026', 'a que fala dos itens vem primeiro');
  assert.ok(!s.sugestoes.some((c) => c.modalidade === 'Inexigibilidade'));
  assert.ok(combinaComItens('Aquisição de toners e tintas', [{ descricao: 'TONER HP 85A' }, { descricao: 'Cadeira' }]) === 0.5);
  // sem o órgão não há o que procurar
  const visto = [];
  assert.equal((await procurarNoPncp({ pregao: '18/2026' }, { fetchImpl: pncp(LISTA, visto), agora })).compra, null);
  assert.equal(visto.length, 0);
});

test('o que entra na tela: prazo de credenciamento não é data de disputa, e o processo do edital não é trocado', () => {
  const cred = compraDaBusca(LISTA[5]);
  assert.deepEqual(
    [cred.modalidade, cred.pregao, cred.data, cred.hora],
    ['Credenciamento', '04/2026', '2027-12-09', ''].map((x) => x),
  );
  assert.equal(dadosDaCompra(cred).data, '');
  const pregao = { ...compraDaBusca(LISTA[0]), processo: '67/2026' };
  assert.equal(dadosDaCompra(pregao, { processo: '45/2026' }).processo, '');
  assert.equal(dadosDaCompra(pregao, {}).processo, '67/2026');
  assert.equal(compraDaBusca(item({ seq: 1, numero: '20 | Processo 86' })).pregao, '20/2026');
});

test('órgão, portal e links', () => {
  assert.deepEqual(tipoECidade('Prefeitura Municipal de Vila Inventada - MG'), { tipo: 'prefeitura', cidade: 'VILA INVENTADA' });
  assert.ok(mesmoOrgao({ orgao_nome: 'MUNICIPIO DE VILA INVENTADA', municipio_nome: 'Vila Inventada' }, 'Prefeitura Municipal de Vila Inventada'));
  assert.ok(!mesmoOrgao({ orgao_nome: 'CAMARA MUNICIPAL DE VILA INVENTADA' }, 'Prefeitura Municipal de Vila Inventada'));
  assert.deepEqual(portalDoLink('app2.licitardigital.com.br/pesquisa/900123'), {
    portal: 'Licitar Digital',
    idPortal: '900123',
    link: 'https://app2.licitardigital.com.br/pesquisa/900123',
  });
  const publicas = 'https://www.portaldecompraspublicas.com.br/processos/MG/Municipio-de-Vila-Inventada-1/RPE-18-2026-2026-900001';
  assert.deepEqual(portalDoLink(publicas), { portal: 'Portal de Compras Públicas', idPortal: '', link: publicas });
  // só o site, sem a página da licitação
  for (const l of ['https://www.gov.br/compras', 'www.vilainventada.mg.gov.br', 'javascript:alert(2026)', '']) assert.equal(portalDoLink(l).link, '', l);
  assert.equal(linkNoPortal('900123', 'Licitar Digital'), 'https://app2.licitardigital.com.br/pesquisa/900123');
  assert.equal(linkNoPortal('900123', 'BLL Compras'), '', 'só nos portais em que o endereço é conhecido');
  assert.equal(linkNoPncp({ cnpj: CNPJ, ano: '2026', seq: '9' }), `https://pncp.gov.br/app/editais/${CNPJ}/2026/9`);
});

test('o número como o órgão publicou: pregão, processo, os dois juntos ou trocados', () => {
  const n = (numero, processo) => {
    const r = numerosDaCompra(numero, processo, '2026');
    return `${r.pregao} ${r.processo}`.trim();
  };
  assert.equal(n('018', '067/2026'), '18/2026 67/2026');
  assert.equal(n('20 | Processo 86', ''), '20/2026 86/2026');
  assert.equal(n('PRE 109/2026', '262/2026'), '109/2026 262/2026');
  assert.equal(n('00010226', '00010226'), '102/2026', 'o sistema da prefeitura publica só o processo');
  assert.equal(n('230', '61-2026'), '61/2026 230/2026', 'pregão e processo trocados');
});

test('a mesma licitação publicada duas vezes: o ID de uma e o valor e os itens da outra', async () => {
  const objeto = 'Registro de preços para aquisição de materiais de construção';
  const lista = [
    item({ seq: 21, numero: '043', data: '2026-11-17T09:00', id: 900043, objeto, valor: 0 }),
    item({ seq: 22, numero: '00010226', data: '2026-11-17T09:00', objeto, valor: 1500.5 }),
    item({ seq: 23, numero: '044', data: '2026-11-17T14:00', id: 900044, objeto: 'Aquisição de uniformes', valor: 1500.5 }),
  ];
  const visto = [];
  const processos = { 21: '102/2026', 22: '00010226', 23: '103/2026' };
  const f = pncp(lista, visto, processos);
  const r = await procurarNoPncp({ cnpj: CNPJ, modalidade: 'Pregão', pregao: '43/2026', processo: '102/2026' }, { fetchImpl: f, agora });
  assert.deepEqual([r.compra.idPortal, r.compra.pregao, r.compra.valores, r.compra.outras.length], ['900043', '43/2026', [1500.5], 1]);
  // a lista maior, sem o item cancelado nem o número repetido na descrição
  const linha = (numeroItem, descricao, o = {}) => ({
    numeroItem,
    descricao,
    quantidade: 2,
    unidadeMedida: 'UN',
    valorUnitarioEstimado: 10,
    valorTotal: 20,
    ...o,
  });
  const itens = {
    21: [linha(1, 'LOTE 01')],
    22: [linha(1, '1 - Cimento'), linha(2, 'Areia', { orcamentoSigiloso: true }), linha(3, 'Brita', { situacaoCompraItemNome: 'Cancelado' })],
  };
  const doPncp = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify(itens[String(url).match(/compras\/\d+\/(\d+)/)[1]]) });
  assert.deepEqual(
    (await itensDaCompra(r.compra, { fetchImpl: doPncp })).map((i) => [i.numero, i.descricao, i.quantidade, i.valorUnit]),
    [
      ['1', 'Cimento', 2, 10],
      ['2', 'Areia', 2, null],
    ],
  );
});

test('o processo decide quando o órgão publica com outro número, e a data impossível descarta', async () => {
  const lista = [
    item({ seq: 31, numero: '061', data: '2026-03-10T09:00', id: 900061, objeto: 'Aquisição de pneus' }),
    item({ seq: 32, numero: '230', data: '2026-12-15T09:00', id: 900230, objeto: 'Serviço de instalação de câmeras' }),
  ];
  const processos = { 31: '15/2026', 32: '61-2026' };
  const o = { fetchImpl: pncp(lista, [], processos), agora };
  // o edital é o Pregão 61, processo 230, de novembro (adiado para dezembro)
  const r = await procurarNoPncp({ cnpj: CNPJ, modalidade: 'Pregão', pregao: '61/2026', processo: '230/2026', data: '2026-11-05' }, o);
  assert.deepEqual([r.compra.idPortal, r.compra.data, r.compra.processo], ['900230', '2026-12-15', '230/2026']);
  // sem o processo no edital: o 61 publicado é de meses antes, não é ele
  const s = await procurarNoPncp({ cnpj: CNPJ, modalidade: 'Pregão', pregao: '61/2026', data: '2026-11-05' }, o);
  assert.equal(s.compra, null);
});

test('prefeitura que publica com o CNPJ de uma filial e outro número; "não é este" não volta', async () => {
  const filial = '11222333000262';
  const lista = [
    item({
      seq: 41,
      numero: '3',
      ano: '2027',
      cnpj: filial,
      data: '2027-01-13T09:00',
      valor: 92775,
      link: 'https://compras.exemplo.gov.br/compra=98000005000032027',
    }),
  ];
  const dados = { cnpj: CNPJ, orgao: 'Prefeitura Municipal de Vila Inventada', modalidade: 'Pregão', pregao: '72/2026' };
  const f = pncp(lista, [], {});
  const r = await procurarNoPncp(dados, { totais: [92775], fetchImpl: f, agora });
  assert.deepEqual([r.como, r.compra.pregao, r.compra.link], ['valor', '03/2027', 'https://compras.exemplo.gov.br/compra=98000005000032027']);
  assert.equal(dadosDaCompra(r.compra, dados).pregao, '', 'o número do edital fica');
  assert.equal((await procurarNoPncp(dados, { totais: [92775], fora: [`${filial}/2027/41`], fetchImpl: f, agora })).compra, null);
  // o mesmo valor numa licitação que já passou pode ser a anterior, que deu deserta: a pessoa confirma
  const antiga = await procurarNoPncp(dados, { totais: [92775], fetchImpl: f, agora: new Date('2027-02-01T12:00:00Z') });
  assert.deepEqual([antiga.compra, antiga.sugestoes.length, antiga.sugestoes[0].peloValor], [null, 1, true]);
});

test('pelo número do Compras.gov.br: exato, e traz o nome do órgão que o termo não diz', async () => {
  const gov = (n) => `https://cnetmobile.exemplo.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=99976705${n}2026`;
  const lista = [
    item({ seq: 31, numero: '191', uasg: '999767', link: gov('00191'), data: '2027-01-11T10:00', objeto: 'Material descartável' }),
    item({ seq: 30, numero: '190', uasg: '999767', link: gov('00190'), data: '2027-01-13T10:00', objeto: 'Material de limpeza' }),
    item({ seq: 29, numero: '93', uasg: '999767', link: gov('00093'), data: '2026-05-13T10:00', objeto: 'Pneus' }),
  ];
  const processos = { 31: '233/2026', 30: '234/2026', 29: '101/2026' };
  const visto = [];
  const termo = { gov: '999767-190/2026', modalidade: 'Pregão', pregao: '93/2026' };
  const r = await procurarNoPncp(termo, { fetchImpl: pncp(lista, visto, processos), agora });
  assert.deepEqual([r.como, r.compra.seq, r.compra.orgao, visto.length], ['gov', '30', 'Prefeitura Municipal de Vila Inventada', 2]);
  assert.match(visto[0], /q=999767&/);
  const { orgao, pregao, processo } = dadosDaCompra(r.compra, termo);
  assert.deepEqual([orgao, pregao, processo], ['Prefeitura Municipal de Vila Inventada', '', '234/2026'], 'fica o número do edital');
  // número copiado do modelo de outro edital: o processo desmente
  const copiado = await procurarNoPncp({ ...termo, pregao: '', processo: '233/2026' }, { fetchImpl: pncp(lista, [], processos), agora });
  assert.deepEqual([copiado.como, copiado.compra.seq], ['processo', '31']);
  // só com o código do órgão, a pessoa escolhe entre as dele
  const soCodigo = await procurarNoPncp({ gov: '999767' }, { itens: [{ descricao: 'Copo descartável' }], fetchImpl: pncp(lista, [], processos), agora });
  assert.deepEqual([soCodigo.compra, soCodigo.sugestoes[0].seq], [null, '31']);
});
