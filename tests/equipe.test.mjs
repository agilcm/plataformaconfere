import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { abrir, parDaEquipe, selar } from '../scripts/equipe.mjs';
import { cnpjDoMunicipio, formatarCnpj, tipoECidade } from '../scripts/privado-pncp.mjs';
import { chaveDaSenha, chaveParaTexto, cifrar, chaveDoTexto, decifrar, desembrulhar, embrulhar } from '../src/lib/cofre.js';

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

test('senha de entrada diferente da senha das listas: o computador guarda a chave das listas embrulhada com a do login', async () => {
  const login = await chaveDaSenha('senha de entrada do Privado');
  const listas = await chaveParaTexto(await chaveDaSenha('senha das listas da equipe'));
  const guardada = await embrulhar(listas, login);
  assert.ok(!guardada.includes(listas) && !Buffer.from(guardada, 'base64').toString('hex').includes(listas), 'a chave não fica à vista');
  assert.equal(await desembrulhar(guardada, login), listas);
  await assert.rejects(desembrulhar(guardada, await chaveDaSenha('outra senha')));
  // a chave desembrulhada abre o que o GitHub cifrou com a senha das listas
  const bin = await cifrar(new TextEncoder().encode('agilcm-privado'), await chaveDaSenha('senha das listas da equipe'));
  const aberto = await decifrar(bin, await chaveDoTexto(await desembrulhar(guardada, login)));
  assert.equal(new TextDecoder().decode(aberto), 'agilcm-privado');
});
