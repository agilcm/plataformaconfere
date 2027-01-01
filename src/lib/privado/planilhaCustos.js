// Planilha de custos no molde da Ágil (uma aba): colunas A–X da exportação da plataforma + cálculo de custo, com as
// mesmas fórmulas, a coluna VALOR GANHO (preenchida depois da disputa) e os parâmetros em Z2–AG2 (despesas, lucro e imposto, que a
// pessoa escolhe antes de criar: taxas.js; e o markup 1). As fórmulas e os títulos das colunas apontam para essas células: trocar o
// número ali refaz a planilha inteira. Sai como .xlsx; o Drive converte em Planilha Google ao enviar.
import { ESTILO_LINK, ESTILOS, esc, letra, relsDosLinks, zipar } from '../xlsx.js';
import { quandoPesquisou } from './ondeComprar.js';
import { porcentagem, TAXAS_PADRAO } from './taxas.js';

/** Onde fica cada porcentagem na planilha */
export const CELULA_DA_TAXA = { despesas: 'AA2', lucro: 'AC2', imposto: 'AE2' };
/** Título com a porcentagem dentro: o texto antes dela, qual é e o texto depois (o "%" já vem nela) */
const comTaxa = (antes, taxa, depois) => ({ antes, taxa, depois });
const CABECALHO = [
  'Número do lote',
  'Descrição do Lote',
  'Descrição do item',
  'Quantidade',
  'Unidade de medida',
  'Unitário referência',
  'LANCE INICIAL',
  'Marca',
  'Fabricante',
  'Modelo/versão/código',
  'referencia',
  'LANCE MÁXIMO',
  'VALOR GANHO',
  'QUANT.',
  'VALOR DE COMPRA',
  comTaxa('', 'despesas', ' Despesas adicionais \n(frete, Difal e outras)'),
  'Custo compra unitário',
  comTaxa('Valor de venda para lucrar ', 'lucro', ''),
  comTaxa('', 'imposto', ' imposto sobre valor de venda'),
  'CUSTO TOTAL UNIDADE',
  'lucro por unidade',
  'Venda Total',
  'custo total',
  'Lucro Item',
];
// Z2:AG2, como na planilha original
const parametros = (t) => ['Despesas adicionais (%)', t.despesas, 'Margem de lucro pretendida (%)', t.lucro, 'Simples Nacional  (%)', t.imposto, 'Markup', 1];
const LARGURAS = [8, 30, 50, 10, 10, 13, 12, 16, 16, 16, 40, 13, 13, 8, 14, 14, 14, 14, 14, 14, 13, 14, 14, 13];
/** Onde ficam os parâmetros (coluna Z) e as colunas a mais (AI em diante; Y e AH vazias). */
const COL_PARAMETROS = 25;
const COL_EXTRAS = 34;

/** Fórmulas da linha r (colunas L–X), iguais às da planilha de custos, com as porcentagens das células AA2, AC2 e AE2. */
export const formulas = (r) => ({
  L: `IF(R${r}>0,R${r}*1.05,R${r})`,
  N: `D${r}`,
  P: `O${r}*($AA$2/100)`,
  Q: `P${r}+O${r}`,
  R: `Q${r}/(1-($AC$2+$AE$2)/100)`,
  S: `R${r}*($AE$2/100)`,
  T: `Q${r}+S${r}`,
  U: `R${r}-Q${r}-S${r}`,
  V: `N${r}*L${r}`,
  W: `T${r}*N${r}`,
  X: `V${r}-W${r}`,
});

// Estilos da planilha de custos: os de sempre (xlsx.js) + amarelo claro nas células que faltam preencher
// (8 = texto, 9 = moeda).
const ESTILOS_CUSTOS = ESTILOS.replace('<fills count="3">', '<fills count="4">')
  .replace('</fills>', '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills>')
  .replace('<cellXfs count="8">', '<cellXfs count="10">')
  .replace(
    '</cellXfs>',
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/></cellXfs>',
  );
const AMARELO = 8;
const AMARELO_MOEDA = 9;

/** Endereço que o Excel aceita como link: http(s), sem espaço nem aspas, até 2.079 letras. Fora disso, '' (fica só o texto). */
const enderecoSeguro = (url) => {
  const u = String(url || '')
    .trim()
    .replace(/[\s"<>\\^`{|}]/g, (c) => encodeURIComponent(c));
  return /^https?:\/\/[^/]/i.test(u) && u.length <= 2079 ? u : '';
};

/** "Prefeitura Municipal de Rodeiro" → "Rodeiro"; "Câmara Municipal de Ubá" → "Câmara de Ubá" (para o nome do arquivo). */
export function orgaoCurto(orgao) {
  const o = String(orgao || '').trim();
  return o
    .replace(/^prefeitura municipal de\s+/i, '')
    .replace(/^munic[ií]pio de\s+/i, '')
    .replace(/^c[aâ]mara municipal de\s+/i, 'Câmara de ')
    .replace(/^servi[cç]o aut[oô]nomo de [aá]gua e esgoto de\s+/i, 'SAAE ')
    .trim();
}

/**
 * Nome do arquivo: "Pregão 18-2025 - Rodeiro" quando tem o número; senão "Órgão - Processo - Data" (data dd-mm-aaaa).
 * @param {{ orgao?: string, processo?: string, data?: string, pregao?: string, modalidade?: string }} d
 *   modalidade: "Credenciamento", "Dispensa"... (sem ela, Pregão)
 */
export function nomePlanilha({ orgao, processo, data, pregao, modalidade }) {
  const seguro = (s) =>
    String(s || '')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-');
  if (String(pregao || '').trim()) return [`${seguro(modalidade) || 'Pregão'} ${seguro(pregao)}`, seguro(orgaoCurto(orgao))].filter(Boolean).join(' - ');
  const d = String(data || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dataBR = d ? `${d[3]}-${d[2]}-${d[1]}` : String(data || '').replace(/\//g, '-');
  return [orgao, processo, dataBR]
    .map((s) =>
      String(s || '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '-'),
    )
    .filter(Boolean)
    .join(' - ');
}

/**
 * Monta o .xlsx.
 * @param {{ orgao: string, processo: string, data: string, hora?: string, pregao?: string, modalidade?: string, idPortal?: string, itens: any[], comContratos?: boolean, destacarVazios?: boolean, taxas?: import('./taxas.js').Taxas }} o
 *   itens: { numero (do lote, quando a disputa é por lote), itemDoLote?, produto, especificacao, descricao, quantidade, unidade, valorTermo,
 *            base?: { marca, modelo, referencia, link, compra, compraEhLance, arquivo, aba, data },
 *            contrato?: { valorUnitario, municipio, orgao, data, fornecedor, link } }
 * @returns {Uint8Array}
 */
export function criarPlanilhaCustos({
  orgao,
  processo,
  data,
  hora = '',
  pregao = '',
  modalidade = '',
  idPortal = '',
  itens,
  comContratos = false,
  destacarVazios = false,
  taxas = TAXAS_PADRAO,
}) {
  const d = String(data || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dataBR = d ? `${d[3]}/${d[2]}/${d[1]}${hora ? ` às ${hora}` : ''}` : String(data || '');
  // marca de referência e código que o termo traz (planilha de custos a partir do termo)
  const comMarcaRef = itens.some((it) => it.marcaRef);
  const comCodigo = itens.some((it) => it.codigo);
  // disputa por lote: a coluna A leva o número do lote, como no portal, e o número do item fica numa coluna a mais
  const comItemDoLote = itens.some((it) => it.itemDoLote);
  const extras = [
    'Origem da cotação (planilha · aba)',
    ...(comContratos ? ['PNCP: menor preço ganho', 'PNCP: onde e quando', 'PNCP: fornecedor', 'PNCP: link'] : []),
    ...(comMarcaRef ? ['Marca de referência (termo)'] : []),
    ...(comCodigo ? ['Código no termo (CATMAT/SIAD)'] : []),
    ...(comItemDoLote ? ['Nº do item no lote'] : []),
  ];
  const colMarcaRef = extras.indexOf('Marca de referência (termo)');
  const colCodigo = extras.indexOf('Código no termo (CATMAT/SIAD)');
  const colItemDoLote = extras.indexOf('Nº do item no lote');
  const colExtra = (i) => letra(COL_EXTRAS + i);

  const params = parametros(taxas);
  const linhas = [];
  const links = [];
  const cel = (ref, conteudo, estilo) => `<c r="${ref}"${estilo != null ? ` s="${estilo}"` : ''}${conteudo}</c>`;
  const texto = (ref, v, estilo) => (v == null || v === '' ? '' : cel(ref, ` t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is>`, estilo));
  const numero = (ref, v, estilo) => (typeof v === 'number' && Number.isFinite(v) ? cel(ref, `><v>${v}</v>`, estilo) : texto(ref, v, estilo));
  const formula = (ref, f, estilo) => cel(ref, `><f>${esc(f)}</f>`, estilo);
  // título com porcentagem: fórmula, para acompanhar a célula dela, e já com o texto pronto para quem abre sem recalcular
  const titulo = (ref, h) => {
    if (typeof h === 'string') return texto(ref, h, 1);
    const [celula, v] = [CELULA_DA_TAXA[h.taxa], taxas[h.taxa]];
    const pedacos = [h.antes && `"${h.antes}"`, celula, `"%${h.depois.replace(/\n/g, '"&CHAR(10)&"')}"`].filter(Boolean);
    return cel(ref, ` t="str"><f>${esc(pedacos.join('&'))}</f><v>${esc(`${h.antes}${porcentagem(v)}${h.depois}`)}</v>`, 1);
  };
  // link de verdade na célula (não a fórmula HYPERLINK, que no Excel só aceita 255 letras: link de anúncio passa disso)
  const link = (ref, endereco, mostrar) => {
    const url = enderecoSeguro(endereco);
    if (url) links.push({ ref, url });
    return texto(ref, mostrar || endereco, url ? ESTILO_LINK : undefined);
  };
  // célula vazia pintada de amarelo: é o que a pessoa preenche (marca, link e valor de compra)
  const aPreencher = (ref, estilo) => (destacarVazios ? `<c r="${ref}" s="${estilo}"/>` : '');

  const avisoDasTaxas = texto('Z1', 'Porcentagens desta planilha: troque os números aqui embaixo (sem o sinal de %) e todas as contas se refazem.');
  // linha 1 como na planilha de cotação: ID do portal, processo e pregão, data (é por ela que a central sabe de qual
  // pregão é a pesquisa; src/lib/privado/ondeComprar.js, identificarAba)
  linhas.push(
    String(pregao || '').trim()
      ? `<row r="1">${texto('A1', idPortal ? `ID: ${idPortal}` : '')}${texto('B1', orgao ? `Órgão: ${orgao}` : '')}${texto('C1', `Processo: ${processo || 'a confirmar'} · ${modalidade || 'Pregão'}: ${pregao}`)}${texto('D1', `Data da disputa: ${dataBR || 'a confirmar'}`)}${
          destacarVazios
            ? texto(
                'H1',
                'Preencha as células amarelas: Marca, referencia (o link do produto) e VALOR DE COMPRA. As contas são automáticas. Depois da disputa, anote o VALOR GANHO.',
              )
            : ''
        }${avisoDasTaxas}</row>`
      : `<row r="1">${texto('A1', `Processo: ${processo}`)}${texto('B1', `Data da disputa: ${dataBR}`)}${texto('C1', `Órgão: ${orgao}`)}${avisoDasTaxas}</row>`,
  );
  linhas.push(
    `<row r="2">${CABECALHO.map((h, i) => titulo(`${letra(i)}2`, h)).join('')}` +
      params.map((v, i) => numero(`${letra(COL_PARAMETROS + i)}2`, v, typeof v === 'number' ? 5 : 1)).join('') +
      extras.map((h, i) => texto(`${colExtra(i)}2`, h, 1)).join('') +
      '</row>',
  );
  itens.forEach((it, k) => {
    const r = k + 3;
    const b = it.base || null;
    const n = Number(String(it.numero).replace(',', '.'));
    const fs = formulas(r);
    const c = [
      numero(`A${r}`, Number.isFinite(n) && String(it.numero).trim() !== '' ? n : it.numero),
      texto(`B${r}`, it.produto),
      texto(`C${r}`, it.especificacao || it.descricao),
      numero(`D${r}`, it.quantidade ?? ''),
      texto(`E${r}`, it.unidade),
      numero(`F${r}`, it.valorTermo ?? '', 2),
      // lance inicial: um centavo abaixo do valor de referência (quando o termo traz o valor)
      it.lanceInicial && typeof it.valorTermo === 'number' ? formula(`G${r}`, `IF(F${r}>0,F${r}-0.01,"")`, 2) : '',
      b?.marca ? texto(`H${r}`, b.marca) : aPreencher(`H${r}`, AMARELO),
      texto(`J${r}`, b?.modelo || ''),
      b?.link ? link(`K${r}`, b.link, b.referencia) : b?.referencia ? texto(`K${r}`, b.referencia) : aPreencher(`K${r}`, AMARELO),
      formula(`L${r}`, fs.L, 2),
      formula(`N${r}`, fs.N, 5),
      // o lance máximo de uma planilha antiga não é valor de compra: fica para preencher
      b?.compra != null && !b.compraEhLance ? numero(`O${r}`, b.compra, 2) : destacarVazios ? aPreencher(`O${r}`, AMARELO_MOEDA) : numero(`O${r}`, '', 2),
      ...['P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X'].map((col) => formula(`${col}${r}`, fs[col], 2)),
      texto(
        `${colExtra(0)}${r}`,
        b ? [b.arquivo, b.aba, quandoPesquisou({ data: b.data || b.modificado, ate: b.ate || !b.data })].filter(Boolean).join(' · ') : '',
      ),
    ];
    if (comContratos) {
      const ct = it.contrato || null;
      const dataC = ct?.data ? ct.data.split('-').reverse().join('/') : '';
      c.push(
        numero(`${colExtra(1)}${r}`, ct?.valorUnitario ?? '', 2),
        texto(`${colExtra(2)}${r}`, ct ? [ct.municipio, ct.orgao, dataC].filter(Boolean).join(' · ') : ''),
        texto(`${colExtra(3)}${r}`, ct?.fornecedor || ''),
        ct?.link ? link(`${colExtra(4)}${r}`, ct.link, 'Ver no PNCP') : '',
      );
    }
    if (colMarcaRef >= 0) c.push(texto(`${colExtra(colMarcaRef)}${r}`, it.marcaRef || ''));
    if (colCodigo >= 0) c.push(texto(`${colExtra(colCodigo)}${r}`, it.codigo || ''));
    if (colItemDoLote >= 0) c.push(texto(`${colExtra(colItemDoLote)}${r}`, it.itemDoLote || ''));
    linhas.push(`<row r="${r}">${c.join('')}</row>`);
  });

  const larguras = [
    ...LARGURAS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`),
    `<col min="${COL_PARAMETROS + 1}" max="${COL_PARAMETROS + params.length}" width="14" customWidth="1"/>`,
    ...extras.map((_, i) => `<col min="${COL_EXTRAS + 1 + i}" max="${COL_EXTRAS + 1 + i}" width="${i === 0 ? 40 : 22}" customWidth="1"/>`),
  ];
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const aba = 'Cotação';
  const sheet =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ns}">` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${larguras.join('')}</cols><sheetData>${linhas.join('')}</sheetData>` +
    (links.length ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '') +
    '</worksheet>';
  return zipar([
    {
      nome: '[Content_Types].xml',
      dados:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    },
    {
      nome: '_rels/.rels',
      dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      nome: 'xl/workbook.xml',
      dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ns}"><sheets><sheet name="${aba}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      nome: 'xl/_rels/workbook.xml.rels',
      dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${ns}/styles" Target="styles.xml"/></Relationships>`,
    },
    { nome: 'xl/styles.xml', dados: ESTILOS_CUSTOS },
    { nome: 'xl/worksheets/sheet1.xml', dados: sheet },
    ...(links.length ? [{ nome: 'xl/worksheets/_rels/sheet1.xml.rels', dados: relsDosLinks(links) }] : []),
  ]);
}
