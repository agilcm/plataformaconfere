// CNPJ problemático: leitura das linhas da Receita, motivo provável da exclusão do Simples e do MEI, prioridade, busca,
// filtros, mensagem e planilha. Os dados abaixo são inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campos, chaveCidade, estabelecimentoDe, simplesDe, socioDe } from '../scripts/cnpj-problematico.mjs';
import {
  casosDe,
  classeDe,
  docMascarado,
  ehDoTipo,
  emailDeContador,
  abasPlanilhaProblematicos,
  filtrarProblematicos,
  linhasPlanilhaProblematicos,
  checagemProblematico,
  daParaTentar,
  empresasPorTelefone,
  linkWhatsAppProblematico,
  mensagemProblematico,
  motivoMei,
  motivoSimples,
  nomeTitular,
  ordemProblematicos,
  porOmissao,
  primeiroNome,
  prioridadeDe,
  semCpf,
  semFormatacao,
  telefone,
  telefonesWhatsApp,
  TIPOS_DE_CASO,
  titularCpf,
} from '../src/lib/cnpjProblematicoPagina.js';

const ANOS = ['2025', '2026'];
const MOTIVOS = new Map([['21', 'OMISSAO DE DECLARACOES']]);
const linhaEst = (sit, data, motivo, extra = {}) => {
  const c = Array(30).fill('');
  Object.assign(c, {
    0: '12345678',
    1: '0001',
    2: '95',
    3: '1',
    4: 'BOM PAO',
    5: sit,
    6: data,
    7: motivo,
    10: '20150310',
    11: '1091102',
    12: '4721102,5611203',
    13: 'RUA',
    14: 'DAS FLORES',
    15: '10',
    16: 'SALA 2',
    17: 'CENTRO',
    18: '36770000',
    19: 'MG',
    20: '4305',
    21: '32',
    22: '88887777',
    27: 'Padaria@Exemplo.com',
    ...extra,
  });
  return `"${c.join('";"')}"`;
};
const est = (sit, data = '', motivo = '00') => estabelecimentoDe(campos(linhaEst(sit, data, motivo)), MOTIVOS, 'Cataguases');
const simples = (opcao, dataOpcao, dataExclusao, mei, dataOpcaoMei, dataExclusaoMei) => ({
  opcao,
  dataOpcao,
  dataExclusao,
  mei,
  dataOpcaoMei,
  dataExclusaoMei,
});

test('linha da Receita: campos entre aspas, estabelecimento, Simples e sócio', () => {
  assert.deepEqual(campos('"1";"A;B";"";"x"\r'), ['1', 'A;B', '', 'x']);
  const e = est('04', '20260514', '21');
  assert.equal(e.cnpj, '12345678000195');
  assert.equal(e.situacao, '04');
  assert.equal(e.dataSituacao, '2026-05-14');
  assert.equal(e.motivoSituacao, 'OMISSAO DE DECLARACOES');
  assert.equal(e.endereco, 'RUA DAS FLORES, 10 SALA 2');
  assert.deepEqual(e.cnaes, ['4721102', '5611203']);
  assert.equal(e.tel1, '3288887777');
  assert.equal(e.email, 'padaria@exemplo.com');
  assert.equal(estabelecimentoDe(campos(linhaEst('04', '20260514', '32')), MOTIVOS, 'X').motivoSituacao, 'código 32, sem descrição na tabela da Receita');
  assert.deepEqual(simplesDe(['12345678', 'N', '20100101', '00000000', 'N', '0', '']), {
    opcao: 'N',
    dataOpcao: '2010-01-01',
    dataExclusao: '',
    mei: 'N',
    dataOpcaoMei: '',
    dataExclusaoMei: '',
  });
  const s = socioDe(['12345678', '2', 'MARIA DA SILVA', '***654321**', '49', '20150310', '', '***000000**', '', '00', '5']);
  assert.deepEqual(s, { nome: 'MARIA DA SILVA', doc: '***654321**', pj: false, qual: '49', entrada: '2015-03-10', faixa: 5 });
  assert.equal(chaveCidade('Dona Euzébia'), chaveCidade('DONA EUSEBIA'));
  assert.equal(chaveCidade('Miraí'), 'MIRAI');
});

test('formatos: documento mascarado, titular do MEI, telefone e e-mail de contador', () => {
  assert.equal(docMascarado('***654321**'), '***.654.321-**');
  assert.equal(docMascarado('12345678000195'), '12.345.678/0001-95');
  assert.equal(titularCpf('11.222.333 FULANA DE TAL 12345678901'), '***.456.789-**');
  assert.equal(semCpf('FULANA DE TAL 12345678901'), 'FULANA DE TAL');
  assert.equal(nomeTitular('11.222.333 FULANA DE TAL 12345678901'), 'FULANA DE TAL');
  assert.equal(telefone('32', '8888-7777'), '3288887777');
  assert.equal(telefone('32', ''), '');
  assert.ok(emailDeContador('fiscal@contabilidadex.com.br'));
  assert.ok(!emailDeContador('padaria@gmail.com'));
});

test('motivo do MEI: inapto, de ofício, crescimento, excluído depois do Simples e a verificar', () => {
  assert.equal(motivoMei(est('04', '20260510', '21'), simples('N', '', '', 'N', '2020-01-01', '2026-05-20'), '').classe, 'problema');
  assert.match(motivoMei(est('04', '20260510', '21'), simples('N', '', '', 'N', '', '2026-05-20'), '').motivo, /inapto \(omissao de declaracoes\)/);
  assert.match(motivoMei(est('02'), simples('N', '2020-01-01', '2026-03-01', 'N', '', '2026-03-01'), '').motivo, /mesma data, de ofício/);
  const cresc = motivoMei(est('02'), simples('S', '2020-01-01', '', 'N', '', '2026-03-01'), 'Sociedade Empresária Limitada');
  assert.equal(cresc.classe, 'crescimento');
  assert.match(cresc.motivo, /Hoje é Sociedade Empresária Limitada$/);
  assert.doesNotMatch(motivoMei(est('02'), simples('S', '', '', 'N', '', '2026-03-01'), 'Empresário (Individual)').motivo, /Hoje é/);
  assert.match(
    motivoMei(est('02'), simples('N', '', '2026-08-01', 'N', '', '2026-03-01'), '').motivo,
    /depois foi excluído também do Simples, a partir de 01\/08\/2026/,
  );
  assert.equal(motivoMei(est('02'), simples('N', '', '', 'N', '', '2026-03-01'), '').classe, 'verificar');
  // já voltou ao MEI: o problema parece resolvido
  const voltou = motivoMei(est('02'), simples('S', '2026-01-01', '2025-12-31', 'S', '2026-01-01', '2025-12-31'), '');
  assert.equal(voltou.classe, 'verificar');
  assert.match(voltou.motivo, /Saiu do MEI em 01\/01\/2026 e já voltou ao MEI em 01\/01\/2026/);
});

test('motivo do Simples: inapto, junto com o MEI, 1º de janeiro, meio do ano e volta ao Simples', () => {
  assert.match(motivoSimples(est('04', '20251215', '21'), simples('N', '', '2025-12-31', 'N', '', '')).motivo, /declarado inapto/);
  assert.match(motivoSimples(est('02'), simples('N', '', '2026-03-01', 'N', '', '2026-03-01')).motivo, /Simples e do MEI na mesma data/);
  const jan = motivoSimples(est('02'), simples('N', '2015-01-01', '2025-12-31', 'N', '', ''));
  assert.equal(jan.classe, 'problema');
  assert.match(jan.motivo, /^Exclusão com efeito em 1º de janeiro/);
  // já voltou ao Simples: sai do "problema" (e da prioridade), com o aviso no motivo
  const voltou = motivoSimples(est('02'), simples('S', '2026-02-01', '2025-12-31', 'N', '', ''));
  assert.equal(voltou.classe, 'verificar');
  assert.match(voltou.motivo, /1º de janeiro.*Já voltou ao Simples em 01\/02\/2026\. O problema parece resolvido/);
  assert.equal(motivoSimples(est('02'), simples('N', '', '2026-06-15', 'N', '', '')).classe, 'verificar');
});

test('casos: inapta sempre entra; exclusões só dos anos pedidos e de empresa ainda aberta; prioridade', () => {
  const s = simples('N', '', '2025-12-31', 'N', '2019-01-01', '2024-06-01');
  const inapta = casosDe(est('04', '20260514', '21'), s, '', ANOS);
  assert.deepEqual(
    inapta.map((c) => c.tipo),
    ['inapta', 'simples'],
    'MEI de 2024 fica de fora',
  );
  assert.equal(classeDe(inapta), 'problema');
  assert.deepEqual(casosDe(est('08', '20260101', '01'), s, '', ANOS), [], 'baixada não entra pelas exclusões');
  assert.deepEqual(casosDe(est('02'), null, '', ANOS), []);
  const cresc = casosDe(est('02'), simples('S', '', '', 'N', '', '2026-03-01'), '', ANOS);
  assert.equal(classeDe(cresc), 'crescimento');
  assert.equal(classeDe([...cresc, { classe: 'verificar' }]), 'verificar');

  assert.equal(prioridadeDe({ classe: 'problema', tel1: '3288887777', tel2: '', email: '' }), 'alta');
  assert.equal(prioridadeDe({ classe: 'problema', tel1: '', tel2: '', email: 'contabil@x.com' }), 'media');
  assert.equal(prioridadeDe({ classe: 'crescimento', tel1: '', tel2: '', email: 'loja@x.com' }), 'media');
  assert.equal(prioridadeDe({ classe: 'problema', tel1: '', tel2: '', email: '' }), 'baixa');
  assert.equal(prioridadeDe({ classe: 'verificar', tel1: '3288887777', tel2: '', email: '' }), 'baixa');
});

const registro = (over) => {
  const e = est('02');
  const r = {
    ...e,
    razao: 'PADARIA BOM PAO LTDA',
    natureza: '2062',
    qualResp: '49',
    capital: 10000,
    porte: '01',
    simples: simples('N', '2015-03-10', '2025-12-31', 'N', '', ''),
    socios: [{ nome: 'MARIA DA SILVA', doc: '***654321**', pj: false, qual: '49', entrada: '2015-03-10', faixa: 5 }],
    titularCpf: '',
    ...over,
  };
  r.casos = r.casos || casosDe(r, r.simples, 'Sociedade Empresária Limitada', ANOS);
  r.classe = classeDe(r.casos);
  r.prioridade = prioridadeDe(r);
  return r;
};

test('lista: busca por sócio e CNPJ, filtros e ordem', () => {
  const a = registro({});
  const b = registro({ cnpj: '99999999000199', razao: 'LOJA X', cidade: 'Ubá', tel1: '', email: '', socios: [] });
  const c = registro({ cnpj: '88888888000188', razao: 'MERCADO Y', simples: simples('S', '', '', 'N', '', '2026-03-01') });
  const dados = { empresas: [b, c, a], cnae: { 1091102: 'Fabricação de produtos de panificação' } };
  assert.deepEqual(
    filtrarProblematicos(dados, { q: 'maria' }).map((r) => r.cnpj),
    [c.cnpj, a.cnpj],
  );
  assert.deepEqual(
    filtrarProblematicos(dados, { q: '12.345.678' }).map((r) => r.cnpj),
    [a.cnpj],
  );
  assert.equal(filtrarProblematicos(dados, { q: 'panificacao' }).length, 3);
  assert.deepEqual(
    filtrarProblematicos(dados, { cidade: 'Ubá' }).map((r) => r.cnpj),
    [b.cnpj],
  );
  assert.deepEqual(
    filtrarProblematicos(dados, { cidades: ['UBA'] }).map((r) => r.cnpj),
    [b.cnpj],
  );
  assert.equal(filtrarProblematicos(dados, { cidades: null }).length, 3);
  assert.equal(filtrarProblematicos(dados, { cidades: [] }).length, 0);
  assert.deepEqual(
    filtrarProblematicos(dados, { caso: 'mei-2026' }).map((r) => r.cnpj),
    [c.cnpj],
  );
  // a saída gravada como 31/12/2025 vale em 01/01/2026: conta no ano de 2026
  assert.equal(filtrarProblematicos(dados, { caso: 'simples-2025' }).length, 0);
  assert.equal(filtrarProblematicos(dados, { caso: 'simples-2026' }).length, 2);
  assert.equal(filtrarProblematicos(dados, { caso: 'simples' }).length, 2);
  assert.deepEqual(
    filtrarProblematicos(dados, { telefone: true, classe: 'problema' }).map((r) => r.cnpj),
    [a.cnpj],
  );
  assert.deepEqual(
    [...dados.empresas].sort(ordemProblematicos).map((r) => r.cnpj),
    [a.cnpj, c.cnpj, b.cnpj],
    'alta, depois média, depois baixa',
  );
});

test('tipo de caso "Omissão de declaração": a parte do problema em que o motivo da Receita é a falta de declarações', () => {
  const inapta = (cnpj, motivoSituacao, extra = {}) => registro({ cnpj, situacao: '04', dataSituacao: '2026-05-14', motivoSituacao, simples: null, ...extra });
  const omissa = inapta('11111111000111', 'OMISSAO DE DECLARACOES');
  const contumaz = inapta('22222222000122', 'OMISSÃO CONTUMAZ', { cidade: 'Ubá' });
  const semEndereco = inapta('33333333000133', 'LOCALIZACAO DESCONHECIDA');
  const semMotivo = inapta('44444444000144', '');
  const foraDoSimples = registro({ cnpj: '55555555000155' });
  const cresceu = registro({ cnpj: '66666666000166', simples: simples('S', '', '', 'N', '', '2026-03-01') });
  // ativa de novo: um motivo antigo que tenha sobrado no cadastro não conta
  const regularizada = registro({ cnpj: '77777777000177', motivoSituacao: 'OMISSAO DE DECLARACOES' });
  const dados = {
    base: '2026-12',
    anos: ANOS,
    cidades: ['Cataguases', 'Ubá'],
    empresas: [omissa, contumaz, semEndereco, semMotivo, foraDoSimples, cresceu, regularizada],
  };
  const cnpjs = (f) => filtrarProblematicos(dados, f).map((r) => r.cnpj);

  assert.deepEqual(Object.keys(TIPOS_DE_CASO), ['problema', 'omissao', 'crescimento', 'verificar'], 'a omissão vem logo depois do problema');
  assert.equal(TIPOS_DE_CASO.omissao, 'Omissão de declaração');
  assert.deepEqual(cnpjs({ classe: 'omissao' }), [omissa.cnpj, contumaz.cnpj]);
  assert.deepEqual(cnpjs({ classe: 'omissao', cidades: ['UBA'] }), [contumaz.cnpj], 'junto com a cidade');
  assert.deepEqual(cnpjs({ classe: 'omissao', caso: 'simples' }), [], 'junto com a situação');
  // quem está na omissão continua contando em "Problema", e os outros tipos não mudam
  for (const r of filtrarProblematicos(dados, { classe: 'omissao' })) assert.ok(ehDoTipo(r, 'problema'));
  assert.equal(cnpjs({ classe: 'problema' }).length, 6);
  assert.deepEqual(cnpjs({ classe: 'crescimento' }), [cresceu.cnpj]);
  assert.equal(porOmissao(regularizada), false);

  // a planilha marca cada empresa, soma por cidade e explica
  const abas = abasPlanilhaProblematicos(dados, dados.empresas);
  const aba = (nome) => abas.find((x) => x.nome === nome).linhas;
  assert.deepEqual(
    aba('Contatos').map((l) => l['Omissão de declaração']),
    ['Sim', 'Sim', '', '', '', '', ''],
  );
  assert.deepEqual(
    aba('Resumo').map((l) => [l.Cidade, l.Inaptas, l['Omissão de declaração']]),
    [
      ['Cataguases', 3, 1],
      ['Ubá', 1, 1],
      ['Total', 4, 2],
    ],
  );
  assert.ok(aba('Leia-me').some((l) => l.Item === 'Omissão de declaração'));
});

test('mensagem de quem saiu do MEI: os benefícios que o governo está dando (LC 238/2026), com o prazo certo', () => {
  const pessoa = { razao: '12.345.678 DAIANE VILAR', socios: [] };
  const dos = (dataMei, resto = {}) => registro({ ...pessoa, simples: simples('N', '', dataMei, 'N', '', dataMei), ...resto });
  const antes = mensagemProblematico(dos('2025-12-31'), { dia: '2026-12-28' });
  assert.match(
    antes,
    /\n\n\*O governo está dando benefícios para o MEI:\* uma lei nova \(LC 238\/2026\) perdoa automaticamente as dívidas de INSS do MEI vencidas até 13\/10\/2026, inclusive de quem já saiu, e o limite de faturamento sobe de R\$ 81 mil para R\$ 110 mil por ano em 2027\. Quem cumpre as regras pode pedir a volta ao MEI até 29\/01\/2027\.\n\n/,
  );
  assert.match(
    antes,
    /conferimos o que entra no perdão, entregamos as declarações em atraso, parcelamos o que fica de fora, como ICMS e ISS, e pedimos a volta ao MEI, em janeiro, ou ao Simples, que agora é em setembro\./,
  );
  assert.match(mensagemProblematico(dos('2025-12-31'), { dia: '2027-01-29' }), /pedir a volta ao MEI até 29\/01\/2027\./, 'no último dia ainda vale');
  assert.match(mensagemProblematico(dos('2025-12-31'), { dia: '2027-01-30' }), /pedir a volta ao MEI em janeiro\./, 'depois do prazo, a data sai sozinha');
  // passou do limite e virou microempresa: vale comparar os dois caminhos
  const cresceu = mensagemProblematico(registro({ ...pessoa, simples: simples('S', '', '', 'N', '', '2026-03-01') }), { dia: '2026-12-28' });
  assert.match(cresceu, /\*O governo está dando benefícios para o MEI:\*[\s\S]*Também vemos com você se compensa voltar ao MEI ou seguir como microempresa\./);
  // já voltou ao MEI: o perdão dele depende de seis meses em dia
  const voltou = (dia) => mensagemProblematico(registro({ ...pessoa, simples: simples('S', '2026-01-10', '', 'S', '2026-01-10', '2025-12-31') }), { dia });
  assert.match(
    voltou('2026-12-28'),
    /já voltou ao MEI\.[\s\S]*vencidas até 13\/10\/2026, e o limite[\s\S]*Para não perder o perdão, é preciso pagar o DAS em dia de janeiro a junho de 2027\./,
  );
  assert.ok(!/inclusive de quem já saiu|pedir a volta/.test(voltou('2026-12-28')));
  assert.ok(!/Para não perder o perdão/.test(voltou('2027-08-10')));
  // com sócio, a volta oferecida é só ao Simples
  const ltda = mensagemProblematico(registro({ simples: simples('N', '', '2025-12-31', 'N', '', '2025-12-31') }), { dia: '2026-12-28' });
  assert.match(ltda, /benefícios para o MEI:[\s\S]*e pedimos a volta ao Simples, que agora é em setembro\./);
});

test('mensagem e planilha', () => {
  const a = registro({});
  const msg = mensagemProblematico(a, { remetente: 'Allan' });
  assert.match(msg, /^Olá, Maria, tudo bem\?\n\nAqui é Allan, da \*Ágil CM\*, empresa de consultoria de Astolfo Dutra e Cataguases\./);
  // sociedade: a dívida pode chegar ao CPF do sócio (não em todo caso), por isso "podem acabar"
  assert.match(msg, /E o problema não fica só na empresa: multas e dívidas da empresa podem acabar no \*seu CPF\*\./);
  assert.match(msg, /a \*PADARIA BOM PAO LTDA\* \(CNPJ 12\.345\.678\/0001-95\) está \*fora do Simples Nacional\* desde 01\/01\/2026\./);
  assert.match(msg, /o pedido de volta ao Simples, que agora é feito em setembro\./, 'LC 123, art. 16: desde 2026, não é mais em janeiro');
  assert.ok(!/MEI:\*|janeiro/.test(msg), 'os benefícios do MEI são só para quem saiu do MEI');
  assert.match(
    msg,
    /\n\n_Se este número não for de Maria ou da PADARIA BOM PAO LTDA, por favor desconsidere esta mensagem\. Pedimos desculpas pelo incômodo\._$/,
  );
  assert.match(
    mensagemProblematico(a),
    /^Olá, Maria, tudo bem\?\n\nSomos da \*Ágil CM\*, empresa de consultoria de Astolfo Dutra e Cataguases\./,
    'sem remetente',
  );
  assert.match(
    mensagemProblematico(registro({ situacao: '04', dataSituacao: '2026-05-14', motivoSituacao: 'OMISSAO DE DECLARACOES' })),
    /\*CNPJ inapto\* por falta de declarações/,
  );
  // problema (inapto, fora do Simples...): também atrapalha auxílio, seguro-desemprego e abrir outra empresa
  assert.match(msg, /pode atrapalhar pedidos de auxílio ou de seguro-desemprego, e até a abertura de um MEI ou de outra empresa no futuro\./);
  assert.ok(!/R\$ 500/.test(msg), 'o aviso das 12 declarações é só para quem saiu do MEI');
  // saiu do MEI por crescimento: obrigações de empresa comum, 12 declarações por ano e multa de até R$ 500; sem o aviso de pendência
  const cresceu = mensagemProblematico(registro({ simples: simples('S', '', '', 'N', '', '2026-03-01') }));
  assert.match(cresceu, /\*saiu do MEI\* em 01\/03\/2026 e passou a ser microempresa no Simples\./);
  assert.match(
    cresceu,
    /Como microempresa, ela passa a precisar de contabilidade: são declarações todo mês \(12 por ano\), além das anuais\. Quem não entrega/,
  );
  assert.match(cresceu, /\n\nOferecemos os \*serviços contábeis\* completos para microempresas/, 'oferta de contabilidade, não de regularização');
  assert.ok(!/regularização/.test(cresceu));
  assert.ok(!/se compensa voltar ao MEI/.test(cresceu), 'com sócio, não pode ser MEI de novo');
  assert.match(cresceu, /pode chegar a \*R\$ 500\*, e ela pode acabar no \*seu CPF\*\./);
  assert.ok(!/seguro-desemprego/.test(cresceu));
  // saiu do MEI e do Simples na mesma data: uma frase só, o aviso do MEI e depois o da pendência
  const mesmaData = mensagemProblematico(registro({ simples: simples('N', '', '2026-01-01', 'N', '', '2026-01-01') }));
  assert.match(mesmaData, /está \*fora do MEI e do Simples Nacional\* desde 01\/01\/2026\./);
  assert.match(mesmaData, /\n\nFora do MEI, ela passa a ter o regime de uma empresa comum[^\n]*R\$ 500\*\.\n\nAlém disso, a pendência pode gerar bloqueio/);
  // inapto e fora do MEI: os dois fatos na mesma frase
  assert.match(
    mensagemProblematico(
      registro({ situacao: '04', dataSituacao: '2026-05-14', motivoSituacao: 'OMISSAO DE DECLARACOES', simples: simples('N', '', '', 'N', '', '2026-05-20') }),
    ),
    /está com o \*CNPJ inapto\* por falta de declarações e foi \*desenquadrada do MEI\* em 20\/05\/2026\.[\s\S]*parcelamos os débitos e reativamos o CNPJ\./,
  );
  // exclusão marcada para o próximo 1º de janeiro: sem prometer que ainda dá tempo (o prazo da opção é em setembro)
  const marcada = mensagemProblematico(
    registro({
      simples: simples('S', '2015-03-10', '2099-12-31', 'N', '', ''),
      casos: [{ tipo: 'simples', data: '2099-12-31', classe: 'problema', motivo: 'Exclusão com efeito em 1º de janeiro' }],
    }),
  );
  assert.match(marcada, /tem a \*exclusão do Simples Nacional\* marcada para 01\/01\/2100\./);
  assert.ok(!/Ainda dá tempo/.test(marcada));
  // já voltou ao Simples (vale o cadastro de hoje, mesmo com a classe antiga da lista): sem falar em pendência
  const voltou = mensagemProblematico(
    registro({
      simples: simples('S', '2026-01-02', '2025-12-31', 'N', '', ''),
      casos: [{ tipo: 'simples', data: '2025-12-31', classe: 'problema', motivo: 'lista antiga' }],
    }),
  );
  assert.match(voltou, /foi excluída do Simples Nacional em 01\/01\/2026 e já voltou em 02\/01\/2026\./);
  assert.match(voltou, /Fazemos o acompanhamento mensal/);
  assert.ok(!/pendência|seguro-desemprego|regularização/.test(voltou));
  // saída no meio do ano (verificar): mensagem leve, sem "pendência"
  const meio = mensagemProblematico(registro({ simples: simples('N', '2015-03-10', '2026-06-15', 'N', '', '') }));
  assert.match(meio, /Se a saída não foi planejada, vale conferir se compensa voltar ao Simples/);
  assert.ok(!/pendência|seguro-desemprego/.test(meio));
  assert.ok(!semFormatacao(msg).includes('*') && !semFormatacao(msg).includes('_'), 'sem as marcas do WhatsApp para e-mail e planilha');
  // MEI (sem sócios, CPF no fim do nome): fala com o titular e não repete o nome da empresa no pedido de desculpas
  const mei = registro({ razao: 'JOSE PEREIRA 12345678901', socios: [] });
  assert.equal(primeiroNome(mei), 'Jose');
  assert.match(mensagemProblematico(mei), /a empresa \*JOSE PEREIRA\*/);
  assert.match(mensagemProblematico(mei), /_Se este número não for de Jose, por favor desconsidere/);
  // MEI: a empresa é a própria pessoa, então cai direto no CPF
  assert.match(mensagemProblematico(mei), /como a empresa está no seu nome, as multas e dívidas dela caem direto no \*seu CPF\*\./);
  // MEI novo: o começo do CNPJ vem na frente do nome, sem o CPF no fim
  const novo = registro({ razao: '12.345.678 DAIANE VILAR', socios: [] });
  assert.equal(primeiroNome(novo), 'Daiane');
  assert.match(
    mensagemProblematico(novo),
    /^Olá, Daiane, tudo bem\?[\s\S]*a empresa \*DAIANE VILAR\* \(CNPJ[\s\S]*caem direto no \*seu CPF\*\.[\s\S]*não for de Daiane, por favor/,
  );
  assert.equal(primeiroNome(registro({ razao: '123 COMERCIO DE BALAS LTDA', socios: [] })), '', 'nome de empresa que começa com número não é pessoa');
  // empresa sem sócio pessoa física: sem nome no cumprimento
  assert.match(
    mensagemProblematico(registro({ socios: [{ nome: 'HOLDING X LTDA', pj: true, doc: '11222333000181', qual: '22', entrada: '' }] })),
    /^Olá, tudo bem\?[\s\S]*podem acabar no \*CPF dos sócios\*/,
  );
  // link do WhatsApp: celular primeiro, com a mensagem; fixo também entra
  const dois = registro({ tel1: '3234221234', tel2: '32988887777' });
  assert.deepEqual(
    telefonesWhatsApp(dois).map((t) => [t.numero, t.celular]),
    [
      ['32988887777', true],
      ['3234221234', false],
    ],
  );
  const link = linkWhatsAppProblematico(dois, 'Olá, tudo bem?');
  assert.equal(link, 'https://wa.me/5532988887777?text=Ol%C3%A1%2C%20tudo%20bem%3F');
  assert.equal(linkWhatsAppProblematico(registro({ tel1: '', tel2: '' }), 'x'), '');

  // número que a equipe já marcou sem WhatsApp vai para o fim e não é mais aberto
  const semCel = { 32988887777: {} };
  assert.deepEqual(
    telefonesWhatsApp(dois, semCel).map((t) => t.numero),
    ['3234221234', '32988887777'],
  );
  assert.match(linkWhatsAppProblematico(dois, 'x', semCel), /^https:\/\/wa\.me\/553234221234\?/);
  assert.equal(daParaTentar(dois), true);
  assert.equal(daParaTentar(dois, semCel), true, 'ainda tem o fixo');
  assert.equal(daParaTentar(dois, semCel, true), false, 'mas nenhum celular');
  const semNenhum = { ...semCel, 3234221234: {} };
  assert.equal(daParaTentar(dois, semNenhum), false);
  assert.equal(linkWhatsAppProblematico(dois, 'x', semNenhum), '');
  assert.equal(checagemProblematico(dois), 'Celular: deve ter WhatsApp');
  assert.equal(checagemProblematico(dois, semCel), 'Fixo: só se usar o WhatsApp Business');
  assert.equal(checagemProblematico(dois, semNenhum), 'Não tem WhatsApp');
  assert.equal(checagemProblematico(registro({ tel1: '3200000000', tel2: '' })), 'O telefone do cadastro não existe');
  assert.equal(checagemProblematico(registro({ tel1: '', tel2: '' })), 'Sem telefone no cadastro');
  // o mesmo telefone em várias empresas é o do contador; matriz e filial contam uma vez
  const varias = ['11111111000111', '11111111000200', '22222222000122', '33333333000133'].map((cnpj) => registro({ cnpj, tel1: '3288887777', tel2: '' }));
  assert.equal(empresasPorTelefone(varias).get('32988887777'), 3);
  assert.match(checagemProblematico(varias[0], {}, empresasPorTelefone(varias)), /3 empresas desta lista, então deve ser do contador/);

  const socios = Array.from({ length: 6 }, (_, i) => ({ nome: `SOCIO ${i + 1}`, doc: '***123456**', pj: false, qual: '22', entrada: '2020-01-01' }));
  const [l] = linhasPlanilhaProblematicos({ qualificacao: { 22: 'Sócio', 49: 'Sócio-Administrador' }, natureza: {}, cnae: {} }, [registro({ socios })]);
  assert.equal(l.CNPJ, '12.345.678/0001-95');
  assert.equal(l.Prioridade, 'Alta');
  assert.equal(l['Telefone 1'], '(32) 98888-7777', 'celular antigo ganha o 9');
  assert.equal(l['Sócio 1 - CPF/CNPJ'], '***.123.456-**');
  assert.equal(l['Sócio 4 - nome'], 'SOCIO 4');
  assert.equal(l['Demais sócios'], 'SOCIO 5 (sócio); SOCIO 6 (sócio)');
  assert.equal(l['Exclusão do Simples'], '31/12/2025');
  assert.equal(l.CEP, '36770-000');
  const [sem] = linhasPlanilhaProblematicos({ qualificacao: {}, natureza: {}, cnae: {} }, [registro({ socios: [] })]);
  assert.equal(sem['Sócio 1 - nome'], '', 'colunas dos sócios existem mesmo sem sócios');
});

test('planilha em abas: leia-me, resumo, contatos e uma aba por situação e ano', () => {
  const a = registro({});
  const b = registro({
    cnpj: '99999999000199',
    razao: 'LOJA X',
    cidade: 'Ubá',
    situacao: '04',
    dataSituacao: '2026-05-14',
    motivoSituacao: 'OMISSAO DE DECLARACOES',
  });
  const c = registro({ cnpj: '88888888000188', razao: 'MERCADO Y', simples: simples('S', '', '', 'N', '', '2026-03-01') });
  const dados = { base: '2026-11', anos: ['2025', '2026'], cidades: ['Cataguases', 'Ubá'], qualificacao: {}, natureza: {}, cnae: {} };
  const abas = abasPlanilhaProblematicos(dados, [a, b, c], (cnpj) => (cnpj === a.cnpj ? 'Respondeu' : 'Sem contato'));
  assert.deepEqual(
    abas.map((x) => x.nome),
    ['Leia-me', 'Resumo', 'Contatos', 'Inaptas', 'Saíram do Simples 2026', 'Saíram do MEI 2026'],
    'abas vazias (Simples 2025, MEI 2025) saem; a saída gravada como 31/12/2025 vale em 2026',
  );
  const contatos = abas.find((x) => x.nome === 'Contatos').linhas;
  assert.equal(contatos.length, 3);
  assert.equal(contatos[0]['Etapa da prospecção'], 'Respondeu');
  const inaptas = abas.find((x) => x.nome === 'Inaptas').linhas;
  assert.equal(inaptas.length, 1);
  assert.equal(inaptas[0]['Inapta desde'], '14/05/2026');
  assert.match(inaptas[0]['Motivo provável deste caso'], /omissao de declaracoes/);
  const simples26 = abas.find((x) => x.nome === 'Saíram do Simples 2026').linhas;
  assert.equal(simples26.length, 2, 'a inapta também saiu do Simples em 01/01/2026');
  assert.equal(simples26[0]['Saída em'], '01/01/2026');
  const mei = abas.find((x) => x.nome === 'Saíram do MEI 2026').linhas;
  assert.equal(mei[0]['Tipo deste caso'], 'Crescimento (faturamento)');
  const resumo = abas.find((x) => x.nome === 'Resumo').linhas;
  assert.deepEqual(
    resumo.map((l) => [l.Cidade, l.Estabelecimentos, l.Inaptas, l['Saíram do MEI 2026']]),
    [
      ['Cataguases', 2, 0, 1],
      ['Ubá', 1, 1, 0],
      ['Total', 3, 1, 1],
    ],
  );
});

test('planilha: coluna WhatsApp vira link clicável no Excel', async () => {
  const { criarXlsx } = await import('../src/lib/xlsx.js');
  const b = criarXlsx([
    {
      nome: 'Contatos',
      colunas: [{ titulo: 'Empresa' }, { titulo: 'WhatsApp' }],
      linhas: [
        ['A', { texto: 'Abrir conversa', link: 'https://wa.me/5532988887777?text=Ol%C3%A1&x=1' }],
        ['B', ''],
      ],
    },
  ]);
  // o zip é guardado sem compressão: dá para achar os arquivos no próprio conteúdo
  const t = Buffer.from(b).toString('utf8');
  assert.ok(t.includes('xl/worksheets/_rels/sheet1.xml.rels'), 'a aba ganha o arquivo de relações dos links');
  assert.match(t, /<hyperlink ref="B2" r:id="rId1"\/>/);
  assert.match(t, /Target="https:\/\/wa\.me\/5532988887777\?text=Ol%C3%A1&amp;x=1" TargetMode="External"/);
  assert.match(t, /<c r="B2" s="6" t="inlineStr"><is><t xml:space="preserve">Abrir conversa<\/t><\/is><\/c>/);
  assert.ok(!/<hyperlink ref="B3"/.test(t), 'célula vazia não vira link');
});

test('CNPJ problemático: a publicação deixa só as cidades da lista, na ordem da lista', async () => {
  const { soCidadesDaLista } = await import('../scripts/cnpj-problematico.mjs');
  const r = (cidade, cnpj) => ({ cnpj, cidade, uf: 'MG' });
  const dados = {
    cidades: ['Cidade Velha', 'Vila Nova', 'São Exemplo'],
    empresas: [r('Cidade Velha', '1'), r('Vila Nova', '2'), r('SAO EXEMPLO', '3'), r('Vila Nova', '4')],
  };
  soCidadesDaLista(dados, [
    { nome: 'São Exemplo', uf: 'MG' },
    { nome: 'Vila Nova', uf: 'MG' },
    { nome: 'Sem Dados', uf: 'MG' },
  ]);
  assert.deepEqual(
    dados.empresas.map((x) => x.cnpj),
    ['2', '3', '4'],
    'a cidade que saiu da lista fica de fora',
  );
  assert.deepEqual(dados.cidades, ['São Exemplo', 'Vila Nova'], 'cidade da lista sem dados na leitura não aparece');
});
