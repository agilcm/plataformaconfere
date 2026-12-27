// Da planilha de custos para a agenda: o pregão vira um edital de Meus editais. Dados inventados.
import assert from 'node:assert/strict';
import test from 'node:test';
import { editalDaPlanilha, participacoes, quandoDisputa, refDoPncp } from '../src/lib/privado/participacoes.js';

const dados = {
  orgao: 'Prefeitura Municipal de Vila Inventada',
  modalidade: 'Pregão',
  pregao: '18/2026',
  processo: '67/2026',
  data: '2026-12-30',
  hora: '09:00',
  portal: 'Licitar Digital',
  idPortal: '900018',
};
const itens = [
  { quantidade: 10, valorUnit: 5.55 },
  { quantidade: 3, valorUnit: null },
];

test('planilha criada: com a licitação no PNCP, usa o número dela; sem, um provisório', () => {
  const e = editalDaPlanilha({ dados, itens, compra: { cnpj: '11222333000181', ano: '2026', seq: '9', objeto: 'Papelaria' } }, 'https://planilha');
  assert.equal(e.id, '11222333000181-1-000009/2026');
  assert.deepEqual(refDoPncp(e.id), { cnpj: '11222333000181', ano: '2026', seq: '9' });
  assert.deepEqual([e.titulo, e.municipio, e.valor, e.itens, e.propostasAte], ['Pregão 18/2026', 'Vila Inventada', 55.5, 2, '2026-12-30T09:00']);
  assert.equal(e.link, 'https://pncp.gov.br/app/editais/11222333000181/2026/9');
  assert.equal(e.linkLocal, 'https://app2.licitardigital.com.br/pesquisa/900018');
  const sem = editalDaPlanilha({ dados: { ...dados, orgao: 'CÂMARA MUNICIPAL DE Ubá - MG', hora: '' }, itens }, '');
  assert.equal(sem.id, sem.provisorio);
  assert.equal(refDoPncp(sem.id), null);
  assert.deepEqual([sem.municipio, sem.propostasAte, sem.link], ['Ubá', '2026-12-30', sem.linkLocal]);
});

test('participações: só as etapas em que ainda vai disputar, sem o funil e sem as tiradas', () => {
  const reg = (etapa, o = {}) => ({ etapa, edital: { titulo: 'x' }, ...o });
  const lista = {
    a: reg('participar'),
    b: reg('enviada'),
    c: reg('interesse'),
    d: reg('perdemos'),
    e: reg('participar', { removido: true }),
    'funil:1': reg('participar'),
  };
  assert.deepEqual(
    participacoes(lista).map((m) => m.id),
    ['a', 'b'],
  );
  assert.deepEqual(participacoes(null), []);
});

test('data da disputa: horário de Brasília, e sem hora não inventa', () => {
  assert.equal(quandoDisputa('2026-12-30T09:00'), '2026-12-30T09:00:00-03:00');
  assert.equal(quandoDisputa('2026-12-30T09:00:00'), '2026-12-30T09:00:00-03:00');
  assert.equal(quandoDisputa('2026-12-30'), '2026-12-30');
  assert.equal(quandoDisputa(null), '');
  assert.equal(quandoDisputa('0002-12-30'), '', 'data pela metade');
});
