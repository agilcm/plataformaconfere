import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { abrir, parDaEquipe, selar } from '../scripts/equipe.mjs';
import { cnpjDoMunicipio, formatarCnpj, tipoECidade } from '../scripts/privado-pncp.mjs';
import { chaveDaSenha, chaveParaTexto, cifrar, chaveDoTexto, decifrar } from '../src/lib/cofre.js';

const bruta = async (senha) => Buffer.from(await chaveParaTexto(await chaveDaSenha(senha)), 'hex');

test('chave da equipe: qualquer um sela, só a senha do Privado abre, e o navegador abre o .bin publicado', async () => {
  const k = await bruta('senha de teste');
  const par = parDaEquipe(k);
  assert.ok(par.publicaBruta.equals(parDaEquipe(k).publicaBruta), 'a mesma senha dá a mesma chave');
  const dados = gzipSync(Buffer.from(JSON.stringify({ notas: [{ numero: 371, total: 1235.2 }] })));
  const selo = selar(dados, par.publicaBruta);
  assert.ok(!selo.includes(Buffer.from('371')), 'o selo não mostra o conteúdo');
  assert.deepEqual(JSON.parse(gunzipSync(abrir(selo, par))), { notas: [{ numero: 371, total: 1235.2 }] });
  const outra = parDaEquipe(await bruta('outra senha'));
  assert.throws(() => abrir(selo, outra));
  // o que o Actions publica é o mesmo formato das listas de possíveis clientes (cofre.js)
  const bin = await cifrar(abrir(selo, par), await chaveDoTexto(k.toString('hex')));
  const aberto = await decifrar(bin, await chaveDaSenha('senha de teste'));
  assert.equal(JSON.parse(gunzipSync(Buffer.from(aberto))).notas[0].numero, 371);
});

test('CNPJ do órgão: tipo e cidade pelo nome, município pelo cadastro do Tesouro', () => {
  assert.deepEqual(tipoECidade('Prefeitura Municipal de Ubá'), { tipo: 'prefeitura', cidade: 'UBA' });
  assert.deepEqual(tipoECidade('Câmara Municipal de São Pedro dos Ferros'), { tipo: 'camara', cidade: 'SAO PEDRO DOS FERROS' });
  assert.equal(tipoECidade('Companhia de Gás de Minas Gerais'), null);
  const entes = [
    { ente: 'Santa Bárbara', uf: 'BA', esfera: 'M', cnpj: '13000000000100' },
    { ente: 'Santa Bárbara', uf: 'MG', esfera: 'M', cnpj: '19391945000100' },
    { ente: 'Presidente Prudente', uf: 'SP', esfera: 'M', cnpj: '55356653000108' },
  ];
  assert.equal(cnpjDoMunicipio(entes, 'SANTA BARBARA'), '19.391.945/0001-00', 'nome repetido: fica o de Minas');
  assert.equal(cnpjDoMunicipio(entes, 'Presidente Prudente'), '55.356.653/0001-08');
  assert.equal(cnpjDoMunicipio(entes, 'Ubá'), null);
  assert.equal(formatarCnpj('26115212000108'), '26.115.212/0001-08');
});

test('ponte do login: o GitHub sela a chave das listas para o login, e só a senha do login abre (sem a senha das listas)', async () => {
  const { lerCodigo, lerLogins } = await import('../scripts/equipe.mjs');
  const { parDoLogin, abrirSelo, paraBase64, deBase64 } = await import('../src/lib/cofre.js');
  const listas = await bruta('senha das listas de teste');
  const login = await chaveParaTexto(await chaveDaSenha('senha do login de teste'));
  const par = await parDoLogin(login);
  assert.equal(par.publica.length, 32);
  assert.equal(paraBase64((await parDoLogin(login)).publica), paraBase64(par.publica), 'a mesma senha dá a mesma chave');
  // o que o publicar grava em privado/ponte.json (selo do Node), aberto pela Web Crypto do navegador
  const selo = selar(listas, par.publica);
  const aberta = await abrirSelo(deBase64(selo.toString('base64')), par);
  assert.ok(Buffer.from(aberta).equals(listas));
  const outra = await parDoLogin(await chaveParaTexto(await chaveDaSenha('senha errada')));
  await assert.rejects(abrirSelo(selo, outra), 'outra senha não abre a ponte');
  // a chave das listas é diferente do par da equipe: quem tem só o login não abre os selos de dados
  assert.ok(!Buffer.from(par.publica).equals(parDaEquipe(listas).publicaBruta));
  // códigos
  const chave = paraBase64(par.publica);
  assert.deepEqual(lerCodigo(`LISTAS:${chave}`), { chave });
  assert.deepEqual(lerCodigo(`  LISTAS:${chave.slice(0, 20)}\n${chave.slice(20)} `), { chave }, 'aguenta quebra de linha ao colar');
  const novo = `NOVO-LOGIN:${'a1'.repeat(16)}:${'b2'.repeat(32)}`;
  assert.deepEqual(lerCodigo(novo), { salt: 'a1'.repeat(16), hash: 'b2'.repeat(32) });
  assert.deepEqual(lerCodigo(`${novo}:${chave}`), { salt: 'a1'.repeat(16), hash: 'b2'.repeat(32), chave });
  assert.deepEqual(lerCodigo('LISTAS:abc'), {});
  assert.deepEqual(lerCodigo(`${novo}:abc`), {});
  assert.deepEqual(lerCodigo('qualquer coisa'), {});
  assert.deepEqual(lerLogins('/caminho/que/nao/existe.json'), []);
});

test('ponte do login: liberar grava a chave e o publicar sela a chave das listas para ela', async () => {
  const { mkdtempSync, mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join, resolve } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const { parDoLogin, abrirSelo, paraBase64, deBase64 } = await import('../src/lib/cofre.js');
  const script = resolve('scripts/equipe.mjs');
  const pasta = mkdtempSync(join(tmpdir(), 'ponte-'));
  mkdirSync(join(pasta, 'dados/privado'), { recursive: true });
  mkdirSync(join(pasta, 'src/data'), { recursive: true });
  writeFileSync(
    join(pasta, 'src/data/privadoConfig.ts'),
    `export const LOGIN = {\n  salt: '${'0'.repeat(32)}',\n  hash: '${'1'.repeat(64)}',\n  iteracoes: 210000,\n};\n`,
  );
  const login = await chaveParaTexto(await chaveDaSenha('senha do login de teste'));
  const par = await parDoLogin(login);
  const rodar = (...args) =>
    execFileSync('node', [script, ...args], { cwd: pasta, env: { ...process.env, PRIVADO_SENHA: 'senha das listas de teste' } }).toString();
  // sem login liberado: a ponte sai vazia
  rodar('publicar');
  assert.deepEqual(JSON.parse(readFileSync(join(pasta, 'public/privado/ponte.json'), 'utf8')).selos, []);
  // código LISTAS da tela do Privado
  rodar('liberar', `LISTAS:${paraBase64(par.publica)}`);
  const logins = JSON.parse(readFileSync(join(pasta, 'dados/privado/logins.json'), 'utf8')).logins;
  assert.equal(logins.length, 1);
  assert.equal(logins[0].chave, paraBase64(par.publica));
  assert.match(rodar('publicar'), /ponte do login publicada para 1 login/);
  const { selos } = JSON.parse(readFileSync(join(pasta, 'public/privado/ponte.json'), 'utf8'));
  const chaveListas = await abrirSelo(deBase64(selos[0]), par);
  // a chave que sai da ponte abre o acesso.bin, como a senha das listas
  const acesso = readFileSync(join(pasta, 'public/privado/acesso.bin'));
  const aberto = await decifrar(acesso, await chaveDoTexto(Buffer.from(chaveListas).toString('hex')));
  assert.equal(new TextDecoder().decode(aberto), 'agilcm-privado');
  // NOVO-LOGIN troca o LOGIN e a chave do login (a do login antigo sai)
  const outro = await parDoLogin(await chaveParaTexto(await chaveDaSenha('senha nova do login')));
  rodar('liberar', `NOVO-LOGIN:${'c3'.repeat(16)}:${'d4'.repeat(32)}:${paraBase64(outro.publica)}`);
  const cfg = readFileSync(join(pasta, 'src/data/privadoConfig.ts'), 'utf8');
  assert.match(cfg, new RegExp(`salt: '${'c3'.repeat(16)}'`));
  assert.match(cfg, new RegExp(`hash: '${'d4'.repeat(32)}'`));
  const depois = JSON.parse(readFileSync(join(pasta, 'dados/privado/logins.json'), 'utf8')).logins;
  assert.deepEqual(
    depois.map((l) => l.chave),
    [paraBase64(outro.publica)],
  );
  assert.throws(() => rodar('liberar', 'LISTAS:invalido'), 'código inválido falha');
});

test('monitor de e-mail: o alerta sai limpo, sela para a equipe, não repete e vira alertas.bin', async () => {
  const { alertaDe, marcaDoAlerta } = await import('../scripts/alertas.mjs');
  const a = alertaDe({
    mensagem: '19aa00bb11cc22dd',
    conversa: '19aa00bb11cc22dd',
    data: '2026-12-24T13:00:00Z',
    tipo: 'empenho',
    origem: 'Prefeitura Municipal de Vila Exemplo',
    assunto: 'Empenho 1234/2026',
    resumo: 'Mandou o empenho; dúvidas com fulano@exemplo.gov.br ou (32) 99999-1234',
    link: 'https://mail.google.com/mail/u/0/#all/19aa00bb11cc22dd',
    pedido: '0123456789abcdef',
  });
  assert.equal(a.acao, 'a-resolver');
  assert.equal(a.id, marcaDoAlerta('19aa00bb11cc22dd').slice(0, 16));
  assert.ok(!/@|99999/.test(a.resumo), 'sem e-mail nem telefone no resumo');
  assert.equal(a.pedido, '0123456789abcdef');
  assert.equal(alertaDe({ mensagem: 'x1', tipo: 'qualquer', link: 'https://outro.site/x' }).tipo, 'orgao');
  assert.equal(alertaDe({ mensagem: 'x1', link: 'https://outro.site/x' }).link, undefined, 'só link do Gmail');
  assert.equal(alertaDe({}), null);

  // e-mail do portal: o código lê processo, evento e prazo do texto; o texto (com nome de pessoa) não vai para o alerta
  const portal = alertaDe({
    mensagem: '19aa00bb11cc22ee',
    data: '2026-12-14T17:06:50Z',
    tipo: 'orgao',
    origem: 'AMM Licita',
    assunto: 'Solicitação de Documentos Complementares - Processo de id 900002',
    corpo:
      'Prezado(a) Fulana, Foi solicitado o envio de documentos complementares para a empresa *EMPRESA TESTE LTDA* no processo *82/2026* da organização *Prefeitura Municipal de Vila Teste*. *Data/Hora Limite:* 21/12/2026 23:59',
  });
  assert.deepEqual(
    [portal.tipo, portal.portal, portal.idPortal, portal.processo, portal.evento, portal.prazo, portal.orgao],
    ['licitacao', 'AMM Licita', '900002', '82/2026', 'documentos', '2026-12-21T23:59:00-03:00', 'Prefeitura Municipal de Vila Teste'],
  );
  assert.ok(!('corpo' in portal) && !/Fulana/.test(JSON.stringify(portal)), 'o texto do e-mail não é guardado');
  // sem o texto: valem os campos que o monitor mandou, conferidos
  const manual = alertaDe({ mensagem: 'x2', origem: 'Licitar Digital', processo: '061/2026', evento: 'inventado', prazo: 'amanhã', idPortal: '12a' });
  assert.deepEqual(
    [manual.processo, manual.evento, manual.prazo, manual.idPortal],
    [undefined, undefined, undefined, undefined],
    'evento desconhecido e sem id: não vira aviso de portal',
  );
  const manual2 = alertaDe({ mensagem: 'x3', origem: 'AMM Licita', processo: '061/2026', evento: 'sessao', sessao: '2027-01-10T09:00:00-03:00' });
  assert.deepEqual([manual2.portal, manual2.processo, manual2.evento, manual2.sessao], ['AMM Licita', '61/2026', 'sessao', '2027-01-10T09:00:00-03:00']);
  assert.equal(alertaDe({ mensagem: 'x4', assunto: 'Código de verificação', corpo: 'informe o código 1234567' }), null, 'código de login nunca vira alerta');
  // monitor sem o texto: o assunto já diz o processo e o evento; o resumo do monitor fica
  const semTexto = alertaDe({
    mensagem: 'x5',
    origem: 'Licitar Digital',
    orgao: 'Prefeitura Municipal de Vila Teste',
    assunto: 'Reabertura do Processo Nº 92/2026!',
    resumo: 'O órgão reabriu o processo 92/2026 depois de corrigir o edital.',
  });
  assert.deepEqual(
    [semTexto.processo, semTexto.evento, semTexto.orgao, semTexto.resumo],
    ['92/2026', 'reabertura', 'Prefeitura Municipal de Vila Teste', 'O órgão reabriu o processo 92/2026 depois de corrigir o edital.'],
  );
  const oportunidades = alertaDe({ mensagem: 'x6', origem: 'Licitar Digital', assunto: 'Oportunidades de hoje', resumo: 'Lista com 28 processos.' });
  assert.equal(oportunidades.processo, undefined, 'lista de oportunidades não é disputa');

  const { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join, resolve } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const pasta = mkdtempSync(join(tmpdir(), 'alertas-'));
  mkdirSync(join(pasta, 'dados/privado'), { recursive: true });
  const k = await bruta('senha das listas de teste');
  writeFileSync(join(pasta, 'equipe.json'), JSON.stringify({ versao: 1, chave: parDaEquipe(k).publicaBruta.toString('base64') }));
  writeFileSync(
    join(pasta, 'alertas.json'),
    JSON.stringify([{ mensagem: '19aa00bb11cc22dd', tipo: 'licitacao', origem: 'AMM Licita', assunto: 'Resultado do pregão' }]),
  );
  const rodar = (...args) => execFileSync('node', args, { cwd: pasta, env: { ...process.env, PRIVADO_SENHA: 'senha das listas de teste' } }).toString();
  assert.match(rodar(resolve('scripts/alertas.mjs'), 'selar', 'alertas.json', 'equipe.json'), /1 alertas/);
  assert.match(rodar(resolve('scripts/alertas.mjs'), 'visto', '19aa00bb11cc22dd'), /sim/);
  assert.match(
    rodar(resolve('scripts/alertas.mjs'), 'selar', 'alertas.json', 'equipe.json'),
    /Nenhum alerta novo/,
    'o mesmo e-mail não vira alerta duas vezes',
  );
  const selos = readdirSync(join(pasta, 'dados/privado')).filter((n) => n.startsWith('alertas--'));
  assert.equal(selos.length, 1);
  assert.ok(!readFileSync(join(pasta, 'dados/privado', selos[0])).includes(Buffer.from('AMM')), 'o selo não mostra o conteúdo');
  rodar(resolve('scripts/equipe.mjs'), 'publicar');
  const bin = readFileSync(join(pasta, 'public/prospeccao/alertas.bin'));
  const aberto = JSON.parse(gunzipSync(Buffer.from(await decifrar(bin, await chaveDoTexto(k.toString('hex'))))).toString());
  assert.equal(aberto.alertas.length, 1);
  assert.equal(aberto.alertas[0].origem, 'AMM Licita');
});
