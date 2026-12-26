// Itens de um termo de referência (ou do edital com o termo anexo) para a planilha de custos.
// Puro (sem pdf.js), para rodar igual no navegador e nos testes. Entradas:
//   - PDF: as páginas de pdfTexto.js/paginasDoPdf (trechos de texto com posição e as bordas desenhadas);
//   - planilha (.xlsx/.csv) ou tabela do Word: a matriz de células.
// A tabela de itens é achada pelo cabeçalho (item, descrição, unidade, quantidade, valor). No PDF, as bordas
// da tabela separam as colunas e as linhas: a descrição de um item ocupa várias linhas e o número do item
// costuma ficar no meio da célula, então só a borda diz onde um item acaba.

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
  if (!r || r.length > 70) return null;
  if (/^lotes?\b/.test(r) && r.length <= 14) return 'lote';
  if (/^(item|itens|it|n|no|n°|nº|n\.|num|numero|seq|sequencia|ord|ordem)\b\.?/.test(r) && r.length <= 16 && !/descri|especifica/.test(r)) return 'numero';
  if (/marca|fabricante|modelo/.test(r)) return 'marca';
  if (/quant|qtd|qtde|\bqde\b|\bqt\b|quantitativo/.test(r) && !/valor|preco|unitario/.test(r)) return 'quantidade';
  if (/total|global/.test(r)) return 'total';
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

const ehCabecalho = ({ cols, pontos }) => cols.descricao != null && (cols.quantidade != null || cols.unidade != null) && pontos >= 3;

/** Lote anunciado num texto: "LOTE 1 – EQUIPAMENTOS..." → { lote: '1', nome: 'EQUIPAMENTOS...' } */
export function loteDoTexto(s) {
  const m = limpa(s).match(/^lote\s*(?:n[º°o.]*\s*)?(\d{1,3})\b\s*(?:[-–—:.]\s*)?(.*)$/i);
  if (!m) return null;
  return {
    lote: String(Number(m[1])),
    nome: limpa(m[2])
      .replace(/[-–—:.\s]+$/, '')
      .slice(0, 120),
  };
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
  return {
    lote: lote?.lote || '',
    loteNome: lote?.nome || '',
    numero,
    descricao: limpa(descricao),
    unidade: unidade.slice(0, 40),
    quantidade,
    valorUnit,
    valorTotal,
    marcaRef: limpa(cel.marca).slice(0, 120),
    codigo: limpa(cel.codigo).slice(0, 40),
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
  if (!mapa) return { itens: [], cabecalho: false };
  const { cols, descricoes } = mapa;
  const pega = (l, k) => (cols[k] == null ? '' : l[cols[k]]);
  const itens = [];
  let loteAtual = lote;
  for (let r = cab + 1; r < linhas.length; r++) {
    const l = linhas[r].map((c) => (c === MESCLADA ? '' : c));
    const textos = l.map((c) => limpa(c)).filter(Boolean);
    if (!textos.length) continue;
    const loteLinha = cols.lote != null ? limpa(pega(l, 'lote')) : '';
    if (loteLinha) loteAtual = { lote: numeroDoItem(loteLinha) || loteLinha, nome: loteAtual?.nome && loteAtual.lote === loteLinha ? loteAtual.nome : '' };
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
  return { itens, cabecalho: true };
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

/** Cabeçalho na página: a linha com descrição + quantidade/unidade + item/valor. */
function cabecalhosDaPagina(linhas) {
  const achados = [];
  for (const [i, l] of linhas.entries()) {
    const ws = palavras(l);
    if (ws.length < 2 || ws.length > 14) continue;
    const m = colunasDoCabecalho(ws.map((w) => w.t));
    // cabeçalho é feito de rótulos; numa frase do texto só uma ou outra palavra parece rótulo
    const rotulos = ws.filter((w) => campoDoRotulo(w.t)).length;
    if (ehCabecalho(m) && rotulos >= ws.length * 0.5) achados.push({ i, linha: l, pontos: m.pontos });
  }
  return achados;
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

const mesmasColunas = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 4);

/**
 * Tabelas de itens do PDF (uma por cabeçalho; a continuação na página seguinte entra na mesma tabela).
 * @returns {{ colunas: number[], rotulos: string[], linhas: { celulas: string[], pagina: number, continuacao: boolean, inteira: string | null }[], antes: string[], pagina: number }[]}
 */
export function tabelasDoPdf(paginas) {
  const tabelas = [];
  let aberta = null; // tabela que chegou ao fim da página e pode continuar na próxima
  for (const pg of paginas) {
    const linhas = linhasDosTrechos(pg.trechos);
    const cabs = cabecalhosDaPagina(linhas);
    let yLivre = -Infinity; // o que está acima disto já foi lido nesta página
    const blocos = [];
    // continuação sem cabeçalho no alto da página
    if (aberta) {
      const primeiroCab = cabs.length ? cabs[0].linha.y : Infinity;
      blocos.push({ tabela: aberta, topo: null, limite: primeiroCab, continuacao: true });
    }
    for (const [k, c] of cabs.entries()) blocos.push({ cab: c, limite: k + 1 < cabs.length ? cabs[k + 1].linha.y - c.linha.h : Infinity });
    aberta = null;
    for (const b of blocos) {
      let tabela = b.tabela;
      let corpoTopo;
      let colunas;
      const x0Tab = (cols) => cols[0];
      const x1Tab = (cols) => cols[cols.length - 1];
      if (b.cab) {
        const l = b.cab.linha;
        if (l.y < yLivre) continue;
        // faixa do cabeçalho: entre as bordas horizontais em volta da linha
        const ys = horizontaisEm(pg.hs, l.x, l.xf);
        const acima = ys.filter((y) => y < l.y - l.h * 0.3);
        const abaixo = ys.filter((y) => y > l.y + l.h * 0.3);
        const topo = acima.length ? acima[acima.length - 1] : l.y - l.h * 2.2;
        const base = abaixo.length ? abaixo[0] : null;
        colunas = verticaisEm(pg.vs, topo, base ?? l.y + l.h);
        // sem bordas: colunas pelos espaços em branco entre as palavras do cabeçalho e do corpo
        const comBordas = colunas.length >= 4 && colunas[0] <= l.x + 2 && colunas[colunas.length - 1] >= l.xf - 2;
        let rotulos;
        let baseCab = base;
        if (comBordas) {
          const tr = pg.trechos.filter((t) => t.y > topo && t.y < (base ?? l.y + l.h * 2.2));
          rotulos = colunas.slice(0, -1).map((x, i) => textoDaCelula(tr.filter((t) => (t.x + t.xf) / 2 > x && (t.x + t.xf) / 2 < colunas[i + 1])));
          if (baseCab == null) baseCab = l.y + l.h;
        } else {
          const ws = palavras(l);
          // palavras do cabeçalho em linhas vizinhas ("VALOR" em cima, "UNITÁRIO" embaixo)
          const viz = linhas.filter((o) => o !== l && Math.abs(o.y - l.y) <= l.h * 2.4 && palavras(o).every((w) => w.t.length <= 24));
          const todas = [...ws, ...viz.flatMap(palavras)].sort((a, b2) => a.x - b2.x);
          const grupos = [];
          for (const w of todas) {
            const g = grupos[grupos.length - 1];
            if (g && w.x <= g.xf + 2) {
              g.ws.push(w);
              g.xf = Math.max(g.xf, w.xf);
            } else grupos.push({ x: w.x, xf: w.xf, ws: [w] });
          }
          colunas = [grupos[0].x - 4];
          for (let i = 1; i < grupos.length; i++) colunas.push((grupos[i - 1].xf + grupos[i].x) / 2);
          colunas.push(grupos[grupos.length - 1].xf + 4);
          rotulos = grupos.map((g) => juntar([...g.ws].sort((a, b2) => a.y - b2.y || a.x - b2.x)));
          baseCab = Math.max(l.y, ...viz.filter((o) => o.y > l.y).map((o) => o.y)) + l.h * 0.6;
        }
        const mapa = colunasDoCabecalho(rotulos);
        if (!ehCabecalho(mapa)) continue;
        // o que vem logo acima do cabeçalho (título do lote)
        const antes = linhas
          .filter((o) => o.y < topo && o.y > topo - 60 && o.y > yLivre)
          .slice(-3)
          .map((o) => o.texto);
        // mesma tabela que continuava (cabeçalho repetido na página nova)?
        const anterior = tabelas[tabelas.length - 1];
        const repetido =
          anterior && anterior.ultimaPagina === pg.numero - 1 && anterior.rotulos.join('|') === rotulos.join('|') && !antes.some((t) => loteDoTexto(t));
        tabela = repetido ? anterior : { colunas, rotulos, mapa, linhas: [], antes, pagina: pg.numero, comBordas, ultimaPagina: pg.numero };
        if (!repetido) tabelas.push(tabela);
        tabela.colunasPagina = colunas;
        tabela.comBordasPagina = comBordas;
        corpoTopo = baseCab;
      } else {
        // continuação: as mesmas colunas desenhadas no alto da página
        const t = b.tabela;
        if (!t.comBordas) {
          // sem bordas: continua do alto da página até o próximo cabeçalho
          tabela = t;
          tabela.colunasPagina = t.colunas;
          tabela.comBordasPagina = false;
          corpoTopo = -Infinity;
        } else {
          const ys = horizontaisEm(pg.hs, x0Tab(t.colunas), x1Tab(t.colunas));
          const prim = ys.find((y) => {
            const v = verticaisEm(pg.vs, y + 1, y + 6);
            return mesmasColunas(v, t.colunas) || (v.length >= 3 && v.every((x) => t.colunas.some((c) => Math.abs(c - x) <= 4)));
          });
          if (prim == null || prim > b.limite) continue;
          tabela = t;
          tabela.colunasPagina = t.colunas;
          tabela.comBordasPagina = true;
          corpoTopo = prim;
        }
      }
      // corpo: faixas entre as bordas horizontais (ou, sem bordas, linha a linha)
      const cols = tabela.colunasPagina;
      const xa = cols[0] - 2;
      const xb = cols[cols.length - 1] + 2;
      const dentro = (t) => (t.x + t.xf) / 2 >= xa && (t.x + t.xf) / 2 <= xb;
      const ehCont = !!b.tabela;
      let fimDaTabela = b.limite;
      const faixas = [];
      if (tabela.comBordasPagina) {
        const ys = horizontaisEm(pg.hs, cols[0], cols[cols.length - 1]).filter((y) => y >= corpoTopo - 1 && y <= b.limite + 1);
        // bordas da ponta esquerda: até onde a tabela vai na página (item cortado no pé ou no alto da página)
        const borda = pg.vs.filter((v) => Math.abs(v.x - cols[0]) <= 4);
        if (ehCont && ys.length) {
          const ini = Math.min(...borda.filter((v) => v.y1 >= ys[0] - 1).map((v) => v.y0), ys[0]);
          if (ys[0] - ini > 4) ys.unshift(ini);
        }
        if (ys.length) {
          const ult = ys[ys.length - 1];
          const fim = Math.max(...borda.filter((v) => v.y0 <= ult + 1).map((v) => v.y1), ult);
          if (fim - ult > 4 && fim <= b.limite + 1) ys.push(fim);
        }
        for (let i = 0; i + 1 < ys.length; i++) {
          const y0 = ys[i];
          const y1 = ys[i + 1];
          if (y1 - y0 < 3) continue;
          const v = verticaisEm(pg.vs, y0, y1);
          // a faixa ainda é da tabela se as bordas das pontas continuam
          const pontas = v.some((x) => Math.abs(x - cols[0]) <= 4) && v.some((x) => Math.abs(x - cols[cols.length - 1]) <= 4);
          if (!pontas) {
            fimDaTabela = y0;
            break;
          }
          const internas = v.filter((x) => x > cols[0] + 4 && x < cols[cols.length - 1] - 4);
          faixas.push({ y0, y1, inteira: internas.length === 0 });
        }
        if (faixas.length) fimDaTabela = Math.min(fimDaTabela, faixas[faixas.length - 1].y1);
        // a tabela vai até o pé da página: pode continuar na próxima
        const resto = pg.trechos.filter((t) => t.y > fimDaTabela + 2 && t.y < pg.altura - 60 && dentro(t));
        const corpoNoFim = faixas.length && pg.altura - fimDaTabela < 120 && resto.length < 4;
        if (corpoNoFim && !Number.isFinite(b.limite)) aberta = tabela;
      } else {
        // sem bordas: cada linha que começa com número abre um item; as outras completam o item mais perto
        const corpo = linhas.filter((o) => o.y > corpoTopo + 1 && o.y < b.limite - 1 && dentro(o.trechos[0]));
        const ix = tabela.mapa.cols.numero;
        const ancoras = [];
        for (const o of corpo) {
          const t0 = o.trechos.filter((t) => ix == null || ((t.x + t.xf) / 2 > cols[ix] - 2 && (t.x + t.xf) / 2 < cols[ix + 1]));
          if (ix != null && numeroDoItem(juntar(t0))) ancoras.push(o);
          if (/^(valor\s+)?total\b/i.test(o.texto)) break;
        }
        const ultimo = corpo.findIndex((o) => /^(valor\s+)?total\b/i.test(o.texto));
        const util = ultimo >= 0 ? corpo.slice(0, ultimo) : corpo;
        if (ancoras.length) {
          const grupos = ancoras.map((a) => ({ y0: a.y, y1: a.y, linhas: [] }));
          for (const o of util) {
            let melhor = 0;
            for (let k = 1; k < ancoras.length; k++) if (Math.abs(ancoras[k].y - o.y) < Math.abs(ancoras[melhor].y - o.y)) melhor = k;
            grupos[melhor].linhas.push(o);
          }
          for (const g of grupos) {
            const ys = g.linhas.map((o) => o.y);
            faixas.push({ y0: Math.min(...ys) - 0.1, y1: Math.max(...ys) + 0.1, inteira: false, linhas: g.linhas });
          }
          if (!Number.isFinite(b.limite) && ultimo < 0) aberta = tabela;
        }
      }
      for (const [k, f] of faixas.entries()) {
        const tr = f.linhas ? f.linhas.flatMap((o) => o.trechos) : pg.trechos.filter((t) => t.y > f.y0 && t.y < f.y1 && dentro(t));
        if (!tr.length) continue;
        const proprias = f.linhas ? [] : verticaisEm(pg.vs, f.y0, f.y1);
        const c = proprias.length === cols.length ? proprias : cols;
        const celulas = c.slice(0, -1).map((x, i) => textoDaCelula(tr.filter((t) => (t.x + t.xf) / 2 > x && (t.x + t.xf) / 2 <= c[i + 1])));
        tabela.linhas.push({ celulas, pagina: pg.numero, continuacao: ehCont && k === 0, inteira: f.inteira ? textoDaCelula(tr) : null });
      }
      tabela.ultimaPagina = pg.numero;
      yLivre = Math.max(yLivre, fimDaTabela);
    }
  }
  return tabelas;
}

/** Preenche o que falta no item com o que a outra tabela trouxe. */
function completar(item, outro) {
  item.unidade ||= outro.unidade;
  item.quantidade ??= outro.quantidade;
  item.valorUnit ??= outro.valorUnit;
  item.valorTotal ??= outro.valorTotal;
  item.marcaRef ||= outro.marcaRef;
  item.codigo ||= outro.codigo;
}

/** O item já apareceu (mesmo número e começo da descrição; lote igual ou sem lote num dos dois)? */
function jaVisto(vistos, it) {
  const d = sem(it.descricao).slice(0, 40);
  for (const [chave, desc] of vistos) {
    const [lote, numero] = chave.split('|');
    if (numero === it.numero && (lote === it.lote || !lote || !it.lote) && sem(desc).slice(0, 40) === d) return true;
  }
  return false;
}

/**
 * Itens do termo em PDF.
 * @param {{ numero: number, largura: number, altura: number, trechos: any[], hs: any[], vs: any[] }[]} paginas
 * @returns {{ itens: any[], tabelas: number, avisos: string[] }}
 */
export function itensDasPaginas(paginas) {
  const tabelas = tabelasDoPdf(paginas);
  const itens = [];
  const vistos = new Map(); // lote|número → descrição (para não repetir a tabela do modelo de proposta)
  let loteAuto = 0;
  for (const t of tabelas) {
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
    const daTabela = [];
    for (const l of t.linhas) {
      const c = l.celulas;
      const pega = (k) => (cols[k] == null ? '' : c[cols[k]] || '');
      const loteLinha = l.inteira ? loteDoTexto(l.inteira) : cols.descricao != null && !pega('numero') ? loteDoTexto(pega('descricao')) : null;
      if (loteLinha) {
        lote = loteLinha;
        continue;
      }
      if (cols.lote != null && numeroDoItem(pega('lote'))) lote = { lote: numeroDoItem(pega('lote')), nome: lote?.nome || '' };
      const cel = {
        descricoes: descricoes.map((i) => c[i] || ''),
        unidade: pega('unidade'),
        quantidade: pega('quantidade'),
        valor: pega('valor'),
        total: pega('total'),
        marca: pega('marca'),
        codigo: pega('codigo'),
      };
      const numero = cols.numero != null ? numeroDoItem(pega('numero')) : String(daTabela.length + 1);
      const texto = limpa(cel.descricoes.join(' '));
      if (!numero) {
        // pedaço do item que passou da página anterior, ou linha de baixo de um item com a célula do número mesclada
        const ant = daTabela[daTabela.length - 1] || (l.continuacao ? itens[itens.length - 1] : null);
        const semQuantidade = numBr(cel.quantidade) == null && numBr(cel.valor) == null;
        if (ant && texto && !/^(valor\s+)?(sub)?total\b/i.test(texto) && (l.continuacao || semQuantidade)) {
          ant.descricao = limpa(`${ant.descricao} ${texto}`);
          ant.unidade ||= limpa(cel.unidade);
          ant.quantidade ??= numBr(cel.quantidade);
          ant.valorUnit ??= numBr(cel.valor);
          ant.valorTotal ??= numBr(cel.total);
        }
        continue;
      }
      if (sem(texto).length < 3) continue;
      const it = montarItem(cel, numero, lote);
      if ((it.quantidade == null && it.valorUnit == null) || limpa(cel.unidade).length > 30) continue;
      it.pagina = l.pagina;
      daTabela.push(it);
    }
    if (!daTabela.length) continue;
    // tabela repetida (modelo de proposta, anexo que repete o termo): mesmos números e descrições, com ou sem lote
    const repetidos = daTabela.filter((it) => jaVisto(vistos, it));
    if (repetidos.length >= daTabela.length * 0.6) {
      // a repetição pode trazer o que faltava (o mapa de preços repete os itens com o valor estimado)
      for (const it of repetidos) {
        const igual = itens.find(
          (x) => x.numero === it.numero && (x.lote === it.lote || !x.lote || !it.lote) && sem(x.descricao).slice(0, 40) === sem(it.descricao).slice(0, 40),
        );
        if (igual) completar(igual, it);
      }
      continue;
    }
    // numeração recomeçou sem lote declarado: é outro lote
    const recomeca = daTabela.some((it) => vistos.has(`${it.lote}|${it.numero}`));
    if (recomeca && !daTabela[0].lote) {
      loteAuto = Math.max(loteAuto, ...itens.map((it) => Number(it.lote) || 1)) + 1;
      for (const it of itens) if (!it.lote) it.lote = '1';
      for (const it of daTabela) it.lote = String(loteAuto);
    }
    for (const it of daTabela) {
      vistos.set(`${it.lote}|${it.numero}`, it.descricao);
      itens.push(it);
    }
  }
  return { itens, tabelas: tabelas.length, avisos: avisosDosItens(itens) };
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

// ---------------------------------------------------------------- dados do pregão no texto

/**
 * Órgão, pregão, processo e data da sessão nas primeiras páginas.
 * @param {string} texto
 */
export function dadosDoTexto(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ');
  const numero = (re) => {
    const m = t.match(re);
    if (!m) return '';
    const ano = m[2].length === 2 ? `20${m[2]}` : m[2];
    return `${String(Number(m[1])).padStart(2, '0')}/${ano}`;
  };
  const pregao = numero(
    /preg[aã]o\s*(?:eletr[oô]nico|presencial)?\s*(?:srp|para registro de pre[cç]os)?\s*(?:n[º°o.]*|n[uú]mero)?\s*:?\s*(\d{1,4})\s*[/-]\s*(\d{4}|\d{2})\b/i,
  );
  const processo = numero(
    /processo\s*(?:administrativo|licitat[oó]rio|de (?:compra|licita[cç][aã]o))?\s*(?:n[º°o.]*|n[uú]mero)?\s*:?\s*(\d{1,5})\s*[/-]\s*(\d{4}|\d{2})\b/i,
  );
  let data = '';
  const d = t.match(/(?:abertura|sess[aã]o|disputa|in[ií]cio da (?:sess[aã]o|disputa)|data)[^0-9]{0,80}(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  if (d) data = `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
  const orgao = orgaoDoTexto(t);
  return { orgao, pregao, processo, data };
}

const PARADAS_ORGAO = new Set(
  'pc pç fl fls folha folhas cnpj estado mg rua av avenida praca tel telefone fone cep edital pregao processo termo anexo email e-mail secretaria setor departamento objeto aquisicao contratacao registro licitacao aviso ata exercicio prestacao fornecimento para pelo pela'.split(
    ' ',
  ),
);
const LIGA = new Set(['de', 'da', 'do', 'das', 'dos', 'e', "d'"]);

/** Nome do órgão no texto: as palavras com inicial maiúscula depois de "Prefeitura Municipal de", "Câmara...", "Município de"... */
export function orgaoDoTexto(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ');
  const re = /\b(prefeitura municipal de|c[aâ]mara municipal de|munic[ií]pio de|serv[ií]?[cç]o aut[oô]nomo de [aá]gua e esgoto de|cons[oó]rcio)\s+/gi;
  for (const m of t.matchAll(re)) {
    const tokens = t.slice(m.index + m[0].length).split(' ');
    const nome = [];
    for (const tk of tokens.slice(0, 8)) {
      const limpo = tk.replace(/[.,;:()\-–—/_]+$/, '');
      const chave = sem(limpo).replace(/[^a-z'-]/g, '');
      if (!limpo || PARADAS_ORGAO.has(chave) || /\d/.test(limpo)) break;
      if (LIGA.has(chave)) nome.push(limpo.toLowerCase());
      else if (/^[A-ZÀ-Ú]/.test(limpo)) nome.push(limpo);
      else break;
      if (limpo !== tk) break; // a palavra terminava com pontuação
    }
    while (nome.length && LIGA.has(sem(nome[nome.length - 1]))) nome.pop();
    if (!nome.length) continue;
    const prefixo = /^munic/i.test(m[1]) ? 'Prefeitura Municipal de' : tituloOrgao(m[1]);
    return tituloOrgao(`${prefixo} ${nome.join(' ')}`.toUpperCase());
  }
  return '';
}

/** "PREFEITURA MUNICIPAL DE ASTOLFO DUTRA" → "Prefeitura Municipal de Astolfo Dutra" */
export function tituloOrgao(s) {
  const t = limpa(s);
  if (t !== t.toUpperCase()) return t.charAt(0).toUpperCase() + t.slice(1);
  return t
    .toLowerCase()
    .replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase())
    .replace(/\b(Saae|Mg)\b/g, (m) => m.toUpperCase());
}

/** Texto das primeiras páginas (para dadosDoTexto). */
export function textoDasPaginas(paginas, n = 3) {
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
  const itens = [];
  const vistos = new Map();
  let lote = null;
  for (const t of tabelasDoDocx(xml)) {
    for (const a of t.antes) lote = loteDoTexto(a) || lote;
    const r = itensDaMatriz(t.linhas, { lote });
    if (!r.itens.length) continue;
    const repetidos = r.itens.filter((it) => jaVisto(vistos, it));
    if (repetidos.length >= r.itens.length * 0.6) {
      for (const it of repetidos) {
        const igual = itens.find((x) => x.numero === it.numero && sem(x.descricao).slice(0, 40) === sem(it.descricao).slice(0, 40));
        if (igual) completar(igual, it);
      }
      continue;
    }
    for (const it of r.itens) {
      vistos.set(`${it.lote}|${it.numero}`, it.descricao);
      itens.push(it);
    }
    lote = r.itens[r.itens.length - 1].lote ? { lote: r.itens[r.itens.length - 1].lote, nome: r.itens[r.itens.length - 1].loteNome } : lote;
  }
  return { itens, avisos: avisosDosItens(itens) };
}

/** Texto corrido do .docx (para achar órgão, pregão e processo). */
export function textoDoDocx(xml) {
  return [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)]
    .slice(0, 400)
    .map((m) => textoXml(m[0]))
    .filter(Boolean)
    .join('\n');
}
