import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarAppsScript } from './appsScriptSimulado.mjs';
import { mesclar } from '../src/lib/meusEditais.ts';

const ed = (id) => ({ id, titulo: 'Edital 1/2026', objeto: 'Aquisição de toner', orgao: 'Prefeitura', municipio: 'Ubá', modalidade: 'Pregão', valor: 1000, propostasAte: '2026-11-24T08:59', link: `https://pncp.gov.br/app/editais/${id}` });
const reg = (id, t, o = {}) => ({ id, edital: ed(id), etapa: 'interesse', nota: '', por: 'Ana', salvoEm: t, atualizadoEm: t, ...o });

test('Apps Script: senha, gravar, atualizar só com versão mais nova, remover', () => {
  const s = criarAppsScript('abc');
  assert.deepEqual(s.post({ senha: 'errada', registros: [] }), { ok: false, erro: 'senha' });
  let r = s.post({ senha: 'abc', registros: [reg('A', '2026-11-02T10:00:00.000Z', { nota: 'pedir cotação' })] });
  assert.equal(r.ok, true);
  assert.equal(s.nomeAba(), 'editais');
  assert.equal(r.editais.A.nota, 'pedir cotação');
  assert.equal(r.editais.A.edital.municipio, 'Ubá');
  assert.equal(s.linhas[1][7], 'Ubá'); // colunas legíveis na planilha
  // versão mais velha não sobrescreve
  r = s.post({ senha: 'abc', registros: [reg('A', '2026-11-02T09:00:00.000Z', { nota: 'velha' })] });
  assert.equal(r.editais.A.nota, 'pedir cotação');
  r = s.post({ senha: 'abc', registros: [reg('A', '2026-11-02T11:00:00.000Z', { etapa: 'participar', nota: 'nova' })] });
  assert.equal(r.editais.A.etapa, 'participar');
  r = s.post({ senha: 'abc', registros: [reg('A', '2026-11-02T12:00:00.000Z', { removido: true })] });
  assert.equal(r.editais.A.removido, true);
  assert.equal(s.linhas.length, 2); // a mesma linha, não uma nova
  assert.equal(s.get({ senha: 'abc' }).editais.A.removido, true);
});

test('Apps Script não abre com a senha padrão', () => {
  const s = criarAppsScript('TROQUE-ESTA-SENHA');
  assert.equal(s.post({ senha: 'TROQUE-ESTA-SENHA', registros: [] }).ok, false);
});

test('mesclar: vale a mudança mais recente, remoções viajam e o que falta é enviado', () => {
  const locais = { A: reg('A', '2026-11-02T10:00:00Z'), B: reg('B', '2026-11-02T12:00:00Z', { nota: 'minha' }) };
  const removidos = { C: reg('C', '2026-11-02T13:00:00Z') };
  const servidor = {
    A: { ...reg('A', '2026-11-02T11:00:00Z', { etapa: 'enviada' }) }, // da equipe, mais novo
    B: { ...reg('B', '2026-11-02T09:00:00Z') }, // o meu é mais novo
    C: { ...reg('C', '2026-11-02T08:00:00Z') }, // removi depois
    D: { ...reg('D', '2026-11-02T08:00:00Z') }, // novo da equipe
    E: { ...reg('E', '2026-11-02T08:00:00Z'), removido: true }, // removido pela equipe
  };
  const m = mesclar({ ...locais, E: reg('E', '2026-11-01T08:00:00Z') }, removidos, servidor);
  assert.equal(m.locais.A.etapa, 'enviada');
  assert.equal(m.locais.B.nota, 'minha');
  assert.ok(!m.locais.C && m.removidos.C);
  assert.ok(m.locais.D);
  assert.ok(!m.locais.E && m.removidos.E);
  assert.deepEqual(m.enviar.map((r) => [r.id, !!r.removido]).sort(), [['B', false], ['C', true]]);
});

test('planilha de custos criada: entra em "Vamos participar" sem duplicar nem voltar etapa', async () => {
  const guardado = new Map();
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: (k) => guardado.delete(k) };
  globalThis.window = { dispatchEvent: () => true };
  try {
    const m = await import('../src/lib/meusEditais.ts?planilha');
    const lista = () => JSON.parse(guardado.get('agilcm:meus-editais') || '{}');
    const tirados = () => Object.keys(JSON.parse(guardado.get('agilcm:meus-editais:removidos') || '{}'));
    const e = (o) => ({ ...ed('x'), titulo: 'Pregão 18/2026', provisorio: 'planilha:uba|pregão|18/2026', planilha: 'https://planilha/1', propostasAte: '2026-12-30T09:00', ...o });
    // antes de aparecer no PNCP, com um número provisório; depois, a mesma linha com o número de lá
    m.guardarParticipacao(e({ id: 'planilha:uba|pregão|18/2026' }));
    m.atualizarMeuEdital('planilha:uba|pregão|18/2026', { nota: 'pedir cotação' });
    m.guardarParticipacao(e({ id: 'A', objeto: '' }));
    assert.deepEqual(Object.keys(lista()), ['A']);
    assert.deepEqual(tirados(), ['planilha:uba|pregão|18/2026']);
    assert.deepEqual([lista().A.etapa, lista().A.nota, lista().A.edital.objeto], ['participar', 'pedir cotação', 'Aquisição de toner']);
    assert.equal('provisorio' in lista().A.edital, false);
    // a proposta já foi enviada e a disputa mudou de dia: muda a data, não a etapa
    m.atualizarMeuEdital('A', { etapa: 'enviada' });
    m.guardarParticipacao(e({ id: 'A', propostasAte: '2027-01-05T09:00' }));
    assert.deepEqual([lista().A.etapa, lista().A.edital.propostasAte], ['enviada', '2027-01-05T09:00']);
    // tinha desistido (ou só marcado com a estrela) e fez a planilha: voltou a participar
    m.atualizarMeuEdital('A', { etapa: 'desistimos' });
    m.guardarParticipacao(e({ id: 'A' }));
    assert.equal(lista().A.etapa, 'participar');
  } finally {
    delete globalThis.localStorage;
    delete globalThis.window;
  }
});

test('número sem WhatsApp: vale para a equipe, tira o envio que não saiu e dá para desfazer', async () => {
  const guardado = new Map();
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: (k) => guardado.delete(k) };
  globalThis.window = { dispatchEvent: () => true };
  try {
    const m = await import('../src/lib/meusEditais.ts?semwhats');
    const lista = () => JSON.parse(guardado.get('agilcm:meus-editais') || '{}');
    const tirados = () => Object.keys(JSON.parse(guardado.get('agilcm:meus-editais:removidos') || '{}')).sort();
    const empresa = (cnpj) => ({ cnpj, razao: 'EMPRESA FICTICIA', cidade: 'Ubá', uf: 'MG' });
    const t = { numero: '32988887771', texto: '(32) 98888-7771' };
    const enviar = (cnpj, para) => m.atualizarFunil(empresa(cnpj), { etapa: 'contato', retornarEm: '2026-12-31', para });
    enviar('A', t.numero);
    enviar('B', t.numero); // outra empresa com o mesmo telefone
    enviar('C', '32988880000'); // outro número
    enviar('D', 'e-mail');
    enviar('E', ''); // registro antigo, sem o número
    enviar('F', t.numero);
    m.atualizarFunil(empresa('F'), { nota: 'ligou de volta' });
    enviar('G', t.numero);
    m.atualizarFunil(empresa('G'), { etapa: 'respondeu' });
    assert.equal(lista()['funil:A'].edital.para, t.numero);
    assert.equal(lista()['funil:A'].edital.propostasAte, '2026-12-31');

    m.marcarSemWhats(t);
    const marca = lista()['funil:semwhats:32988887771'];
    assert.equal(marca.edital.titulo, '(32) 98888-7771');
    assert.equal(marca.etapa, 'semwhats');
    assert.deepEqual(
      Object.keys(lista()).sort(),
      ['funil:C', 'funil:D', 'funil:E', 'funil:F', 'funil:G', 'funil:semwhats:32988887771'],
      'A e B voltam para a fila; e-mail, outro número, anotação e quem já respondeu ficam',
    );
    assert.deepEqual(tirados(), ['funil:A', 'funil:B']);

    // desfazer vai para a equipe como remoção; marcar de novo volta
    m.marcarSemWhats(t, false);
    assert.ok(!lista()['funil:semwhats:32988887771'] && tirados().includes('funil:semwhats:32988887771'));
    // empresa que só tem este número: o registro antigo dela também sai
    m.marcarSemWhats(t, true, 'E');
    assert.ok(!lista()['funil:E'] && lista()['funil:C']);
    assert.ok(!tirados().includes('funil:semwhats:32988887771'));

    // a cópia de segurança leva a marca
    const copia = m.exportarMeusEditais();
    m.marcarSemWhats(t, false);
    const v = JSON.parse(copia);
    v.editais['funil:semwhats:32988887771'].atualizadoEm = '2999-01-01T00:00:00.000Z';
    m.importarMeusEditais(JSON.stringify(v));
    assert.ok(lista()['funil:semwhats:32988887771']);
  } finally {
    delete globalThis.localStorage;
    delete globalThis.window;
  }
});

test('pedido resolvido à mão: fica na lista da equipe, fora dos editais e do funil, e dá para desfazer', async () => {
  const guardado = new Map();
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: (k) => guardado.delete(k) };
  globalThis.window = { dispatchEvent: () => true };
  try {
    const m = await import('../src/lib/meusEditais.ts?pedidos');
    const { pedidosResolvidos } = await import('../src/lib/privado/pedidosResolvidos.js');
    const { retornosDoFunil } = await import('../src/lib/funilAviso.js');
    const { participacoes } = await import('../src/lib/privado/participacoes.js');
    const lista = () => JSON.parse(guardado.get('agilcm:meus-editais') || '{}');
    const pd = { id: 'abc123', documento: { tipo: 'OF', numero: '43001' }, orgao: 'Prefeitura Municipal de Vila Inventada', total: 7654.32, itens: [{ descricao: 'CLIPS' }] };
    m.resolverPedido(pd, 'nao-vai');
    assert.deepEqual([...pedidosResolvidos(lista())].map(([id, r]) => [id, r.como]), [['abc123', 'nao-vai']]);
    assert.doesNotMatch(JSON.stringify(lista()), /CLIPS|7654/, 'nem item nem valor vão para a planilha da equipe');
    assert.deepEqual([retornosDoFunil(lista(), '2026-12-28').noFunil.size, participacoes(lista()).length], [0, 0]);
    // a cópia de segurança leva a marca; desfazer vai para a equipe como remoção
    const copia = m.exportarMeusEditais();
    m.resolverPedido(pd, '');
    assert.equal(pedidosResolvidos(lista()).size, 0);
    assert.ok(JSON.parse(guardado.get('agilcm:meus-editais:removidos'))['funil:pedido:abc123']);
    const v = JSON.parse(copia);
    v.editais['funil:pedido:abc123'].atualizadoEm = '2999-01-01T00:00:00.000Z';
    m.importarMeusEditais(JSON.stringify(v));
    assert.equal(pedidosResolvidos(lista()).size, 1);
    // a marca que o Allan pediu por fora do site vem no lote selado; vale a mais nova, e "Desfazer" no site apaga a do lote
    const { juntarResolvidos, DESFEITO } = await import('../src/lib/privado/pedidosResolvidos.js');
    const doLote = [{ id: 'abc123', como: 'cancelado', em: '2000-01-01T00:00:00Z' }, { id: 'def456', como: 'aberto', em: '2026-12-29T00:00:00Z' }, { id: 'x', como: 'inventado' }];
    assert.deepEqual([...juntarResolvidos(doLote, pedidosResolvidos(lista()))].map(([id, r]) => [id, r.como, !!r.doLote]), [['abc123', 'nao-vai', true], ['def456', 'aberto', true]]);
    m.resolverPedido(pd, DESFEITO);
    assert.deepEqual([...juntarResolvidos(doLote, pedidosResolvidos(lista())).keys()], ['def456']);
    assert.equal(juntarResolvidos([{ id: 'abc123', como: 'entregue', em: '2999-01-01T00:00:00Z' }], pedidosResolvidos(lista())).get('abc123').como, 'entregue');
    assert.deepEqual([juntarResolvidos().size, juntarResolvidos(undefined, pedidosResolvidos(lista())).size], [0, 0]);

    // a data da disputa corrigida na tela A concorrer
    m.guardarParticipacao({ id: 'planilha:x|pregão|1/2027', provisorio: 'planilha:x|pregão|1/2027', titulo: 'Pregão 1/2027', orgao: 'X', propostasAte: null });
    m.corrigirMeuEdital('planilha:x|pregão|1/2027', { propostasAte: '2027-01-20T09:00' });
    assert.equal(lista()['planilha:x|pregão|1/2027'].edital.propostasAte, '2027-01-20T09:00');
    // criar a planilha de novo, ainda sem data, não apaga a que já estava
    m.guardarParticipacao({ id: 'planilha:x|pregão|1/2027', provisorio: 'planilha:x|pregão|1/2027', titulo: 'Pregão 1/2027', orgao: 'X', propostasAte: null, planilha: 'https://p' });
    assert.deepEqual([lista()['planilha:x|pregão|1/2027'].edital.propostasAte, lista()['planilha:x|pregão|1/2027'].edital.planilha], ['2027-01-20T09:00', 'https://p']);
  } finally {
    delete globalThis.localStorage;
    delete globalThis.window;
  }
});

test('pagamentos marcados no site: nota paga, cobrança e extrato ficam na lista da equipe, fora dos editais e do funil', async () => {
  const guardado = new Map();
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: (k) => guardado.delete(k) };
  globalThis.window = { dispatchEvent: () => true };
  try {
    const m = await import('../src/lib/meusEditais.ts?pagamentos');
    const { comOQueAEquipeDisse, pagamentosDaEquipe } = await import('../src/lib/privado/pagamentosDaEquipe.js');
    const { retornosDoFunil } = await import('../src/lib/funilAviso.js');
    const { participacoes } = await import('../src/lib/privado/participacoes.js');
    const { montarConcorrer } = await import('../src/lib/privado/concorrer.js');
    const lista = () => JSON.parse(guardado.get('agilcm:meus-editais') || '{}');
    m.marcarNotaPaga({ numero: 40, orgao: 'Prefeitura Municipal de Vila Inventada', municipio: 'Vila Inventada', total: 136.5 }, '2026-12-29');
    m.marcarCobranca({ cnpj: '11222333000181', orgao: 'Prefeitura Municipal de Vila Inventada' }, [40, 51]);
    m.guardarExtrato('2026-12-29T12:00:00.000Z', 'AAAA', '350 notas');
    // cobrar uma nota só não mexe na cobrança do órgão
    m.marcarNotaCobrada({ numero: 52, orgao: 'Prefeitura Municipal de Vila Inventada' });
    assert.deepEqual([[...pagamentosDaEquipe(lista()).cobradas.keys()], pagamentosDaEquipe(lista()).cobrancas.size], [[52], 1]);
    m.marcarNotaCobrada({ numero: 52, orgao: '' }, false);
    assert.equal(pagamentosDaEquipe(lista()).cobradas.size, 0);
    const p = pagamentosDaEquipe(lista());
    assert.deepEqual([p.notas.get(40).pago, p.cobrancas.get('11222333000181').notas, p.extrato], ['2026-12-29', [40, 51], { em: '2026-12-29T12:00:00.000Z', cofre: 'AAAA' }]);
    assert.doesNotMatch(JSON.stringify(lista()), /136\.5/, 'o valor não vai para a planilha da equipe');
    assert.deepEqual([retornosDoFunil(lista(), '2026-12-30').noFunil.size, participacoes(lista()).length, montarConcorrer(lista()).concorrer.length], [0, 0, 0]);
    // a cópia de segurança leva as marcas; desfazer tira
    const copia = m.exportarMeusEditais();
    // paga em parte: o valor só vai cifrado; e a nota dada por concluída
    m.marcarNotaPaga({ numero: 60, orgao: 'X', total: 9876.54 }, '2026-12-28', 'cifrado==');
    m.marcarNotaConcluida({ numero: 61, orgao: 'X' });
    const dela = pagamentosDaEquipe(lista());
    assert.deepEqual([dela.notas.get(60).cofre, dela.notas.get(60).pago, dela.notas.get(40).cofre, dela.concluidas.has(61)], ['cifrado==', '2026-12-28', undefined, true]);
    assert.doesNotMatch(JSON.stringify(lista()), /9876/);
    assert.ok(comOQueAEquipeDisse([{ numero: 61 }], dela)[0].concluidaPelaEquipe);
    m.marcarNotaPaga({ numero: 60, orgao: '' }, '');
    m.marcarNotaConcluida({ numero: 61, orgao: '' }, false);
    assert.equal(pagamentosDaEquipe(lista()).concluidas.size, 0);
    m.marcarNotaPaga({ numero: 40, orgao: '' }, '');
    m.marcarCobranca({ cnpj: '11222333000181', orgao: '' }, []);
    assert.deepEqual([pagamentosDaEquipe(lista()).notas.size, pagamentosDaEquipe(lista()).cobrancas.size], [0, 0]);
    assert.equal(m.importarMeusEditais(copia), 2);
    assert.equal(pagamentosDaEquipe(lista()).notas.get(40).pago, '2026-12-29');
  } finally {
    delete globalThis.localStorage;
    delete globalThis.window;
  }
});
