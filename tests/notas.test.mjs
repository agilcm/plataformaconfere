// Notas pelo e-mail: XML da NF-e da AGIL, cancelamento, lotes selados e junção com as notas do relatório (dados sintéticos)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { juntarLotes, parDaEquipe, selar } from '../scripts/equipe.mjs';
import { montarCentral } from '../src/lib/privado/central.js';
import { CNPJ_AGIL, completarRef, lerDanfe, lerNfeXml, obsDaNfe, referencias } from '../src/lib/privado/notas.js';
import { chaveDaSenha, chaveDoTexto, chaveParaTexto, decifrar } from '../src/lib/cofre.js';

const bruta = async (senha) => Buffer.from(await chaveParaTexto(await chaveDaSenha(senha)), 'hex');
const CHAVE = '31261299999999000191550010000004011000000017';

function xmlNfe({ chave = CHAVE, numero = 401, emit = CNPJ_AGIL, tpNF = '1', finNFe = '1', cStat = '100', infCpl, itens } = {}) {
  const det = (itens || [{ c: 'CANETA-AZ', x: 'CANETA ESFEROGRÁFICA AZUL &amp; PRETA', u: 'CX', q: '10.0000', v: '25.5000', t: '255.00' }])
    .map(
      (i, k) =>
        `<det nItem="${k + 1}"><prod><cProd>${i.c}</cProd><cEAN>SEM GTIN</cEAN><xProd>${i.x}</xProd><NCM>96081000</NCM><CFOP>5102</CFOP><uCom>${i.u}</uCom><qCom>${i.q}</qCom><vUnCom>${i.v}</vUnCom><vProd>${i.t}</vProd></prod><imposto><vTotTrib>10.00</vTotTrib></imposto></det>`,
    )
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe versao="4.00" Id="NFe${chave}">` +
    `<ide><cUF>31</cUF><natOp>Venda de Mercadorias / Produtos</natOp><mod>55</mod><serie>1</serie><nNF>${numero}</nNF><dhEmi>2026-12-28T09:15:00-03:00</dhEmi><tpNF>${tpNF}</tpNF><finNFe>${finNFe}</finNFe></ide>` +
    `<emit><CNPJ>${emit}</CNPJ><xNome>EMPRESA EMITENTE</xNome><enderEmit><xMun>Cidade Emitente</xMun><UF>MG</UF></enderEmit></emit>` +
    `<dest><CNPJ>99888777000166</CNPJ><xNome>MUNICIPIO DE VILA TESTE</xNome><enderDest><xLgr>RUA A</xLgr><xMun>Vila Teste</xMun><UF>MG</UF></enderDest></dest>` +
    det +
    `<total><ICMSTot><vProd>255.00</vProd><vNF>255.00</vNF></ICMSTot></total>` +
    `<infAdic><infCpl>${infCpl ?? 'Empenho: No:4321/2026 #Dados para pagamento:#Banco: BANCO TESTE#Agencia/Cooperativa: 0000#Conta: 00000-0#Favorecido: EMPRESA#Trib aprox R$: 1,00 Federal Fonte: IBPT#DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL.'}</infCpl></infAdic>` +
    `</infNFe></NFe><protNFe versao="4.00"><infProt><chNFe>${chave}</chNFe><cStat>${cStat}</cStat></infProt></protNFe></nfeProc>`
  );
}

test('NF-e da AGIL pelo XML: campos, itens, referências e sem dados de pagamento', () => {
  const n = lerNfeXml(xmlNfe());
  // o texto padrão da nota já saiu sem a primeira letra
  assert.equal(obsDaNfe('Empenho: No:4321/2026 #ados para pagamento:#Banco: BANCO TESTE'), 'Empenho: No:4321/2026');
  assert.deepEqual(
    { ...n, itens: undefined, ref: undefined },
    {
      numero: 401,
      serie: 1,
      chave: CHAVE,
      emissao: '2026-12-28',
      cnpj: '99.888.777/0001-66',
      orgao: 'MUNICIPIO DE VILA TESTE',
      municipio: 'Vila Teste-MG',
      natureza: 'Venda de Mercadorias / Produtos',
      total: 255,
      itens: undefined,
      ref: undefined,
      obs: 'Empenho: No:4321/2026',
      origem: 'e-mail',
    },
  );
  assert.deepEqual(n.itens, [{ codigo: 'CANETA-AZ', descricao: 'CANETA ESFEROGRÁFICA AZUL & PRETA', un: 'CX', quantidade: 10, unitario: 25.5, total: 255 }]);
  assert.deepEqual(n.ref.empenho, ['4321/2026']);
  assert.ok(!/banco|conta|agencia/i.test(JSON.stringify(n)), 'dados de pagamento não entram');
});

test('XML que não é nota de venda da AGIL fica de fora; cancelamento volta a chave', () => {
  assert.equal(lerNfeXml(xmlNfe({ emit: '11222333000181' })).fora, 'nota de outro emitente');
  assert.equal(lerNfeXml(xmlNfe({ tpNF: '0' })).fora, 'nota de entrada');
  assert.equal(lerNfeXml(xmlNfe({ finNFe: '4' })).fora, 'nota de devolução');
  assert.equal(lerNfeXml(xmlNfe({ cStat: '301' })).fora, 'nota não autorizada');
  assert.equal(lerNfeXml('<html>não é nota</html>').fora, 'não é XML de NF-e');
  const evento = (tp) =>
    `<procEventoNFe><evento><infEvento Id="ID${tp}${CHAVE}01"><CNPJ>${CNPJ_AGIL}</CNPJ><chNFe>${CHAVE}</chNFe><tpEvento>${tp}</tpEvento></infEvento></evento></procEventoNFe>`;
  assert.deepEqual(lerNfeXml(evento('110111')), { cancelamento: CHAVE });
  assert.equal(lerNfeXml(evento('110110')).fora, 'evento que não é cancelamento');
});

test('observações e referências', () => {
  assert.equal(obsDaNfe('PROCESSO 45/2026 # PREGÃO 12/2026#Conta: 123-4#Favorecido: X'), 'PROCESSO 45/2026 · PREGÃO 12/2026');
  // o número colado no aviso dos tributos não some com ele
  assert.equal(obsDaNfe('Total aproximado de tributos: R$ 1,00 Fonte IBPT.EMPENHO 45/2026#Valor Aproximado dos Tributos: R$ 1.00'), 'EMPENHO 45/2026');
  assert.deepEqual(referencias('Empenho n° 0123/2026; Ordem de Compra nº 77/2026; Solicitação 9/2026. NOTA PARCIAL'), {
    processo: [],
    empenho: ['123/2026'],
    ordem: ['77/2026'],
    solicitacao: ['9/2026'],
    pregao: [],
    parcial: true,
  });
});

test('lotes de notas: a base do relatório soma com os do e-mail pela chave de acesso; cancelamento marca', () => {
  const base = {
    versao: 1,
    fonte: 'Relatório de NF-e emitidas (nfe.pdf)',
    faltando: [8],
    notas: [
      { numero: 399, chave: 'A'.repeat(44), total: 10 },
      { numero: 400, chave: 'B'.repeat(44), total: 20 },
    ],
  };
  const lote1 = {
    versao: 1,
    atualizadoEm: '2026-12-28T12:00:00Z',
    notas: [{ numero: 400, chave: 'B'.repeat(44), total: 21, origem: 'e-mail' }],
    cancelados: [],
  };
  const lote2 = {
    versao: 1,
    atualizadoEm: '2026-12-29T12:00:00Z',
    notas: [{ numero: 401, chave: CHAVE, total: 255, origem: 'e-mail' }],
    cancelados: ['A'.repeat(44)],
  };
  const j = juntarLotes([base, lote1, lote2]);
  assert.deepEqual(
    j.notas.map((n) => [n.numero, n.total, !!n.cancelado]),
    [
      [399, 10, true],
      [400, 21, false],
      [401, 255, false],
    ],
  );
  assert.equal(j.fonte, 'Relatório de NF-e emitidas (nfe.pdf)', 'a fonte do relatório continua');
  assert.deepEqual(j.faltando, [8]);
  // pedidos continuam juntando pelo id
  assert.deepEqual(
    juntarLotes([
      { pedidos: [{ id: 'p1', total: 1 }] },
      {
        pedidos: [
          { id: 'p1', total: 2 },
          { id: 'p2', total: 3 },
        ],
      },
    ]).pedidos.length,
    2,
  );
});

test('lotes de notas: a nota do relatório, sem a chave de acesso, é a mesma que chega de novo pelo XML ou é cancelada depois', () => {
  const chave = (n) => `3126${'12'}${CNPJ_AGIL}55001${String(n).padStart(9, '0')}1${'2'.repeat(8)}5`;
  const base = { notas: [{ numero: 40, total: 10 }, { numero: 41, serie: '001', total: 20 }, { numero: 42, chave: chave(42).match(/.{4}/g).join(' '), total: 30 }] };
  const doXml = { numero: 40, serie: 1, chave: chave(40), total: 10, origem: 'e-mail' };
  assert.deepEqual(juntarLotes([base, { notas: [doXml] }]).notas, [doXml, base.notas[1], base.notas[2]], 'nenhuma nota some nem aparece duas vezes');
  assert.deepEqual(
    juntarLotes([base, { cancelados: [chave(41), chave(42)] }]).notas.map((n) => !!n.cancelado),
    [false, true, true],
  );
  assert.deepEqual(
    juntarLotes([base, { cancelados: ['nf:001|40', 'nf:|41'] }]).notas.map((n) => !!n.cancelado),
    [true, true, false],
  );
});

test('lotes de notas: a correção acerta, pelo número, a nota que a primeira leitura do relatório pegou pela metade', () => {
  const certa = { numero: 23, itens: [{ descricao: 'Cola' }, { descricao: 'Tesoura' }], ref: { empenho: ['77/2026'] }, obs: 'Empenho: 77/2026' };
  const base = { fonte: 'Relatório', notas: [{ numero: 23, chave: 'A'.repeat(44), total: 30, itens: [{ descricao: 'Cola' }], ref: { empenho: [] }, obs: '' }, { numero: 24, serie: 1, total: 5 }] };
  const j = juntarLotes([base, { notas: [], cancelados: ['A'.repeat(44)], correcoes: [certa, { numero: 99, obs: 'nota que não existe' }] }]);
  assert.deepEqual(j.notas, [{ ...base.notas[0], ...certa, cancelado: true }, { numero: 24, serie: 1, total: 5 }]);
  assert.equal(j.correcoes, undefined, 'a lista de correções não vai para o site');
  // a nota que veio inteira pelo XML do e-mail não é mexida
  const doXml = { numero: 23, chave: 'A'.repeat(44), total: 30, itens: [], ref: { empenho: ['1/2026'] }, obs: 'x', origem: 'e-mail' };
  assert.deepEqual(juntarLotes([base, { correcoes: [certa] }, { notas: [doXml] }]).notas[0], doXml);
});

test('notas.mjs: lê o XML, sela o lote e o publicar junta com a base em notas.bin', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'notas-'));
  mkdirSync(join(pasta, 'dados/privado'), { recursive: true });
  mkdirSync(join(pasta, 'xml'));
  const senha = 'senha das listas de teste';
  const k = await bruta(senha);
  const par = parDaEquipe(k);
  writeFileSync(join(pasta, 'equipe.json'), JSON.stringify({ versao: 1, chave: par.publicaBruta.toString('base64') }));
  // a base: as notas do relatório, já seladas
  const base = { versao: 1, fonte: 'Relatório de NF-e emitidas (nfe.pdf)', faltando: [], notas: [{ numero: 400, chave: 'B'.repeat(44), total: 20 }] };
  writeFileSync(join(pasta, 'dados/privado/notas.equipe'), selar(gzipSync(Buffer.from(JSON.stringify(base))), par.publicaBruta));
  writeFileSync(join(pasta, 'xml/NFe.xml'), xmlNfe());
  writeFileSync(join(pasta, 'xml/outra.xml'), xmlNfe({ emit: '11222333000181', chave: '3'.repeat(44) }));
  writeFileSync(
    join(pasta, 'manifesto.json'),
    JSON.stringify([
      { arquivo: 'NFe.xml', mensagem: '19bb00cc11dd22ee' },
      { arquivo: 'outra.xml', mensagem: '19bb00cc11dd22ef' },
    ]),
  );
  const rodar = (...args) => execFileSync('node', args, { cwd: pasta, env: { ...process.env, PRIVADO_SENHA: senha } }).toString();
  const lido = rodar(resolve('scripts/notas.mjs'), 'ler', 'xml', 'manifesto.json', 'lote.json');
  assert.match(lido, /NF 401/);
  assert.match(lido, /\(fora\) outra\.xml: nota de outro emitente/);
  assert.ok(!/VILA TESTE|99\.888/.test(lido), 'a saída não mostra órgão nem CNPJ');
  assert.match(rodar(resolve('scripts/notas.mjs'), 'selar', 'lote.json', 'equipe.json'), /1 notas e 0 cancelamentos/);
  assert.match(rodar(resolve('scripts/notas.mjs'), 'lida', '19bb00cc11dd22ee'), /sim/);
  assert.match(rodar(resolve('scripts/notas.mjs'), 'lida', '19bb00cc11dd2299'), /não/);
  const selos = readdirSync(join(pasta, 'dados/privado')).filter((n) => n.startsWith('notas--'));
  assert.equal(selos.length, 1);
  assert.ok(!readFileSync(join(pasta, 'dados/privado', selos[0])).includes(Buffer.from('VILA')), 'o selo não mostra o conteúdo');
  assert.ok(!readFileSync(join(pasta, 'dados/privado/notas-lidas.json'), 'utf8').includes('19bb00cc11dd22ee'), 'só o hash do e-mail');
  rodar(resolve('scripts/equipe.mjs'), 'publicar');
  const bin = readFileSync(join(pasta, 'public/prospeccao/notas.bin'));
  const aberto = JSON.parse(gunzipSync(Buffer.from(await decifrar(bin, await chaveDoTexto(k.toString('hex'))))).toString());
  assert.deepEqual(
    aberto.notas.map((n) => [n.numero, n.origem || 'relatório']),
    [
      [400, 'relatório'],
      [401, 'e-mail'],
    ],
  );
  assert.equal(aberto.fonte, 'Relatório de NF-e emitidas (nfe.pdf)');
});

test('central: nota cancelada pelo e-mail não conta e não passa por conferida na planilha', () => {
  const nota = { ...lerNfeXml(xmlNfe()), cancelado: true };
  const c = montarCentral([], [nota]);
  assert.equal(c.notas.get(401).estado, 'cancelada');
  assert.equal(c.notas.get(401).planilha, false);
  const valida = montarCentral([], [lerNfeXml(xmlNfe())]);
  assert.notEqual(valida.notas.get(401).estado, 'cancelada');
});

test('a OF citada pela sigla, com zeros na frente, e a nota lida antes de o leitor conhecer a sigla', () => {
  const ordem = (t) => referencias(t).ordem;
  assert.deepEqual(ordem('Processo 77/2026 · OF 040123 · Entrega: Centro'), ['40123']);
  assert.deepEqual(ordem('AF nº 0123/2026 e OC 456'), ['123/2026', '456']);
  assert.deepEqual(ordem('ORDEM DE COMPRA NUMERO: 456'), ['456']);
  assert.deepEqual(ordem('PERFIL OF, PROF 1234, 40 UN'), []);
  const velha = { numero: 1, obs: 'OF 040123 · Entrega', ref: { empenho: [], ordem: [] } };
  assert.deepEqual(completarRef(velha).ref.ordem, ['40123']);
  const comOrdem = { ...velha, ref: { empenho: [], ordem: ['9'] } };
  assert.equal(completarRef(comOrdem), comOrdem, 'o que já foi lido fica');
});

/** Uma folha de DANFE do Conta Azul, como o pdftotext -layout entrega (dados inventados) */
const folhaDanfe = ({ numero = 40, emit = '51328978000118', itens = [['CAFE1', 'CAFE EM PO 500G', 'UN', '10', '12,5000', '125,00']], total = '125,00', info = ['PROCESSO LICITATORIO No. 0012/2026', 'Empenho: 101/2026', 'ados para pagamento:', 'Banco: BANCO TESTE', 'Conta: 00000-0'], folha = '1     /    1' } = {}) => {
  const chave = `3126${'12'}${emit}55001${String(numero).padStart(9, '0')}1${'2'.repeat(8)}5`;
  const cheia = (l) => l.map((x) => x.padEnd(26)).join('  ');
  return [
    'RECEBEMOS DE AGIL CM OS PRODUTOS CONSTANTES NA NOTA FISCAL INDICADA AO LADO.',
    `${' '.repeat(60)}DANFE`,
    `${' '.repeat(90)}${chave.match(/.{4}/g).join(' ')}`,
    `${' '.repeat(60)}FOLHA      ${folha}`,
    'NATUREZA DA OPERAÇÃO                                 PROTOCOLO DE AUTORIZAÇÃO DE USO',
    'Venda a Nao Contribuinte                             131260000000001 28/12/2026 10:37:17',
    'DESTINATÁRIO / REMETENTE',
    'NOME / RAZÃO SOCIAL                        CNPJ / CPF               DATA DA EMISSÃO',
    'MUNICIPIO DE VILA INVENTADA                11.222.333/0001-81       28/12/2026',
    'ENDEREÇO                       BAIRRO / DISTRITO                    DATA DE SAÍDA',
    'RUA A, 1                       CENTRO                               28/12/2026',
    'MUNICÍPIO                      FONE / FAX              UF           HORA DE SAÍDA',
    'Vila Inventada                 3200000000              MG           10:31:44',
    'CALCULO DO IMPOSTO',
    cheia(['VALOR DO FRETE', 'DESCONTO', 'VALOR TOTAL DO IPI', 'VALOR TOTAL DA NOTA']),
    cheia(['        0,00', '      0,00', '       0,00', `      ${total}`]),
    'DADOS DOS PRODUTOS / SERVIÇOS',
    ' CÓDIGO    DESCRIÇÃO DOS PRODUTOS / SERVIÇOS     NCM/SH   CSOSN  CFOP  UNID  QUANT.  VALOR UNITÁRIO  VALOR TOTAL',
    ...itens.flatMap(([c, d, un, q, u, tot, resto]) => [`${c}      ${d}      09012100     0102     5102     ${un}      ${q}      ${u}      ${tot}      0,00     0,00`, ...(resto ? [`${' '.repeat(16)}${resto}`] : [])]),
    'CALCULO DO ISSQN',
    'INFORMAÇÕES COMPLEMENTARES                                       RESERVADO AO FISCO',
    ...info,
    'Trib aprox R$: 1,00 Federal Fonte: IBPT/empresometro.com.br           ABC123',
    'DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL.',
  ].join('\n');
};

test('DANFE em PDF: os mesmos campos do XML, sem dados de pagamento, e o que não é nota da AGIL fica de fora', () => {
  const n = lerDanfe(folhaDanfe({ itens: [['CAFE1', 'CAFE EM PO 500G', 'UN', '1.010', '12,5000', '12.625,00', 'TORRADO E MOIDO']], total: '12.625,00' }));
  assert.deepEqual(
    [n.numero, n.serie, n.chave.length, n.emissao, n.cnpj, n.orgao, n.municipio, n.natureza, n.total, n.obs, n.origem],
    [40, 1, 44, '2026-12-28', '11.222.333/0001-81', 'MUNICIPIO DE VILA INVENTADA', 'Vila Inventada-MG', 'Venda a Nao Contribuinte', 12625, 'PROCESSO LICITATORIO No. 0012/2026 · Empenho: 101/2026', 'pdf'],
  );
  assert.deepEqual(n.itens, [{ codigo: 'CAFE1', descricao: 'CAFE EM PO 500G TORRADO E MOIDO', un: 'UN', quantidade: 1010, unitario: 12.5, total: 12625 }]);
  assert.deepEqual([n.ref.processo, n.ref.empenho], [['12/2026'], ['101/2026']]);
  // código comprido encosta na descrição ou desce para a linha de baixo, unidade com espaço, e a linha de quem imprimiu
  const linha = (inicio, un, q, u, tot) => `${inicio.padEnd(60)}09012100     0102     5102     ${un}      ${q}      ${u}      ${tot}      0,00     0,00`;
  const comprida = folhaDanfe({ total: '1.085,00' }).replace(
    /^CAFE1 .*$/m,
    [linha('2000000000001 FILTRO DE PAPEL', 'CX 12', '50,0000', '14,5000', '725,00'), linha('40 - CUBO CO       COADOR DE PANO COM CABO', 'UNID', '30,0000', '12,0000', '360,00'), '   LORIDO          DE MADEIRA', '      1 Impresso em 01/01/2026 às 10:00:00'].join('\n'),
  );
  assert.deepEqual(lerDanfe(comprida).itens, [
    { codigo: '2000000000001', descricao: 'FILTRO DE PAPEL', un: 'CX 12', quantidade: 50, unitario: 14.5, total: 725 },
    { codigo: '40 - CUBO COLORIDO', descricao: 'COADOR DE PANO COM CABO DE MADEIRA', un: 'UNID', quantidade: 30, unitario: 12, total: 360 },
  ]);
  assert.match(lerDanfe(folhaDanfe({ emit: '99888777000166' })).fora, /outro emitente/);
  assert.match(lerDanfe('AUTORIZAÇÃO DE FORNECIMENTO 1/2026').fora, /não é a DANFE/);
});

test('Observação da nota: o que ela cita não se perde quando vem colado nos dados de pagamento', () => {
  const colada = obsDaNfe('Fonte IBPT.Empenho: No: 101/2026br /Dados para pagamento:br /Banco: BANCO TESTEbr /Conta: 00000-0br /CNPJ da empresa tambem e PIX para recebimentosPROCESSO LICITATORIO No. 0012/2026br /Empenho: No: 202/2026');
  assert.equal(colada, 'Empenho: No: 101/2026 · PROCESSO LICITATORIO No. 0012/2026 · Empenho: No: 202/2026');
  assert.deepEqual([referencias(colada).processo, referencias(colada).empenho], [['12/2026'], ['101/2026', '202/2026']]);
});
