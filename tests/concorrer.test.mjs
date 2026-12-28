// Licitações a concorrer: grupos, próximo passo, planilhas fora da lista e a que se põe à mão. Dados inventados.
import assert from 'node:assert/strict';
import test from 'node:test';
import { editalDigitado, montarConcorrer, planilhasForaDaLista } from '../src/lib/privado/concorrer.js';

const AGORA = new Date('2026-12-28T17:00:00-03:00');
const reg = (etapa, propostasAte, extra = {}) => ({
  etapa,
  nota: '',
  salvoEm: '2026-12-20T12:00:00Z',
  atualizadoEm: '2026-12-20T12:00:00Z',
  edital: { id: 'x', titulo: 'Pregão 18/2026', orgao: 'Prefeitura Municipal de Vila Inventada', modalidade: 'Pregão', propostasAte, ...extra },
});

test('a concorrer: com data primeiro, sem data no fim; o que passou pede o resultado; estudo e encerradas à parte', () => {
  const g = montarConcorrer(
    {
      longe: reg('participar', '2027-01-14T09:00'),
      semdata: reg('participar', null),
      hoje: reg('enviada', '2026-12-28T16:30'),
      ontem: reg('enviada', '2026-12-27T09:00'),
      hojeCedo: reg('participar', '2026-12-28T09:00'),
      soDia: reg('participar', '2026-12-28'),
      credencia: reg('participar', null, { modalidade: 'Credenciamento', titulo: 'Credenciamento 2/2026' }),
      estrela: reg('interesse', '2027-01-05T08:30'),
      estrelaVelha: reg('analisando', '2026-12-01T08:30'),
      ganhou: reg('ganhamos', '2026-12-10T08:30'),
      'funil:11222333000181': reg('contato', null),
      'funil:pedido:abc': reg('pedido', null),
      tirada: { ...reg('participar', '2027-01-02T09:00'), removido: true },
    },
    [],
    AGORA,
  );
  assert.deepEqual(
    g.concorrer.map((l) => [l.id, l.passo.id]),
    [
      ['soDia', 'proposta'],
      ['hoje', 'disputar'],
      ['longe', 'proposta'],
      ['credencia', 'documentos'],
      ['semdata', 'sem-data'],
    ],
  );
  assert.deepEqual(
    g.resultado.map((l) => l.id),
    ['hojeCedo', 'ontem'],
    'começou há mais de duas horas ou em outro dia: falta o resultado',
  );
  assert.deepEqual([g.estudo.map((l) => l.id), g.fechadas.map((l) => l.id)], [['estrela'], ['ganhou']]);
  const longe = g.concorrer.find((l) => l.id === 'longe');
  assert.deepEqual([longe.dia, longe.hora, longe.dias], ['2027-01-14', '09:00', 17]);
  assert.match(longe.passo.texto, /em 17 dias, às 09:00/);
  assert.match(g.concorrer[1].passo.texto, /hoje, às 16:30/);
});

test('a concorrer: o último aviso do portal aparece na licitação dele', () => {
  const disputas = [{ idPortal: '900018', orgao: 'x', ultimo: { data: '2026-12-27', resumo: 'Sessão remarcada' }, situacao: 'sessao', prazo: '', link: '' }];
  const g = montarConcorrer({ a: reg('participar', '2027-01-14T09:00', { idPortal: '900018' }), b: reg('participar', '2027-01-15T09:00', { idPortal: '1' }) }, disputas, AGORA);
  assert.deepEqual(
    g.concorrer.map((l) => l.portal?.ultimo.resumo || ''),
    ['Sessão remarcada', ''],
  );
});

test('planilhas do Drive fora da lista: disputa por vir ou mexida há pouco, sem repetir a que já está', () => {
  const id = (c) => c.repeat(30);
  const aba = (c, arquivo, extra) => ({ arquivoId: id(c), arquivo, aba: 'Página1', data: '', modificado: '2026-12-26T10:00:00Z', link: `https://docs.google.com/spreadsheets/d/${id(c)}/edit`, ...extra });
  const fora = planilhasForaDaLista(
    [
      aba('a', 'Pregão 18-2026 - Vila Inventada'),
      aba('b', 'Pregão 20-2026 - Outra', { data: '2027-01-08' }),
      aba('b', 'Pregão 20-2026 - Outra', { aba: 'Página2' }),
      aba('c', 'Pregão 5-2025 - Velha', { modificado: '2025-03-01T10:00:00Z' }),
      aba('d', 'Pregão 21-2026 - Já na lista'),
      aba('e', 'Cotação sem número'),
    ],
    {
      x: reg('participar', null, { planilha: `https://docs.google.com/spreadsheets/d/${id('d')}/edit#gid=0`, titulo: 'Pregão 99/2026' }),
      y: reg('perdemos', null, { titulo: 'Pregão 18/2026' }),
    },
    AGORA,
  );
  assert.deepEqual(
    fora.map((p) => [p.nome, p.data, p.pregao]),
    [
      ['Pregão 20-2026 - Outra', '2027-01-08', '20/2026'],
      ['Cotação sem número', '', ''],
    ],
  );
});

test('licitação posta à mão: a mesma chave da planilha de custos', () => {
  const e = editalDigitado({ orgao: 'Prefeitura Municipal de Vila Inventada', pregao: '12/2027', data: '2027-01-20', hora: '09:00', portal: 'AMM Licita', idPortal: '900100' });
  assert.equal(e.id, 'planilha:vila inventada|pregão|12/2027');
  assert.deepEqual([e.titulo, e.propostasAte, e.municipio, e.itens, e.valor], ['Pregão 12/2027', '2027-01-20T09:00', 'Vila Inventada', undefined, null]);
  assert.equal(e.linkLocal, 'https://app2.ammlicita.org.br/pesquisa/900100');
});

test('planilhas do Drive: o mesmo número de pregão em outra cidade não some', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const aba = (n, arquivo) => ({ arquivoId: String(n).repeat(30), arquivo, modificado: '2026-12-27T10:00:00Z', data: '' });
  const editais = { a: { etapa: 'participar', edital: { titulo: 'Pregão 20/2026', orgao: 'Prefeitura Municipal de São João Inventado', municipio: 'São João Inventado' } } };
  const nomes = planilhasForaDaLista(
    [aba(1, 'Pregão 20-2026 - Sao Joao Inventado'), aba(2, 'Pregão 20-2026 - Vila Teste'), aba(3, 'Pregão 20-2026'), aba(4, 'Pregão 21-2026 - São João Inventado')],
    editais,
    agora,
  ).map((x) => x.nome);
  assert.deepEqual(nomes.sort(), ['Pregão 20-2026 - Vila Teste', 'Pregão 21-2026 - São João Inventado']);
});

test('planilha criada no site: diz qual é a licitação; a disputa que já passou fica de fora; câmara e prefeitura não se confundem', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const disputa = { orgao: 'Câmara Municipal de Vila Teste', modalidade: 'Pregão', pregao: '5/2027', processo: '9/2027', idPortal: '900555', data: '2027-01-12', hora: '08:30' };
  const aba = (n, d, extra = {}) => ({
    arquivoId: String(n).repeat(30),
    arquivo: `Pregão ${d.pregao.replace('/', '-')} - Vila Teste`,
    modificado: '2026-12-27T10:00:00Z',
    data: d.data,
    ident: { datas: d.data ? [d.data] : [] },
    disputa: d,
    ...extra,
  });
  const daPrefeitura = { a: { etapa: 'participar', edital: { titulo: 'Pregão 5/2027', orgao: 'Prefeitura Municipal de Vila Teste', municipio: 'Vila Teste' } } };
  const fora = planilhasForaDaLista([aba(1, disputa), aba(2, { ...disputa, pregao: '80/2026', data: '2026-12-14' })], daPrefeitura, agora);
  assert.deepEqual(
    fora.map((x) => [x.nome, x.data, x.disputa.orgao]),
    [['Pregão 5-2027 - Vila Teste', '2027-01-12T08:30', 'Câmara Municipal de Vila Teste']],
  );
  const [camara, prefeitura] = [editalDigitado({ ...disputa, planilha: 'https://p' }), editalDigitado({ ...disputa, orgao: 'Prefeitura Municipal de Vila Teste' })];
  assert.notEqual(camara.provisorio, prefeitura.provisorio, 'o mesmo número nas duas casas são duas licitações');
  assert.deepEqual([camara.propostasAte, camara.processo, camara.planilha], ['2027-01-12T08:30', '9/2027', 'https://p']);
});
