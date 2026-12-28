// Possíveis clientes · Mercados da Zona da Mata: a extração do cnpj.db (scripts/cadastro-cnpj.mjs) contra um banco
// SQLite pequeno, servido por HTTP com Range como o Drive, e a lista cifrada (dados sintéticos)
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { chaveRais, CNAES_MERCADO, cruzarRais, listaDeMercados } from '../scripts/cadastro-cnpj.mjs';
import { ZM_IBGE6 } from '../scripts/rais.mjs';
import { writeFileSync } from 'node:fs';
import { chaveDaSenha, decifrar } from '../src/lib/cofre.js';

const rodar = promisify(execFile);
const COLS_EST = [
  'cnpj_basico',
  'cnpj_ordem',
  'cnpj_dv',
  'matriz_filial',
  'nome_fantasia',
  'situacao_cadastral',
  'data_situacao_cadastral',
  'motivo_situacao_cadastral',
  'nome_cidade_exterior',
  'pais',
  'data_inicio_atividades',
  'cnae_fiscal',
  'cnae_fiscal_secundaria',
  'tipo_logradouro',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cep',
  'uf',
  'municipio',
  'ddd1',
  'telefone1',
  'ddd2',
  'telefone2',
  'ddd_fax',
  'fax',
  'correio_eletronico',
  'situacao_especial',
  'data_situacao_especial',
];

function criarBanco(arquivo) {
  const db = new DatabaseSync(arquivo);
  db.exec(`CREATE TABLE municipio (codigo TEXT, descricao TEXT);
    CREATE TABLE cnae (codigo TEXT, descricao TEXT);
    CREATE TABLE natureza_juridica (codigo TEXT, descricao TEXT);
    CREATE TABLE estabelecimento (${COLS_EST.map((c) => `${c} TEXT`).join(', ')});
    CREATE TABLE empresas (cnpj_basico TEXT, razao_social TEXT, natureza_juridica TEXT, qualificacao_responsavel TEXT, capital_social REAL, porte_empresa TEXT, ente_federativo_responsavel TEXT);
    CREATE TABLE simples (cnpj_basico TEXT, opcao_simples TEXT, data_opcao_simples TEXT, data_exclusao_simples TEXT, opcao_mei TEXT, data_opcao_mei TEXT, data_exclusao_mei TEXT);`);
  const ins = (t, n) => db.prepare(`INSERT INTO ${t} VALUES (${Array(n).fill('?').join(',')})`);
  for (const m of [
    ['5001', 'VICOSA'],
    ['4123', 'UBA'],
    ['9999', 'BELO HORIZONTE'],
  ])
    ins('municipio', 2).run(...m);
  for (const c of [
    ['4711302', 'Comércio varejista de mercadorias em geral - supermercados'],
    ['4712100', 'Comércio varejista - minimercados, mercearias e armazéns'],
    ['4781400', 'Comércio varejista de artigos do vestuário'],
  ])
    ins('cnae', 2).run(...c);
  ins('natureza_juridica', 2).run('2062', 'Sociedade Empresária Limitada');
  const est = (cnpj, cnae, mun, uf, situacao = '02', fantasia = 'LOJA') => {
    const v = Object.fromEntries(COLS_EST.map((c) => [c, '']));
    Object.assign(v, {
      cnpj_basico: cnpj.slice(0, 8),
      cnpj_ordem: cnpj.slice(8, 12),
      cnpj_dv: cnpj.slice(12),
      matriz_filial: cnpj.slice(8, 12) === '0001' ? '1' : '2',
      nome_fantasia: fantasia,
      situacao_cadastral: situacao,
      data_inicio_atividades: '20150310',
      cnae_fiscal: cnae,
      logradouro: 'RUA TESTE',
      numero: '10',
      bairro: 'CENTRO',
      cep: '36000000',
      uf,
      municipio: mun,
      ddd1: '32',
      telefone1: '999990000',
      correio_eletronico: 'contato@teste.example',
    });
    ins('estabelecimento', COLS_EST.length).run(...COLS_EST.map((c) => v[c]));
  };
  est('11111111000101', '4711302', '5001', 'MG', '02', 'SUPER TESTE'); // mercado fora do Simples: entra
  est('22222222000102', '4712100', '5001', 'MG', '02', 'MERCEARIA DO SIMPLES'); // do Simples: fica de fora da lista
  est('33333333000103', '4711302', '9999', 'MG'); // fora da Zona da Mata
  est('44444444000104', '4711302', '5001', 'MG', '08'); // baixado
  est('55555555000105', '4711302', '5001', 'AL'); // outra UF com o mesmo código
  est('66666666000106', '4781400', '4123', 'MG'); // loja de Ubá: só na Consulta CNPJ
  est('11111111000202', '4711302', '4123', 'MG', '02', 'SUPER TESTE UBA'); // filial em Ubá: nas duas listas
  for (const e of [
    ['11111111', 'SUPERMERCADO TESTE LTDA', '2062', '49', 500000, '05', ''],
    ['22222222', 'MERCEARIA TESTE LTDA', '2062', '49', 10000, '01', ''],
    ['66666666', 'LOJA TESTE LTDA', '2062', '49', 20000, '03', ''],
  ])
    ins('empresas', 7).run(...e);
  ins('simples', 7).run('22222222', 'S', '20200101', '', 'N', '', '');
  ins('simples', 7).run('11111111', 'N', '20180101', '20210101', 'N', '', '');
  db.close();
}

function servir(arquivo) {
  const buf = readFileSync(arquivo);
  const srv = createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (!m) {
      res.writeHead(200, { 'content-length': buf.length });
      return res.end(buf);
    }
    const ini = Number(m[1]);
    const fim = Math.min(m[2] ? Number(m[2]) : buf.length - 1, buf.length - 1);
    res.writeHead(206, { 'content-range': `bytes ${ini}-${fim}/${buf.length}`, 'content-length': fim - ini + 1 });
    res.end(buf.subarray(ini, fim + 1));
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

test('extração: mercados ativos da Zona da Mata (MG) e o cadastro das cidades de sempre; lista cifrada só com Lucro Presumido ou Real', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'mercados-'));
  const banco = join(pasta, 'cnpj.db');
  criarBanco(banco);
  const srv = await servir(banco);
  // RAIS (sem CNPJ): Viçosa casa com o supermercado; Ubá casa com a loja; prefeitura e CEP sem empresa ficam de fora
  const ibge = (nome) => [...ZM_IBGE6].find(([, n]) => n === nome)[0];
  writeFileSync(
    join(pasta, 'rais-zm.json'),
    JSON.stringify({
      ano: '2025',
      fonte: 'teste',
      estabelecimentos: [
        [ibge('Viçosa'), '36000000', '4711302', '2062', 0, 120],
        [ibge('Ubá'), '36000000', '4781400', '2062', 1, 60],
        [ibge('Ubá'), '36000000', '4711302', '1031', 0, 300],
        [ibge('Ubá'), '36999999', '4711302', '2062', 0, 70],
      ],
    }),
  );
  try {
    const env = { ...process.env, CNPJ_DB_URL: `http://127.0.0.1:${srv.address().port}/cnpj.db`, CADASTRO_SAIDA: join(pasta, 'cad.json.gz') };
    const { stdout } = await rodar('node', [resolve('scripts/cadastro-cnpj.mjs')], { cwd: pasta, env });
    assert.match(stdout, /Mercados da Zona da Mata: 3 ativos, 2 fora do Simples e do MEI/);
    const dados = JSON.parse(gunzipSync(readFileSync(join(pasta, 'cad.json.gz'))).toString());
    assert.deepEqual(dados.empresas.map((e) => e.cnpj).sort(), ['11111111000202', '66666666000106'], 'Consulta CNPJ: só as cidades escolhidas');
    assert.deepEqual(dados.mercados.map((e) => e.cnpj).sort(), ['11111111000101', '11111111000202', '22222222000102']);
    const vicosa = dados.mercados.find((e) => e.cnpj === '11111111000101');
    assert.equal(vicosa.cidade, 'VICOSA');
    assert.equal(vicosa.razao, 'SUPERMERCADO TESTE LTDA');
    assert.equal(vicosa.simples, false);
    assert.match(stdout, /RAIS 2025: 4 estabelecimentos/);
    assert.deepEqual(dados.grandes.map((e) => [e.cnpj, e.vinculos, e.certeza]).sort(), [
      ['11111111000101', 120, 'alta'],
      ['66666666000106', 60, 'alta'],
    ]);
    assert.deepEqual(dados.rais.contagem, { rais: 3, publicos: 1, casados: 2, desempatados: 0, ambiguos: 0, semEmpresa: 1, repetidos: 0 });
    // publicação: cadastro sem os mercados e mercados.bin só com Lucro Presumido ou Real
    await rodar('node', [resolve('scripts/cadastro-cnpj.mjs'), '--publicar'], { cwd: pasta, env: { ...env, PRIVADO_SENHA: 'senha das listas de teste' } });
    const abrir = async (n) =>
      JSON.parse(
        gunzipSync(
          Buffer.from(await decifrar(readFileSync(join(pasta, `public/prospeccao/${n}.bin`)), await chaveDaSenha('senha das listas de teste'))),
        ).toString(),
      );
    const cadastro = await abrir('cadastro');
    assert.equal(cadastro.mercados, undefined);
    assert.equal(cadastro.empresas.length, 2);
    const m = await abrir('mercados');
    assert.deepEqual(m.totais, { ativos: 3, simples: 1, mei: 0, lucro: 2 });
    assert.deepEqual(m.mercados.map((e) => e.cnpj).sort(), ['11111111000101', '11111111000202']);
    assert.equal(m.mercados[0].simples, undefined, 'a lista não carrega o campo do Simples');
    assert.equal(m.cnae['4711302'], 'Comércio varejista de mercadorias em geral - supermercados');
    const g = await abrir('grandes');
    assert.deepEqual(g.totais, { empresas: 2, vinculos: 180 });
    assert.equal(g.rais.ano, '2025');
    assert.equal(g.empresas.find((e) => e.cnpj === '66666666000106').razao, 'LOJA TESTE LTDA');
  } finally {
    srv.close();
  }
});

test('lista de mercados: totais e só quem não é do Simples nem MEI', () => {
  const l = listaDeMercados({
    geradoEm: '2026-12-25',
    cnae: {},
    mercados: [
      { cnpj: '1', simples: false, mei: false },
      { cnpj: '2', simples: true, mei: false },
      { cnpj: '3', simples: true, mei: true },
      { cnpj: '4', simples: false, mei: true },
    ],
  });
  assert.deepEqual(l.totais, { ativos: 4, simples: 2, mei: 1, lucro: 1 });
  assert.deepEqual(
    l.mercados.map((e) => e.cnpj),
    ['1'],
  );
  assert.deepEqual(Object.keys(l.cnae), CNAES_MERCADO);
});

test('tela dos mercados: cidade do IBGE, telefone, filtros, ordem, rede e mensagem', async () => {
  const m = await import('../src/lib/mercados.js');
  assert.equal(m.nomeDaCidade('DONA EUSEBIA'), 'Dona Euzébia');
  assert.equal(m.nomeDaCidade('VICOSA'), 'Viçosa');
  assert.equal(m.microDe('VICOSA'), 'Viçosa');
  assert.equal(m.telefoneFormatado('32999990000'), '(32) 99999-0000');
  assert.equal(m.telefoneFormatado('3234210000'), '(32) 3421-0000');
  assert.ok(m.ehCelular('32999990000') && !m.ehCelular('3234210000'));
  const lista = [
    {
      cnpj: '11111111000101',
      fantasia: 'SUPER A',
      razao: 'A LTDA',
      cidade: 'VICOSA',
      cnae: '4711302',
      porte: '05',
      capital: 100000,
      matriz: true,
      abertura: '2010-01-01',
      bairro: 'CENTRO',
    },
    {
      cnpj: '11111111000202',
      fantasia: 'SUPER A UBA',
      razao: 'A LTDA',
      cidade: 'UBA',
      cnae: '4711302',
      porte: '05',
      capital: 100000,
      matriz: false,
      abertura: '2015-01-01',
    },
    {
      cnpj: '22222222000101',
      fantasia: '',
      razao: 'MERCEARIA B LTDA',
      cidade: 'UBA',
      cnae: '4712100',
      porte: '01',
      capital: 500000,
      matriz: true,
      abertura: '2001-01-01',
    },
  ];
  assert.equal(m.filtrarMercados(lista, { cidade: 'UBA' }).length, 2);
  assert.equal(m.filtrarMercados(lista, { micro: 'Viçosa' }).length, 1);
  assert.equal(m.filtrarMercados(lista, { tipo: '4712100' }).length, 1);
  assert.equal(m.filtrarMercados(lista, { soMatriz: true }).length, 2);
  assert.equal(m.filtrarMercados(lista, { busca: 'mercearia' }).length, 1);
  assert.equal(m.filtrarMercados(lista, { situacao: 'novos', contatados: { 22222222000101: '2026-12-26' } }).length, 2);
  assert.deepEqual(
    m.ordenarMercados(lista, 'capital').map((x) => x.cnpj),
    ['22222222000101', '11111111000101', '11111111000202'],
  );
  assert.deepEqual(
    m.ordenarMercados(lista, 'rede').map((x) => x.cnpj.slice(0, 8)),
    ['11111111', '11111111', '22222222'],
  );
  assert.equal(m.lojasPorEmpresa(lista).get('11111111'), 2);
  const msg = m.mensagemMercado(lista[2]);
  assert.match(msg, /o MERCEARIA B LTDA \(Ubá\)/);
  assert.match(msg, /Lucro Presumido e do Lucro Real/);
  assert.match(msg, /^Olá! Tudo bem\? Aqui é da Ágil CM, de Astolfo Dutra e Cataguases, consultoria/);
  assert.ok(!/\(\d{2}\)|@/.test(msg), 'sem telefone ou e-mail');
  const linhas = m.linhasMercados([lista[0]], { mercados: lista, cnae: {}, natureza: {} }, { 11111111000101: '2026-12-26' });
  assert.deepEqual(linhas[0].slice(0, 5), ['SUPER A', 'A LTDA', '11.111.111/0001-01', 'Matriz', 'Supermercado']);
  assert.equal(linhas[0][16], 2, 'lojas da empresa na lista');
  assert.equal(linhas[0][18], '26/12/2026');
});

test('cruzamento com a RAIS: desempate pela natureza jurídica e pelo Simples; empate sem saída fica de fora', () => {
  const ubá = [...ZM_IBGE6].find(([, n]) => n === 'Ubá')[0];
  const chave = chaveRais('Ubá', '36500000', '4711302');
  assert.equal(chave, chaveRais('UBA', '36500-000', '4711302'), 'a chave não liga para acento, maiúscula e traço do CEP');
  const porChave = new Map([
    [
      chave,
      [
        { cnpj: 'A', natureza: '2062', simples: false },
        { cnpj: 'B', natureza: '2135', simples: false },
        { cnpj: 'C', natureza: '2062', simples: true },
      ],
    ],
  ]);
  const r = cruzarRais(
    [
      [ubá, '36500000', '4711302', '2062', 0, 80], // natureza 2062 deixa A e C; Simples 0 deixa A
      [ubá, '36500000', '4711302', '2240', 0, 90], // natureza que não há: o Simples não desempata (A e B)
    ],
    porChave,
  );
  assert.deepEqual(
    r.empresas.map((e) => [e.cnpj, e.vinculos, e.certeza]),
    [['A', 80, 'alta']],
  );
  assert.equal(r.conta.desempatados, 1);
  assert.equal(r.conta.ambiguos, 1);
  // um só candidato com natureza diferente: entra, com certeza média
  const s = cruzarRais([[ubá, '36500000', '4711302', '2240', 0, 55]], new Map([[chave, [{ cnpj: 'D', natureza: '2062' }]]]));
  assert.deepEqual(
    s.empresas.map((e) => [e.cnpj, e.certeza]),
    [['D', 'media']],
  );
});

test('tela das empresas com mais de 50 funcionários: setor, faixa, ordem, mensagem e planilha', async () => {
  const m = await import('../src/lib/mercados.js');
  assert.equal(m.setorDe('4711302'), 'Comércio');
  assert.equal(m.setorDe('1091101'), 'Indústria');
  assert.equal(m.setorDe('111301'), 'Agropecuária', 'CNAE sem o zero da frente');
  assert.equal(m.setorDe('8610101'), 'Saúde e assistência social');
  const lista = [
    { cnpj: '11111111000101', fantasia: 'FABRICA A', razao: 'A LTDA', cidade: 'UBA', cnae: '3101200', vinculos: 320, certeza: 'alta', simples: false },
    { cnpj: '22222222000101', fantasia: '', razao: 'HOSPITAL B', cidade: 'MURIAE', cnae: '8610101', vinculos: 75, certeza: 'media', simples: false },
    { cnpj: '33333333000101', fantasia: 'LOJA C', razao: 'C LTDA', cidade: 'UBA', cnae: '4781400', vinculos: 120, certeza: 'alta', simples: true },
  ];
  assert.equal(m.filtrarMercados(lista, { setor: 'Indústria' }).length, 1);
  assert.equal(m.filtrarMercados(lista, { funcionarios: '100-249' }).length, 1);
  assert.equal(m.filtrarMercados(lista, { funcionarios: '51-99' })[0].cnpj, '22222222000101');
  assert.deepEqual(
    m.ordenarMercados(lista, 'funcionarios').map((x) => x.vinculos),
    [320, 120, 75],
  );
  const msg = m.mensagemGrande(lista[1]);
  assert.match(msg, /para HOSPITAL B \(Muriaé\)/);
  assert.match(msg, /^Olá! Tudo bem\? Aqui é da Ágil CM, de Astolfo Dutra e Cataguases, consultoria contábil e tributária\./);
  assert.ok(!/\(\d{2}\)|@/.test(msg));
  const linhas = m.linhasGrandes([lista[2]], { cnae: { 4781400: 'Comércio varejista de artigos do vestuário' }, natureza: {} });
  assert.deepEqual(linhas[0].slice(0, 6), ['LOJA C', 'C LTDA', '33.333.333/0001-01', 120, 'Comércio', 'Comércio varejista de artigos do vestuário']);
  assert.equal(linhas[0][18], 'Simples Nacional');
  assert.equal(linhas[0][19], 'Alta (mesma natureza jurídica)');
  assert.equal(linhas[0][20], 'Sim', '120 funcionários: obrigada à cota de PcD e ao relatório de igualdade salarial');
  // 100 ou mais: filtro próprio e a mensagem cita as obrigações; abaixo de 100, não
  assert.equal(m.filtrarMercados(lista, { funcionarios: '100+' }).length, 2);
  assert.match(m.mensagemGrande(lista[0]), /cota de PcD e entregar o Relatório de Transparência Salarial/);
  assert.ok(!/cota de PcD/.test(m.mensagemGrande(lista[1])), '75 funcionários: sem a parte das obrigações');
  assert.ok(m.obrigada100({ vinculos: 100 }) && !m.obrigada100({ vinculos: 99 }), '100 ou mais (a lei fala em 100 ou mais empregados)');
});
