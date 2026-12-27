// O .zip que alguns portais dão, com o edital, o termo e uma porção de anexos. Conteúdo inventado.
import assert from 'node:assert/strict';
import test from 'node:test';
import { abrirZip, lerTermo } from '../src/lib/privado/lerTermo.ts';
import { zipar } from '../src/lib/xlsx.js';

const paragrafo = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const word = (...textos) => zipar([{ nome: 'word/document.xml', dados: `<w:document><w:body>${textos.map(paragrafo).join('')}</w:body></w:document>` }]);
const zip = (arquivos) => new File([zipar(arquivos.map(([nome, dados = 'x']) => ({ nome, dados })))], 'edital.zip');

test('do .zip saem só o edital, o termo e as planilhas, e o que está em formato antigo é avisado', async () => {
  const r = await abrirZip(
    zip([
      ['EDITAL PE 18.docx', word('PREFEITURA MUNICIPAL DE VILA INVENTADA', 'EDITAL DE PREGÃO ELETRÔNICO Nº 018/2026')],
      ['Anexo I/Anexo I - Termo de Referência.pdf'],
      ['Anexo I/ANEXO II - TR certo.doc'],
      ['Parecer Jurídico.pdf'],
      ['Minuta do Contrato.docx'],
      ['Anexo V - Lei nº 4.853.pdf'],
      ['Declaração Unificada.doc'],
      ['ETP.pdf'],
      ['Planilha de itens e modelo de proposta.xlsx'],
      ['logo.png'],
      ['__MACOSX/._EDITAL PE 18.docx'],
    ]),
  );
  assert.deepEqual(
    r.arquivos.map((f) => f.name),
    ['EDITAL PE 18.docx', 'Anexo I - Termo de Referência.pdf', 'Planilha de itens e modelo de proposta.xlsx'],
  );
  assert.deepEqual(r.antigos, ['ANEXO II - TR certo.doc']);
  const lido = await lerTermo(r.arquivos[0]);
  assert.deepEqual([lido.tipo, lido.dados.pregao, lido.dados.orgao], ['edital', '18/2026', 'Prefeitura Municipal de Vila Inventada']);
});

test('.zip sem nome que ajude, com nomes repetidos, com acento do DOS ou com defeito', async () => {
  const nomes = async (z) => (await abrirZip(z)).arquivos.map((f) => f.name);
  assert.deepEqual(await nomes(zip([['Parecer.pdf'], ['Minuta.pdf']])), ['Parecer.pdf', 'Minuta.pdf'], 'na falta de outro, lê o que tiver');
  assert.deepEqual(await nomes(zip([['lote 1/termo.pdf'], ['lote 2/termo.pdf']])), ['lote 1 - termo.pdf', 'lote 2 - termo.pdf']);
  assert.deepEqual(await nomes(zip([['foto.jpg']])), []);
  // "TERMO DE REFERÊNCIA.pdf" gravado pelo Windows sem UTF-8: o Ê é um byte só (0xD2)
  const dos = zipar([{ nome: 'TERMO DE REFER#NCIA.pdf', dados: 'x' }]).map((b) => (b === 0x23 ? 0xd2 : b));
  assert.deepEqual(await nomes(new File([dos], 'a.zip')), ['TERMO DE REFERÊNCIA.pdf']);
  await assert.rejects(abrirZip(new File(['nada'], 'a.zip')), /defeito/);
});

test('formatos que não dá para ler: a mensagem diz o que fazer', async () => {
  await assert.rejects(lerTermo(new File(['x'], 'termo.doc')), /salve como \.docx/);
  await assert.rejects(lerTermo(new File(['x'], 'edital.rar')), /abra o arquivo compactado/);
  await assert.rejects(lerTermo(new File(['x'], 'foto.png')), /PDF, Word/);
});
