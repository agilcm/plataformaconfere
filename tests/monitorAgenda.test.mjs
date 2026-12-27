// O monitor de pregões do começo ao fim, com a planilha da equipe, o PNCP e o Telegram simulados: acompanha as licitações da
// agenda, avisa o que mudou, corrige a data na planilha e não mostra no log (público) de quais licitações se trata.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { criarAppsScript } from './appsScriptSimulado.mjs';

const pasta = mkdtempSync(join(tmpdir(), 'monitor-'));
Object.assign(process.env, {
  MONITOR_ESTADO: join(pasta, 'estado.bin'),
  MEUS_EDITAIS_SENHA: 'senha-da-planilha',
  PRIVADO_SENHA: 'senha das listas de teste',
  TELEGRAM_BOT_TOKEN: 'robo',
  TELEGRAM_CHAT_ID: '1',
});
delete process.env.MONITOR_PREGOES;
const { compararCompra, daAgenda, main } = await import('../scripts/monitor-pregoes.mjs');

const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const registro = (id, propostasAte, o = {}) => ({
  id,
  edital: {
    id,
    titulo: 'Pregão 18/2026',
    objeto: 'Papelaria',
    orgao: 'Prefeitura Municipal de Vila Inventada',
    municipio: 'Vila Inventada',
    modalidade: 'Pregão',
    valor: 1,
    propostasAte,
    link: '',
  },
  etapa: 'participar',
  nota: 'minha anotação',
  por: '',
  salvoEm: '2026-12-01T10:00:00.000Z',
  atualizadoEm: '2026-12-01T10:00:00.000Z',
  ...o,
});
const NO_PNCP = '11222333000181-1-000009/2026';

test('monitor: acompanha o que está na agenda até 60 dias depois da disputa', () => {
  const editais = Object.fromEntries(
    [
      registro(NO_PNCP, dia(5)),
      registro('11222333000181-1-000010/2026', dia(-59), { etapa: 'enviada' }),
      registro('11222333000181-1-000011/2026', dia(-61)),
      registro('11222333000181-1-000012/2026', dia(5), { etapa: 'desistimos' }),
      registro('planilha:vila|pregão|1/2026', dia(5)),
    ].map((r) => [r.id, r]),
  );
  assert.deepEqual(
    daAgenda(editais).map((x) => [x.ref.seq, x.apelido]),
    [
      ['9', 'Pregão 18/2026 · Vila Inventada'],
      ['10', 'Pregão 18/2026 · Vila Inventada'],
    ],
  );
  assert.deepEqual(daAgenda(null), []);
});

test('monitor: primeira leitura, nova data e documento novo; a agenda recebe a data; o log não diz qual é', async (t) => {
  const planilha = criarAppsScript('senha-da-planilha');
  planilha.post({ senha: 'senha-da-planilha', registros: [registro(NO_PNCP, `${dia(5)}T09:00`)] });
  const pncp = { data: `${dia(5)}T09:00:00`, docs: ['edital.pdf'], fora: false };
  const mensagens = [];
  const log = [];
  const json = (x) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } });
  t.mock.method(console, 'log', (...x) => log.push(x.join(' ')));
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const u = String(url);
    if (u.includes('script.google.com')) return json(planilha.post(o.body));
    if (u.includes('api.telegram.org')) {
      mensagens.push(JSON.parse(o.body).text);
      return json({ ok: true });
    }
    if (pncp.fora) throw new TypeError('fetch failed');
    if (/\/arquivos/.test(u)) return json(pncp.docs.map((d) => ({ url: `https://pncp/${d}`, titulo: d, tipoDocumentoNome: 'Outros Documentos' })));
    if (/\/itens/.test(u))
      return json(
        /pagina=1\b/.test(u) || !/pagina=/.test(u) ? [{ numeroItem: 1, descricao: 'CANETA', situacaoCompraItemNome: 'Em andamento', quantidade: 1 }] : [],
      );
    return json({
      situacaoCompraNome: 'Divulgada no PNCP',
      modalidadeNome: 'Pregão - Eletrônico',
      numeroCompra: '018',
      anoCompra: 2026,
      orgaoEntidade: { razaoSocial: 'MUNICIPIO DE VILA INVENTADA' },
      dataEncerramentoProposta: pncp.data,
    });
  });
  try {
    await main();
    assert.equal(mensagens.length, 1);
    assert.match(mensagens[0], /Pregão 18\/2026 · Vila Inventada/);
    assert.match(mensagens[0], /Começando a monitorar: 1 item, 1 documento\(s\), propostas até \d\d\/\d\d\/\d{4} às 09:00/);
    await main();
    assert.equal(mensagens.length, 1, 'nada mudou: não avisa');

    pncp.data = `${dia(12)}T14:00:00`;
    pncp.docs.push('RESPOSTA_A_IMPUGNACAO.pdf');
    await main();
    assert.match(mensagens[1], /Nova data:/);
    assert.match(mensagens[1], /⚠️ <b>Documento novo<\/b>: Outros Documentos: RESPOSTA_A_IMPUGNACAO\.pdf/);
    const guardado = planilha.get({ senha: 'senha-da-planilha' }).editais[NO_PNCP];
    assert.deepEqual([guardado.edital.propostasAte, guardado.etapa, guardado.nota], [`${dia(12)}T14:00`, 'participar', 'minha anotação']);

    pncp.fora = true;
    await main();
    assert.equal(mensagens.length, 2, 'PNCP fora do ar: não avisa nem esquece o que viu');
    assert.match(log.at(-1), /1 sem resposta/);
    pncp.fora = false;
    await main();
    assert.equal(mensagens.length, 2);
  } finally {
    const estado = readFileSync(process.env.MONITOR_ESTADO);
    assert.equal(estado.subarray(0, 4).toString(), 'AGC1', 'o que fica guardado vai cifrado');
    rmSync(pasta, { recursive: true });
  }
  assert.ok(!/Vila|18\/2026|11222333/.test(log.join('\n')), log.join('\n'));
});

test('monitor: pregão com centenas de itens não enche o Telegram; as vitórias da Ágil saem uma a uma', () => {
  const itens = (situacao) => Array.from({ length: 30 }, (_, k) => ({ numero: k + 1, descricao: `ITEM ${k + 1}`, situacao, resultados: [] }));
  const antes = {
    situacao: 'x',
    arquivos: [],
    itens: Object.fromEntries(itens('Em andamento').map((i) => [i.numero, { situacao: i.situacao, resultados: [] }])),
  };
  const agora = {
    situacao: 'x',
    arquivos: [],
    itens: itens('Homologado').map((i) => ({
      ...i,
      resultados: [{ fornecedor: 'F', fornecedorDoc: i.numero <= 2 ? '51328978000118' : '11222333000181', valorTotal: i.numero }],
    })),
  };
  const avisos = compararCompra(antes, agora);
  assert.equal(avisos.length, 4);
  assert.match(avisos[0], /30 itens: Em andamento → <b>Homologado/);
  assert.match(avisos[1], /AGIL venceu<\/b> item 1 /);
  assert.match(avisos[2], /AGIL venceu<\/b> item 2 /);
  assert.match(avisos[3], /Resultado de 28 itens com outros fornecedores/);
});
