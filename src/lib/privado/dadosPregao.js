// Dados do pregão escritos no edital (ou no termo): órgão, CNPJ, modalidade e número, processo, data e hora da disputa,
// portal e ID. Também o total estimado que o documento informa, para conferir a soma dos itens.
// Puro, para rodar igual no navegador e nos testes.
import { AGIL_CNPJ_RAIZ } from './termo.js';

const RAIZ_AGIL = AGIL_CNPJ_RAIZ.replace(/\D/g, '');

const sem = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const umaLinha = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();

// ---------------------------------------------------------------- modalidade, número e processo

const COMPL = {
  Pregão: 'na forma|forma|eletr[oôó]nic[oa]|presencial|srp|para registro de pre[cç]os|(?:pelo )?sistema de registro de pre[cç]os|registro de pre[cç]os',
  Concorrência: 'eletr[oô]nica|p[uú]blica|presencial|srp',
  Dispensa: 'eletr[oô]nica|de licita[cç][aã]o|presencial|com disputa|sem disputa|por valor|em raz[aã]o do valor',
  Credenciamento: 'p[uú]blico|eletr[oô]nico',
  'Chamamento Público': 'p[uú]blic[oa]',
  Inexigibilidade: 'de licita[cç][aã]o',
};
const NOMES = {
  Pregão: 'preg[aã]o',
  Concorrência: 'concorr[eê]ncia',
  Dispensa: 'dispensa',
  Credenciamento: 'credenciamento',
  'Chamamento Público': 'cham(?:amento|ada)',
  Inexigibilidade: 'inexigibilidade',
};
export const MODALIDADES = Object.keys(NOMES);
/** Credenciamento, chamamento e inexigibilidade não têm dia de disputa. */
export const semDisputa = (modalidade) => /^(Creden|Chama|Inexig)/.test(modalidade || '');
const NUMERO = String.raw`\s*(?:n[º°o.]{0,3}|n[uú]mero)?\s*[:.]?\s*(\d{1,6})\s*[/-]{1,2}\s*(20\d{2}|\d{2})(?![\d/])`;

/** "018", "2026" → "18/2026" (com dois algarismos: "05/2025") */
const numeroAno = (n, a) => `${String(Number(n)).padStart(2, '0')}/${a.length === 2 ? `20${a}` : a}`;

/** Modalidade e número: vale a primeira que o documento anuncia ("PREGÃO ELETRÔNICO Nº 018/2026"). */
function modalidadeDoTexto(t) {
  const achados = [];
  for (const nome of MODALIDADES) {
    const m = new RegExp(`\\b${NOMES[nome]}(?:[\\s\\-–(),]*(?:${COMPL[nome]}))*[\\s\\-–)]*${NUMERO}`, 'i').exec(t);
    if (m && Number(m[1])) achados.push({ modalidade: nome, pregao: numeroAno(m[1], m[2]), pos: m.index });
  }
  achados.sort((a, b) => a.pos - b.pos);
  const [primeiro] = achados;
  if (!primeiro) {
    // só a sigla ("PE 093/2026"), ou o edital que não fala em pregão ("LICITAÇÃO ELETRÔNICA N.º 91/2026")
    const sigla = /\bP\.?E\.?\s*(?:[Nn][º°o.]{0,3})?\s*(\d{1,4})\s*\/\s*(20\d{2})(?!\d)/.exec(t);
    const m = sigla || new RegExp(`\\blicita[cç][aã]o\\s+eletr[oô]nica${NUMERO}`, 'i').exec(t);
    return { modalidade: sigla ? 'Pregão' : '', pregao: m && Number(m[1]) ? numeroAno(m[1], m[2]) : '' };
  }
  // "CHAMAMENTO PÚBLICO Nº 4 · INEXIGIBILIDADE Nº 18 · CREDENCIAMENTO Nº 4": o portal chama de credenciamento
  const cred = achados.find((a) => a.modalidade === 'Credenciamento' && a.pos - primeiro.pos < 400);
  const { modalidade, pregao } = cred && /^(Chama|Inexig)/.test(primeiro.modalidade) ? cred : primeiro;
  return { modalidade, pregao };
}

const RE_PROCESSO = new RegExp(
  String.raw`\b(?:PRC|processo)(?:\s+(?:administrativo|licitat[oó]rio|digital|interno|eletr[oô]nico|de|da|do|compras?|licita[cç][aã]o|contrata[cç][aã]o))*\s*(?:n[º°o.]{0,3}|n[uú]mero)?\s*[:.]?\s*(?:[A-Z]{2,4}\s*[.\-:]?\s*(?:n[º°o.]{0,3})?\s*)?(\d{1,6})\s*[/-]{1,2}\s*(20\d{2}|\d{2})(?![\d/])`,
  'gi',
);
/** Processo: o primeiro do texto; no documento inteiro (`frequente`), o que mais se repete. */
function processoDoTexto(t, frequente = false) {
  const conta = new Map();
  for (const m of t.matchAll(RE_PROCESSO)) {
    if (!Number(m[1])) continue;
    const p = numeroAno(m[1], m[2]);
    if (!frequente) return p;
    conta.set(p, (conta.get(p) || 0) + 1);
  }
  return [...conta].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// ---------------------------------------------------------------- data e hora da disputa

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const RE_DATA =
  /(?<!\d)(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(20\d{2}|\d{2})(?!\d)|(?<!\d)(\d{1,2})(?:º|°)?\s+de\s+(janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(20\d{2})/gi;
// "09:00", "09h00", "08h:30min", "14 horas", "09 (nove) horas"
const HORA = String.raw`(\d{1,2})\s?(?:\([a-zà-ú\s]{2,20}\)\s?)?(?:(?:h\s?:|:|h)\s?(\d{2})|h|hs|horas)`;
const horaCerta = (h, m) => (Number(h) < 24 && Number(m || 0) < 60 ? `${String(Number(h)).padStart(2, '0')}:${m || '00'}` : '');

/**
 * A hora junto da data: "às 09h00", "HORÁRIO DA SESSÃO: 09h" logo depois, ou "ÀS 09:00 HORAS DO DIA ..." logo antes (no quadro
 * da capa, o rótulo da linha pode cair entre as duas: "ÀS 09h30min DO DIA | ABERTURA DAS PROPOSTAS: | 16/09/2026").
 */
function horaPerto(antes, depois) {
  const colada = depois.match(new RegExp(String.raw`^[\s,;.\-–]*(?:\([^)]{3,20}\)[\s,]*)?(?:in[ií]cio|[àa]s|a partir das?)?[\s:]*${HORA}`, 'i'));
  if (colada) return horaCerta(colada[1], colada[2]);
  const previa = antes.match(new RegExp(String.raw`${HORA}\s*(?:min(?:utos)?|h|hs|horas)?\.?,?\s*(?:do|no)?\s*dia\s*(?:[a-zà-ú][a-zà-ú\s]{4,60}:\s*)?$`, 'i'));
  if (previa) return horaCerta(previa[1], previa[2]);
  const rotulo = depois.slice(0, 140).match(new RegExp(String.raw`^[^0-9]{0,60}hor[aá]rio[^0-9]{0,60}${HORA}`, 'i'));
  return rotulo ? horaCerta(rotulo[1], rotulo[2]) : '';
}

/** Quanto a data parece ser a da disputa, pelo que está escrito logo antes dela. */
function notaDaData(antes, hora, ano, anoPregao) {
  const perto = sem(antes.slice(-110));
  const colado = sem(antes.slice(-45));
  let n = hora ? 2 : 0;
  if (/(data|dia|inicio|abertura|horario)[^.;]{0,45}(sessao|disputa|lances|pregao)/.test(perto)) n += 6;
  else if (/sessao publica|sessao eletronica|disputa|sera realizad|realizara|fara realizar|realizar-se/.test(perto)) n += 5;
  else if (/abertura/.test(perto)) n += 3;
  if (/(termino|final|encerramento|limite|ate o dia|ate as|ate)[^.;]{0,60}$/.test(colado)) n -= 3;
  if (
    /(publicac|publicad|publique|\blei\b|decreto|portaria|resolucao|normativa|assina|vigencia|validade|orcamento|atualiza|impugna|esclarec|retirada|emissao)[^.;]{0,25}$/.test(
      colado,
    )
  )
    n -= 7;
  if (anoPregao && ano < anoPregao) n -= 6;
  if (anoPregao && ano > anoPregao + 1) n -= 6;
  return n;
}

function dataDoTexto(t, anoPregao) {
  let melhor = null;
  for (const m of t.matchAll(RE_DATA)) {
    const dia = Number(m[1] || m[4]);
    const mes = m[2] ? Number(m[2]) : MESES.indexOf(sem(m[5])) + 1;
    const a = m[3] || m[6];
    const ano = a.length === 2 ? 2000 + Number(a) : Number(a);
    if (!(dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12 && ano >= 2020 && ano <= 2100)) continue;
    const antes = t.slice(Math.max(0, m.index - 140), m.index);
    const hora = horaPerto(antes, t.slice(m.index + m[0].length, m.index + m[0].length + 160));
    const nota = notaDaData(antes, hora, ano, anoPregao);
    if (nota >= 4 && (!melhor || nota > melhor.nota)) melhor = { nota, hora, data: `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}` };
  }
  return { data: melhor?.data || '', hora: melhor?.hora || '' };
}

// ---------------------------------------------------------------- órgão, CNPJ e portal

const PARADAS_ORGAO = new Set(
  'pc fl fls folha folhas cnpj cgc estado mg rua av avenida praca paco tel telefone fone cep edital pregao processo termo anexo email e-mail secretaria setor departamento objeto aquisicao contratacao registro licitacao aviso ata exercicio prestacao fornecimento para pelo pela realizara realiza torna divisao diretoria gerencia comissao gabinete coordenadoria superintendencia assessoria procuradoria'.split(
    ' ',
  ),
);
const LIGA = new Set(['de', 'da', 'do', 'das', 'dos', 'e', "d'"]);

/** Nome do órgão no texto: as palavras com inicial maiúscula depois de "Prefeitura Municipal de", "Câmara...", "Município de"... */
export function orgaoDoTexto(texto) {
  const t = umaLinha(texto);
  const re = /\b(prefeitura(?: municipal)? de|c[aâ]mara(?: municipal)? de|munic[ií]pio de|serv[ií]?[cç]o aut[oô]nomo de [aá]gua e esgoto de|cons[oó]rcio)\s+/gi;
  for (const m of t.matchAll(re)) {
    const tokens = t.slice(m.index + m[0].length).split(' ');
    const nome = [];
    for (const tk of tokens.slice(0, 8)) {
      const limpo = tk.replace(/[.,;:()\-–—/_]+$/, '');
      const chave = sem(limpo).replace(/[^a-z'-]/g, '');
      if (!limpo || PARADAS_ORGAO.has(chave) || /\d/.test(limpo)) break;
      if (LIGA.has(chave)) nome.push(limpo.toLowerCase());
      else if (/^[A-ZÀ-Ú]/.test(limpo)) nome.push(limpo.replace(/[-/](MG|RJ|SP|ES)$/i, ''));
      else break;
      if (limpo !== tk || /[-/](MG|RJ|SP|ES)$/i.test(limpo)) break; // a palavra terminava com pontuação ou com o estado
    }
    while (nome.length && LIGA.has(sem(nome[nome.length - 1]))) nome.pop();
    if (!nome.length) continue;
    const tipo = sem(m[1]);
    const prefixo = /^(munic|prefeitura)/.test(tipo) ? 'Prefeitura Municipal de' : /^camara/.test(tipo) ? 'Câmara Municipal de' : tituloOrgao(m[1]);
    return tituloOrgao(`${prefixo} ${nome.join(' ')}`.toUpperCase());
  }
  return '';
}

/** "PREFEITURA MUNICIPAL DE ASTOLFO DUTRA" → "Prefeitura Municipal de Astolfo Dutra" */
export function tituloOrgao(s) {
  const t = umaLinha(s).replace(/\s+([,.;:])/g, '$1');
  if (t !== t.toUpperCase()) return t.charAt(0).toUpperCase() + t.slice(1);
  return t
    .toLowerCase()
    .replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase())
    .replace(/\b(Saae|Mg)\b/g, (m) => m.toUpperCase());
}

/** CNPJ com os dígitos verificadores certos (só números). */
export function cnpjValido(c) {
  const d = String(c || '').replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n) => {
    let soma = 0;
    for (let i = 0, peso = n - 7; i < n; i++) {
      soma += Number(d[i]) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

/** CNPJ do órgão: o que mais aparece no começo do documento (papel timbrado); o da própria Ágil não conta. */
function cnpjDoTexto(t) {
  const conta = new Map();
  for (const m of t.matchAll(/(?<!\d)(\d{2})\s?\.\s?(\d{3})\s?\.\s?(\d{3})\s?[/-]\s?(\d{4})\s?[-.]\s?(\d{2})(?!\d)/g)) {
    const c = m.slice(1).join('');
    if (cnpjValido(c) && !c.startsWith(RAIZ_AGIL)) conta.set(c, (conta.get(c) || 0) + 1);
  }
  return [...conta].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

const PORTAIS = [
  [/amm\s?licita/i, 'AMM Licita'],
  [/licitar\s?digital/i, 'Licitar Digital'],
  [/portal\s?de\s?compras\s?p[uú]blicas/i, 'Portal de Compras Públicas'],
  [/compras\.gov\.br|comprasnet|gov\.br\/compras/i, 'Compras.gov.br'],
  [/licitanet/i, 'Licitanet'],
  [/\bbll(?:\s?compras)?\b|bllcompras/i, 'BLL Compras'],
  [/\bbnc\b|bnccompras/i, 'BNC'],
  [/bbmnet/i, 'BBMNET'],
  [/licita[cç][oõ]es-e\b/i, 'Licitações-e (BB)'],
];
/** O portal da disputa: o primeiro que o documento cita. */
function portalDoTexto(t) {
  const achados = PORTAIS.map(([re, nome]) => ({ nome, pos: t.search(re) })).filter((x) => x.pos >= 0);
  return achados.sort((a, b) => a.pos - b.pos)[0]?.nome || '';
}

/**
 * O número da compra no Compras.gov.br, com o código do órgão na frente: "Nº da Contratação: 999767 – 190/2026" vira
 * "999767-190/2026". Só com o código ("UASG 999767"), devolve o código.
 */
function compraNoGov(t) {
  const m = t.match(/\b(?:uasg|contrata[cç][aã]o|compras)\b[^\d]{0,40}(\d{6})\s*[-–]\s*(\d{1,5})\s*\/\s*(20\d{2})(?!\d)/i);
  return m ? `${m[1]}-${numeroAno(m[2], m[3])}` : t.match(/\buasg\b[^\d]{0,12}(\d{6})(?!\d)/i)?.[1] || '';
}

// ---------------------------------------------------------------- tudo junto

/**
 * Os dados do pregão no texto. O começo do documento manda; o que faltar ali (há edital que só diz o processo na minuta do
 * contrato) é procurado no documento inteiro.
 * @param {string} inicio  texto das primeiras páginas
 * @param {string} [todo]  texto do documento inteiro
 * @returns {{ orgao: string, cnpj: string, modalidade: string, pregao: string, processo: string, data: string, hora: string, portal: string, idPortal: string, gov: string }}
 */
export function dadosDoTexto(inicio, todo = '') {
  const t = umaLinha(inicio);
  const resto = umaLinha(todo);
  let { modalidade, pregao } = modalidadeDoTexto(t);
  if (!pregao && resto) ({ modalidade, pregao } = modalidadeDoTexto(resto));
  const processo = processoDoTexto(t) || (resto ? processoDoTexto(resto, true) : '');
  const ano = Number((pregao || processo).split('/')[1]) || 0;
  let quando = dataDoTexto(t, ano);
  if (!quando.data && resto) quando = dataDoTexto(resto, ano);
  return {
    orgao: orgaoDoTexto(t) || orgaoDoTexto(resto),
    cnpj: cnpjDoTexto(t) || cnpjDoTexto(resto),
    modalidade,
    pregao,
    processo,
    ...quando,
    portal: portalDoTexto(t) || portalDoTexto(resto),
    idPortal: `${t} ${resto}`.match(/(?:ammlicita\.org\.br|licitardigital\.com\.br)\/pesquisa\/(\d{4,7})(?!\d)/i)?.[1] || '',
    gov: compraNoGov(t) || compraNoGov(resto),
  };
}

/** O documento é o edital ou só o termo de referência? Pelo que está escrito primeiro. */
export function tipoDoDocumento(inicio) {
  const t = sem(inicio).slice(0, 6000);
  const em = (re) => {
    const i = t.search(re);
    return i < 0 ? Infinity : i;
  };
  const termo = em(/termo de referencia|especificacao do objeto|projeto basico|mapa de precos/);
  const edital = em(
    /\bedital\b|aviso de (?:licitacao|contratacao|dispensa)|torna(?:-se)? publico|(?:pregao|dispensa|concorrencia)[a-z ]{0,40}n?[º°o. ]{0,4}\d{1,4}\/20\d\d/,
  );
  if (edital === Infinity && termo === Infinity) return 'arquivo';
  return edital < termo ? 'edital' : 'termo';
}

// ---------------------------------------------------------------- total que o documento informa

const RE_TOTAL = [
  // "Total Geral ==> 395.874,65"
  /\btotal\s+geral[^\d\n]{0,25}(\d{1,3}(?:\.\d{3})*,\d{2})/gi,
  // última linha da tabela: "VALOR TOTAL ESTIMADO 4.200,00"
  /\btotal\s+(?:(?:estimado|global|m[aá]ximo)\s+)+[^\d\n]{0,14}(\d{1,3}(?:\.\d{3})*,\d{2})/gi,
  // "O custo estimado total da contratação é de R$ 2.688.099,30", "O valor global estimado da contratação é de R$ ..."
  /\b(?:valor|custo|or[cç]amento)\s+(?:(?:total|global|m[aá]ximo|estimado|previsto|da|do)\s+){1,4}[^.;\d]{0,80}?R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/gi,
];
/** Totais estimados que o documento informa para a contratação toda, do maior para o menor. */
export function totaisDeclarados(texto) {
  const t = umaLinha(texto);
  const out = new Set();
  for (const re of RE_TOTAL)
    for (const m of t.matchAll(re)) {
      // "itens cujo valor total estimado não ultrapasse R$ 80.000,00" é regra, não o total da contratação; o do lote é parcial
      if (/ultrapass|superior|inferior|at[eé]\s+r\$|acima|limit|multa|garantia|capital|patrim[oô]nio|\blote\b|\bitem\b/i.test(m[0])) continue;
      out.add(Number(m[1].replace(/\./g, '').replace(',', '.')));
    }
  return [...out].filter((v) => v > 0).sort((a, b) => b - a);
}

/**
 * A soma dos itens lidos bate com o total que o documento informa?
 * @returns {null | { bate: boolean, declarado: number, soma: number }}  null quando não dá para saber
 */
export function conferirTotal(itens, declarados) {
  if (!declarados?.length || !itens.length || itens.some((i) => i.valorUnit == null || i.quantidade == null)) return null;
  const centavos = (v) => Math.round(v * 100) / 100;
  const soma = centavos(itens.reduce((s, i) => s + i.valorUnit * i.quantidade, 0));
  // pela coluna do total: há item em que a quantidade × o valor não fecha no próprio documento
  const somaLinhas = itens.every((i) => i.valorTotal != null) ? centavos(itens.reduce((s, i) => s + i.valorTotal, 0)) : soma;
  // o documento arredonda item a item: aceita até 1 centavo por item (e, no mínimo, 1 real)
  const folga = Math.max(1, itens.length * 0.01);
  const distancia = (d) => Math.min(Math.abs(d - soma), Math.abs(d - somaLinhas));
  // o mesmo documento pode trazer mais de um total (dois com um centavo de diferença, o de um lote): vale o mais perto da soma
  const perto = [...declarados].sort((a, b) => distancia(a) - distancia(b))[0];
  // muito menor que a soma: é o valor de outra coisa (o capital mínimo, uma multa), e não o total da lista
  return perto < soma / 4 ? null : { bate: distancia(perto) <= folga, declarado: perto, soma };
}
