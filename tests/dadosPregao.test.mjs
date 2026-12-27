// Dados do pregão no texto do edital e do termo: órgão, CNPJ, modalidade, número, processo, data, hora e total declarado.
// Tudo com documentos inventados, no jeito em que os editais costumam vir.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cnpjValido,
  conferirTotal,
  dadosDoTexto,
  orgaoDoTexto,
  semDisputa,
  tipoDoDocumento,
  tituloOrgao,
  totaisDeclarados,
} from '../src/lib/privado/dadosPregao.js';
import { AGIL_CNPJ_RAIZ } from '../src/lib/privado/termo.js';

const CNPJ = '11.222.333/0001-81'; // inventado, com os dígitos certos

test('edital de pregão: capa com tudo, e a data certa no meio das outras', () => {
  const d = dadosDoTexto(
    `PREFEITURA MUNICIPAL DE SÃO JOÃO DO TESTE Praça Central, 10 - CNPJ ${CNPJ}
     EDITAL DE PREGÃO ELETRÔNICO Nº 018/2026
     PROCESSO LICITATÓRIO Nº 45/2026
     Lei Federal nº 14.133, de 1º de abril de 2021. Publicado em 20/02/2026.
     RECEBIMENTO DAS PROPOSTAS: até o dia 05/03/2026 às 08h30
     ABERTURA DA SESSÃO PÚBLICA: 05/03/2026 às 9h
     Pedidos de esclarecimento até 02/03/2026. A sessão será na AMM Licita (www.ammlicita.org.br).`,
  );
  assert.deepEqual(d, {
    orgao: 'Prefeitura Municipal de São João do Teste',
    cnpj: '11222333000181',
    modalidade: 'Pregão',
    pregao: '18/2026',
    processo: '45/2026',
    data: '2026-03-05',
    hora: '09:00',
    portal: 'AMM Licita',
    idPortal: '',
    gov: '',
  });
});

test('só as siglas e o número do Compras.gov.br, que diz o órgão quando o termo não diz', () => {
  const lido = (t) => {
    const { orgao, modalidade, pregao, processo, gov } = dadosDoTexto(t);
    return [orgao, modalidade, pregao, processo, gov];
  };
  assert.deepEqual(lido('ANEXO I TERMO DE REFERÊNCIA – TR PE 093/2026 PRC 234/2026 Nº da Contratação: 999767 – 190/2026 Requisição Secretaria'), [
    '',
    'Pregão',
    '93/2026',
    '234/2026',
    '999767-190/2026',
  ]);
  assert.deepEqual(
    lido('EDITAL DE LICITAÇÃO ELETRÔNICA N.º 91/2026 PROCESSO LICITATÓRIO Nº 243/2026 CONTRATANTE: (UASG 999767) MUNICÍPIO DE VILA INVENTADA/MG'),
    ['Prefeitura Municipal de Vila Inventada', '', '91/2026', '243/2026', '999767'],
  );
  // a sigla só vale quando o documento não escreve o nome da modalidade
  assert.equal(dadosDoTexto('PE 12/2026 DISPENSA ELETRÔNICA Nº 5/2026').pregao, '05/2026');
});

test('datas escritas de outros jeitos', () => {
  const data = (t) => {
    const d = dadosDoTexto(`PREGÃO ELETRÔNICO Nº 7/2026. ${t}`);
    return `${d.data} ${d.hora}`.trim();
  };
  assert.equal(data('DATA E HORÁRIO DA DISPUTA DE LANCES: 14/12/2026 – 09:00 horas.'), '2026-12-14 09:00');
  assert.equal(data('A sessão pública será realizada no dia 3 de agosto de 2026, às 13h30min, na plataforma.'), '2026-08-03 13:30');
  assert.equal(data('INÍCIO DA SESSÃO DE DISPUTA: ÀS 08:30 HORAS DO DIA 21/09/26.'), '2026-09-21 08:30');
  assert.equal(data('Sessão pública: dia 20/10/2026 às 08h:30min.'), '2026-10-20 08:30');
  assert.equal(data('Data e horário de abertura para lances: 13/01/2027. Início: 09h (nove horas)'), '2027-01-13 09:00');
  assert.equal(data('Data de abertura para lances: 13/01/2027 Horário: 09 (nove) horas'), '2027-01-13 09:00');
  // no quadro da capa, o rótulo da linha cai entre a hora e a data
  assert.equal(data('INÍCIO DA DISPUTA: ÀS 09h30min DO DIA ABERTURA DAS PROPOSTAS: 16/09/2026'), '2026-09-16 09:30');
  assert.equal(data('Este contrato terá vigência até 31/12/2026, publicado em 10/01/2026.'), '', 'vigência e publicação não são a disputa');
});

test('credenciamento, dispensa e termo sem número', () => {
  const cred = dadosDoTexto(
    'MUNICÍPIO DE VILA INVENTADA. CHAMAMENTO PÚBLICO Nº 004/2025. INEXIGIBILIDADE Nº 018/2025. CREDENCIAMENTO Nº 004/2025. PROCESSO ADMINISTRATIVO Nº 118/2025.',
  );
  assert.deepEqual([cred.modalidade, cred.pregao, cred.processo, cred.data], ['Credenciamento', '04/2025', '118/2025', '']);
  assert.ok(semDisputa(cred.modalidade));
  const disp = dadosDoTexto('Câmara Municipal de Cidade Nova - AVISO DE DISPENSA ELETRÔNICA Nº 12/2026 - Processo nº 33/2026');
  assert.deepEqual([disp.orgao, disp.modalidade, disp.pregao, disp.processo], ['Câmara Municipal de Cidade Nova', 'Dispensa', '12/2026', '33/2026']);
  const termo = dadosDoTexto('PREFEITURA MUNICIPAL DE VILA INVENTADA. TERMO DE REFERÊNCIA. Objeto: aquisição de tintas para impressora.');
  assert.deepEqual([termo.orgao, termo.pregao, termo.processo, termo.data], ['Prefeitura Municipal de Vila Inventada', '', '', '']);
  assert.equal(dadosDoTexto('EDITAL DE PREGÃO ELETRÔNICO N.º 046//2026').pregao, '46/2026', 'barra repetida');
  // o que falta no começo é procurado no documento inteiro (o processo que só aparece na minuta do contrato)
  const minuta = 'MINUTA DO CONTRATO. Processo nº 90/2026. Vinculado ao Processo nº 90/2026 e ao Processo nº 12/2020.';
  assert.equal(dadosDoTexto('PREGÃO Nº 5/2026', `PREGÃO Nº 5/2026 ${minuta}`).processo, '90/2026');
});

test('órgão, CNPJ e tipo do documento', () => {
  assert.equal(orgaoDoTexto('o MUNICÍPIO DE VILA INVENTADA, pessoa jurídica de direito público'), 'Prefeitura Municipal de Vila Inventada');
  assert.equal(orgaoDoTexto('CÂMARA MUNICIPAL DE CIDADE NOVA Pç. da Matriz, 1'), 'Câmara Municipal de Cidade Nova');
  assert.equal(orgaoDoTexto('Câmara Municipal de Cidade Nova Objeto Aquisição de material'), 'Câmara Municipal de Cidade Nova');
  assert.equal(orgaoDoTexto('PREFEITURA MUNICIPAL DE VILA INVENTADA PAÇO MUNICIPAL JOÃO DO TESTE'), 'Prefeitura Municipal de Vila Inventada');
  assert.equal(tituloOrgao('PREFEITURA MUNICIPAL DE SÃO JOÃO DO TESTE'), 'Prefeitura Municipal de São João do Teste');
  assert.ok(cnpjValido(CNPJ));
  assert.ok(!cnpjValido('11.222.333/0001-80'));
  assert.ok(!cnpjValido('00.000.000/0000-00'));
  // o CNPJ da própria Ágil (proposta, contrato) não é o do órgão
  assert.equal(dadosDoTexto(`Contratada: CNPJ ${AGIL_CNPJ_RAIZ}/0001-18. Contratante: CNPJ ${CNPJ}`).cnpj, '11222333000181');
  assert.equal(tipoDoDocumento('EDITAL DE PREGÃO ELETRÔNICO Nº 1/2026 ... ANEXO I - TERMO DE REFERÊNCIA'), 'edital');
  assert.equal(tipoDoDocumento('ANEXO I - TERMO DE REFERÊNCIA. 1. Objeto. Conforme o edital do pregão.'), 'termo');
  assert.equal(tipoDoDocumento('Lista de compras da escola'), 'arquivo');
});

test('total que o documento informa: confere com a soma dos itens', () => {
  const texto = `O custo estimado total da contratação é de R$ 1.250,50. Itens cujo valor total estimado não ultrapasse R$ 80.000,00 são exclusivos.
     A multa é de até R$ 5.000,00. Total Geral ==> 1.250,50`;
  assert.deepEqual(totaisDeclarados(texto), [1250.5]);
  const itens = [
    { quantidade: 10, valorUnit: 100, valorTotal: 1000 },
    { quantidade: 5, valorUnit: 50.1, valorTotal: 250.5 },
  ];
  assert.deepEqual(conferirTotal(itens, [1250.5]), { bate: true, declarado: 1250.5, soma: 1250.5 });
  assert.deepEqual(conferirTotal(itens.slice(1), [1250.5]), { bate: false, declarado: 1250.5, soma: 250.5 });
  assert.equal(conferirTotal([{ quantidade: 1, valorUnit: null, valorTotal: null }], [10]), null, 'orçamento sigiloso: não dá para conferir');
  assert.equal(conferirTotal(itens, []), null);
  assert.equal(conferirTotal(itens, [1250.51, 1250.5]).declarado, 1250.5, 'dois totais com um centavo de diferença: o mais perto da soma');
  assert.equal(conferirTotal(itens, [300]), null, 'valor de outra coisa no texto: longe demais da soma');
});
