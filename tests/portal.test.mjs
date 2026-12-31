// Avisos dos portais AMM Licita e Licitar Digital (e-mails sintéticos, no formato dos que o portal manda)
import assert from 'node:assert/strict';
import test from 'node:test';
import { chaveDoOrgao, eventoDoPortal, montarDisputas } from '../src/lib/privado/portal.js';

const AMM = '[Acesse →](https://rmail.licitardigital.com.br/CL0/https:%2F%2Fapp.ammlicita.org.br%2Flogin%2F/1/0103-xyz=258)';
const LICITAR = '[Acesse →](https://rmail.licitardigital.com.br/CL0/https:%2F%2Fapp.licitardigital.com.br%2Flogin%2F/1/0103-xyz=258)';

test('portal: prazo de intenção de recurso, com lote, minutos e prazo final', () => {
  const e = eventoDoPortal({
    assunto: 'Abertura do Prazo para Solicitar Intenção de Recursos no Processo 077/2026',
    corpo: `| Aberto o Prazo para Solicitar a Manifestação da Intenção de Recuros no Processo de id 900001 |\n| *Fulana*, fiquei atento para enviar a manifestação da intenção de recurso no processo *077/2026* da organização *PREFEITURA MUNICIPAL DE CIDADE EXEMPLO*. |\n| #### O(s) Lote(s) : 40. Foi(ram) abertos para manifestação de intenção de recurso. Que deve ser feita em até *30* minuto(s) - *(Prazo final: 21/12/2026 14:16:00)*. |\n${AMM}`,
  });
  assert.equal(e.portal, 'AMM Licita');
  assert.equal(e.idPortal, '900001');
  assert.equal(e.processo, '77/2026');
  assert.equal(e.orgao, 'Prefeitura Municipal de Cidade Exemplo');
  assert.equal(e.evento, 'recurso-prazo');
  assert.equal(e.prazo, '2026-12-21T14:16:00-03:00');
  assert.deepEqual(e.lotes, ['40']);
  assert.equal(e.resumo, 'Prazo de 30 min para manifestar intenção de recurso no lote 40 (até 21/12 14:16)');
  assert.ok(!/Fulana/.test(JSON.stringify(e)), 'nome de pessoa não passa');
});

test('portal: documentos complementares com data limite', () => {
  const e = eventoDoPortal({
    assunto: 'Solicitação de Documentos Complementares - Processo de id 900002',
    corpo: `| Prezado(a) Fulana, Foi solicitado o envio de documentos complementares para a empresa *EMPRESA TESTE LTDA* no processo *82/2026* da organização *Prefeitura Municipal de Vila Teste*. *Data/Hora Limite:* 21/12/2026 23:59 Por favor, acesse a plataforma e anexe os documentos. |\n${AMM}`,
  });
  assert.equal(e.evento, 'documentos');
  assert.equal(e.processo, '82/2026');
  assert.equal(e.orgao, 'Prefeitura Municipal de Vila Teste');
  assert.equal(e.prazo, '2026-12-21T23:59:00-03:00');
  assert.equal(e.resumo, 'O órgão pediu documentos complementares; anexar até 21/12 23:59');
});

test('portal: fase de recurso, reabertura, proposta, esclarecimento, lote fracassado, fase e sessão', () => {
  const recurso = eventoDoPortal({
    assunto: 'Nova interação sobre recursos no processo 226/2026',
    corpo: `| *Fulana*, veja as últimas interações na fase recursal do(a) Pregão *Nº 226/2026* do ente público *Prefeitura Municipal de Vila Teste*. |\n| #### Recurso: 11.222.333 FULANO DE TAL *Descrição: *segue o recurso [Anexo](https://x) 06/12/2026 17:52:43 *Resposta: *Segue resposta. |\n${LICITAR}`,
  });
  assert.equal(recurso.evento, 'recurso');
  assert.equal(recurso.processo, '226/2026');
  assert.equal(recurso.orgao, 'Prefeitura Municipal de Vila Teste');
  assert.equal(recurso.portal, 'Licitar Digital');
  assert.equal(recurso.resumo, 'Nova interação na fase de recurso (com resposta do órgão)');
  assert.ok(!/FULANO/.test(JSON.stringify(recurso)), 'nome de quem recorreu não passa');
  // enquanto o órgão não responde, o portal escreve "Resposta: Aguardando resposta"
  const recursos = (...respostas) =>
    eventoDoPortal({
      assunto: 'Nova interação sobre recursos no processo 226/2026',
      corpo: `| *Fulana*, veja as últimas interações na fase recursal do(a) Pregão *Nº 226/2026* do ente público *Prefeitura Municipal de Vila Teste*. |\n${respostas.map((r) => `| #### Recurso: EMPRESA TESTE LTDA *Descrição: *RECURSO [Anexo](https://x) 06/12/2026 17:52:43 *Resposta: *${r} |`).join('\n')}\n${LICITAR}`,
    }).resumo;
  assert.equal(recursos('*Aguardando resposta* --'), 'Nova interação na fase de recurso (aguardando a resposta do órgão)');
  assert.equal(recursos('Segue decisão.', '*Aguardando resposta* --'), 'Nova interação na fase de recurso (parte com resposta do órgão, parte aguardando)');
  assert.equal(recursos('Segue decisão.', 'Indeferido.'), 'Nova interação na fase de recurso (com resposta do órgão)');

  const reab = eventoDoPortal({
    assunto: 'Reabertura do Processo Nº 92/2026!',
    corpo: 'Olá *Fulana*, Foi feita a *Reabertura* do processo nº *92/2026*, publicado por *Prefeitura Municipal de Vila Teste*, ao qual você está envolvido.',
  });
  assert.equal(reab.evento, 'reabertura');
  assert.equal(reab.processo, '92/2026');
  assert.equal(reab.orgao, 'Prefeitura Municipal de Vila Teste');

  const prop = eventoDoPortal({
    assunto: 'Alterações na sua proposta do Processo de ID: 900003!',
    corpo:
      'Foram realizadas modificações no Processo Nº *92/2026*, Pregão Nº *39/2026* realizado pelo ente público *Prefeitura Municipal de Vila Teste*. Como resultado, sua proposta para um ou mais lotes sofreu alterações.',
  });
  assert.deepEqual(
    [prop.evento, prop.idPortal, prop.processo, prop.pregao, prop.orgao],
    ['proposta', '900003', '92/2026', '39/2026', 'Prefeitura Municipal de Vila Teste'],
  );

  const escl = eventoDoPortal({
    assunto: 'Resposta da sua solicitação do processo Nº (82/2026)',
    corpo:
      'O ente público *Prefeitura Municipal de Vila Teste* respondeu o(a) *Esclarecimento* no Pregão *Nº 31/2026* *Solicitação:* texto *Resposta:* texto. Att: Beltrano 32 3333-4444',
  });
  assert.deepEqual([escl.evento, escl.processo, escl.pregao, escl.orgao], ['esclarecimento', '82/2026', '31/2026', 'Prefeitura Municipal de Vila Teste']);
  assert.ok(!/Beltrano|3333/.test(JSON.stringify(escl)));

  const frac = eventoDoPortal({
    assunto: 'Avisos do Processo 87/2026',
    corpo: `| Novo Aviso no Processo de id 900004 |\n| *Fulana*, foi adicionado um novo aviso no processo *87/2026* da organização *Prefeitura Municipal de Vila Teste*. |\n| *Mensagem: * | ### *Lote 13 foi declarado como fracassado* *Motivo do fracasso: *Preço excessivoFornecedores não chegaram no valor. |\n${AMM}`,
  });
  assert.deepEqual([frac.evento, frac.lotes, frac.resumo], ['fracassado', ['13'], 'Lote 13 declarado fracassado (Preço excessivo)']);

  const fase = eventoDoPortal({
    assunto: 'Avisos do Processo 25/2025',
    corpo:
      '| Novo Aviso no Processo de id 900005 | foi adicionado um novo aviso no processo *25/2025* da organização *Prefeitura Municipal de Vila Teste*. | *Mensagem: * | ### *Lote(s) 6. mudou de fase* *Fase: *Contrato*→*HabilitaçãoItem deverá ser cancelado.',
  });
  assert.deepEqual([fase.evento, fase.lotes, fase.resumo], ['fase', ['6'], 'Lote 6 mudou de fase (Contrato → Habilitação)']);

  const sessao = eventoDoPortal({
    assunto: 'Novo Aviso No Processo 106/2026',
    corpo:
      '| Foi adicionado um novo aviso no processo *106/2026* da organização *Prefeitura Municipal de Vila Teste*. | *Mensagem adicionada a Ata: * *Conteúdo*: ### *Mensagem do ente público*Sessão remarcada para o dia 04/11/2026 às 13:30 hrs.',
  });
  assert.deepEqual([sessao.evento, sessao.sessao, sessao.resumo], ['sessao', '2026-11-04T13:30:00-03:00', 'Disputa marcada para 04/11 13:30']);

  const datas = eventoDoPortal({
    assunto: 'Novo Aviso No Processo 82/2026',
    corpo:
      'Foi adicionado um novo aviso no processo *82/2026* da organização *Prefeitura Municipal de Vila Teste*. ### *Atualização nos dados do processo* *Data da disputa/Fim do envio de propostas: *06/10/2026 13:00:00*→*14/12/2026 09:00:00',
  });
  assert.deepEqual([datas.evento, datas.sessao], ['sessao', '2026-12-14T09:00:00-03:00']);

  // o dia da semana entre a data e a hora
  const aviso = (texto) =>
    eventoDoPortal({
      assunto: 'Novo Aviso No Processo 58/2027',
      corpo: `| Foi adicionado um novo aviso no processo *58/2027* da organização *Prefeitura Municipal de Vila Teste*. |\n*Mensagem adicionada a Ata: *\n### *Mensagem do ente público*${texto}`,
    });
  const semana = aviso('AVISO DE SUSPENSÃO E REMARCAÇÃO DA SESSÃO PÚBLICA. Comunico que a sessão pública fica remarcada para o dia 11/02/2027 (quinta-feira), às 08h15min.');
  assert.deepEqual([semana.evento, semana.sessao, semana.resumo], ['sessao', '2027-02-11T08:15:00-03:00', 'Disputa marcada para 11/02 08:15']);

  // suspenso até um dia, mesmo que o aviso também fale de recurso e de homologação: o que importa é quando volta
  const suspenso = aviso(
    'AVISO DE HOMOLOGAÇÃO PARCIAL. Quanto aos demais itens, fica o certame SUSPENSO até o dia 09 de fevereiro de 2027, data em que os trabalhos serão retomados. Haverá prazo para as contrarrazões.',
  );
  assert.deepEqual([suspenso.evento, suspenso.sessao, suspenso.resumo], ['suspenso', '2027-02-09T12:00:00-03:00', 'Processo suspenso até 09/02, quando volta']);
  assert.equal(aviso('O processo fica suspenso até 10/02/2027.').sessao, '2027-02-10T12:00:00-03:00');
  assert.equal(aviso('Processo suspenso por prazo indeterminado.').evento, 'aviso');
  assert.equal(aviso('Processo finalizado').evento, 'finalizado');
});

test('portal: código de verificação e e-mail sem processo ficam de fora', () => {
  assert.equal(eventoDoPortal({ assunto: 'Código de verificação', corpo: 'Para verificar seu email, informe o código abaixo: 1234567' }), null);
  assert.equal(eventoDoPortal({ assunto: 'Oportunidades de hoje', corpo: 'Veja os processos abertos para o seu ramo.' }), null);
});

test('portal: chave do órgão ignora maiúsculas, acentos e o tipo do órgão', () => {
  assert.equal(chaveDoOrgao('PREFEITURA MUNICIPAL DE SÃO JOSÉ'), 'sao jose|prefeitura');
  assert.equal(chaveDoOrgao('Prefeitura Municipal de São José'), 'sao jose|prefeitura');
  assert.equal(chaveDoOrgao('Câmara Municipal de São José'), 'sao jose|camara');
  assert.equal(chaveDoOrgao('Serviço Autônomo de Água e Esgoto de São José'), 'sao jose|saae');
});

test('portal: disputas juntam os e-mails do mesmo processo, mostram o prazo aberto e reconhecem o que já foi ganho', () => {
  const agora = new Date('2026-12-21T12:00:00-03:00');
  const a = (o) => ({ id: Math.random().toString(16).slice(2), tipo: 'licitacao', portal: 'AMM Licita', ...o });
  const alertas = [
    a({
      data: '2026-12-14T17:06:50Z',
      idPortal: '900002',
      processo: '82/2026',
      orgao: 'Prefeitura Municipal de Vila Teste',
      evento: 'documentos',
      prazo: '2026-12-21T23:59:00-03:00',
    }),
    a({ data: '2026-11-24T19:30:02Z', processo: '82/2026', orgao: 'Prefeitura Municipal de Vila Teste', evento: 'reabertura' }),
    a({
      data: '2026-11-09T16:37:46Z',
      idPortal: '900006',
      processo: '123/2025',
      orgao: 'Prefeitura Municipal de Cidade Ganha',
      evento: 'recurso-prazo',
      prazo: '2026-11-09T14:08:00-03:00',
    }),
    a({ data: '2026-06-01T10:00:00Z', processo: '5/2026', orgao: 'Câmara Municipal de Vila Antiga', evento: 'aviso', portal: 'Licitar Digital' }),
    a({
      data: '2026-12-01T10:00:00Z',
      processo: '106/2026',
      orgao: 'Prefeitura Municipal de Vila Sessão',
      evento: 'sessao',
      sessao: '2027-01-10T09:00:00-03:00',
    }),
  ];
  const processos = [
    { chave: 'cidade-ganha|123|2025', orgao: 'Prefeitura Municipal de Cidade Ganha', amm: 900006, processo: { numero: 123, ano: 2025 } },
    // a pasta guarda o número com zeros ("060") e o e-mail sem
    {
      chave: 'vila-zero|060|2026',
      orgao: 'Prefeitura Municipal de Vila Zero',
      amm: null,
      processo: { numero: '060', ano: '2026' },
      edital: { numero: '019', ano: '2026' },
    },
  ];
  alertas.push(
    a({ data: '2026-06-16T11:32:00Z', processo: '60/2026', orgao: 'PREFEITURA MUNICIPAL DE VILA ZERO', evento: 'aviso', portal: 'Licitar Digital' }),
  );
  const d = montarDisputas(alertas, processos, agora);
  assert.deepEqual(
    d.map((x) => [x.orgao, x.processo, x.situacao, x.eventos.length]),
    [
      ['Prefeitura Municipal de Vila Teste', '82/2026', 'prazo', 2],
      ['Prefeitura Municipal de Vila Sessão', '106/2026', 'sessao', 1],
      ['Prefeitura Municipal de Cidade Ganha', '123/2025', 'ganhou', 1],
      ['PREFEITURA MUNICIPAL DE VILA ZERO', '60/2026', 'ganhou', 1],
      ['Câmara Municipal de Vila Antiga', '5/2026', 'parado', 1],
    ],
  );
  assert.equal(d[0].prazo, '2026-12-21T23:59:00-03:00');
  assert.equal(d[0].link, 'https://app2.ammlicita.org.br/pesquisa/900002');
  assert.equal(d[2].ganho, 'cidade-ganha|123|2025');
  assert.equal(d[3].ganho, 'vila-zero|060|2026');
  assert.equal(d[4].link, '', 'Licitar Digital: sem link da pesquisa');
});

test('portal: processo suspenso volta no dia que o aviso diz (o dia inteiro), e o finalizado sai das disputas em andamento', () => {
  const a = (o) => ({ id: Math.random().toString(16).slice(2), tipo: 'licitacao', portal: 'AMM Licita', ...o });
  const alertas = [
    a({ data: '2027-02-02T10:00:00Z', processo: '1/2027', orgao: 'Prefeitura Municipal de Vila A', evento: 'suspenso', sessao: '2027-02-09T12:00:00-03:00' }),
    a({ data: '2027-02-02T10:00:00Z', processo: '2/2027', orgao: 'Prefeitura Municipal de Vila B', evento: 'finalizado' }),
    a({ data: '2027-02-02T10:00:00Z', processo: '3/2027', orgao: 'Prefeitura Municipal de Vila C', evento: 'aviso' }),
  ];
  const em = (quando) => montarDisputas(alertas, [], new Date(quando)).map((d) => [d.processo, d.situacao, d.sessao, d.volta]);
  const volta = ['1/2027', 'sessao', '2027-02-09T12:00:00-03:00', true];
  assert.deepEqual(em('2027-02-03T09:00:00-03:00'), [volta, ['3/2027', 'andamento', '', false], ['2/2027', 'encerrado', '', false]]);
  assert.deepEqual(em('2027-02-09T18:00:00-03:00')[0], volta, 'no dia, ainda vale depois do meio-dia');
  assert.equal(em('2027-02-10T09:00:00-03:00')[0][1], 'andamento');
});
