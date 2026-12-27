// Itens de um termo de referência (ou do edital com o termo anexo) para a planilha de custos.
// Puro (sem pdf.js), para rodar igual no navegador e nos testes. Entradas:
//   - PDF: as páginas de pdfTexto.js/paginasDoPdf (trechos de texto com posição e as bordas desenhadas);
//   - planilha (.xlsx/.csv) ou tabela do Word: a matriz de células.
// A tabela de itens é achada pelo cabeçalho (item, descrição, unidade, quantidade, valor). No PDF, as bordas
// da tabela separam as colunas e as linhas: a descrição de um item ocupa várias linhas e o número do item
// costuma ficar no meio da célula, então só a borda diz onde um item acaba. A tabela que passa de uma página para a
// outra é seguida pelas colunas desenhadas, e o total que o documento informa confere se todos os itens foram lidos.
import { conferirTotal, totaisDeclarados } from './dadosPregao.js';

const sem = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const limpa = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();

/** "R$ 1.556,66" → 1556.66 · "300" → 300 · "1.200" → 1200 · "2,5" → 2.5 · vazio ou texto → null */
export function numBr(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '')
    .replace(/r\$/gi, '')
    .replace(/\s/g, '')
    .trim();
  const m = s.match(/^-?\d[\d.]*(,\d+)?$/) || s.match(/^-?\d+(\.\d+)?$/);
  if (!m) return null;
  let t = s;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Número do item no começo da célula: "1", "01", "1.", "1.1", "Item 3" → "1", "1", "1", "1.1", "3" */
export function numeroDoItem(s) {
  const m = String(s ?? '')
    .trim()
    .match(/^(?:item\s*)?(\d{1,4}(?:\.\d{1,3})?)(?:[.)º°\-–]|\s|$)/i);
  if (!m) return '';
  return m[1].replace(/^0+(?=\d)/, '').replace(/\.$/, '');
}

/** Campo de uma coluna pelo texto do cabeçalho. */
export function campoDoRotulo(rotulo) {
  const r = sem(rotulo).replace(/[:]/g, '');
  // valor escrito na célula ("R$ 3,00") é dado, não rótulo
  if (!r || r.length > 70 || /\d,\d|^[\d.\s/-]+$/.test(r)) return null;
  // planilha exportada do portal (AMM Licita / Licitar Digital): "Número do lote", "Descrição do Lote" e, escondidas, as
  // colunas de controle (lotId, itemId, sameDescription...)
  if (/^(lotid|itemid|itemskits|markisrequired|requiredocuments)$|samedescription$/.test(r)) return null;
  if (/^(numero|num|no?|nº|n°|codigo|cod)\.? do lote$/.test(r)) return 'lote';
  if (/^(descricao|nome|titulo) do lote$/.test(r)) return 'loteNome';
  if (/^lotes?\b/.test(r) && r.length <= 14) return 'lote';
  if (/^(item|itens|it|n|no|n°|nº|n\.|num|numero|seq|sequencia|ord|ordem)\b\.?/.test(r) && r.length <= 16 && !/descri|especifica/.test(r)) return 'numero';
  if (/marca|fabricante|modelo/.test(r)) return 'marca';
  if (/quant|qn?td|qtde|\bqn?t\b|\bqde\b|\bqdade\b/.test(r) && !/valor|preco|unitario/.test(r)) return 'quantidade';
  if (/total|global|\btot\b/.test(r)) return 'total';
  if (
    /^(un|und|unid|unidade|unidades|medida|u\.? ?m\.?|u\.? ?f\.?)\b|unidade de|\bmedida\b|apresenta|embalagem|unid\./.test(r) &&
    !/valor|preco|unitario/.test(r)
  )
    return 'unidade';
  if (/valor|unit|preco|vlr|\bvl\b|\bvr\b|r\$|\bmedi[oa]\b|estimad|maximo|cotad/.test(r)) return 'valor';
  if (/^cod|codigo|catmat|catser|siad|sigma|\bbr\b|^cat\b/.test(r)) return 'codigo';
  if (/descri|especifica|discrimina|detalha|produto|objeto|materia|servico|denomina|nome|caracter|^item/.test(r)) return 'descricao';
  return null;
}

/** Colunas da tabela a partir dos rótulos do cabeçalho: { campo: índice } (e as colunas de descrição, que podem ser duas). */
export function colunasDoCabecalho(rotulos) {
  const cols = {};
  const descricoes = [];
  rotulos.forEach((rot, i) => {
    const c = campoDoRotulo(rot);
    if (!c) return;
    if (c === 'descricao') descricoes.push(i);
    else if (c === 'valor') {
      // mais de uma coluna de valor: fica a do unitário (ou a primeira)
      if (cols.valor == null || (/unit/.test(sem(rot)) && !/unit/.test(sem(rotulos[cols.valor])))) cols.valor = i;
    } else cols[c] ??= i;
  });
  if (descricoes.length) cols.descricao = descricoes[0];
  const pontos = ['numero', 'descricao', 'unidade', 'quantidade', 'valor', 'total'].filter((k) => cols[k] != null).length;
  return { cols, descricoes, pontos };
}

/** Cabeçalho de tabela de itens; também o da lista só de preços ("ITEM | ESPECIFICAÇÃO | VALOR UNITÁRIO"). */
const ehCabecalho = ({ cols, pontos }) =>
  cols.descricao != null && pontos >= 3 && (cols.quantidade != null || cols.unidade != null || (cols.numero != null && cols.valor != null));

const ROMANOS = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];

/**
 * Lote anunciado num texto: "LOTE 1 – EQUIPAMENTOS..." → { lote: '1', nome: 'EQUIPAMENTOS...' }. Também "LOTE -> 0001 - SERVIÇOS
 * 67.662,00" (com o total do lote no fim), "LOTE II" e "LOTE ÚNICO".
 */
export function loteDoTexto(s) {
  const m = limpa(s).match(/^lote\s*(?:->|=>|→|:|-|–)?\s*(?:n[º°o.]*\s*)?(\d{1,4}|[uú]nico|[ivx]{1,5})(?![\wà-ú])\s*(?:[-–—:.]+\s*)?(.*)$/i);
  if (!m) return null;
  const lote = /^\d/.test(m[1]) ? Number(m[1]) : /nico$/i.test(m[1]) ? 1 : ROMANOS.indexOf(m[1].toLowerCase());
  if (!(lote > 0)) return null;
  return {
    lote: String(lote),
    nome: limpa(m[2])
      .replace(/\s+(?:r\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2,4}$/i, '')
      .replace(/[-–—:.\s]+$/, '')
      .slice(0, 120),
  };
}

/**
 * A quantidade não veio na coluna dela: pode ter ficado junto da unidade ("KG 4.500", quando os dois se encostam na página), e
 * de qualquer jeito é o total ÷ o unitário. Só vale quando a conta fecha num número inteiro.
 */
function quantidadePelaConta({ unidade, valorUnit, valorTotal }) {
  const conta = valorUnit > 0 && valorTotal > 0 ? valorTotal / valorUnit : 0;
  const inteiro = Math.round(conta);
  const naUnidade = unidade.match(/(?:^|\s)(\d[\d.]*(?:,\d+)?)$/);
  const n = naUnidade ? numBr(naUnidade[1]) : null;
  const semNumero = naUnidade ? unidade.slice(0, naUnidade.index).trim() : unidade;
  if (n && (!conta || Math.abs(n - conta) <= Math.max(0.05, conta * 0.005))) return { quantidade: n, unidade: semNumero };
  if (inteiro >= 1 && Math.abs(inteiro * valorUnit - valorTotal) <= Math.max(0.05, inteiro * 0.01)) return { quantidade: inteiro, unidade };
  return { quantidade: null, unidade };
}

/** Item a partir das células já separadas por campo. */
function montarItem(cel, numero, lote) {
  const descr = cel.descricoes.map(limpa).filter(Boolean);
  // duas colunas de texto (nome curto e especificação): junta sem repetir
  let descricao = descr[0] || '';
  for (const d of descr.slice(1))
    if (!sem(d).startsWith(sem(descricao))) descricao = descricao ? `${descricao} - ${d}` : d;
    else descricao = d;
  let quantidade = numBr(cel.quantidade);
  let unidade = limpa(cel.unidade);
  if (quantidade == null) {
    const m =
      limpa(cel.quantidade).match(/^([A-Za-zÀ-ú][A-Za-zÀ-ú./ ]{0,18}?)\s+([\d.,]+)$/) ||
      limpa(cel.quantidade).match(/^([\d.,]+)\s+([A-Za-zÀ-ú][A-Za-zÀ-ú./ ]{0,18})$/);
    if (m) {
      const [u, q] = /^[\d.,]+$/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
      quantidade = numBr(q);
      if (!unidade) unidade = u;
    }
  }
  let valorUnit = numBr(cel.valor);
  const valorTotal = numBr(cel.total);
  if (valorUnit == null && valorTotal != null && quantidade) valorUnit = Math.round((valorTotal / quantidade) * 100) / 100;
  if (quantidade == null) ({ quantidade, unidade } = quantidadePelaConta({ unidade, valorUnit, valorTotal }));
  const codigo = limpa(cel.codigo).slice(0, 40);
  descricao = limpa(descricao);
  // "400794 - TONER COMPATÍVEL...", com o mesmo código na coluna ao lado: o código no começo atrapalha a busca do produto
  if (/^\d{3,}$/.test(codigo) && descricao.startsWith(codigo)) descricao = descricao.slice(codigo.length).replace(/^\s*[-–—:.]?\s*/, '') || descricao;
  return {
    lote: lote?.lote || '',
    loteNome: lote?.nome || '',
    numero,
    descricao,
    unidade: unidade.slice(0, 40),
    quantidade,
    valorUnit,
    valorTotal,
    marcaRef: limpa(cel.marca).slice(0, 120),
    codigo,
  };
}

// ---------------------------------------------------------------- matriz (Excel, CSV, Word)

/** Célula coberta pela mesclagem horizontal da vizinha da esquerda (tabela do Word). */
export const MESCLADA = '\u2063';

/**
 * Itens de uma matriz de células (planilha ou tabela do Word). Acha o cabeçalho nas primeiras linhas.
 * @param {any[][]} linhas
 * @param {{ lote?: { lote: string, nome: string } | null }} [opts] lote anunciado antes da tabela
 */
export function itensDaMatriz(linhas, { lote = null } = {}) {
  let cab = -1;
  let mapa = null;
  // no cabeçalho a célula mesclada repete o rótulo (DESCRIÇÃO sobre duas colunas); no corpo ela é vazia
  const rotulosDa = (l) => {
    let ant = '';
    return (l || []).map((c) => (c === MESCLADA ? ant : (ant = String(c ?? ''))));
  };
  linhas = linhas.map((l) => l || []);
  for (let r = 0; r < Math.min(linhas.length, 60); r++) {
    const m = colunasDoCabecalho(rotulosDa(linhas[r]));
    if (ehCabecalho(m) && (!mapa || m.pontos > mapa.pontos)) {
      cab = r;
      mapa = m;
      if (m.pontos >= 5) break;
    }
  }
  if (!mapa) return { itens: [], cabecalho: false, portal: false, idPortal: '' };
  const { cols, descricoes } = mapa;
  // planilha de itens exportada do portal: o ID do pregão fica solto numa célula do cabeçalho (coluna S)
  const portal = cols.lote != null && cols.loteNome != null;
  const idPortal = portal ? String(linhas[cab].find((c) => /^\d{4,7}$/.test(String(c ?? '').trim())) ?? '').trim() : '';
  const pega = (l, k) => (cols[k] == null ? '' : l[cols[k]]);
  const itens = [];
  let loteAtual = lote;
  for (let r = cab + 1; r < linhas.length; r++) {
    const l = linhas[r].map((c) => (c === MESCLADA ? '' : c));
    const textos = l.map((c) => limpa(c)).filter(Boolean);
    if (!textos.length) continue;
    const loteLinha = cols.lote != null ? limpa(pega(l, 'lote')) : '';
    const nomeDoLote = limpa(pega(l, 'loteNome'));
    if (loteLinha) {
      const n = numeroDoItem(loteLinha) || loteLinha;
      const nome = /^lote\s*(n[º°o.]*\s*)?\d+$/i.test(nomeDoLote) ? '' : nomeDoLote;
      loteAtual = { lote: n, nome: nome || (loteAtual?.lote === n ? loteAtual.nome : '') };
    }
    let numero = numeroDoItem(pega(l, 'numero'));
    const cel = {
      descricoes: descricoes.map((i) => l[i]),
      unidade: pega(l, 'unidade'),
      quantidade: pega(l, 'quantidade'),
      valor: pega(l, 'valor'),
      total: pega(l, 'total'),
      marca: pega(l, 'marca'),
      codigo: pega(l, 'codigo'),
    };
    // no portal, há item cadastrado só com "-" na descrição: o texto está no nome do lote
    if (portal && sem(cel.descricoes.join(' ')).replace(/[^a-z0-9]/g, '').length < 3) cel.descricoes = [nomeDoLote];
    const texto = cel.descricoes.map(limpa).join(' ');
    // linha de lote no meio da tabela ("LOTE 02 - MATERIAL DE LIMPEZA")
    const l2 = textos.length <= 2 && loteDoTexto(textos.join(' '));
    if (l2 && !numBr(cel.quantidade)) {
      loteAtual = l2;
      continue;
    }
    if (/^(valor\s+)?(sub)?total\b|^total\s+(geral|do lote|estimado)/i.test(texto) || /^(valor\s+)?total\b/i.test(textos[0])) continue;
    if (!numero) {
      if (cols.numero != null) continue;
      numero = String(itens.length + 1);
    }
    if (sem(texto).length < 3) continue;
    itens.push(montarItem(cel, numero, loteAtual));
  }
  if (cols.lote != null) numerarPeloLote(itens, cols.numero == null);
  return { itens, cabecalho: true, portal, idPortal };
}

/**
 * Tabela com a coluna do lote. Um item por lote (é como o portal cadastra a disputa por item): o número do lote é o do item,
 * e não há lote de verdade. Lotes com vários itens: na planilha do portal, que não numera os itens, conta dentro do lote.
 */
function numerarPeloLote(itens, semNumero) {
  const porLote = new Map();
  for (const it of itens) porLote.set(it.lote, (porLote.get(it.lote) || 0) + 1);
  const disputaPorItem = itens.length > 1 ? [...porLote.values()].every((q) => q === 1) : semNumero;
  if (disputaPorItem && (semNumero || itens.every((it) => it.numero === '1'))) {
    for (const it of itens) if (it.lote) Object.assign(it, { numero: it.lote, lote: '', loteNome: '' });
  } else if (semNumero) {
    const conta = new Map();
    for (const it of itens) {
      conta.set(it.lote, (conta.get(it.lote) || 0) + 1);
      it.numero = String(conta.get(it.lote));
    }
  }
}

// ---------------------------------------------------------------- PDF

const TOL = 2.5;

/** Junta posições próximas (bordas desenhadas duas vezes, traços grossos). */
function agrupar(valores, tol = TOL) {
  const out = [];
  for (const v of [...valores].sort((a, b) => a - b)) {
    if (out.length && v - out[out.length - 1].fim <= tol) {
      const g = out[out.length - 1];
      g.fim = v;
      g.soma += v;
      g.n++;
    } else out.push({ ini: v, fim: v, soma: v, n: 1 });
  }
  return out.map((g) => g.soma / g.n);
}

/** Linhas de texto (trechos com o mesmo y), com os trechos em ordem. */
function linhasDosTrechos(trechos) {
  const vis = trechos.filter((t) => t.t && t.t.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const linhas = [];
  for (const t of vis) {
    const l = linhas[linhas.length - 1];
    if (l && Math.abs(l.y - t.y) <= Math.max(2, Math.min(l.h, t.h) * 0.45)) {
      l.trechos.push(t);
      l.h = Math.max(l.h, t.h);
    } else linhas.push({ y: t.y, h: t.h, trechos: [t] });
  }
  for (const l of linhas) {
    l.trechos.sort((a, b) => a.x - b.x);
    l.texto = juntar(l.trechos);
    l.x = l.trechos[0].x;
    l.xf = Math.max(...l.trechos.map((t) => t.xf));
  }
  return linhas;
}

/** Texto de trechos de uma mesma linha, com espaço onde há espaço. */
function juntar(trechos) {
  let s = '';
  let fim = -Infinity;
  for (const t of trechos) {
    const gap = t.x - fim;
    s += (s && gap > Math.max(1, t.h * 0.12) && !s.endsWith(' ') && !t.t.startsWith(' ') ? ' ' : '') + t.t;
    fim = Math.max(fim, t.xf);
  }
  return limpa(s);
}

/** "Palavras" de uma linha: trechos colados viram um só (o cabeçalho às vezes vem letra a letra). */
function palavras(linha) {
  const out = [];
  for (const t of linha.trechos) {
    const p = out[out.length - 1];
    if (p && t.x - p.xf < Math.max(3, t.h * 0.5)) {
      p.t = juntar([p, t]);
      p.xf = Math.max(p.xf, t.xf);
    } else out.push({ ...t });
  }
  return out;
}

/** Texto de uma célula: trechos dentro do retângulo, linha a linha. */
function textoDaCelula(trechos) {
  return linhasDosTrechos(trechos)
    .map((l) => l.texto)
    .join(' ');
}

/** Bordas horizontais que atravessam o trecho [x0, x1] (pelo menos metade dele). */
function horizontaisEm(hs, x0, x1) {
  const larg = x1 - x0;
  return agrupar(
    hs.filter((h) => Math.min(h.x1, x1) - Math.max(h.x0, x0) >= Math.min(larg * 0.5, 40)).map((h) => h.y),
    1.6,
  );
}

/** Bordas verticais que cobrem a faixa [y0, y1]. */
function verticaisEm(vs, y0, y1) {
  const meio = (y0 + y1) / 2;
  return agrupar(vs.filter((v) => v.y0 <= meio + 1 && v.y1 >= meio - 1).map((v) => v.x));
}

const ultimo = (a) => a[a.length - 1];
const mesmasColunas = (a, b, tol = 4) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= tol);
const temBorda = (v, x, tol = 4) => v.some((y) => Math.abs(y - x) <= tol);

/** Cabeçalho de tabela na faixa da linha `l` (entre as bordas de cima e de baixo) ou, sem bordas, na própria linha. */
function cabecalhoEm(pg, linhas, l) {
  const ws = palavras(l);
  const ys = horizontaisEm(pg.hs, l.x, l.xf);
  const acima = ys.filter((y) => y < l.y - l.h * 0.3);
  const abaixo = ys.filter((y) => y > l.y + l.h * 0.3);
  const topo = acima.length ? ultimo(acima) : l.y - l.h * 2.2;
  const base = abaixo.length ? abaixo[0] : null;
  const colunas = verticaisEm(pg.vs, topo, base ?? l.y + l.h);
  if (colunas.length >= 4 && colunas[0] <= l.x + 2 && ultimo(colunas) >= l.xf - 2) {
    // o rótulo pode ocupar várias linhas da célula ("UNIDADE / DE / MEDIDA"): vale o texto da faixa inteira
    const tr = pg.trechos.filter((t) => t.y > topo && t.y < (base ?? l.y + l.h * 2.2));
    const rotulos = colunas.slice(0, -1).map((x, i) => textoDaCelula(tr.filter((t) => (t.x + t.xf) / 2 > x && (t.x + t.xf) / 2 < colunas[i + 1])));
    const mapa = colunasDoCabecalho(rotulos);
    return ehCabecalho(mapa) ? { linha: l, topo, baseCab: base ?? l.y + l.h, colunas, rotulos, mapa, comBordas: true } : null;
  }
  // sem bordas: a linha sozinha já tem de ser um cabeçalho; colunas pelos espaços em branco entre as palavras
  if (ws.length < 2 || !ehCabecalho(colunasDoCabecalho(ws.map((w) => w.t)))) return null;
  // palavras do cabeçalho em linhas vizinhas ("VALOR" em cima, "UNITÁRIO" embaixo)
  const viz = linhas.filter((o) => o !== l && Math.abs(o.y - l.y) <= l.h * 2.4 && palavras(o).every((w) => w.t.length <= 24));
  const grupos = [];
  for (const w of [...ws, ...viz.flatMap(palavras)].sort((a, b) => a.x - b.x)) {
    const g = ultimo(grupos);
    if (g && w.x <= g.xf + 2) {
      g.ws.push(w);
      g.xf = Math.max(g.xf, w.xf);
    } else grupos.push({ x: w.x, xf: w.xf, ws: [w] });
  }
  const cols = [grupos[0].x - 4];
  for (let i = 1; i < grupos.length; i++) cols.push((grupos[i - 1].xf + grupos[i].x) / 2);
  cols.push(ultimo(grupos).xf + 4);
  const rotulos = grupos.map((g) => juntar([...g.ws].sort((a, b) => a.y - b.y || a.x - b.x)));
  const mapa = colunasDoCabecalho(rotulos);
  if (!ehCabecalho(mapa)) return null;
  const baseCab = Math.max(l.y, ...viz.filter((o) => o.y > l.y).map((o) => o.y)) + l.h * 0.6;
  return { linha: l, topo: Math.min(topo, l.y - l.h), baseCab, colunas: cols, rotulos, mapa, comBordas: false };
}

/** Cabeçalhos de tabela de itens na página, de cima para baixo. */
function cabecalhosDaPagina(pg, linhas) {
  const achados = [];
  for (const l of linhas) {
    if (achados.length && l.y < ultimo(achados).baseCab) continue;
    const ws = palavras(l);
    if (ws.length > 14) continue;
    // cabeçalho é feito de rótulos; numa frase do texto só uma ou outra palavra parece rótulo
    const campos = ws.map((w) => campoDoRotulo(w.t)).filter(Boolean);
    if (!campos.includes('descricao') || campos.length < ws.length * 0.5) continue;
    const c = cabecalhoEm(pg, linhas, l);
    if (c) achados.push(c);
  }
  return achados;
}

const semNumeros = (s) => sem(s).replace(/\d+/g, '#');
/** Número de página sozinho: "12", "Página 3 de 40", "Fls. 7", "3/40". */
const ehPaginacao = (s) => /^(?:p[aá]g(?:ina)?\.?|fls?\.?|folha)?[\s:.-]*\d{1,4}(?:\s*(?:\/|de)\s*\d{1,4})?[\s.-]*$/i.test(limpa(s));

/**
 * O que se repete no alto ou no pé das páginas (papel timbrado, endereço, "Página 3 de 40") não é corpo do documento.
 * @returns {(linha: any, pg: any) => boolean}
 */
function molduraDasPaginas(paginas, linhasPorPagina) {
  const conta = new Map();
  const chave = (l) => `${semNumeros(l.texto)}|${Math.round(l.y / 6)}`;
  const naBeira = (l, pg) => l.y < pg.altura * 0.3 || l.y > pg.altura * 0.84;
  paginas.forEach((pg, i) => {
    const daPagina = new Set(linhasPorPagina[i].filter((l) => naBeira(l, pg)).map(chave));
    for (const k of daPagina) conta.set(k, (conta.get(k) || 0) + 1);
  });
  const minimo = paginas.length > 3 ? 3 : 2;
  return (l, pg) => {
    if (!naBeira(l, pg)) return false;
    if (ehPaginacao(l.texto) && (l.y < pg.altura * 0.12 || l.y > pg.altura * 0.88)) return true;
    const [texto, y] = [semNumeros(l.texto), Math.round(l.y / 6)];
    return [-1, 0, 1].reduce((s, d) => s + (conta.get(`${texto}|${y + d}`) || 0), 0) >= minimo;
  };
}

/**
 * Onde a tabela da página anterior recomeça nesta (sem cabeçalho): as mesmas colunas desenhadas. null se não recomeça.
 * Se havia texto depois da tabela na outra página (`chegouAoFim` falso), só vale com as colunas iguais logo no alto.
 * O papel timbrado também pode ser um quadro desenhado: as faixas só com o que se repete em toda página (`naMoldura`) não contam.
 */
function retomada(pg, colunas, limite, textoAcima, chegouAoFim, naMoldura) {
  const [x0, x1] = [colunas[0], ultimo(colunas)];
  const topos = [
    ...horizontaisEm(pg.hs, x0, x1),
    // sem a borda de cima (linha cortada na virada da página): o alto da borda esquerda
    ...pg.vs.filter((v) => Math.abs(v.x - x0) <= 12 && v.y1 - v.y0 > 6).map((v) => v.y0),
  ].sort((a, b) => a - b);
  for (const y of topos) {
    if (y > limite) return null;
    const v = verticaisEm(pg.vs, y + 1, y + 6);
    if (v.length < 3 || naMoldura(y, topos.find((t) => t > y + 3) ?? y + 3)) continue;
    if (!chegouAoFim) return mesmasColunas(v, colunas) && !textoAcima(y) ? { y, colunas: v } : null;
    if (mesmasColunas(v, colunas)) return { y, colunas: v };
    // a mesma tabela pode sair um pouco deslocada na outra página (só vale quando nada vem antes dela)
    if (mesmasColunas(v, colunas, 12) && !textoAcima(y)) return { y, colunas: v };
    // linha com células mescladas (título de lote): as bordas que há são das mesmas colunas
    if (temBorda(v, x0) && temBorda(v, x1) && v.every((x) => temBorda(colunas, x))) return { y, colunas };
    if (temBorda(v, x0, 12)) return null; // outra tabela, com outras colunas
  }
  return null;
}

/**
 * Tabelas de itens do PDF (uma por cabeçalho; a continuação na página seguinte entra na mesma tabela).
 * @returns {{ colunas: number[], rotulos: string[], linhas: { celulas: string[], texto: string, pagina: number, continuacao: boolean, inteira: string | null }[], antes: string[], pagina: number }[]}
 */
export function tabelasDoPdf(paginas) {
  const tabelas = [];
  const linhasPorPagina = paginas.map((pg) => linhasDosTrechos(pg.trechos));
  const ehMoldura = molduraDasPaginas(paginas, linhasPorPagina);
  let aberta = null; // tabela que chegou ao fim da página e pode continuar na próxima
  for (const [iPg, pg] of paginas.entries()) {
    const linhas = linhasPorPagina[iPg];
    const corpoPg = linhas.filter((l) => !ehMoldura(l, pg));
    const cabs = cabecalhosDaPagina(pg, linhas);
    let yLivre = -Infinity; // o que está acima disto já foi lido nesta página
    const blocos = [];
    if (aberta) blocos.push({ tabela: aberta, limite: cabs.length ? cabs[0].topo : Infinity });
    for (const [k, c] of cabs.entries()) blocos.push({ cab: c, limite: k + 1 < cabs.length ? cabs[k + 1].topo : Infinity });
    aberta = null;
    for (const b of blocos) {
      let tabela = b.tabela;
      let corpoTopo;
      if (b.cab) {
        const { linha: l, topo, baseCab, colunas, rotulos, mapa, comBordas } = b.cab;
        if (l.y < yLivre) continue;
        // o que vem logo acima do cabeçalho (título do lote, que pode ter sido lido como a última linha da tabela de cima)
        const antes = corpoPg
          .filter((o) => o.y < topo && o.y > topo - 60 && (o.y > yLivre || loteDoTexto(o.texto)))
          .slice(-3)
          .map((o) => o.texto);
        // mesma tabela que continuava (cabeçalho repetido na página nova)?
        const anterior = ultimo(tabelas);
        const repetido =
          anterior &&
          anterior.ultimaPagina === pg.numero - 1 &&
          JSON.stringify(anterior.mapa.cols) === JSON.stringify(mapa.cols) &&
          anterior.rotulos.length === rotulos.length &&
          !antes.some((t) => loteDoTexto(t));
        b.cab.repetido = !!repetido;
        tabela = repetido ? anterior : { colunas, rotulos, mapa, linhas: [], antes, pagina: pg.numero, comBordas, ultimaPagina: pg.numero };
        if (!repetido) tabelas.push(tabela);
        tabela.colunasPagina = colunas;
        tabela.comBordasPagina = comBordas;
        corpoTopo = baseCab;
      } else if (tabela.comBordasPagina) {
        const noCorpo = (y0, y1) => corpoPg.some((o) => o.y > y0 && o.y < y1);
        const naMoldura = (y0, y1) => !noCorpo(y0, y1) && linhas.some((o) => o.y > y0 && o.y < y1);
        const r = retomada(pg, tabela.colunasPagina, b.limite, (y) => noCorpo(-Infinity, y - 2), tabela.chegouAoFim, naMoldura);
        if (!r) continue;
        tabela.colunasPagina = r.colunas;
        corpoTopo = r.y;
      } else {
        // sem bordas: continua do alto da página até o próximo cabeçalho
        corpoTopo = -Infinity;
      }
      const ehCont = !!b.tabela;
      const { faixas, fim, chegouAoFim } = tabela.comBordasPagina
        ? faixasComBordas(pg, corpoPg, tabela, corpoTopo, b.limite, ehCont)
        : faixasSemBordas(corpoPg, tabela, corpoTopo, b.limite);
      tabela.chegouAoFim = chegouAoFim;
      if (!Number.isFinite(b.limite) && (chegouAoFim || tabela.comBordasPagina)) aberta = tabela;
      let primeira = ehCont || b.cab.repetido;
      for (const f of faixas) {
        const onde = { pagina: pg.numero, continuacao: primeira };
        const cols = f.cols || tabela.colunasPagina;
        if (f.titulo) {
          tabela.linhas.push({ celulas: cols.slice(1).map(() => ''), texto: f.titulo, inteira: f.titulo, ...onde });
          continue;
        }
        const meio = (t) => (t.x + t.xf) / 2;
        const tr = f.linhas
          ? f.linhas.flatMap((o) => o.trechos)
          : pg.trechos.filter((t) => t.y > f.y0 && t.y < f.y1 && meio(t) >= cols[0] - 2 && meio(t) <= ultimo(cols) + 2);
        if (!tr.length) continue;
        const celulas = cols.slice(0, -1).map((x, i) => textoDaCelula(tr.filter((t) => meio(t) > x && meio(t) <= cols[i + 1])));
        // cabeçalho repetido no meio da tabela: não é item, e a linha de baixo continua a da página anterior
        if (ehCabecalho(colunasDoCabecalho(celulas))) continue;
        const texto = textoDaCelula(tr);
        tabela.linhas.push({ celulas, texto, inteira: f.inteira ? texto : null, ...onde });
        // nas faixas altas, o número do item fica na primeira linha ou no meio? (ver itensDaTabela)
        const ix = tabela.mapa.cols.numero;
        const ys = tr.map((t) => t.y);
        const yNumero = Math.min(...tr.filter((t) => ix != null && meio(t) > cols[ix] && meio(t) <= cols[ix + 1]).map((t) => t.y));
        if (Number.isFinite(yNumero) && Math.max(...ys) - Math.min(...ys) > 24) tabela.noAlto = (tabela.noAlto || 0) + (yNumero - Math.min(...ys) < 4 ? 1 : -1);
        primeira = false;
      }
      tabela.ultimaPagina = pg.numero;
      if (Number.isFinite(fim)) yLivre = Math.max(yLivre, fim);
    }
  }
  return tabelas;
}

/** Corpo da tabela com bordas: as faixas entre as bordas horizontais. */
function faixasComBordas(pg, corpoPg, tabela, corpoTopo, limite, ehCont) {
  let cols = tabela.colunasPagina;
  const faixas = [];
  const ys = horizontaisEm(pg.hs, cols[0], ultimo(cols)).filter((y) => y >= corpoTopo - 1 && y <= limite + 1);
  // borda da ponta esquerda: até onde a tabela vai na página (item cortado no pé ou no alto da página)
  const borda = pg.vs.filter((v) => Math.abs(v.x - cols[0]) <= 4);
  if (ehCont && ys.length) {
    const ini = Math.max(Math.min(...borda.filter((v) => v.y1 >= ys[0] - 1 && v.y0 >= corpoTopo - 1).map((v) => v.y0), ys[0]), corpoTopo);
    if (ys[0] - ini > 4) ys.unshift(ini);
  } else if (ehCont && borda.length) ys.push(corpoTopo);
  if (ys.length) {
    const fim = Math.max(...borda.filter((v) => v.y0 <= ultimo(ys) + 4).map((v) => v.y1), ultimo(ys));
    if (fim - ultimo(ys) > 4 && fim <= limite + 1) ys.push(fim);
  }
  let fim = corpoTopo;
  let lacuna = false; // depois do fim da tabela: outra igual, sem cabeçalho, logo abaixo?
  for (let i = 0; i + 1 < ys.length; i++) {
    const [y0, y1] = [ys[i], ys[i + 1]];
    if (y1 - y0 < 3) continue;
    const v = verticaisEm(pg.vs, y0, y1);
    // a faixa ainda é da tabela se as bordas das pontas continuam (a do cabeçalho pode ter outra largura)
    const tol = lacuna || !faixas.length ? 12 : 4;
    if (!temBorda(v, cols[0], tol) || !temBorda(v, ultimo(cols), tol)) {
      lacuna = true;
      continue;
    }
    const inteira = v.length === 2;
    if (lacuna && !inteira) {
      if (!mesmasColunas(v, cols, 12)) break; // outra tabela
      // o que está escrito entre as duas tabelas pode ser o título do lote
      for (const o of corpoPg) if (o.y > fim && o.y < y0 && loteDoTexto(o.texto)) faixas.push({ titulo: o.texto });
      lacuna = false;
    }
    if (v.length === cols.length) cols = v;
    faixas.push({ y0, y1, inteira, cols });
    fim = y1;
  }
  tabela.colunasPagina = cols;
  // nada escrito depois da tabela (fora o rodapé): ela pode continuar na próxima página
  const chegouAoFim = !corpoPg.some((o) => o.y > fim + 1);
  return { faixas, fim, chegouAoFim };
}

/** Corpo da tabela sem bordas: cada linha que começa com número abre um item; as outras completam o item mais perto. */
function faixasSemBordas(corpoPg, tabela, corpoTopo, limite) {
  const cols = tabela.colunasPagina;
  const ix = tabela.mapa.cols.numero;
  const dentro = (t) => (t.x + t.xf) / 2 >= cols[0] - 2 && (t.x + t.xf) / 2 <= ultimo(cols) + 2;
  const corpo = corpoPg.filter((o) => o.y > corpoTopo + 1 && o.y < limite - 1 && dentro(o.trechos[0]));
  const total = corpo.findIndex((o) => ehTotal(o.texto));
  const util = total >= 0 ? corpo.slice(0, total) : corpo;
  const ancoras = util.filter(
    (o) => ix != null && numeroDoItem(juntar(o.trechos.filter((t) => (t.x + t.xf) / 2 > cols[ix] - 2 && (t.x + t.xf) / 2 < cols[ix + 1]))),
  );
  if (!ancoras.length) return { faixas: [], fim: corpoTopo, chegouAoFim: false };
  const grupos = ancoras.map(() => []);
  for (const o of util) {
    let melhor = 0;
    for (let k = 1; k < ancoras.length; k++) if (Math.abs(ancoras[k].y - o.y) < Math.abs(ancoras[melhor].y - o.y)) melhor = k;
    grupos[melhor].push(o);
  }
  const faixas = grupos.map((ls) => ({ y0: Math.min(...ls.map((o) => o.y)) - 0.1, y1: Math.max(...ls.map((o) => o.y)) + 0.1, inteira: false, linhas: ls }));
  return { faixas, fim: limite, chegouAoFim: total < 0 };
}

/** Linha de total da tabela: "TOTAL", "VALOR TOTAL ESTIMADO", "Total Geral ==> 1.234,56", "SUBTOTAL"... */
const ehTotal = (s) => /^(?:(?:valor|pre[cç]o|custo)\s+)?(?:(?:estimado|global|geral|m[aá]ximo)\s+)*(?:sub[\s-]?)?total\b|^valor\s+global\b/i.test(limpa(s));

/** Preenche o que falta no item com o que a outra tabela trouxe; a descrição mais completa fica. */
function completar(item, outro) {
  item.unidade ||= outro.unidade;
  item.quantidade ??= outro.quantidade;
  item.valorUnit ??= outro.valorUnit;
  item.valorTotal ??= outro.valorTotal;
  item.marcaRef ||= outro.marcaRef;
  item.codigo ||= outro.codigo;
  item.loteNome ||= outro.lote === item.lote ? outro.loteNome : '';
  if (outro.descricao.length > item.descricao.length * 1.3) item.descricao = outro.descricao;
  // o que a linha já tinha na tela (pesquisa escolhida, correção da pessoa) acompanha o item
  for (const k of Object.keys(outro)) if (!(k in item)) item[k] = outro[k];
}

const chaveDescricao = (d) =>
  sem(d)
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 32);
const temValores = (itens) => itens.filter((i) => i.valorUnit != null).length >= itens.length / 2;
/** Lista só de preços (médias da pesquisa): completa a dos itens. */
const soPrecos = (itens) => itens.every((i) => i.quantidade == null && !i.unidade);

/** O mesmo item em duas listas: mesmo número e lote, com a mesma descrição (ou a mesma quantidade e alguma palavra em comum). */
export function mesmoItem(a, b) {
  if (a.numero !== b.numero || (a.lote !== b.lote && a.lote && b.lote)) return false;
  const [x, y] = [chaveDescricao(a.descricao), chaveDescricao(b.descricao)];
  if (x.startsWith(y) || y.startsWith(x)) return true;
  if (a.quantidade != null && b.quantidade != null && a.quantidade !== b.quantidade) return false;
  const palavrasDe = (d) => new Set((sem(d).match(/[a-z0-9]{4,}/g) || []).slice(0, 12));
  const outras = palavrasDe(b.descricao);
  return [...palavrasDe(a.descricao)].some((p) => outras.has(p));
}

/**
 * Junta a lista de itens nova à que já se tem. O edital repete a tabela (modelo de proposta, minuta, mapa de preços) e o estudo
 * técnico traz listas parciais por secretaria: a mesma lista entra uma vez só, e o que falta numa é completado com a outra.
 * @returns {{ itens: any[], igual: boolean }} `igual` falso: são listas diferentes (os itens voltam como estavam)
 */
export function juntarListas(atual, nova) {
  if (!atual.length || !nova.length) return { itens: atual.length ? atual : nova, igual: false };
  const novaMelhor = nova.length > atual.length * 1.1 || (temValores(nova) && !temValores(atual) && nova.length > atual.length * 0.9 && !soPrecos(nova));
  const [maior, menor] = novaMelhor ? [nova, atual] : [atual, nova];
  const pares = [];
  for (const it of menor) {
    const igual = maior.find((x) => mesmoItem(x, it));
    if (igual) pares.push([igual, it]);
  }
  if (pares.length >= menor.length * 0.6) {
    for (const [igual, it] of pares) completar(igual, it);
    return { itens: maior, igual: true };
  }
  // lista parcial, com outra numeração e sem os valores (quantidades de uma secretaria no estudo técnico)
  if (temValores(maior) !== temValores(menor) && !menor.some((it) => it.lote)) {
    const descricoes = new Set(maior.map((it) => chaveDescricao(it.descricao)));
    if (menor.filter((it) => descricoes.has(chaveDescricao(it.descricao))).length >= menor.length * 0.6) return { itens: maior, igual: true };
  }
  return { itens: atual, igual: false };
}

/**
 * Junta as listas das tabelas de um documento, na ordem em que aparecem.
 * @param {any[][]} listas
 * @param {number[]} [declarados] totais que o documento informa
 */
function juntarTabelas(listas, declarados = []) {
  const origem = new Map(); // item → tabela de onde veio
  let itens = [];
  // a lista só de preços completa as outras: fica por último
  [...listas.filter((l) => !soPrecos(l)), ...listas.filter(soPrecos)].forEach((nova, k) => {
    for (const it of nova) origem.set(it, k);
    const r = juntarListas(itens, nova);
    if (r.igual || !itens.length) itens = r.itens;
    else if (!soPrecos(nova)) itens = [...itens, ...nova];
  });
  // os itens com valor já fecham com o total do documento: a tabela sem valores que sobrou é do estudo técnico
  const comValor = new Set(itens.filter((it) => it.valorUnit != null).map((it) => origem.get(it)));
  const daPlanilha = itens.filter((it) => comValor.has(origem.get(it)));
  if (daPlanilha.length < itens.length && conferirTotal(daPlanilha, declarados)?.bate) itens = daPlanilha;
  return separarLotes(itens, (it) => origem.get(it));
}

/**
 * Numeração que recomeça sem lote declarado (1, 2, 3 numa tabela e 1, 2, 3 na outra): cada grupo vira um lote.
 * @param {any[]} itens
 * @param {(it: any) => any} grupoDe  de que tabela (ou arquivo) o item veio
 */
export function separarLotes(itens, grupoDe) {
  const usados = new Set();
  let proximo = 1;
  for (const k of new Set(itens.map(grupoDe))) {
    const grupo = itens.filter((it) => grupoDe(it) === k);
    if (usados.size && !grupo[0].lote && grupo.some((it) => usados.has(`${it.lote}|${it.numero}`))) {
      for (const it of itens) if (!it.lote && grupoDe(it) !== k && usados.has(`|${it.numero}`)) it.lote = '1';
      proximo = Math.max(proximo, ...itens.map((it) => Number(it.lote) || 1)) + 1;
      for (const it of grupo) it.lote = String(proximo);
    }
    for (const it of grupo) usados.add(`${it.lote}|${it.numero}`);
  }
  return itens;
}

/** Itens de uma tabela do PDF, na ordem. `anteriores` são os das tabelas de antes (o item pode ter passado da página). */
function itensDaTabela(t, anteriores) {
  const { descricoes } = t.mapa;
  const cols = { ...t.mapa.cols };
  if (cols.quantidade != null && cols.unidade != null) {
    const numerica = (i) => {
      const vs = t.linhas.map((l) => limpa(l.celulas[i])).filter(Boolean);
      return vs.length ? vs.filter((v) => numBr(v) != null).length / vs.length : 0;
    };
    if (numerica(cols.quantidade) < 0.3 && numerica(cols.unidade) > 0.7) [cols.quantidade, cols.unidade] = [cols.unidade, cols.quantidade];
  }
  let lote = null;
  for (const a of t.antes) lote = loteDoTexto(a) || lote;
  const itens = [];
  const numeroDa = (l) => (cols.numero != null ? numeroDoItem(l.celulas[cols.numero]) : '');
  // tabela em que o item ocupa mais de uma faixa (célula do número mesclada)
  const cortada = (i) => !!t.linhas[i + 1]?.continuacao;
  const comSubLinhas =
    cols.numero != null && t.linhas.some((l, i) => !numeroDa(l) && !l.continuacao && !cortada(i) && !ehTotal(l.texto) && !loteDoTexto(l.texto));
  let pendente = ''; // começo da descrição que ficou na página anterior (o número do item veio na outra metade)
  for (const [i, l] of t.linhas.entries()) {
    const c = l.celulas;
    const pega = (k) => (cols[k] == null ? '' : c[cols[k]] || '');
    const semQuantidade = numBr(pega('quantidade')) == null;
    const loteLinha = semQuantidade ? loteDoTexto(l.texto) : null;
    if (loteLinha) {
      lote = loteLinha;
      continue;
    }
    if (ehTotal(l.texto)) continue;
    if (cols.lote != null && numeroDoItem(pega('lote'))) lote = { lote: numeroDoItem(pega('lote')), nome: lote?.nome || '' };
    const cel = {
      descricoes: descricoes.map((d) => c[d] || ''),
      unidade: pega('unidade'),
      quantidade: pega('quantidade'),
      valor: pega('valor'),
      total: pega('total'),
      marca: pega('marca'),
      codigo: pega('codigo'),
    };
    const numero = cols.numero != null ? numeroDa(l) : String(itens.length + 1);
    const texto = limpa(cel.descricoes.join(' '));
    if (!numero) {
      if (!texto || ehTotal(texto)) continue;
      const semValores = semQuantidade && numBr(cel.valor) == null;
      // faixa que ocupa a página inteira, sem número: é o meio do item de antes, e não o começo do próximo
      const meioDoItem = l.continuacao && itens.length > 0 && (t.noAlto > 0 || !/^[A-ZÀ-Ý0-9]/.test(texto));
      if (cortada(i) && semValores && !comSubLinhas && !meioDoItem) {
        pendente = texto;
        continue;
      }
      // pedaço do item que passou da página anterior, ou linha de baixo de um item com a célula do número mesclada
      const ant = ultimo(itens) || (l.continuacao ? ultimo(anteriores) : null);
      if (ant && (l.continuacao || semValores)) {
        ant.descricao = limpa(`${ant.descricao} ${pendente} ${texto}`);
        ant.unidade ||= limpa(cel.unidade);
        ant.quantidade ??= numBr(cel.quantidade);
        ant.valorUnit ??= numBr(cel.valor);
        ant.valorTotal ??= numBr(cel.total);
      }
      pendente = '';
      continue;
    }
    if (pendente) {
      cel.descricoes[0] = `${pendente} ${cel.descricoes[0]}`;
      pendente = '';
    }
    if (sem(limpa(cel.descricoes.join(' '))).length < 3) continue;
    const it = montarItem(cel, numero, lote);
    if ((it.quantidade == null && it.valorUnit == null) || limpa(cel.unidade).length > 30) continue;
    it.pagina = l.pagina;
    itens.push(it);
  }
  if (pendente && itens.length) ultimo(itens).descricao = limpa(`${ultimo(itens).descricao} ${pendente}`);
  return itens;
}

/**
 * Itens do termo em PDF.
 * @param {{ numero: number, largura: number, altura: number, trechos: any[], hs: any[], vs: any[] }[]} paginas
 * @returns {{ itens: any[], tabelas: number, avisos: string[], declarados: number[] }} declarados: totais que o documento informa
 */
export function itensDasPaginas(paginas) {
  const tabelas = tabelasDoPdf(paginas);
  const listas = [];
  for (const t of tabelas) {
    const itens = itensDaTabela(t, ultimo(listas) || []);
    if (itens.length) listas.push(itens);
  }
  const declarados = totaisDeclarados(textoDasPaginas(paginas));
  const itens = juntarTabelas(listas, declarados);
  return { itens, tabelas: tabelas.length, avisos: avisosDosItens(itens), declarados };
}

/** Conferências: valor que não bate com o total, item sem quantidade ou sem valor de referência. */
export function avisosDosItens(itens) {
  const avisos = [];
  const semValor = itens.filter((i) => i.valorUnit == null).length;
  const semQtd = itens.filter((i) => i.quantidade == null).length;
  const naoBate = itens.filter(
    (i) =>
      i.valorUnit != null &&
      i.quantidade != null &&
      i.valorTotal != null &&
      Math.abs(i.valorUnit * i.quantidade - i.valorTotal) > Math.max(0.05, i.valorTotal * 0.01),
  );
  if (semQtd) avisos.push(`${semQtd} ${semQtd === 1 ? 'item ficou' : 'itens ficaram'} sem quantidade: confira na tabela.`);
  if (semValor && semValor < itens.length) avisos.push(`${semValor} ${semValor === 1 ? 'item ficou' : 'itens ficaram'} sem valor de referência.`);
  if (semValor && semValor === itens.length) avisos.push('O termo não traz valor de referência (orçamento sigiloso ou em outro anexo).');
  if (naoBate.length)
    avisos.push(
      `Em ${naoBate.length} ${naoBate.length === 1 ? 'item' : 'itens'} a quantidade × valor unitário não bate com o total do termo (itens ${naoBate
        .slice(0, 8)
        .map((i) => i.numero)
        .join(', ')}).`,
    );
  return avisos;
}

/** Texto do documento, ou só das `n` primeiras páginas. */
export function textoDasPaginas(paginas, n = Infinity) {
  return paginas
    .slice(0, n)
    .map((p) =>
      linhasDosTrechos(p.trechos)
        .map((l) => l.texto)
        .join('\n'),
    )
    .join('\n');
}

// ---------------------------------------------------------------- Word (.docx)

const decXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

const textoXml = (xml) =>
  limpa(
    decXml(
      xml
        .replace(/<w:tab\/>|<w:br\/>|<w:cr\/>/g, ' ')
        .replace(/<\/w:p>/g, ' ')
        .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g, '\u0001$1\u0002')
        .replace(/<[^>]+>/g, '')
        .replace(/\u0001([\s\S]*?)\u0002/g, '$1'),
    ),
  );

/**
 * Tabelas do document.xml de um .docx, cada uma como matriz (células mescladas na horizontal repetem vazio,
 * as mescladas na vertical repetem o texto de cima), com o texto que vem antes de cada tabela.
 * @param {string} xml
 */
export function tabelasDoDocx(xml) {
  const out = [];
  const corpo = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    out.push(tbl);
    return `\u0003${out.length - 1}\u0003`;
  });
  // tabelas aninhadas são raras no termo; o regex pega a de fora inteira
  const tabelas = [];
  const partes = corpo.split(/\u0003(\d+)\u0003/);
  let antes = '';
  for (let i = 0; i < partes.length; i++) {
    if (i % 2 === 0) {
      const ps = [...partes[i].matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map((m) => textoXml(m[0])).filter(Boolean);
      antes = ps.slice(-3).join('\n') || antes;
      continue;
    }
    const tbl = out[Number(partes[i])];
    const linhas = [];
    const acima = [];
    for (const tr of tbl.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) || []) {
      const linha = [];
      for (const tc of tr.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/g) || []) {
        const span = Number(tc.match(/<w:gridSpan w:val="(\d+)"/)?.[1] || 1);
        const vm = tc.match(/<w:vMerge(?: w:val="(\w+)")?\/>/);
        const col = linha.length;
        let t = textoXml(tc);
        if (vm && vm[1] !== 'restart' && !t) t = acima[col] || '';
        else if (vm) acima[col] = t;
        linha.push(t);
        for (let k = 1; k < span; k++) linha.push(MESCLADA);
      }
      linhas.push(linha);
    }
    tabelas.push({ linhas, antes: antes.split('\n') });
    antes = '';
  }
  return tabelas;
}

/** Itens de todas as tabelas do .docx (o lote anunciado antes de cada tabela vale para ela). */
export function itensDoDocx(xml) {
  const listas = [];
  let lote = null;
  for (const t of tabelasDoDocx(xml)) {
    for (const a of t.antes) lote = loteDoTexto(a) || lote;
    const { itens } = itensDaMatriz(t.linhas, { lote });
    if (!itens.length) continue;
    listas.push(itens);
    const fim = ultimo(itens);
    if (fim.lote) lote = { lote: fim.lote, nome: fim.loteNome };
  }
  const declarados = totaisDeclarados(textoDoDocx(xml));
  const itens = juntarTabelas(listas, declarados);
  return { itens, avisos: avisosDosItens(itens), declarados };
}

/** Texto corrido do .docx, ou só dos `n` primeiros parágrafos (para achar órgão, pregão e processo). */
export function textoDoDocx(xml, n = Infinity) {
  return [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)]
    .slice(0, n)
    .map((m) => textoXml(m[0]))
    .filter(Boolean)
    .join('\n');
}
