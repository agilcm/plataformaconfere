import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarLinhas } from '../src/lib/privado/linhas.js';
import { classificar, ehAgil, lerAta, lerTermo, nomeOrgao, orgaoDe } from '../src/lib/privado/termo.js';
import { PASTA, pelaNome, planejar, rotuloProcesso, situacaoDe } from '../src/lib/privado/plano.js';

// linha no formato de linhas.js: [texto, x] por coluna
let yy = 0;
const L = (pagina, ...partes) => {
  yy += 14;
  const ps = partes.map(([t, x]) => ({ t, x, xf: x + t.length * 5 }));
  return { texto: ps.map((p) => p.t).join('   '), x: ps[0].x, xf: ps[ps.length - 1].xf, y: yy, pagina, partes: ps };
};

function termo({ tipo = 'HOMOLOGAÇÃO', verbo = 'HOMOLOGAR', orgao = 'Prefeitura Municipal de Ubá', processo = '10/2025' } = {}) {
  yy = 0;
  const rod = (p) => L(p, [`AMM Licita :: ${orgao} - Unidade Única`, 45], [`Página ${p + 1} de 2`, 500]);
  return [
    L(0, [`TERMO DE ${tipo}`, 200]),
    L(0, ['No uso de suas atribuições legais e em conformidade com a legislação vigente constante no preâmbulo', 43]),
    L(0, [`do Edital de Dispensa sem fase recursal nº 4/2025, Processo Administrativo nº ${processo}, após análise,`, 43]),
    L(0, [`conferência e deliberação, resolve ${verbo} o procedimento em epígrafe, nos seguintes termos:`, 43]),
    L(0, ['Objeto: Aquisição de gêneros alimentícios.', 43]),
    L(0, ['Resumo', 270]),
    L(0, ['Fornecedor', 47], ['Estimado', 341], ['Homologado', 410], ['Diferença', 508]),
    L(0, ['Agil Cm Produtos Alimenticios LTDA - 51.328.978/0001-18', 47], ['690,30', 527]),
    L(0, ['3.529,50', 354], ['2.839,20', 431]),
    L(0, ['agilcmprodutosalimenticios@gmail.com - (32) 98408-1090', 47], ['Proveito ( 19,56% )', 488]),
    L(0, ['Totais', 47], ['21.652,84', 339], ['17.832,86', 420]),
    L(0, ['Detalhes', 268]),
    L(0, ['Fornecedor: JC Teixeira & Cia Ltda - CPF/CNPJ: 41.737.131/0001-33', 47]),
    L(0, ['Lote 1', 47], ['Data/Hora da Homologação - 06/03/2025 07:59:40', 364]),
    L(0, ['Descrição Item', 47], ['Quantidade', 347], ['Medida', 415], ['Unitário', 462], ['Sub Total', 508]),
    L(0, ['LEITE INTEGRAL', 47], ['2.064,00', 370], ['UN', 420], ['4,43', 480], ['9.143,52', 515]),
    rod(0),
    L(1, ['Fornecedor: Agil Cm Produtos Alimenticios LTDA - CPF/CNPJ: 51.328.978/0001-18', 47]),
    L(1, ['Lote 2', 47], ['Data/Hora da Homologação - 06/03/2025 07:59:40', 364]),
    L(1, ['OLEO DE SOJA', 47]),
    L(1, ['Descrição Item', 47], ['Quantidade', 347], ['Medida', 415], ['Unitário', 462], ['Sub Total', 508]),
    L(1, ['OLEO DE SOJA TIPO 1,', 47]),
    L(1, ['390,00', 379], ['UN', 420], ['7,28', 480], ['2.839,20', 515]),
    L(1, ['GARRAFA PET 900 ML', 47]),
    L(1, ['Marca: Soya', 47], ['Fabricante: Bunge', 220], ['Modelo: 900ml', 388]),
    L(1, ['Ubá, 06 de Março de 2025.', 43]),
    rod(1),
  ];
}

test('montarLinhas junta trechos da mesma altura e separa colunas distantes', () => {
  const ls = montarLinhas([
    [
      { str: 'Lote 2', x: 47, y: 100, w: 30, h: 8 },
      { str: 'Data/Hora da Homologação', x: 364, y: 100.5, w: 100, h: 8 },
      { str: 'OLEO', x: 47, y: 120, w: 22, h: 8 },
      { str: 'DE SOJA', x: 71, y: 120, w: 35, h: 8 },
    ],
  ]);
  assert.equal(ls.length, 2);
  assert.deepEqual(
    ls[0].partes.map((p) => p.t),
    ['Lote 2', 'Data/Hora da Homologação'],
  );
  assert.equal(ls[1].texto, 'OLEO DE SOJA');
});

test('lerTermo extrai órgão, processo, datas, total e itens da AGIL', () => {
  const t = lerTermo(termo());
  assert.equal(t.tipo, 'homologacao');
  assert.equal(t.orgao, 'Prefeitura Municipal de Ubá');
  assert.deepEqual(t.processo, { numero: '10', ano: '2025' });
  assert.deepEqual(t.edital, { numero: '4', ano: '2025' });
  assert.equal(t.modalidade, 'Dispensa');
  assert.equal(t.dataDocumento, '2025-03-06');
  assert.equal(t.dataTermo, '2025-03-06T07:59:40');
  assert.equal(t.valorAgil, 2839.2);
  assert.equal(t.estimadoAgil, 3529.5);
  assert.equal(t.itens.length, 1, 'o leite é de outro fornecedor');
  const [it] = t.itens;
  assert.equal(it.descricao, 'OLEO DE SOJA TIPO 1, GARRAFA PET 900 ML');
  assert.deepEqual([it.lote, it.quantidade, it.medida, it.unitario, it.subtotal], ['2', 390, 'UN', 7.28, 2839.2]);
  assert.deepEqual([it.marca, it.fabricante, it.modelo], ['Soya', 'Bunge', '900ml']);
  assert.equal(t.conferido, true);
});

test('classificar separa homologação, adjudicação, ata e outros documentos', () => {
  assert.equal(classificar(termo({ tipo: 'ADJUDICAÇÃO', verbo: 'ADJUDICAR' })), 'adjudicacao');
  yy = 0;
  const ata = [
    L(0, ['ATA PREGÃO', 250]),
    L(0, ['PREGÃO Nº. 05/2024 PROCESSO LICITATÓRIO Nº. 31/2024', 60]),
    L(0, ['Às 09:00 do dia 29/07/2024, reuniu-se o(a) Pregoeiro(a)', 43]),
  ];
  assert.equal(classificar(ata), 'ata');
  assert.deepEqual(lerAta(ata), { processo: { numero: '31', ano: '2024' }, dataPregao: '2024-07-29T09:00' });
  assert.equal(classificar([L(0, ['EDITAL DE PREGÃO ELETRÔNICO', 200]), L(0, ['O termo de homologação será publicado', 43])]), 'outro');
});

// ---------------------------------------------------------------- planejamento da organização
const pasta = (id, name, filhos = [], appProperties) => ({ id, name, mimeType: PASTA, filhos, appProperties, webViewLink: `L/${id}` });
const pdf = (id, name, md5 = id) => ({ id, name, mimeType: 'application/pdf', md5Checksum: md5, webViewLink: `L/${id}` });

function aplicar(raiz, ops) {
  const idx = new Map();
  const pai = new Map();
  (function ix(n) {
    idx.set(n.id, n);
    for (const f of n.filhos || []) {
      pai.set(f.id, n.id);
      ix(f);
    }
  })(raiz);
  const refs = new Map();
  const r = (x) => refs.get(x) || x;
  for (const o of ops) {
    if (o.op === 'criar') {
      const n = pasta(`c${refs.size}`, o.nome, [], o.props);
      refs.set(o.ref, n.id);
      idx.get(r(o.pai)).filhos.push(n);
      idx.set(n.id, n);
      pai.set(n.id, r(o.pai));
      continue;
    }
    const n = idx.get(o.id);
    assert.equal(pai.get(o.id), r(o.de), `pai atual de ${n.name}`);
    const de = idx.get(r(o.de));
    de.filhos = de.filhos.filter((f) => f.id !== o.id);
    idx.get(r(o.para)).filhos.push(n);
    pai.set(o.id, r(o.para));
    if (o.nome) n.name = o.nome;
    if (o.props) n.appProperties = { ...(n.appProperties || {}), ...o.props };
  }
}

test('planejar organiza por órgão e processo, marca pastas sem termo e não repete na segunda vez', () => {
  const hom = lerTermo(termo());
  const camara = lerTermo(termo({ orgao: 'Câmara Municipal de Rodeiro', processo: '22/2025' }));
  const raiz = pasta('raiz', 'Licitacoes - Agil', [
    pasta('p1', '0010-2025 - PM Uba', [pdf('t1', 'mpdf.pdf'), pdf('e1', 'edital.pdf'), pasta('sub', 'Nova pasta', [pdf('t1b', 'mpdf (2).pdf')])]),
    pasta('p2', '0022-2025 - PM Rodeiro', [pdf('t2', 'mpdf (2).pdf')]),
    pasta('p3', 'xxx0018-2024 - CM Uba', [pdf('e3', 'proposta.pdf')]),
    pdf('solto', 'mpdf (7).pdf', 't1'),
    { id: 'txt', name: 'Dados.txt', mimeType: 'text/plain' },
  ]);
  const analises = new Map([
    ['t1', { tipo: 'homologacao', termo: hom }],
    ['t1b', { tipo: 'adjudicacao', termo: { ...hom, tipo: 'adjudicacao' } }],
    ['t2', { tipo: 'homologacao', termo: camara }],
    ['solto', { tipo: 'homologacao', termo: hom }],
    ['e1', { tipo: 'outro' }],
    ['e3', { tipo: 'outro' }],
    ['txt', { tipo: 'nao-pdf' }],
  ]);
  const r1 = planejar(raiz, analises);
  assert.deepEqual(
    r1.pendencias.map((p) => p.nome),
    ['xxx0018-2024 - CM Uba'],
  );
  assert.equal(r1.processos.length, 2);
  const uba = r1.processos.find((p) => p.orgao.includes('Ubá'));
  assert.equal(uba.termos.length, 2);
  assert.equal(uba.valorAgil, 2839.2);
  assert.ok(
    r1.avisos.some((a) => a.nome === 'mpdf (7).pdf'),
    'cópia repetida avisada',
  );

  aplicar(raiz, r1.ops);
  const nomes = (n) => (n.filhos || []).map((f) => f.name).sort();
  assert.deepEqual(nomes(raiz), ['Câmara Municipal de Rodeiro', 'Outros', 'Prefeitura Municipal de Ubá', 'xxx0018-2024 - CM Uba']);
  const proc = raiz.filhos.find((f) => f.name === 'Prefeitura Municipal de Ubá').filhos[0];
  assert.equal(proc.name, 'Processo 010-2025 - Dispensa 004-2025');
  assert.deepEqual(nomes(proc), ['Outros', 'Processo 010-2025 - Termo de Adjudicação.pdf', 'Processo 010-2025 - Termo de Homologação.pdf']);
  assert.deepEqual(nomes(proc.filhos.find((f) => f.name === 'Outros')), ['Nova pasta', 'edital.pdf']);
  assert.deepEqual(nomes(raiz.filhos.find((f) => f.name === 'Outros')), ['Dados.txt', 'mpdf (7).pdf']);

  const r2 = planejar(raiz, analises);
  assert.equal(r2.ops.length, 0);
  assert.equal(r2.processos.length, 2);
  assert.ok(r2.processos.every((p) => p.pasta));

  // termo salvo depois na pasta pendente: entra na próxima organização
  raiz.filhos.find((f) => f.id === 'p3').filhos.push(pdf('t3', 'termo.pdf'));
  analises.set('t3', { tipo: 'homologacao', termo: lerTermo(termo({ orgao: 'Câmara Municipal de Ubá', processo: '18/2024' })) });
  const r3 = planejar(raiz, analises);
  assert.equal(r3.pendencias.length, 0);
  assert.equal(r3.processos.length, 3);
});

test('validade: a homologação vale 1 ano, com alerta nos últimos 60 dias', async () => {
  const { vigencia, textoVigencia } = await import('../src/lib/privado/relatorios.js');
  const hoje = new Date(2026, 9, 28);
  assert.equal(vigencia({ dataHomologacao: '2025-07-04T08:41:22' }, hoje).situacao, 'vencido');
  assert.equal(textoVigencia(vigencia({ dataHomologacao: '2025-07-04T08:41:22' }, hoje)), 'Vencido em 04/07/2026');
  const v = vigencia({ dataHomologacao: '2025-11-20' }, hoje);
  assert.deepEqual([v.situacao, v.dias, v.validoAte], ['vencendo', 23, '2026-11-20']);
  assert.equal(vigencia({ dataHomologacao: '2026-03-01' }, hoje).situacao, 'vigente');
  assert.equal(vigencia({ dataTermo: '2024-02-29' }, hoje).validoAte, '2025-03-01', 'sem homologação usa a data do termo');
  assert.equal(vigencia({}, hoje).situacao, 'sem-data');
});

test('Super Sugestão: mesmo produto e mesma categoria na cidade onde já ganhamos', async () => {
  const { superSugestao, palavraDoItem } = await import('../src/lib/superSugestao.js');
  const { cidadeDoOrgao } = await import('../src/lib/historicoVitorias.js');
  assert.equal(cidadeDoOrgao('Câmara Municipal de São João Nepomuceno'), 'São João Nepomuceno');
  assert.equal(palavraDoItem('TONER COMPATÍVEL HP 85A'), 'toner');
  assert.equal(palavraDoItem('CAIXA PLÁSTICA ORGANIZADORA 20L'), 'organizadora');
  const historico = {
    processos: [
      {
        orgao: 'Prefeitura Municipal de Astolfo Dutra',
        cidade: 'Astolfo Dutra',
        processo: '036/2025',
        situacao: 'vigente',
        itens: [{ descricao: 'TONER COMPATÍVEL HP 85A', unitario: 45 }],
      },
      {
        orgao: 'Prefeitura Municipal de Rodeiro',
        cidade: 'Rodeiro',
        processo: '028/2025',
        situacao: 'vencido',
        itens: [{ descricao: 'CARRINHO DE BRINQUEDO EM PLÁSTICO' }],
      },
    ],
  };
  const editais = [
    { id: 'a', titulo: '', objeto: 'Aquisição de toners para impressoras', municipio: 'Astolfo Dutra' },
    { id: 'b', titulo: '', objeto: 'Aquisição de brinquedos pedagógicos para creches', municipio: 'Rodeiro' },
    { id: 'c', titulo: '', objeto: 'Aquisição de toner', municipio: 'Belo Horizonte' },
    { id: 'd', titulo: '', objeto: 'Material de informática', municipio: 'Astolfo Dutra' },
    { id: 'e', titulo: '', objeto: 'Obra de pavimentação', municipio: 'Rodeiro' },
  ];
  const r = superSugestao(historico, editais, new Map([['d', [{ descricao: 'TONER PRETO' }]]]));
  const nivel = Object.fromEntries(r.map((x) => [x.edital.id, x.nivel]));
  assert.deepEqual(nivel, { a: 'forte', d: 'forte', b: 'media', c: 'fraca' });
  assert.equal(r.find((x) => x.edital.id === 'b').motivos[0].porque, 'Brinquedos');
  assert.equal(r[0].motivos[0].processo, '036/2025');
});

test('cache da Super Sugestão: exporta, importa e recusa arquivos estranhos', async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const { salvarHistorico, exportarHistorico, importarHistorico, lerHistorico } = await import('../src/lib/historicoVitorias.js');
  salvarHistorico(
    [
      {
        orgao: 'Prefeitura Municipal de Ubá',
        processo: { numero: '10', ano: '2025' },
        dataHomologacao: '2025-03-06',
        itens: [{ descricao: 'OLEO', quantidade: 2, medida: 'UN', unitario: 7.28 }],
      },
    ],
    () => 'vencido',
  );
  const arquivo = exportarHistorico();
  mem.clear();
  assert.equal(lerHistorico(), null);
  const d = importarHistorico(arquivo);
  assert.deepEqual(
    [d.processos[0].cidade, d.processos[0].processo, d.processos[0].situacao, d.processos[0].itens[0].unitario],
    ['Ubá', '010/2025', 'vencido', 7.28],
  );
  assert.equal(lerHistorico().processos.length, 1);
  assert.throws(() => importarHistorico('{"processos":[]}'), /não é um cache/);
  assert.throws(() => importarHistorico('não é json'), /JSON inválido/);
  delete globalThis.localStorage;
});

// ---------------------------------------------------------------- central Licitações Ágil (VER, Ágil, situação)
test('a AGIL é achada pelo CNPJ ou pela palavra Ágil/AGIL, sem confundir com outras empresas', () => {
  assert.ok(ehAgil('Agil Cm Produtos Alimenticios LTDA - 51.328.978/0001-18'));
  assert.ok(ehAgil('ÁGIL SOLUÇÕES INTEGRADAS LTDA'));
  assert.ok(ehAgil('Fornecedor: agil cm solucoes integradas'));
  assert.ok(ehAgil('Fornecedor: X - CPF/CNPJ: 51.328.987/0001-18'), 'CNPJ com o erro de digitação do contrato');
  assert.ok(!ehAgil('Agilidade Comércio Ltda'));
  assert.ok(!ehAgil('agil.vendas@exemplo.com.br - (00) 0000-0000'), 'e-mail sozinho não é o fornecedor');
  assert.ok(!ehAgil('Ágil Distribuidora - 12.345.678/0001-90'), 'outra empresa com Ágil no nome e outro CNPJ');
});

test('rodapé do portal: órgão sem a unidade, rodapé quebrado em duas linhas e processo com letras', () => {
  yy = 0;
  const guarani = [L(0, ['AMM Licita :: Prefeitura Municipal de Guarani - MUNICÍPIO DE GUARANI', 45], ['Página 1 de 2', 500])];
  assert.deepEqual(orgaoDe(guarani), { nome: 'Prefeitura Municipal de Guarani', unidade: 'Município de Guarani', sistema: 'AMM Licita' });
  const fervedouro = [L(0, ['Licitar Digital :: PREFEITURA MUNICIPAL DE FERVEDOURO - PREFEITURA MUNICIPAL DE', 45]), L(0, ['Página 1 de 17', 500])];
  assert.deepEqual(orgaoDe(fervedouro), { nome: 'Prefeitura Municipal de Fervedouro', unidade: '', sistema: 'Licitar Digital' });
  const t = lerTermo(termo({ orgao: 'Companhia de Gás de Minas Gerais', processo: 'AMP-0037/25' }));
  assert.deepEqual(t.processo, { numero: 'AMP-0037', ano: '2025' });
  assert.equal(rotuloProcesso(t.processo), 'AMP-0037/2025');
  assert.equal(rotuloProcesso({ numero: '41', ano: '2026' }), '041/2026');
  assert.equal(nomeOrgao('Prefeitura Municípal de Pedra Bonita'), 'Prefeitura Municipal de Pedra Bonita');
  assert.equal(nomeOrgao('Prefeitura Municipal do Município de Ubá'), 'Prefeitura Municipal do Município de Ubá');
  assert.equal(lerTermo(termo({ orgao: 'PREFEITURA MUNICÍPAL DE PEDRA BONITA' })).orgao, 'Prefeitura Municipal de Pedra Bonita');
});

test('situação: HOMOLOGADO com homologação da AGIL, EM PROCESSO só adjudicado ou habilitado, fora se não ganhou nada', () => {
  const t = (tipo, agilVenceu) => ({ tipo, agilVenceu });
  assert.equal(situacaoDe([t('homologacao', true), t('adjudicacao', true)]), 'homologado');
  assert.equal(situacaoDe([t('adjudicacao', true)]), 'em-processo');
  assert.equal(situacaoDe([], [{ agilHabilitada: true }]), 'em-processo');
  assert.equal(situacaoDe([t('homologacao', false), t('adjudicacao', false)], [{ agilHabilitada: true }]), null, 'habilitada mas não venceu');
  assert.equal(situacaoDe([t('homologacao', false)]), null);
  assert.deepEqual(pelaNome('83981 - Termo de Homologacao.pdf'), { id: '83981', tipo: 'homologacao' });
  assert.deepEqual(pelaNome('83981 - Ata de Propostas 2.html'), { id: '83981', tipo: 'propostas' });
  assert.equal(pelaNome('Processo 052-2025 - Termo de Homologação.pdf'), null);
});

const tirarMarcas = (n) => {
  delete n.appProperties;
  for (const f of n.filhos || []) tirarMarcas(f);
};

test('VER: o que tem a AGIL vai para a pasta do processo no padrão; o resto vai para Sem Ágil; o link público dá o mesmo plano', () => {
  const hom = lerTermo(termo({ orgao: 'Câmara Municipal de Astolfo Dutra', processo: '52/2025' }));
  const prata = {
    ...lerTermo(termo({ orgao: 'Prefeitura Municipal de São Domingos do Prata', processo: '5/2025' })),
    agilVenceu: false,
    itens: [],
    valorAgil: null,
  };
  const raiz = pasta('raiz', 'Licitacoes - Agil', [
    pasta('ver', 'vER', [
      pdf('h1', '83981 - Termo de Homologacao.pdf'),
      pdf('a1', '83981 - Termo de Adjudicacao.pdf'),
      pdf('f1', '83981 - Fornecedores Habilitados.pdf'),
      { id: 'p1', name: '83981 - Ata de Propostas.html', mimeType: 'text/html' },
      pdf('h2', '57925 - Termo de Homologacao.pdf'),
    ]),
  ]);
  const analises = new Map([
    ['h1', { tipo: 'homologacao', termo: hom }],
    ['a1', { tipo: 'adjudicacao', termo: { ...hom, tipo: 'adjudicacao' } }],
    ['f1', { tipo: 'habilitados', habilitados: { orgao: hom.orgao, processo: hom.processo, dataSessao: '2025-12-02T08:00', agilHabilitada: true, itens: [] } }],
    ['p1', { tipo: 'propostas' }],
    ['h2', { tipo: 'homologacao', termo: prata }],
  ]);
  const r = planejar(raiz, analises);
  assert.deepEqual(r.ver && [r.ver.arquivos, r.ver.grupos, r.ver.agil, r.ver.semAgil, r.ver.conferir], [5, 2, 1, 1, 0]);
  assert.equal(r.processos.length, 1);
  const [p] = r.processos;
  assert.deepEqual([p.situacao, p.amm, p.linkAmm, p.dataPregao], ['homologado', '83981', 'https://app2.ammlicita.org.br/pesquisa/83981', '2025-12-02T08:00']);
  assert.deepEqual(
    r.semAgil.map((x) => [x.orgao, x.amm]),
    [['Prefeitura Municipal de São Domingos do Prata', '57925']],
  );

  aplicar(raiz, r.ops);
  const nomes = (n) => (n.filhos || []).map((f) => f.name).sort();
  const filho = (n, nome) => n.filhos.find((f) => f.name === nome);
  assert.deepEqual(nomes(raiz), ['Câmara Municipal de Astolfo Dutra', 'Sem Ágil', 'vER']);
  assert.deepEqual(nomes(filho(raiz, 'vER')), [], 'a VER fica vazia');
  const proc = filho(filho(raiz, 'Câmara Municipal de Astolfo Dutra'), 'Processo 052-2025 - Dispensa 004-2025');
  assert.deepEqual(nomes(proc), ['Outros', 'Processo 052-2025 - Termo de Adjudicação.pdf', 'Processo 052-2025 - Termo de Homologação.pdf']);
  assert.deepEqual(nomes(filho(proc, 'Outros')), ['83981 - Ata de Propostas.html', '83981 - Fornecedores Habilitados.pdf']);
  assert.deepEqual(nomes(filho(filho(raiz, 'Sem Ágil'), 'Prefeitura Municipal de São Domingos do Prata')), ['57925 - Termo de Homologacao.pdf']);

  const r2 = planejar(raiz, analises);
  assert.equal(r2.ops.length, 0);
  assert.equal(r2.processos[0].amm, '83981', 'o ID continua pelo nome do arquivo guardado em Outros');
  // o GitHub lê pelo link público, sem os marcadores: reconhece a organização pelo formato
  tirarMarcas(raiz);
  const r3 = planejar(raiz, analises);
  assert.equal(r3.ops.length, 0);
  assert.ok(r3.processos[0].pasta, 'a pasta do processo é reconhecida');
});

test('o mesmo processo em duas pastas de órgão (com e sem a unidade no nome) vira uma pasta só', () => {
  const guarani = (processo, tipo = 'homologacao') => ({ ...lerTermo(termo({ orgao: 'Prefeitura Municipal de Guarani', processo })), tipo });
  const marca = (agil, chave, extra = {}) => ({ agil, chave, ...extra });
  const raiz = pasta('raiz', 'Licitacoes - Agil', [
    pasta(
      'g1',
      'Prefeitura Municipal de Guarani',
      [
        pasta(
          'g1p',
          'Processo 133-2024 - Dispensa 004-2025',
          [pdf('g1a', 'Processo 133-2024 - Termo de Adjudicação.pdf', 'md5-adj')],
          marca('processo', 'prefeitura-municipal-de-guarani|133|2024'),
        ),
      ],
      marca('orgao', 'prefeitura-municipal-de-guarani'),
    ),
    pasta(
      'g2',
      'Prefeitura Municipal de Guarani - MUNICÍPIO DE GUARANI',
      [
        pasta(
          'g2p',
          'Processo 133-2024 - Dispensa 004-2025',
          [pdf('g2a', 'Processo 133-2024 - Termo de Adjudicação.pdf', 'md5-adj'), pdf('g2h', 'Processo 133-2024 - Termo de Homologação.pdf')],
          marca('processo', 'prefeitura-municipal-de-guarani-municipio-de-guarani|133|2024'),
        ),
        pasta(
          'g2q',
          'Processo 060-2026 - Dispensa 004-2025',
          [pdf('g2qh', 'Processo 060-2026 - Termo de Homologação.pdf')],
          marca('processo', 'prefeitura-municipal-de-guarani-municipio-de-guarani|60|2026'),
        ),
      ],
      marca('orgao', 'prefeitura-municipal-de-guarani-municipio-de-guarani'),
    ),
  ]);
  for (const id of ['g1a', 'g2a', 'g2h', 'g2qh'])
    raiz.filhos.flatMap((o) => o.filhos.flatMap((p) => p.filhos)).find((f) => f.id === id).appProperties = { agil: 'termo' };
  const analises = new Map([
    ['g1a', { tipo: 'adjudicacao', termo: guarani('133/2024', 'adjudicacao') }],
    ['g2a', { tipo: 'adjudicacao', termo: guarani('133/2024', 'adjudicacao') }],
    ['g2h', { tipo: 'homologacao', termo: guarani('133/2024') }],
    ['g2qh', { tipo: 'homologacao', termo: guarani('60/2026') }],
  ]);
  const r = planejar(raiz, analises);
  assert.deepEqual(
    r.processos.map((p) => [p.orgao, rotuloProcesso(p.processo), p.situacao]),
    [
      ['Prefeitura Municipal de Guarani', '060/2026', 'homologado'],
      ['Prefeitura Municipal de Guarani', '133/2024', 'homologado'],
    ],
  );
  aplicar(raiz, r.ops);
  const nomes = (n) => (n.filhos || []).map((f) => f.name).sort();
  const g1 = raiz.filhos.find((f) => f.id === 'g1');
  assert.deepEqual(nomes(g1), ['Processo 060-2026 - Dispensa 004-2025', 'Processo 133-2024 - Dispensa 004-2025']);
  const p133 = g1.filhos.find((f) => f.id === 'g1p');
  assert.deepEqual(nomes(p133), ['Outros', 'Processo 133-2024 - Termo de Adjudicação.pdf', 'Processo 133-2024 - Termo de Homologação.pdf']);
  assert.deepEqual(nomes(p133.filhos.find((f) => f.name === 'Outros')), ['Processo 133-2024 - Termo de Adjudicação.pdf'], 'a cópia repetida fica em Outros');
  assert.deepEqual(nomes(raiz.filhos.find((f) => f.id === 'g2')), [], 'a pasta antiga fica vazia (nada é apagado)');
  assert.equal(planejar(raiz, analises).ops.length, 0);
});
