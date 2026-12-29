// Lê os pedidos que os órgãos mandam por e-mail (PDF passado pelo pdftotext -layout): AF/AS e Solicitação de
// Empenho (SiplanWeb), Ordem de Fornecimento (INFOSOFT e outros), Ordem de Compra, Requisição, Nota de Autorização de
// Fornecimento (NAF), Autorização de Empenho, Solicitação de Fornecimento, Nota de Empenho e parecidos.
// Guarda só o que serve para a central: órgão, documento, processo, ata, empenho, prazo, itens e o que o órgão pede
// na nota. Nome, CPF e assinatura de servidor, dados bancários e e-mails ficam de fora.
const AGIL = /51\.?328\.?978\/?0001-?18|51328978000118|[ÁA]GIL\s+CM/i;
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const semAcento = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const espaco = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
const soDigitos = (s) => String(s || '').replace(/\D/g, '');

/** "9.000,0000" → 9000 */
export const numero = (s) => {
  const t = String(s || '').trim();
  if (!t) return NaN;
  return Number(t.replace(/\./g, '').replace(',', '.'));
};

/** "27/08/2026", "17/6/2026", "20 de Agosto de 2026" ou "16-09-2026" → "2026-08-27" */
export function dataIso(s) {
  const t = semAcento(s).toLowerCase();
  let m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = t.match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/);
  if (m && MESES.includes(m[2])) return `${m[3]}-${String(MESES.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = t.match(/(?<!\d)(\d{1,2})-(\d{1,2})-(\d{4})(?!\d)/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}
const maisDias = (iso, n) => (iso ? new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10) : '');
const numAno = (n, a) => `${Number(n)}/${a}`;

const TIPOS = [
  [/Solicita[çc][ãa]o\s+de\s+Empenho/i, 'SE', 'Solicitação de empenho'],
  [/Autoriza[çc][ãa]o\s+de\s+(?:Fornecimento|Compra|Servi[çc]o)/i, 'AF', 'Autorização de fornecimento'],
  [/ORDEM\s+DE\s+COMPRA/i, 'OC', 'Ordem de compra'],
  [/ORDEM\s+DE\s+FORNECIMENTO/i, 'OF', 'Ordem de fornecimento'],
  [/ORDEM\s+DE\s+SERVI[ÇC]O/i, 'OS', 'Ordem de serviço'],
  [/REQUISI[ÇC][ÃA]O/i, 'Requisição', 'Requisição'],
  [/NOTA\s+DE\s+EMPENHO/i, 'Empenho', 'Nota de empenho'],
];
// modelos com título próprio: valem quando o título está no alto do documento (as palavras acima aparecem em qualquer canto)
const TITULOS = [
  [/NOTA\s+DE\s+AUTORIZA[ÇC][ÃA]O\s+DE\s+FORNECIMENTO/i, 'NAF', 'Nota de autorização de fornecimento'],
  [/(?:^|\n)\s*Autoriza[çc][ãa]o\s+de\s+Empenho\s*\n/i, 'AE', 'Autorização de empenho'],
  [/SOLICITA[ÇC][ÃA]O\s+DE\s+FORNECIMENTO/i, 'SF', 'Solicitação de fornecimento'],
  [/Nota\s+(?:de\s+)?Empenho\s*(?:\n|-\s*(?:Ordin|Global|Estim))/i, 'Empenho', 'Nota de empenho'],
];
/** O tipo do documento: o modelo com título próprio, o primeiro título do alto da página ou, por último, a palavra em qualquer canto */
function tipoDe(T) {
  const alto = T.split('\n').slice(0, 14).join('\n');
  const proprio = TITULOS.find(([re]) => re.test(alto));
  if (proprio) return proprio;
  const noAlto = TIPOS.map((t) => ({ t, at: alto.search(t[0]) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)[0];
  return noAlto?.t || TIPOS.find(([re]) => re.test(T));
}
// valores: "1.234,56" ou "3,0900", mas não medidas coladas na descrição ("4,0MM", "1,5L")
const MONEY = /(?<![\w,.])(?:\d{1,3}(?:\.\d{3})+,\d+|\d+,\d+)(?![\w,])/g;
const UNIDADE =
  /^(UN|UND|UNID|UNIDA|UNIDADES?|UNI|CX|CXS|CAIXAS?|PCT|PCTS|PACOTES?|KG|LT|LITROS?|L|M|M2|M3|MT|MTS|METROS?|RL|ROLOS?|PC|PÇ|PCS|PE[ÇC]AS?|PAR|PARES|KITS?|FD|FARDOS?|GL|GAL[ÃA]O|GAL[ÕO]ES|SC|SACOS?|FR|FRASCOS?|TB|TUBOS?|POTES?|LATAS?|BALDES?|CARTELAS?|RESMAS?|BL|BLOCOS?|DZ|CT|CENTO|MILHEIRO|JG|JOGOS?|CJ|SV|SERVI[ÇC]OS?|BOBINAS?|VIDROS?|ENVELOPES?)\.?$/i;

const CABECALHOS = [
  /(PREFEITURA\s+MUNICIPAL\s+DE|C[ÂA]MARA\s+MUNICIPAL\s+DE|C[âa]mara\s+Municipal\s+de|Prefeitura\s+(?:Municipal\s+)?de|SAAE\s+DE|Serviço\s+Autônomo[^\n]*?de)\s*([A-ZÀ-Úa-zà-ú' ]*?)(?:\s{2,}|\(|,|$)/,
  /(MUNIC[ÍI]PIO\s+DE|Munic[íi]pio\s+de|Munic[íi]pio:)\s*([A-ZÀ-Úa-zà-ú' ]*?)(?:\s{2,}|\s+-|\(|,|$)/,
];
/** O órgão: pelo CNPJ (quando a central conhece), senão pelo cabeçalho */
function orgaoDe(linhas, cnpj, orgaos) {
  const conhecido = orgaos?.get?.(cnpj);
  if (conhecido) return conhecido;
  const alto = linhas.filter((l) => l.trim()).slice(0, 12);
  for (const re of CABECALHOS)
    for (let i = 0; i < alto.length; i++) {
      const m = alto[i].match(re);
      if (!m) continue;
      let nome = espaco(m[2]);
      if (!nome) nome = espaco((alto[i + 1] || '').trim().split(/\s{2,}/)[0]);
      const cidade = nome
        .toLowerCase()
        .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        .replace(/\s(De|Da|Do|Dos|Das)\s/g, (c) => c.toLowerCase());
      const tipo = /c[âa]mara/i.test(m[1]) ? 'Câmara Municipal' : /saae|aut[ôo]nomo/i.test(m[1]) ? 'SAAE' : 'Prefeitura Municipal';
      return { orgao: `${tipo} de ${cidade}`, cidade };
    }
  return { orgao: '', cidade: '' };
}

/** O cabeçalho da tabela de itens, em cada modelo */
const TABELA =
  /Quantitativo|DISCRIMINA[ÇC][ÃA]O\s+DO\s+MATERIAL|ITEM\s+ESPECIFICA[ÇC][ÃA]O|Item\s+C[óo]digo\s+Descri|Lote\s+Item\s+Und|Item\s+Descri[çc][ãa]o|[ÍI]TEM\s+QTDE|Item\s+Lote\s+(?:C[óo]digo\s+)?Especifica|Item\s+Quantidade\s+Unid|QTDE\s+UNID\s+DISCRIMINA|[ÍI]TEM\s+QUANTIDADE\s+U\/E|Descri[çc][ãa]o\s+do\s+Material\s*\/\s*Servi[çc]o\s+UND/i;
const COLUNAS = /^\s*(Quantidade|Quant\.|Qtde|C[óo]digo|Item|Lote)(?:\s.*)?\b(Unit|Total|Descri|Produto)/i;
/** Onde os itens acabam */
const FIM_ITENS =
  /^\s*(Total\s+[\d.]+,\d{2}\s*$|TOTAL\s+BRUTO|Total\s+Geral|VALOR\s+TOTAL\s+DA|Valor\s+Total\s*:|N[º°o]\s+do\s+Empenho|Autorizado\s+o\s+Fornecimento|Valor\s*\.{3,}|Solicita[çc][ãa]o\s+de\s+Empenho\s*$|As\s+informa[çc][õo]es\s+a\s+seguir|Solicita[çc][ãa]o:\s*\d+\s|Demonstra[çc][ãa]o\s+da\s+Dota|Valor\s+Anulado)/i;
/** O rodapé da página: os itens seguem na página seguinte */
const RODAPE =
  /^\s*(Autorizo\s+(?:a\s+Entrega|Fornecimento)|SiplanWeb|Powered\s+by|Copyright|Recebi\(emos\)|Prazo\s+de\s+Entrega\/Execu|REQUISI[ÇC][ÃA]O\s+N[º°o]\s*:)/i;

/** Números que o PDF espalhou ("2 0 , 1 0 0 0") e o total com ponto no lugar da vírgula ("39,9400   39.94") */
const arrumarNumeros = (l) =>
  l
    .replace(/(?<=\s{2})\d(?: [\d.,]){3,}(?=\s{2}|\s*$)/g, (m) => (m.includes(',') ? m.replace(/ /g, '').padEnd(m.length) : m))
    .replace(/(\d,\d{2,}\s{2,}\d+)\.(\d{2})\s*$/, '$1,$2');

/**
 * As linhas da tabela de itens, somando as páginas (sem o cabeçalho e o rodapé que se repetem em cada uma), e onde cada
 * página começa
 */
function linhasDosItens(texto) {
  const paginas = texto.split('\f').map((p) => p.split('\n').map(arrumarNumeros));
  const igual = (l) => espaco(l).replace(/\d+\s*(?:\/|de)\s*\d+$/, '');
  const topo = new Set();
  const bloco = [];
  const quebras = [];
  let achou = false;
  for (const linhas of paginas) {
    let de = linhas.findIndex((l) => TABELA.test(l));
    if (de < 0) {
      if (!achou) continue;
      // continuação sem a tabela: pula o cabeçalho do documento, repetido no alto da página
      de = linhas.slice(0, 30).reduce((ult, l, i) => (l.trim() && topo.has(igual(l)) ? i : ult), -1);
    } else if (!achou) for (const l of linhas.slice(0, de)) if (l.trim()) topo.add(igual(l));
    achou = true;
    quebras.push(bloco.length);
    let i = de + 1;
    const colunas = linhas.slice(i, i + 4).findIndex((l) => COLUNAS.test(l));
    if (colunas >= 0 && linhas.slice(i, i + colunas).every((l) => !l.trim())) i += colunas;
    while (i < linhas.length && COLUNAS.test(linhas[i])) i++;
    for (; i < linhas.length; i++) {
      if (FIM_ITENS.test(linhas[i])) return { bloco, quebras };
      if (RODAPE.test(linhas[i])) break;
      bloco.push(linhas[i]);
    }
  }
  return { bloco, quebras };
}

/** Os itens: cada linha com unitário e total (e a quantidade que fecha a conta) e a descrição em volta */
function itensDe(texto) {
  const { bloco, quebras } = linhasDosItens(texto);
  const contas = [];
  bloco.forEach((l, i) => {
    const nums = [...l.matchAll(MONEY)].map((m) => ({ t: m[0], v: numero(m[0]), at: m.index }));
    // o total sem centavos ("6   UNID.   18,0000   0,00   108"): só quando a conta com a quantidade fecha
    const cheio = l.match(/\s{2,}(\d+)\s*$/);
    const inteiros = (ate) => [...l.slice(0, ate).matchAll(/(?<=\s{2})\d+(?=\s{2})/g)].map((q) => Number(q[0]));
    if (cheio && nums.some((u) => inteiros(u.at).some((q) => Math.abs(q * u.v - Number(cheio[1])) < 0.005)))
      nums.push({ t: cheio[1], v: Number(cheio[1]), at: l.lastIndexOf(cheio[1]) });
    if (nums.length < 2) return;
    const total = nums[nums.length - 1];
    if (!(total.v > 0) || l.slice(total.at + total.t.length).trim()) return;
    let unit = null;
    let qtd = null;
    for (let u = nums.length - 2; u >= 0 && !qtd; u--) {
      if (!(nums[u].v > 0)) continue;
      for (let q = 0; q < nums.length - 1; q++) {
        if (q === u) continue;
        if (Math.abs(nums[q].v * nums[u].v - total.v) <= Math.max(0.02, total.v * 0.0005)) {
          unit = nums[u];
          qtd = nums[q];
          break;
        }
      }
    }
    if (!unit) {
      unit = nums
        .slice(0, -1)
        .reverse()
        .find((n) => n.v > 0);
      if (!unit) return;
      // a quantidade na linha de baixo (Dom Silvério) ou a conta
      const vizinha = [bloco[i + 1], bloco[i - 1]].map((x) => String(x || '').match(/(\d+,\d+)\s*$/)).find(Boolean);
      const v = vizinha ? numero(vizinha[1]) : NaN;
      qtd = { v: v > 0 && Math.abs(v * unit.v - total.v) <= 0.05 ? v : Math.round((total.v / unit.v) * 10000) / 10000 };
    }
    contas.push({
      i,
      qtd: qtd.v,
      unit: unit.v,
      total: total.v,
      corte: Math.min(...nums.filter((n) => n !== total).map((n) => n.at)),
      usados: [qtd, unit, total].filter((n) => n.at >= 0),
    });
  });
  if (!contas.length) return [];
  // "38508 - PANELA...": a linha que abre o item, com os números nela ou numa linha adiante (Ubá, Educação)
  const abre = (l) => /^\s*\d{3,6}\s+-\s+\S/.test(l);
  const porCodigo = bloco.filter(abre).length >= contas.length;
  // descrição em volta da linha (SiplanWeb) ou começando nela (INFOSOFT, Ubá, Dom Silvério)
  const centrada = porCodigo || (contas[0].i > 0 && bloco.slice(0, contas[0].i).some((l) => /[A-Za-zÀ-ú]{3,}/.test(l)));
  // sem "Marca:" nem linha em branco entre os itens, a linha dos números fica no meio da descrição (São Pedro dos Ferros,
  // Itaobim): tantas linhas acima quanto abaixo; na dúvida de uma linha, vale a que abre com título em maiúsculas
  const ehMarca = (l) => /^\s*Marca\s*:/i.test(l);
  const titulo = (l) => /^\s*[A-ZÀ-Ú][A-ZÀ-Ú\d.,:;()/"'-]*(?:\s+[A-ZÀ-Ú\d][A-ZÀ-Ú\d.,:;()/"'-]*)+/.test(l || '');
  const fimPeloMeio = [];
  if (centrada)
    contas.forEach((c, k) => {
      const prox = contas[k + 1];
      if (!prox) return;
      // a página virou entre os dois: o resto do item vai até o primeiro título da página nova
      const quebra = quebras.find((q) => q > c.i && q <= prox.i);
      if (quebra !== undefined) {
        const t = bloco.slice(quebra, prox.i + 1).findIndex(titulo);
        fimPeloMeio[k] = quebra + Math.max(0, t) - 1;
        return;
      }
      const acima = Math.max(0, c.i - (k ? fimPeloMeio[k - 1] + 1 : 0));
      const nota = (fim) =>
        (titulo(bloco[fim + 1]) ? (titulo(bloco[fim]) ? 1 : 2) : 0) + (/[.;]\s*$/.test(bloco[fim]) ? 1 : 0) - Math.abs(fim - c.i - acima) * 0.6;
      const opcoes = [0, 1, -1].map((d) => Math.min(prox.i - 1, Math.max(c.i, c.i + acima + d)));
      fimPeloMeio[k] = opcoes.reduce((m, f) => (nota(f) > nota(m) ? f : m));
    });
  return contas.map((c, k) => {
    const ant = contas[k - 1];
    const prox = contas[k + 1];
    let de = ant ? ant.i + 1 : 0;
    let ate = prox ? prox.i - 1 : bloco.length - 1;
    if (centrada) {
      // entre dois itens, o corte é a linha "Marca:", senão a linha em branco, senão o meio
      if (ant) {
        const seg = bloco.slice(ant.i + 1, c.i);
        const inicio = abre(bloco[c.i]) ? seg.length : seg.findIndex(abre);
        const marca = seg.findIndex(ehMarca);
        const branca = seg
          .map((l, j) => (l.trim() ? -1 : j))
          .filter((j) => j >= 0)
          .pop();
        if (inicio >= 0) de = ant.i + 1 + inicio;
        else de = marca >= 0 ? ant.i + 2 + marca : branca !== undefined ? ant.i + 2 + branca : fimPeloMeio[k - 1] + 1;
      }
      if (prox) {
        const seg = bloco.slice(c.i + 1, prox.i);
        const inicio = abre(bloco[prox.i]) ? seg.length : seg.findIndex(abre);
        const marca = seg.findIndex(ehMarca);
        const branca = seg.findIndex((l) => !l.trim());
        if (inicio >= 0) ate = c.i + inicio;
        else ate = marca >= 0 ? c.i + 1 + marca : branca >= 0 ? c.i + branca : fimPeloMeio[k];
      }
    } else de = c.i;
    const linhasItem = bloco.slice(de, ate + 1);
    let marca = '';
    const partes = [];
    for (const [j, l0] of linhasItem.entries()) {
      const ehConta = de + j === c.i;
      // na linha da conta: a descrição vem antes dos números (corta neles) ou no meio deles (SiplanWeb: tira os números)
      const antes = l0.slice(0, c.corte);
      const semNumeros = () => c.usados.reduce((x, n) => x.slice(0, n.at) + ' '.repeat(n.t.length) + x.slice(n.at + n.t.length), l0);
      let l = !ehConta ? l0 : /[A-Za-zÀ-ú]{3,}/.test(antes) ? antes : semNumeros();
      const mm = l.match(/Marca\s*:\s*(.*?)(?:\s{2,}|$)/i);
      if (mm) {
        marca = espaco(mm[1]).replace(/\s*-\s*$/, '');
        l = l.slice(0, mm.index);
      }
      if (/^\s*(Modelo|Fabricante)\s*:|^\s*Especifica[çc][ãa]o\s*:\s*$/i.test(l)) continue;
      const celulas = l
        .trim()
        .split(/\s{2,}/)
        .filter((x) => x && !/^[\d.,/\s-]+$/.test(x) && !UNIDADE.test(x.trim()));
      if (!celulas.length) continue;
      // na linha da conta fica a célula mais longa (a descrição); as outras são código, unidade e marca
      const texto = ehConta && celulas.length > 1 ? celulas.reduce((a, b) => (b.length > a.length ? b : a)) : celulas.join(' ');
      partes.push(texto.replace(/^(\d{3,}\s*-?\s*)+/, '').replace(/\s+\d+,\d+\s*$/, ''));
    }
    const celulasConta = bloco[c.i].trim().split(/\s{2,}/);
    // a palavra logo antes da quantidade ("...27,6 CM, unidade   100,0000")
    const antesDaConta = bloco[c.i].slice(0, c.corte).match(/(\S+)\s*$/)?.[1] || '';
    const un = (
      celulasConta.find((x) => UNIDADE.test(x.trim())) ||
      (UNIDADE.test(antesDaConta) && antesDaConta) ||
      celulasConta
        .map((x) => x.trim().split(/\s+/))
        .find((ws) => ws.length <= 3 && ws.some((w) => UNIDADE.test(w) && w.length > 1))
        ?.find((w) => UNIDADE.test(w)) ||
      linhasItem
        .join('  ')
        .split(/\s+/)
        .find((x) => UNIDADE.test(x.trim()) && x.trim().length > 1) ||
      ''
    )
      .toUpperCase()
      .replace(/\.$/, '');
    return {
      descricao: espaco(partes.join(' '))
        .replace(/^[-–:\s]+/, '')
        .replace(/[\s\-–:]+$/, ''),
      un,
      quantidade: c.qtd,
      unitario: c.unit,
      total: c.total,
      ...(marca ? { marca } : {}),
    };
  });
}

/** O que o órgão pede na nota fiscal (e no pagamento) */
function exigenciasDe(texto, extra, campos) {
  const out = [];
  const add = (s) => {
    const t = espaco(s).replace(/\s*:\s*$/, '');
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  };
  let m = texto.match(/FAVOR\s+INCLUIR\s+NA\s+NOTA:?\s*([\s\S]*?)(?:SiplanWeb|Powered|Impresso|$)/i);
  if (m) {
    const itens = [];
    for (const l of m[1].split('\n').map(espaco)) {
      if (!l) continue;
      if (l.length > 40 || itens.length >= 6) break;
      itens.push(l.toLowerCase().replace(/\s+(de|da|do|das|dos)$/, '')); // "SECRETARIA DE" com o espaço em branco
    }
    if (itens.length) add(`Incluir na nota: ${itens.join(', ')}`);
  }
  m = texto.match(/(Favor\s+Informar\s+nas\s+Notas\s+Fiscais[^.]*\.)/i);
  if (m) add(m[1]);
  m = texto.match(/(A\(s\)\s*Nota\(s\)\s*Fiscal\(is\)[\s\S]*?Empenho\.)/i);
  if (m) add(m[1]);
  if (/DADOS\s+OBRIGAT[ÓO]RIOS\s+NA\s+NOTA\s+FISCAL/i.test(texto))
    add(
      `Na nota: processo ${campos.processo || '—'}${campos.modalidade ? `, ${campos.modalidade}` : ''} e nº da ${campos.documento.tipo} ${campos.documento.numero}`,
    );
  for (const mm of texto.matchAll(/((?:Solicitamos|Pedimos|Favor)[^.\n]{0,160}?(?:nota\s+fiscal|notas\s+fiscais|NF)[^.\n]{0,160}\.)/gi)) add(mm[1]);
  // no e-mail: as frases sobre a nota fiscal (o texto vem quebrado em linhas e com ">" das respostas)
  const corpo = espaco(
    String(extra || '')
      .split('\n')
      .map((l) => l.replace(/^[\s>]+/, ''))
      .join(' ')
      .replace(/\*/g, ' '),
  );
  for (const f0 of corpo.split(/(?<=[.!?])\s+|[()]/)) {
    const f = espaco(f0);
    if (f.length < 15 || f.length > 220 || /@|https?:|\d{4}-\d{4}/.test(f)) continue;
    if (!/notas?\s+(?:fisca(?:l|is)|ficais|totais)|\bNF\b/i.test(f)) continue;
    if (!/(constar|conste|colocar|informar|incluir|devem|dever[áa]|favor|solicit|pedimos|pe[çc]o|aceitaremos)/i.test(f)) continue;
    const gritado = f.replace(/[^A-Za-zÀ-ú]/g, '').length > 10 && f === f.toUpperCase();
    add(gritado ? f.charAt(0) + f.slice(1).toLowerCase() : f);
  }
  m = texto.match(/Condi[çc][ãa]o\s+de\s+Pagamento\s*\.*:\s*([^\n]+)/i);
  if (m) add(`Pagamento: ${espaco(m[1])}`);
  return out.slice(0, 6);
}

/**
 * Lê um pedido. Devolve null quando o texto não é um pedido para a AGIL (cotação, edital, notificação...).
 * @param {string} texto  saída do pdftotext -layout
 * @param {{ orgaos?: Map<string, { orgao: string, cidade: string }>, extra?: string }} [opcoes]
 *        orgaos: CNPJ (só números) → nome; extra: o texto do e-mail (para as exigências)
 */
export function lerPedido(texto, { orgaos, extra = '' } = {}) {
  const paginado = String(texto || '').replace(/\r/g, '');
  const T = paginado.replace(/\f/g, '\n');
  if (!AGIL.test(T) || ATA_DA_SESSAO.test(T.slice(0, 1200))) return null;
  const tipo = tipoDe(T);
  if (!tipo) return null;
  const linhas = T.split('\n');
  const cnpjs = [...T.matchAll(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g)].map((m) => soDigitos(m[0])).filter((c) => c !== '51328978000118' && !/^0+$/.test(c));
  const cnpj = cnpjs[0] || '';
  const { orgao, cidade } = orgaoDe(linhas, cnpj, orgaos);
  const pega = (...res) => {
    for (const re of res) {
      const m = T.match(re);
      if (m) return m;
    }
    return null;
  };

  let numeroDoc = '';
  let data = '';
  let parte = 1;
  let m;
  if (tipo[1] === 'SE' && (m = T.match(/SE\s+Data\s+SE[^\n]*\n[^\n]*?(\d+\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})/i))) [numeroDoc, data] = [m[1], dataIso(m[2])];
  if (tipo[1] === 'AF' && (m = T.match(/AF\/AS\s+Data\s+AF\/AS[^\n]*\n[^\n]*?(\d{2,})\s+(\d{2}\/\d{2}\/\d{4})/i))) {
    [numeroDoc, data] = [m[1], dataIso(m[2])];
    parte = Number(m[1]) || 1;
  }
  if ((m = T.match(/ORDEM\s+DE\s+COMPRA\s+N[º°o]?\.?\s*:?\s*(\d+\/\d{4})/i))) numeroDoc = m[1];
  if ((m = T.match(/N[º°o]\s*O\.F\.\s*(\d+)/i))) numeroDoc = m[1];
  if (!numeroDoc && (m = T.match(/ORDEM\s+DE\s+FORNECIMENTO\s+(\d+\/\d{4})/i))) numeroDoc = m[1];
  if (!numeroDoc && tipo[1] === 'Requisição' && (m = T.match(/REQUISI[ÇC][ÃA]O[^\n]*?N[º°o]?\.?\s*:?\s*(\d+(?:\/\d{4})?)/i))) numeroDoc = m[1];
  // número sem o ano (o ano vem da data): "ORDEM DE COMPRA NÚMERO: 123", "ORDEM DE COMPRA Nº: 100 - 1", "ORDEM DE
  // FORNECIMENTO Nº 4539", "Número da NAF: 001833 / 0001"
  const semAno = pega(
    /ORDEM\s+DE\s+COMPRA\s+N[ÚU]MERO\s*:\s*(\d+)/i,
    /N[úu]mero\s+da\s+NAF\s*:\s*(\d+)/i,
    /ORDEM\s+DE\s+COMPRA\s+N[º°o]\.?\s*:?\s*(\d+)(?=\s*-\s*\d|\s*(?:\n|DATA))/i,
    /ORDEM\s+DE\s+FORNECIMENTO\s+N[º°o]\.?\s*:?\s*(\d+)(?!\s*\/\s*\d)/i,
  );
  // "Autorização de Empenho  Nº 002708/2025  20/10/2025" e "SOLICITAÇÃO DE FORNECIMENTO  Nr.: 345/2025"
  if ((m = T.match(/Autoriza[çc][ãa]o\s+de\s+(?:Empenho|Fornecimento\s*\/\s*Execu[çc][ãa]o)\s*\n\s*N[º°o]\s*(\d+\/\d{4})(?:\s+(\d{2}\/\d{2}\/\d{4}))?/i)))
    [numeroDoc, data] = [m[1], dataIso(m[2])];
  if (tipo[1] === 'SF' && (m = T.match(/\bN(?:r|[º°o])\.?\s*:?\s*(\d+\/\d{4})/))) numeroDoc = m[1];
  if (tipo[1] === 'Empenho') {
    // "Número da NE / Cód. Conta / Data Empenho" e "Nota de Empenho - Ordinário   12.115   2.024"
    if ((m = T.match(/N[úu]mero\s+da\s+NE[\s\S]{0,400}?\n\s*(\d{4,})\s+\d+\s+(\d{2}\/\d{2}\/(\d{4}))/i)))
      [numeroDoc, data] = [`${m[1]}/${m[3]}`, dataIso(m[2])];
    else if ((m = T.match(/Nota\s+de\s+Empenho\s+-[^\n]*?\s{2,}([\d.]+)\s{2,}(\d)\.?(\d{3})\s*\n/i))) numeroDoc = `${soDigitos(m[1])}/${m[2]}${m[3]}`;
  }
  const comData = pega(
    /N[úu]mero\s+da\s+NAF[^\n]*?Data:\s*(\d{2}\/\d{2}\/\d{4})/i,
    /N[º°o]\s*EMPENHO\s*:[^\n]*?DATA:\s*(\d{2}\/\d{2}\/\d{4})/i,
    /Data\s+da\s+Solicita[çc][ãa]o\s*:\s*(\d{2}\/\d{2}\/\d{4})/i,
    /ORDEM\s+DE\s+COMPRA\s+N[º°o][\s\S]{0,400}?\bDATA\s*:\s*(\d{2}[/-]\d{2}[/-]\d{4})/i,
    /[A-Za-zÀ-ú],\s*(\d{2}\/\d{2}\/\d{4})\s+(?:hh|\d{2}):/,
    /Emiss[ãa]o:[^\n]*Requisi[çc][ãa]o[^\n]*\n\s*(\d{2}\/\d{2}\/\d{4})/i,
  );
  if (!data && comData) data = dataIso(comData[1]);
  if ((m = T.match(/Data\s+da\s+Ordem\s+de\s+Compra:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i))) data = dataIso(m[1]);
  if (!data && (m = T.match(/[A-Za-zÀ-ú]-?[A-Z]{2},\s*(\d{1,2}\s+de\s+[A-Za-zçÇ]+\s+de\s+\d{4})/))) data = dataIso(m[1]);
  if (!data) {
    const d = linhas
      .slice(0, 18)
      .join('\n')
      .match(/(\d{2}\/\d{2}\/\d{4})/);
    if (d) data = dataIso(d[1]);
  }
  if (!numeroDoc && semAno) numeroDoc = data ? `${semAno[1]}/${data.slice(0, 4)}` : semAno[1];

  const proc = pega(
    /Processo\s*N[º°o]\s*:?\s*(\d+)\s*\/\s*(\d{4})/i,
    /Processo\s*:\s*(\d+)\s*\/\s*(\d{4})/i,
    /Processo\s+de\s+Compra[\s\S]{0,200}?\n\s*(\d+)\/(\d{4})/i,
    /\bPRC\s+(\d+)\/(\d{4})/,
    /Pr\.?\s*Compra:\s*(\d+)\s*-\s*(\d{4})/i,
    /Processo\s+Administrativo\s*:\s*(\d+)\/(\d{4})/i,
    /\bProcesso\s{2,}(\d+)\/(\d{4})/i,
  );
  const processo = proc ? numAno(proc[1], proc[2]) : '';
  let modalidade = '';
  if ((m = T.match(/N[úu]m\.\s*Modalidade:\s*(\d+)\s+Modalidade:\s*\d+\s*-\s*(.+?)(?:\s{2,}|\n)/i)))
    modalidade = `${espaco(m[2])} ${m[1]}${proc ? `/${proc[2]}` : ''}`;
  else if ((m = T.match(/Modalidade:\s*(\d+\/\d{4})\s*-\s*([^\n]+?)\s*$/im))) modalidade = `${espaco(m[2])} ${m[1]}`;
  else if ((m = T.match(/LICITA[ÇC][ÃA]O:\s*(\d+)\s*\/\s*(\d{4})[^\n]*?MODALIDADE:\s*(?:PE-)?PREG[ÃA]O\s*(ELETR[ÔO]NICO)?/i)))
    modalidade = `${m[3] ? 'Pregão Eletrônico' : 'Pregão'} ${Number(m[1])}/${m[2]}`;
  else if ((m = T.match(/Preg[ãa]o\s+(?:Eletr[ôo]nico\s+)?(\d+\/\d{4})/i))) modalidade = `Pregão ${m[1]}`;
  else if ((m = T.match(/Modalidade:\s*([^\n]+?)\s{2,}Sequencial:\s*(\d+)\s*\/\s*(\d{4})/i)))
    modalidade = `${/preg/i.test(m[1]) ? 'Pregão Eletrônico' : espaco(m[1])} ${numAno(m[2], m[3])}`;
  else if ((m = T.match(/Preg[ãa]o\s+Eletr[ôo]nico\s+(?:\([\d./]+\)\s*)?(?:N[º°o]\s*)?(\d+)\s*\/\s*(\d{4})/i)))
    modalidade = `Pregão Eletrônico ${numAno(m[1], m[2])}`;
  else if ((m = T.match(/\bDispensa[^\n\d]{0,30}(\d+)\/(\d{4})/i))) modalidade = `Dispensa ${numAno(m[1], m[2])}`;
  const ataM = pega(
    /Ata\s+RP:\s*(\d+)\s*\/\s*(\d{4})/i,
    /\bAta:\s*(\d+)\/(\d{4})/i,
    /\bATA\s+(?:DE\s+REGISTRO\s+DE\s+PRE[ÇC]OS\s+)?(?:N[º°o]\s*)?(\d+)\/(\d{4})/i,
  );
  const empenho = new Set();
  for (const mm of T.matchAll(/(?:Empenhos?\s*(?:N[º°o])?\s*:?|N[º°o]\s+do\s+Empenho\s*:?)\s*(\d+\/\d{4})/gi)) empenho.add(numAno(...mm[1].split('/')));
  if ((m = T.match(/N[úu]mero\s+do\s+Empenho[^\n]*\n\s*(\d+\/\d{4})\s+(\d+\/\d{4})/i))) empenho.add(numAno(...m[2].split('/')));
  // uma AF para dois empenhos ou mais: um por linha, com a classificação da despesa ("5650/2024 - 3.3.90.30 - ...")
  if (/Empenhos\s+N[º°]/i.test(T)) for (const mm of T.matchAll(/^\s*(\d+\/\d{4})\s+-\s+\d\.\d\.\d{2}\.\d{2}\b/gm)) empenho.add(numAno(...mm[1].split('/')));
  // "Empenho: 003738 de 09/05/2025"; "Nº EMPENHO : 8025/Ordinaria" (o ano é o da ordem); a própria nota de empenho
  for (const mm of T.matchAll(/Empenho\s*:\s*(\d+)\s+de\s+\d{2}\/\d{2}\/(\d{4})/gi)) empenho.add(numAno(mm[1], mm[2]));
  if (data && (m = T.match(/N[º°o]\s*EMPENHO\s*:\s*(\d+)(?!\s*\/?\s*\d)/i))) empenho.add(numAno(m[1], data.slice(0, 4)));
  if (tipo[1] === 'Empenho' && /\//.test(numeroDoc)) empenho.add(numAno(...numeroDoc.split('/')));
  const refs = [];
  if ((m = T.match(/Ordem\s+de\s+Servi[çc]o\s*\/\s*Compra[^\n]*\n\s*(\d+\/\d{4})/i))) refs.push(numAno(...m[1].split('/')));
  const solic = T.match(/Solicita[çc][ãa]o\s+N[º°o]?\s*:?\s*(\d+\/\d{4})/i) || T.match(/Solicit[ãa]?[çc][ãa]o\s+de\s+Compras?\s*:\s*(\d+\s*\/\s*\d{4})/i);
  // quando o sistema da prefeitura imprimiu o documento: entre duas versões do mesmo pedido, vale a impressa por último
  const carimbo = T.match(/Emitido\s+em\s+(\d{2})\/(\d{2})\/(\d{4})\s+[àa]s\s+(\d{2}:\d{2}(?::\d{2})?)/i);
  const vig = {
    inicio: dataIso(T.match(/Vig[êe]ncia\s+Inicial\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1] || ''),
    fim: dataIso(T.match(/Vig[êe]ncia\s+Final\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1] || ''),
  };
  const setorM = pega(/Setor:\s*(?:[\d\s.]+-\s*)?([^\n]+?)\s*$/im, /UNIDADE\s*:\s*([^\n]+?)(?:\s{2,}|$)/m, /Unidade:\s*\d+\s*-\s*([^\n]+?)(?:\s{2,}|$)/m);
  let prazo = { texto: '', ate: '' };
  if ((m = T.match(/Prazo\s+de\s+entrega\s*\.*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i)) || (m = T.match(/Data\s+de\s+Entrega:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i)))
    prazo = { texto: m[1], ate: dataIso(m[1]) };
  else if ((m = T.match(/Prazo\s+de\s+Entrega\s*\.*:\s*(\d+)\s*Dias?([^\n]*)/i)))
    prazo = { texto: espaco(`${m[1]} dias${m[2]}`), ate: maisDias(data, Number(m[1])) };
  else if ((m = T.match(/Prazo\s+de\s+Entrega\/Execu[çc][ãa]o\s*:?\s*([1-9]\d*)\s*dia/i))) prazo = { texto: `${m[1]} dias`, ate: maisDias(data, Number(m[1])) };
  else if ((m = T.match(/Entregar\s+at[ée]\s+o\s+dia\s+(\d{1,2}\/\d{1,2}\/\d{4})/i))) prazo = { texto: m[1], ate: dataIso(m[1]) };
  const entregaM = pega(
    /Dados\s+para\s+entrega:\s*([^\n]+)/i,
    /LOCAL\s+DE\s+ENTREGA(?!\s*(?:DO|TOTAL))\s+([^\n]+)/i,
    /Local\s+de\s+entrega:(?![ \t]*Destino)[ \t]*([^\n]*[A-Za-zÀ-ú]{3}[^\n]*)/i,
  );
  const itens = itensDe(paginado);
  const totalM = pega(
    /TOTAL\s+L[IÍ]QUIDO\s+R\$\s*([\d.]+,\d{2})/i,
    /VALOR\s+TOTAL\s+DA\s+ORDEM[^\d\n]*([\d.]+,\d{2})/i,
    /Valor\s+Total\s+do\s+Empenho:\s*R\$\s*([\d.]+,\d{2})/i,
    /TOTAL\s+R\$\s*([\d.]+,\d{2})/i,
    /^\s*Total\s+([\d.]+,\d{2})\s*$/m,
    /Valor\s+Total\s+Pedido:\s*R\$\s*([\d.]+,\d{2})/i,
    /^\s*Total\s+Geral\s*:?\s*([\d.]+,\d{2})/im,
    /TOTAL\s+PEDIDO:[\s\S]{0,300}?R\$\s*([\d.]+,\d{2})/i,
    /Valor\s+Total\s*:\s*([\d.]+,\d{2})/i,
    /Valor\s+R\$\s+\(R\$\s*([\d.]+,\d{2})\)/i,
  );
  const total = totalM ? numero(totalM[1]) : Math.round(itens.reduce((s, it) => s + it.total, 0) * 100) / 100;
  const normal = (n) => (/\//.test(n) ? numAno(...n.split('/')) : String(Number(n) || n));
  const documento = { tipo: tipo[1], nome: tipo[2], numero: numeroDoc ? normal(numeroDoc) : [...empenho][0] || '' };
  // AF do SiplanWeb numera 000001, 000002... por empenho: o número que vai na nota é o do empenho
  if (documento.tipo === 'AF' && /^0*\d{1,2}$/.test(numeroDoc) && empenho.size) {
    documento.numero = [...empenho][0];
    // a segunda AF do mesmo empenho é outro pedido
    if (parte > 1) documento.parte = parte;
  }
  // Dom Silvério: "ORDEM DE FORNECIMENTO 000001/2026" é sequência; o número da ordem é o da "Ordem de Serviço / Compra"
  if (refs.length && (!numeroDoc || /^0*\d{1,2}\/\d{4}$/.test(numeroDoc))) documento.numero = refs[0];
  const campos = { processo, modalidade, documento };
  return {
    orgao,
    cnpj: cnpj ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '',
    cidade,
    documento,
    data,
    processo,
    modalidade,
    ata: ataM ? numAno(ataM[1], ataM[2]) : '',
    empenho: [...empenho],
    solicitacao: solic ? numAno(...solic[1].replace(/\s/g, '').split('/')) : '',
    refs,
    vigencia: vig.fim ? vig : null,
    setor: setorM ? espaco(setorM[1]).slice(0, 80) : '',
    prazo,
    entrega: entregaM ? espaco(entregaM[1]).slice(0, 120) : '',
    itens,
    total,
    exigencias: exigenciasDe(T, extra, campos),
    conferir: !itens.length || Math.abs(itens.reduce((s, it) => s + it.total, 0) - total) > 0.05,
    ...(carimbo ? { emitido: `${carimbo[3]}-${carimbo[2]}-${carimbo[1]} ${carimbo[4]}` } : {}),
  };
}

const ATA_DA_SESSAO = /\bATA\s+(?:DA\s+SESS[ÃA]O|DE\s+(?:REALIZA|SESS|DISPUTA|JULGAMENTO)|(?:D[OE]\s+)?PREG[ÃA]O)/i;
const DOC_CANCELAVEL =
  '(?:empenho|ordem\\s+de\\s+(?:compra|fornecimento|servi[çc]o)|pedido|autoriza[çc][ãa]o(?:\\s+de\\s+fornecimento)?|solicita[çc][ãa]o\\s+de\\s+empenho|\\b(?:AF|OF|OC|SE)\\b)';
// "o empenho foi cancelado", "fica cancelada a Ordem de Compra", "comunicamos a anulação do empenho"
const CANCELOU = [
  new RegExp(`${DOC_CANCELAVEL}[^.]{0,60}?\\b(?:foi|foram|est[áa]o?|encontra-se|fica|ficam)\\s+(?:cancelad|anulad|estornad)[oa]s?`, 'i'),
  new RegExp(`\\b(?:fica|ficam|foi|foram)\\s+(?:cancelad|anulad|estornad)[oa]s?\\s+(?:[oa]s?\\s+)?(?:referid[oa]s?\\s+)?${DOC_CANCELAVEL}`, 'i'),
  new RegExp(
    `\\b(?:informamos|comunicamos|notificamos|segue|seguem|realizad[oa]|efetuad[oa])\\b[^.]{0,80}?\\b(?:[oa]\\s+)?(?:cancelamento|anula[çc][ãa]o|estorno)\\s+d[oa]s?\\s+(?:respectiv[oa]s?\\s+)?${DOC_CANCELAVEL}`,
    'i',
  ),
];
// aviso do que pode acontecer não é cancelamento ("sob pena de ter o empenho cancelado", "poderá acarretar o cancelamento")
const SO_AVISO = /\b(pena|poder[áa]|poder[ãa]o|ser[áa]|ser[ãa]o|caso|sob|acarret|sujeit|eventual|implicar|se\s+n[ãa]o)/i;

/** Pedido cancelado pelo órgão (no corpo dos e-mails da conversa): só a frase que diz que foi cancelado */
export const cancelamentoEm = (texto) =>
  String(texto || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;])\s+/)
    .some((f) => !SO_AVISO.test(f) && CANCELOU.some((re) => re.test(f)));
