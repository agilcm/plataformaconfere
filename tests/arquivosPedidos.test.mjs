// Os PDFs dos pedidos nos lotes selados: cortados em pedaços sem repetir o brasão e as fontes, e inteiros de novo na publicação
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { arquivosDaPasta, cortarPdf, danfesDaPasta, dividirPacote, empacotar, idDoArquivo, MAIOR_PDF, tirarArquivos } from '../scripts/arquivos-pedidos.mjs';

/** Bytes que parecem um objeto compactado, sempre os mesmos para a mesma semente */
const miolo = (semente, n) => Buffer.from(Array.from({ length: n }, (_, i) => (semente * 31 + i * (i % 7) + (i >> 3)) % 251));
const BRASAO = miolo(3, 20000);
const FONTE = miolo(8, 9000);
const pdf = (texto, objetos = [BRASAO, FONTE]) =>
  Buffer.concat([
    Buffer.from(`%PDF-1.7\n1 0 obj <</Length ${texto.length}>> stream\n${texto}\nendstream endobj\n`),
    ...objetos.flatMap((o, k) => [Buffer.from(`${k + 2} 0 obj <</Length ${o.length}>> stream\r\n`), o, Buffer.from('\r\nendstream\nendobj\n')]),
    Buffer.from('trailer <</Root 1 0 R>>\n%%EOF'),
  ]);

test('PDF em pedaços: juntar devolve os mesmos bytes, e o que se repete vai uma vez só', () => {
  const a = pdf('AF 101/2026');
  const b = pdf('AF 102/2026');
  for (const x of [a, b, Buffer.from('%PDF sem objeto'), Buffer.from('%PDF 1 0 obj stream cortado no meio'), Buffer.alloc(0)])
    assert.ok(Buffer.concat(cortarPdf(x)).equals(x));
  assert.ok(cortarPdf(a).some((p) => p.includes(BRASAO)) && cortarPdf(a).length >= 5);

  const pacote = empacotar([
    { bytes: a, pedidos: ['p1'] },
    { bytes: b, pedidos: ['p2', 'p3'] },
    { bytes: a, pedidos: ['p4'] },
  ]);
  assert.deepEqual(
    pacote.arquivos.map((x) => [x.id, x.pedidos]),
    [
      [idDoArquivo(a), ['p1', 'p4']],
      [idDoArquivo(b), ['p2', 'p3']],
    ],
  );
  const peso = Object.values(pacote.pedacos).reduce((s, p) => s + Buffer.from(p, 'base64').length, 0);
  assert.ok(peso < a.length * 1.1, 'o segundo PDF só acrescenta o texto dele');

  // em lotes separados, o pedaço repetido fica no primeiro; na publicação eles se juntam
  const lotes = dividirPacote(pacote, 1);
  assert.equal(lotes.length, 2);
  assert.equal(new Set(lotes.flatMap((l) => Object.keys(l.pedacos))).size, lotes.flatMap((l) => Object.keys(l.pedacos)).length);
  const { inteiros, doPedido } = tirarArquivos(structuredClone(lotes));
  assert.deepEqual([...doPedido], [['p1', idDoArquivo(a)], ['p4', idDoArquivo(a)], ['p2', idDoArquivo(b)], ['p3', idDoArquivo(b)]]);
  assert.ok(inteiros.find((x) => x.id === idDoArquivo(b)).bytes.equals(b));

  // um pedaço que falta ou que não confere: o arquivo fica de fora, e o pedido sem PDF
  const [so] = structuredClone(lotes.slice(1));
  assert.deepEqual(tirarArquivos([so]).inteiros, []);
  const errado = structuredClone(lotes);
  const k = Object.keys(errado[1].pedacos)[0];
  errado[1].pedacos[k] = Buffer.from('outra coisa').toString('base64');
  const r = tirarArquivos(errado);
  assert.deepEqual([r.inteiros.map((x) => x.id), r.doPedido.has('p2'), r.doPedido.get('p1')], [[idDoArquivo(a)], false, idDoArquivo(a)]);
  // o reenvio com outro PDF, num lote mais novo, vale
  const novo = pdf('AF 101/2026 corrigida');
  assert.equal(tirarArquivos([...structuredClone(lotes), empacotar([{ bytes: novo, pedidos: ['p1'] }])]).doPedido.get('p1'), idDoArquivo(novo));
});

test('selar o pedido leva o PDF junto, e a publicação solta um arquivo cifrado por PDF', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'arquivos-'));
  const emails = join(pasta, 'emails');
  mkdirSync(emails);
  const a = pdf('AF 101/2026');
  writeFileSync(join(emails, 'x-0.pdf'), a);
  writeFileSync(join(emails, 'pesado.pdf'), Buffer.alloc(MAIOR_PDF + 1));
  const pedido = (id, arquivo) => ({ id, documento: { tipo: 'AF', numero: '101/2026' }, email: { conversa: 'c', data: '', assunto: '', arquivo }, itens: [] });
  const pedidos = [pedido('p1', 'x-0.pdf'), pedido('p2', 'x-0.pdf'), pedido('p3', 'sumiu.pdf'), pedido('p4', 'pesado.pdf'), pedido('p5', '../segredo.txt')];
  const achados = arquivosDaPasta(emails, pedidos);
  assert.deepEqual([achados.lista.map((x) => x.pedidos), achados.fora], [[['p1', 'p2']], ['p3', 'p4']]);

  const rodar = (...args) => execFileSync('node', args, { cwd: pasta, env: { ...process.env, PRIVADO_SENHA: 'senha das listas de teste' } }).toString();
  rodar(resolve('scripts/equipe.mjs'), 'publicar');
  writeFileSync(join(emails, 'lote.json'), JSON.stringify({ versao: 1, atualizadoEm: '2026-12-29T10:00:00Z', pedidos, emails: ['e1'], naoPedidos: [], pasta: emails }));
  const saida = rodar(resolve('scripts/pedidos.mjs'), 'selar', join(emails, 'lote.json'), 'public/privado/equipe.json');
  assert.match(saida, /5 pedidos, 1 PDFs/);
  assert.match(saida, /2 pedidos sem o PDF/);
  // a situação pedida por fora do site vai num lote só com ela
  writeFileSync(join(pasta, 'marcas.json'), JSON.stringify({ versao: 1, resolvidos: [{ id: 'p3', como: 'cancelado', em: '2026-12-29T11:00:00Z' }] }));
  rodar(resolve('scripts/equipe.mjs'), 'selar', join(pasta, 'marcas.json'), 'pedidos--2999-01-01', 'public/privado/equipe.json');
  // o PDF que faltava, selado depois
  writeFileSync(join(emails, 'sumiu.pdf'), pdf('AF 103/2026', [BRASAO]));
  writeFileSync(join(pasta, 'so-p3.json'), JSON.stringify({ pedidos: [pedidos[2]] }));
  assert.match(rodar(resolve('scripts/pedidos.mjs'), 'arquivos', emails, join(pasta, 'so-p3.json'), 'public/privado/equipe.json'), /1 PDFs selados; 0 pedidos sem o PDF/);

  assert.match(rodar(resolve('scripts/equipe.mjs'), 'publicar'), /2 PDFs de pedidos publicados/);
  const { chaveDaSenha, decifrar } = await import('../src/lib/cofre.js');
  const chave = await chaveDaSenha('senha das listas de teste');
  const lista = JSON.parse(gunzipSync(await decifrar(readFileSync(join(pasta, 'public/prospeccao/pedidos.bin')), chave)).toString('utf8'));
  assert.deepEqual([lista.arquivos, lista.pedacos, lista.pasta, lista.resolvidos.length, lista.atualizadoEm], [undefined, undefined, undefined, 1, '2026-12-29T10:00:00Z']);
  assert.deepEqual(
    lista.pedidos.map((p) => [p.id, !!p.pdf]),
    [
      ['p1', true],
      ['p2', true],
      ['p3', true],
      ['p4', false],
      ['p5', false],
    ],
  );
  assert.equal(readdirSync(join(pasta, 'public/prospeccao/arquivos')).length, 2);
  const publicado = readFileSync(join(pasta, `public/prospeccao/arquivos/${lista.pedidos[0].pdf}.bin`));
  assert.ok(!publicado.includes('AF 101'), 'vai cifrado');
  assert.ok(Buffer.from(await decifrar(publicado, chave)).equals(a), 'e abre igual ao do e-mail');
  assert.ok(!existsSync(join(pasta, 'public/prospeccao/arquivos/undefined.bin')));
});

test('a DANFE vai junto com a nota, achada pela chave de acesso ou pelo número, e o clique na nota baixa ela', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'danfes-'));
  const daqui = join(pasta, 'notas');
  mkdirSync(daqui);
  const chave = '3126'.padEnd(43, '7') + '1';
  const [a, b, c] = ['Nota 40', 'Nota 41', 'Nota 42'].map((x) => pdf(x));
  writeFileSync(join(daqui, `NFe${chave}.pdf`), a);
  writeFileSync(join(daqui, '41.pdf'), b);
  writeFileSync(join(daqui, 'extrato.pdf'), c);
  const notas = [{ numero: 41, chave: '' }, { numero: 40, chave }, { numero: 42, chave: '9'.repeat(44) }];
  const r = danfesDaPasta(daqui, notas);
  assert.deepEqual([r.lista.map((x) => x.notas), r.fora], [[[40], [41]], [42]]);
  assert.deepEqual(danfesDaPasta(daqui).lista.map((x) => x.notas), [[41]], 'sem a lista, só as que têm o número no nome');
  assert.deepEqual(danfesDaPasta(join(pasta, 'nao-existe'), notas).fora.sort(), [40, 41, 42]);
  // no mesmo pacote, pedidos e notas não se misturam
  const t = tirarArquivos([empacotar([{ bytes: a, notas: [40] }, { bytes: b, pedidos: ['p1'] }, { bytes: a, notas: [40] }])]);
  assert.deepEqual([[...t.daNota], [...t.doPedido]], [[[40, idDoArquivo(a)]], [['p1', idDoArquivo(b)]]]);

  const rodar = (...args) => execFileSync('node', args, { cwd: pasta, env: { ...process.env, PRIVADO_SENHA: 'senha das listas de teste' } }).toString();
  rodar(resolve('scripts/equipe.mjs'), 'publicar');
  const nota = (numero, k) => ({ numero, serie: 1, chave: k, emissao: '2026-12-29', orgao: 'MUNICIPIO DE VILA INVENTADA', itens: [], total: 1 });
  writeFileSync(join(pasta, 'lote.json'), JSON.stringify({ versao: 1, notas: [nota(40, chave), nota(42, '9'.repeat(44))], cancelados: [], emails: [], fora: [], pasta: daqui }));
  const saida = rodar(resolve('scripts/notas.mjs'), 'selar', join(pasta, 'lote.json'), 'public/privado/equipe.json');
  assert.match(saida, /2 notas e 0 cancelamentos, 1 PDFs/);
  assert.match(saida, /Sem o PDF na pasta: 42/);
  // as notas já publicadas ganham o PDF depois, só pelo número
  writeFileSync(join(daqui, '42.pdf'), c);
  assert.match(rodar(resolve('scripts/notas.mjs'), 'arquivos', daqui, 'public/privado/equipe.json'), /2 PDFs de notas selados/);
  assert.match(rodar(resolve('scripts/equipe.mjs'), 'publicar'), /3 PDFs de notas publicados/);
  const { chaveDaSenha, decifrar } = await import('../src/lib/cofre.js');
  const k = await chaveDaSenha('senha das listas de teste');
  const lista = JSON.parse(gunzipSync(await decifrar(readFileSync(join(pasta, 'public/prospeccao/notas.bin')), k)).toString('utf8'));
  assert.deepEqual([lista.pasta, lista.arquivos, lista.pedacos, lista.notas.map((n) => [n.numero, n.pdf])], [undefined, undefined, undefined, [[40, idDoArquivo(a)], [42, idDoArquivo(c)]]]);
  assert.ok(Buffer.from(await decifrar(readFileSync(join(pasta, `public/prospeccao/arquivos/${lista.notas[1].pdf}.bin`)), k)).equals(c));
});
