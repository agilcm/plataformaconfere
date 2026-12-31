// Concluído, a receber ou pendente: a nota paga, com situação, processo, empenho e referência
import assert from 'node:assert/strict';
import test from 'node:test';
import { nomeDaDanfe, nomeDoArquivo } from '../src/lib/privado/nomePedido.js';
import { referenciaDaNota, statusDaNota } from '../src/lib/privado/statusNota.js';

const ref = (o = {}) => ({ processo: [], empenho: [], ordem: [], solicitacao: [], pregao: [], parcial: false, ...o });
const nota = (o = {}) => ({ numero: 40, orgao: 'MUNICIPIO DE VILA INVENTADA', ref: ref({ processo: ['12/2026'] }), ...o });
const info = (o = {}) => ({ processos: ['vila|12|2026'], estado: 'valida', estadoTexto: 'Autorizada', ...o });
const certo = { situacao: 'confere', itens: [{ citado: '101/2026', situacao: 'confere', sugestao: '' }] };
const pago = { id: 'pago', falta: 0 };
const pedido = { documento: { tipo: 'SF', numero: '77/2026' }, processo: '12/2026', modalidade: 'Pregão Eletrônico 9/2026', orgao: 'Prefeitura Municipal de Vila Inventada' };
const faltam = (d) => statusDaNota({ nota: nota(), info: info(), empenho: certo, pagamento: pago, ...d })?.faltam.map((f) => f.id);

test('status da nota: concluída com tudo, pendente dizendo o que falta', () => {
  assert.deepEqual(statusDaNota({ nota: nota(), info: info(), empenho: certo, pagamento: pago }), { id: 'concluida', faltam: [], aReceber: false, aMao: null });
  assert.deepEqual(faltam({ pagamento: { id: 'aberto', falta: 100 } }), ['pagamento']);
  assert.equal(statusDaNota({ nota: nota(), info: info(), empenho: certo, pagamento: { id: 'aberto', falta: 100 } }).aReceber, true, 'enquanto deve, não dá para concluir à mão');
  assert.match(statusDaNota({ nota: nota(), info: info(), empenho: certo, pagamento: { id: 'parte', falta: 25.5 } }).faltam[0].texto, /falta receber R\$\s25,50/);
  assert.match(statusDaNota({ nota: nota(), info: info(), empenho: certo, pagamento: { id: 'sem', falta: 0 } }).faltam[0].texto, /extrato do Conta Azul/);
  assert.deepEqual(faltam({ info: info({ processos: [] }) }), ['processo']);
  assert.match(statusDaNota({ nota: nota(), info: info({ repetidaDe: 39 }), empenho: certo, pagamento: pago }).faltam[0].texto, /igual à nota 39/);
  // o empenho: confere, veio do pedido, é o nº da OF, ou a equipe escreveu; o que não se achou fica pendente
  for (const s of ['confere', 'confere-certo', 'pelo-pedido', 'so-ordem', 'a-mao', 'sem-email', 'pelo-pregao']) assert.deepEqual(faltam({ empenho: { situacao: s, itens: [] } }), [], s);
  for (const s of ['sem-empenho', 'nao-achado', 'outro-orgao', 'cancelado', 'processo', 'ano', 'perto', 'outro-campo'])
    assert.deepEqual(faltam({ empenho: { situacao: s, itens: [{ citado: '5/2026', sugestao: '' }] } }), ['empenho'], s);
  // a compra avulsa não tem licitação nem empenho: paga, está concluída
  assert.deepEqual(faltam({ nota: nota({ ref: ref() }), info: info({ processos: [], avulso: true }), empenho: { situacao: 'avulso', itens: [] } }), []);
  // a que só o extrato conhece ainda não foi lida
  assert.deepEqual(faltam({ nota: nota({ ref: ref(), doExtrato: true }), empenho: undefined }), ['empenho', 'referencia']);
  // cancelada, anulada e duplicada não entram na conta
  assert.equal(faltam({ nota: nota({ cancelado: true }) }), undefined);
  assert.equal(faltam({ info: info({ estado: 'duplicada', estadoTexto: 'Duplicada' }) }), undefined);
});

test('status da nota: perda e dispensa contam como concluídas, porque não têm pagamento ou empenho a esperar', () => {
  const semNada = { nota: nota({ ref: ref() }), empenho: { situacao: 'sem-empenho', itens: [] } };
  const st = (o) => statusDaNota({ ...semNada, info: info(), pagamento: pago, ...o });
  const resumo = (o) => [st(o).id, st(o).isenta, st(o).faltam.length, st(o).aReceber];
  // perda no Conta Azul ou na planilha de controle, mesmo sem empenho e sem referência
  assert.deepEqual(resumo({ pagamento: { id: 'perda', falta: 0 } }), ['concluida', 'perda', 0, false]);
  assert.deepEqual(resumo({ info: info({ processos: [], estado: 'perda', estadoTexto: 'Perda' }), pagamento: { id: 'sem', falta: 0 } }), ['concluida', 'perda', 0, false]);
  // dispensa, com ou sem processo na pasta, paga ou fora do extrato
  assert.deepEqual(resumo({ info: info({ processos: [], estado: 'dispensa', estadoTexto: 'Dispensa', dispensa: true }), empenho: undefined }), ['concluida', 'dispensa', 0, false]);
  assert.deepEqual(resumo({ info: info({ dispensa: true }), pagamento: { id: 'sem', falta: 0 } }), ['concluida', 'dispensa', 0, false]);
  // a que o órgão ainda deve só espera o pagamento: não some do que falta receber
  assert.deepEqual([st({ info: info({ dispensa: true }), pagamento: { id: 'aberto', falta: 80 } }).id, st({ info: info({ dispensa: true }), pagamento: { id: 'aberto', falta: 80 } }).faltam.map((f) => f.id)], ['receber', ['pagamento']]);
  // cancelada continua fora da conta, mesmo que o extrato diga perda
  assert.equal(st({ nota: nota({ cancelado: true }), pagamento: { id: 'perda', falta: 0 } }), null);
  assert.equal(st({ info: info({ estado: 'anulada', estadoTexto: 'Anulada' }), pagamento: { id: 'perda', falta: 0 } }), null);
});

test('status da nota: a receber é a que só espera o pagamento; pendente é a que tem algo a resolver', () => {
  const st = (o) => statusDaNota({ nota: nota(), info: info(), empenho: certo, pagamento: { id: 'aberto', falta: 100 }, ...o });
  assert.deepEqual([st({}).id, st({}).faltam], ['receber', [{ id: 'pagamento', texto: 'o órgão ainda não pagou' }]]);
  assert.equal(st({ pagamento: { id: 'parte', falta: 30 } }).id, 'receber');
  // falta mais alguma coisa, ou há o que resolver antes de cobrar
  assert.equal(st({ empenho: { situacao: 'cancelado', itens: [] } }).id, 'pendente');
  const s = st({ impede: { motivo: 'entrega', porque: 'Veio o modelo errado.' } });
  assert.deepEqual([s.id, s.faltam], ['pendente', [{ id: 'entrega', texto: 'o órgão reclamou. Veio o modelo errado.' }]]);
  const v = st({ impede: { motivo: 'conferir', porque: 'o órgão cancelou este pedido' } });
  assert.deepEqual([v.id, v.faltam], ['pendente', [{ id: 'validade', texto: 'o órgão cancelou este pedido' }]]);
  assert.equal(st({ pagamento: pago, impede: { motivo: 'conferir', porque: 'x' } }).id, 'concluida', 'paga: não há mais o que impedir');
  // fora do extrato: sem explicação, é para conferir; refeita em outra nota, ou de pedido cancelado, não tem o que receber
  const semLancamento = { id: 'sem', falta: 0 };
  assert.deepEqual([st({ pagamento: semLancamento, fora: { porque: '', tipo: '' } }).id, st({ pagamento: semLancamento }).faltam[0].id], ['pendente', 'lancamento']);
  const refeita = st({ pagamento: semLancamento, fora: { porque: 'o pedido já foi pago na nota 41', tipo: 'refeita' } });
  assert.deepEqual([refeita.id, refeita.isenta, refeita.porque, refeita.faltam.length], ['concluida', 'refeita', 'o pedido já foi pago na nota 41', 0]);
  assert.equal(st({ pagamento: semLancamento, empenho: { situacao: 'cancelado', itens: [] }, fora: { porque: 'o órgão cancelou o pedido', tipo: 'cancelado' } }).isenta, 'cancelado');
  // paga, com os itens do pregão, ainda que a nota não cite nada
  assert.equal(st({ nota: nota({ ref: ref() }), pagamento: pago, empenho: { situacao: 'pelo-pregao', itens: [] } }).id, 'concluida');
  assert.deepEqual(st({ nota: nota({ ref: ref() }), pagamento: pago, empenho: { situacao: 'sem-empenho', itens: [] } }).faltam.map((f) => f.id), ['empenho', 'referencia']);
});

test('status da nota: a equipe dá por concluída, e o que faltava continua à vista', () => {
  const s = statusDaNota({ nota: nota({ concluidaPelaEquipe: { em: '2026-12-29T10:00:00Z', por: 'Allan' } }), info: info(), empenho: certo, pagamento: { id: 'sem', falta: 0 } });
  assert.deepEqual([s.id, s.aMao.por, s.faltam.map((f) => f.id)], ['concluida', 'Allan', ['lancamento']]);
  // depois que nada mais falta, é uma nota concluída como as outras
  assert.equal(statusDaNota({ nota: nota({ concluidaPelaEquipe: { em: '', por: '' } }), info: info(), empenho: certo, pagamento: pago }).aMao, null);
});

test('referência: a escrita na nota ou, se ela não diz, a do pedido ligado', () => {
  assert.deepEqual(referenciaDaNota(nota({ ref: ref({ processo: ['12/2026'], pregao: ['9/2026'], parcial: true }) }), pedido), {
    texto: 'Processo 12/2026 · Pregão 9/2026 · nota parcial',
    tem: true,
    doPedido: false,
  });
  assert.deepEqual(referenciaDaNota(nota({ ref: ref({ empenho: ['101/2026'] }) }), pedido), { texto: 'Processo 12/2026 · Pregão 9/2026 · OF 77/2026', tem: true, doPedido: true });
  assert.deepEqual(referenciaDaNota(nota({ ref: ref({ parcial: true }) })), { texto: 'nota parcial', tem: false, doPedido: false });
  // o empenho já tem a coluna dele
  assert.equal(referenciaDaNota(nota({ ref: ref() }), { documento: { tipo: 'Empenho', numero: '101/2026' }, processo: '', modalidade: '' }).tem, false);
  assert.equal(nomeDoArquivo({ ...pedido, documento: { tipo: 'AF', numero: '101/2026', parte: 2 } }), 'AF 101-2026 (2ª) - Prefeitura Municipal de Vila Inventada.pdf');
  assert.equal(nomeDaDanfe({ numero: 40, orgao: 'MUNICIPIO DE VILA/INVENTADA' }), 'Nota 40 - MUNICIPIO DE VILA-INVENTADA.pdf');
});
