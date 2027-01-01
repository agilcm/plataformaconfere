// Onde comprar: leva o que foi pesquisado antes da licitação (link, marca e valor de compra) até o item ganho e o
// pedido, que chega meses depois. As pesquisas estão nas planilhas de cotação do Drive: um arquivo por cidade com uma
// aba por pregão ("ID 123456- processo 097/2026 - p...") ou uma planilha por pregão (área Planilha de custos).
// Puro, para rodar igual no navegador e nos testes.
import { textoCerto } from '../planilhaLeitura.js';
import { norm, tokens } from '../termoReferencia.js';
import { porcentagem, TAXAS_PADRAO, taxasDaPlanilha, taxasIguais } from './taxas.js';

const limpa = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '')
    .replace(/r\$|\s/gi, '')
    .trim();
  if (!/\d/.test(s)) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const valor = (v) => {
  const n = num(v);
  return n != null && n > 0 ? Math.round(n * 10000) / 10000 : null;
};

const letra = (i) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** "Prefeitura Municipal de Rodeiro" → "rodeiro" */
export const cidadeDe = (orgao) =>
  norm(orgao)
    .replace(/^(prefeitura|camara) (municipal )?(de|do|da) |^municipio de |^saae (de|do|da) |^servico autonomo .* (de|do|da) /, '')
    .replace(/\s*[-/]\s*mg$/, '')
    .trim();

const dataValida = (d, m, a) => {
  const ano = a.length === 2 ? `20${a}` : a;
  return Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? `${ano}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';
};

/**
 * De qual pregão é a aba: ID do portal, processo, pregão e data, no nome da aba e nas linhas acima do cabeçalho.
 * O nome de aba do Excel não aceita "/" ("processo 097/2026" vira "0972026") e corta em 31 letras.
 * @returns {{ ids: string[], idsSoltos: string[], processos: string[], pregoes: string[], numeros: string[], datas: string[], texto: string }}
 */
export function identificarAba(arquivo, aba, topo = []) {
  const cima = topo
    .flat()
    .map((x) => limpa(x))
    .filter(Boolean)
    .join(' ¦ ');
  const nome = limpa(aba);
  const arq = limpa(arquivo).replace(/\.xlsx?$/i, '');
  const ids = new Set();
  const idsSoltos = new Set();
  const processos = new Set();
  const pregoes = new Set();
  const numeros = new Set();
  const datas = new Set();
  const chave = (n, a) => `${Number(n)}/${a}`;
  for (const t of [cima, nome, arq]) {
    for (const m of t.matchAll(/\bID\s*:?\s*(\d{5,6})(?!\d)/gi)) ids.add(m[1]);
    // com barra ou espaço ("097/2026"), ou grudado, como o Excel deixa no nome da aba ("0972026")
    const achar = (re, alvo) => {
      for (const m of t.matchAll(re)) alvo.add(chave(m[1], m[2]));
    };
    const NUM = '(?:\\s*(?:licitat[oó]rio|administrativo|eletr[oô]nico))?\\s*(?:n[º°o.]*\\s*)?[:.\\-_]*\\s*';
    for (const [pref, alvo] of [
      ['pr(?:oc(?:esso)?|c)\\.?', processos],
      ['(?:preg[aã]o|preg|dispensa|concorr[eê]ncia|credenciamento|chamamento(?:\\s+p[uú]blico)?|inexigibilidade)\\.?', pregoes],
    ]) {
      achar(new RegExp(`\\b${pref}${NUM}(\\d{1,6})\\s*[/_]\\s*(20[2-3]\\d)`, 'gi'), alvo);
      achar(new RegExp(`\\b${pref}${NUM}(\\d{1,4}?)(20[2-3]\\d)(?!\\d)`, 'gi'), alvo);
    }
    // datas: 01/09/2026, 05-06-2025, 09_11_2026 e 21082026
    for (const m of t.matchAll(/(?<!\d)(\d{1,2})[/\-_.](\d{1,2})[/\-_.](20\d{2}|\d{2})(?!\d)/g)) datas.add(dataValida(m[1], m[2], m[3]));
    for (const m of t.matchAll(/(?<!\d)(\d{2})(\d{2})(20[2-3]\d)(?!\d)/g)) datas.add(dataValida(m[1], m[2], m[3]));
  }
  for (const t of [nome, arq]) {
    // número solto com ano ("1442026", "061-2026"): pode ser o processo ou o pregão
    for (const m of t.matchAll(/(?<!\d)(\d{1,3})\s*-?\s*(20[2-3]\d)(?!\d)/g)) numeros.add(chave(m[1], m[2]));
    for (const m of t.matchAll(/(?<!\d)([1-9]\d{4,5})(?!\d)/g)) idsSoltos.add(m[1]);
  }
  // planilhas de antes escreviam o ID do portal como "Processo: 121396"
  for (const m of cima.matchAll(/processo\s*:\s*(\d{5,6})(?![\d/])/gi)) ids.add(m[1]);
  datas.delete('');
  return {
    ids: [...ids],
    idsSoltos: [...idsSoltos],
    processos: [...processos],
    pregoes: [...pregoes],
    numeros: [...numeros],
    datas: [...datas],
    texto: norm(`${arq} ${nome} ${cima}`),
  };
}

/**
 * Quando a aba foi pesquisada: a data da disputa (o arquivo da cidade tem abas de vários anos e uma data só de alteração);
 * sem ela, a alteração do arquivo. Arquivo mexido depois do ano do processo não diz o dia: fica só o ano ("2025").
 */
export function dataDaPesquisa(ident, modificado = '') {
  const mod = String(modificado || '').slice(0, 10);
  const datas = ident.datas.filter((d) => d >= '2023-01-01' && (!mod || d <= `${Number(mod.slice(0, 4)) + 1}-12-31`)).sort();
  if (datas.length) return datas[datas.length - 1];
  const anos = [...ident.processos, ...ident.pregoes, ...ident.numeros].map((x) => x.split('/')[1]).sort();
  const ano = anos.length ? anos[anos.length - 1] : '';
  return mod && (!ano || mod <= `${ano}-12-31`) ? mod : ano;
}
/** "2026-03-10" → "10/03/2026"; quando só se sabe o ano, "2025" */
export const quando = (data) => {
  const m = String(data || '').match(/^(\d{4})(?:-(\d{2})-(\d{2}))?/);
  return m ? (m[2] ? `${m[3]}/${m[2]}/${m[1]}` : m[1]) : '';
};
/** A aba não diz a data: `data` é só a última alteração do arquivo, e a pesquisa pode ser bem mais antiga. */
export const semDataPropria = (aba) => String(aba.data || '').length > 4 && !aba.ident.datas.includes(aba.data);
/** Para a tela: "10/03/2026", "2025" ou, quando a aba não diz a data, "até 21/05/2026" (`em`: "em 10/03/2026") */
export function quandoPesquisou(q, em = false) {
  const d = quando(q?.data);
  if (!d) return '';
  return q.ate ? `até ${d}` : em ? `em ${d}` : d;
}
/** Para ordenar da mais nova para a mais antiga: a data incerta vale como o começo do ano dela. */
export const ordemDaData = (q) => String(q.data || '').slice(0, q.ate ? 4 : 10);

// Códigos de rastreio que o Google e as lojas penduram no endereço (até 2 mil letras): sem eles o link abre o mesmo produto.
const RASTREIO = /^(?:matt_|cq_|utm_|gad_|gads_|gclid|gclsrc|gbraid|wbraid|srsltid|msclkid|fbclid|xptdk|sp_atk|hv[a-z]+=)/i;
/** O link sem os códigos de rastreio; o que escolhe o produto (vendedor, variação, quantidade) fica como estava. */
export function semRastreio(link) {
  const [, base, busca, ancora = ''] = String(link || '').match(/^([^?#]*)\?([^#]*)(#.*)?$/) || [];
  if (!busca) return link || '';
  const partes = busca.split('&');
  const ficam = partes.filter((p) => p && !RASTREIO.test(p));
  return ficam.length === partes.length ? link : `${base}${ficam.length ? `?${ficam.join('&')}` : ''}${ancora}`;
}
/** Título do anúncio colado como link: "(9) Kit 60 Borrachas | Parcelamento sem juros" → "Kit 60 Borrachas" */
const tituloDoAnuncio = (t) => t.replace(/^\(\d+\+?\)\s*/, '').replace(/\s+\|\s+[^|\d]{2,40}$/, '');

const ehBusca = (l) => /\/busca|\/search|[?&](q|k|query|busca|ntt|text|keyword)=|lista\.mercadolivre|\/lista\/|google\.[a-z.]+\/search/i.test(l || '');

/** Cabeçalho de uma aba de cotação: descrição e pelo menos uma coluna do que foi pesquisado, nas 12 primeiras linhas. */
export function cabecalhoPesquisa(linhas) {
  for (let r = 0; r < Math.min(12, linhas.length); r++) {
    const cab = (linhas[r] || []).map((x) => norm(x).replace(/\s+/g, ' ').trim());
    const col = (re, nao) => cab.findIndex((h) => h && h.length < 60 && re.test(h) && !(nao && nao.test(h)));
    const lote = col(/^descricao (do )?lote/);
    let desc = col(/^descricao (do )?item|^descricao tecnica|^descricao$|^descricao do produto|^produto$|^especificacao/);
    if (desc < 0) desc = lote >= 0 ? lote : col(/^item$/);
    if (desc < 0) continue;
    const c = {
      linha: r,
      desc,
      lote: lote !== desc ? lote : -1,
      numero: col(/^numero do (lote|item)|^lote$|^item$/),
      un: col(/^unidade|^un\.?$|^und\.?$|^unid|^medida/, /valor|preco/),
      marca: col(/^marca\b|marca oferecida/, /marcas? de refer/),
      fabricante: col(/^fabricante/),
      modelo: col(/^modelo/),
      ref: col(/^referencia$|^onde comprar|^modelo referencia/),
      link: col(/^links?\b/),
      compra: col(/^valor (unitario )?(de )?compra|^preco (unitario )?(de |com )?.{0,12}compra|^valor cotado/),
      lance: col(/^lance maximo|^valor maximo de lance|^lance proposto|^valor limite/),
      ganho: col(/^valor ganho/),
    };
    if (c.numero === c.desc) c.numero = -1;
    if (c.marca < 0 && c.ref < 0 && c.link < 0 && c.compra < 0) continue;
    return c;
  }
  return null;
}

/**
 * A licitação da planilha criada no site, pela linha de cima ("Órgão: …", "Processo: 45/2027 · Pregão: 12/2027", "Data da
 * disputa: 14/01/2027 às 09:00"); null nas planilhas de outro molde.
 * @param {any[][]} topo
 */
export function disputaDaPlanilha(topo = []) {
  const cels = topo.flat().map((x) => limpa(x));
  const achar = (re) => cels.map((t) => t.match(re)).find(Boolean) || [];
  const orgao = achar(/^Órgão:\s*(.+)$/i)[1] || '';
  const [, modalidade = '', pregao = ''] = achar(/·\s*([^:·]+):\s*(\d+\/\d{4})\s*$/);
  if (!orgao || !pregao) return null;
  const [, d, m, a, hora = ''] = achar(/^Data da disputa:\s*(\d{2})\/(\d{2})\/(\d{4})(?:\s+às\s+(\d{2}:\d{2}))?/i);
  return {
    orgao,
    modalidade: modalidade.trim(),
    pregao,
    processo: achar(/^Processo:\s*(\d+\/\d{4})/i)[1] || '',
    idPortal: achar(/^ID:\s*(\d{4,7})/i)[1] || '',
    data: d ? `${a}-${m}-${d}` : '',
    hora,
  };
}

/**
 * Tudo o que foi pesquisado em cada aba (com ou sem valor de compra: na hora do pedido, o link é o que importa).
 * "Onde comprar" nem sempre é link: às vezes é o fornecedor ou o catálogo ("ATACADO TAL", "catálogo tal, item 3104").
 * @param {{ nome: string, linhas: any[][], links: Record<string, string> }[]} abas
 * @param {{ arquivo: string, arquivoId?: string, link?: string, modificado?: string }} origem
 */
export function pesquisasDaPlanilha(abas, origem) {
  const out = [];
  for (const aba of abas) {
    const c = cabecalhoPesquisa(aba.linhas);
    if (!c) continue;
    const itens = [];
    for (let r = c.linha + 1; r < aba.linhas.length; r++) {
      const l = aba.linhas[r] || [];
      const lote = c.lote >= 0 ? limpa(l[c.lote]) : '';
      const item = limpa(l[c.desc]);
      const descricao = lote && !/^lote\b/i.test(lote) && !norm(item).startsWith(norm(lote)) ? `${lote} - ${item}` : item || lote;
      if (descricao.length < 3) continue;
      const cel = (k) => (c[k] >= 0 ? limpa(l[c[k]]) : '');
      const linkDa = (i) => {
        if (i < 0) return '';
        const daCelula = aba.links[`${letra(i)}${r + 1}`] || '';
        return /^https?:\/\/\S/i.test(daCelula) ? daCelula : (String(l[i] ?? '').match(/https?:\/\/\S+/i)?.[0] ?? '');
      };
      // o link fica na coluna LINK ou referencia, mas às vezes foi colado no modelo ou em outra coluna da linha
      let link = linkDa(c.link) || linkDa(c.ref) || linkDa(c.modelo);
      for (let i = 0; !link && i < Math.max(l.length, 16); i++) if (i !== c.desc && i !== c.lote) link = linkDa(i);
      link = semRastreio(link);
      const semUrl = (t) => limpa(t.replace(/https?:\/\/\S+/gi, '')).replace(/^link( do produto)?$/i, '');
      const marca = semUrl(cel('marca'));
      const compra = c.compra >= 0 ? valor(l[c.compra]) : null;
      const ondeAnotou = semUrl(cel('ref')) || (c.link >= 0 ? semUrl(cel('link')) : '');
      const referencia = link ? tituloDoAnuncio(ondeAnotou) : ondeAnotou;
      if (!link && !marca && !referencia && compra == null) continue;
      itens.push({
        numero: c.numero >= 0 ? limpa(l[c.numero]).replace(/\.0+$/, '') : '',
        descricao,
        un: cel('un').slice(0, 24),
        marca,
        modelo: semUrl(cel('modelo')),
        link,
        busca: ehBusca(link),
        referencia,
        compra,
        lance: c.lance >= 0 ? valor(l[c.lance]) : null,
        ganho: c.ganho >= 0 ? valor(l[c.ganho]) : null,
        linha: r + 1,
      });
    }
    if (!itens.length) continue;
    const topo = aba.linhas.slice(0, c.linha);
    const ident = identificarAba(origem.arquivo, aba.nome, topo);
    const disputa = disputaDaPlanilha(topo);
    // as porcentagens só vão junto quando a pessoa trocou: sem elas, valem as de sempre
    const taxas = taxasDaPlanilha(aba.linhas);
    out.push({
      ...origem,
      aba: aba.nome,
      data: dataDaPesquisa(ident, origem.modificado),
      ident,
      ...(disputa ? { disputa } : {}),
      ...(taxas && !taxasIguais(taxas, TAXAS_PADRAO) ? { taxas } : {}),
      itens,
    });
  }
  return out;
}

/**
 * Tira as cópias: a mesma aba no arquivo da cidade e na cópia dele (CIDADE e CIDADE.xlsx). Fica a do arquivo mais novo.
 * @template {{ modificado?: string, itens: any[] }} T
 * @param {T[]} planilhas @returns {T[]}
 */
export function semCopias(planilhas) {
  const ficam = [];
  for (const a of [...planilhas].sort((x, y) => String(y.modificado || '').localeCompare(String(x.modificado || '')))) {
    const chaves = a.itens.map((q) => `${q.numero}|${q.descricao.slice(0, 60)}|${q.link}|${q.compra ?? ''}|${q.marca}`);
    const copia = ficam.some((b) => b.chaves.size >= chaves.length * 0.9 && chaves.filter((k) => b.chaves.has(k)).length >= chaves.length * 0.95);
    if (!copia) ficam.push({ a, chaves: new Set(chaves) });
  }
  return ficam.map((x) => x.a);
}

/** Até quando a pesquisa já existia: a data da aba ou, quando só se sabe o ano, o fim dele */
const existiaEm = (data) => (String(data || '').length > 4 ? String(data).slice(0, 10) : data ? `${data}-12-31` : '');
/** A mesma compra: o mesmo link (ou, sem link, o mesmo item e fornecedor), a mesma marca e o mesmo valor */
const mesmaCompra = (q) => (q.compra == null ? '' : `${q.link || `${norm(q.descricao)}|${norm(q.referencia)}`}|${q.compra}|${norm(q.marca)}`);

/**
 * A planilha criada no site já vem com o que foi pesquisado antes. Lida de volta, essa linha não é pesquisa nova: fica com a data
 * da planilha mais antiga que tem a mesma compra (`desde`), e a tela continua avisando quando o preço é antigo.
 * @param {any[]} abas
 */
function comADataDaPesquisa(abas) {
  const primeira = new Map();
  const dela = (q, a) => {
    const [x, y] = [existiaEm(q.desde?.data), existiaEm(a.data)];
    return x && (!y || x < y) ? { dia: x, ...q.desde } : { dia: y, data: a.data, ate: semDataPropria(a) };
  };
  for (const a of abas)
    for (const q of a.itens) {
      const k = mesmaCompra(q);
      const d = k ? dela(q, a) : null;
      if (d?.dia && (!primeira.has(k) || d.dia < primeira.get(k).dia)) primeira.set(k, d);
    }
  return abas.map((a) => {
    const dia = existiaEm(a.data);
    let mudou = false;
    const itens = a.itens.map((q) => {
      const p = primeira.get(mesmaCompra(q));
      if (!p || (dia && p.dia >= dia)) return q;
      mudou = true;
      return { ...q, desde: { data: p.data, ate: p.ate } };
    });
    return mudou ? { ...a, itens } : a;
  });
}

/**
 * Junta listas de abas (a publicada e as que este navegador leu do Drive): da mesma aba do mesmo arquivo vale a versão
 * mais nova; as cópias em outros arquivos saem. A linha repetida de uma planilha mais antiga fica com a data dela.
 * @param {...any[]} listas
 */
export function juntarPesquisas(...listas) {
  const porId = new Map();
  for (const a of listas.flat()) {
    const id = `${a.arquivoId || a.arquivo}#${a.aba}`;
    const ja = porId.get(id);
    if (!ja || String(a.modificado || '') > String(ja.modificado || '')) porId.set(id, a);
  }
  return semCopias(comADataDaPesquisa([...porId.values()]));
}

// "RJ 45" e "RJ45", "CAT 5 E" e "CAT5E" são a mesma palavra
const juntarCodigos = (s) =>
  String(s ?? '')
    .replace(/\b(rj|usb|cr|lr)\s*[-.]?\s*(\d+)\b/gi, '$1$2')
    .replace(/\bcat\.?\s*(\d)\s*(e|a)?\b/gi, 'cat$1$2');
const palavras = (s) => new Set(tokens(juntarCodigos(s)).filter((t) => t.length > 1));
/** Códigos de modelo ("80a", "cr2032", "m401dne", "954xl"): produto com outro código é outro produto. */
const codigosDe = (s) =>
  new Set(
    (norm(juntarCodigos(s)).match(/[a-z0-9]+/g) || []).filter(
      (t) =>
        /\d/.test(t) &&
        /[a-z]/.test(t) &&
        !/^\d+([.,]\d+)?(kg|g|mg|l|lt|ml|cm|mm|m|mt|mts|w|v|un|und|und|gr|x\d+.*|fls|folhas|btus?|gb|tb|mb|pol|hz|ghz|mhz|k|mah|ah|va|p|em\d*|o|a?os?)$/.test(
          t,
        ),
    ),
  );
const outroCodigo = (a, b, curta) => (a.size && b.size ? ![...a].some((t) => b.has(t)) : a.size > 0 && curta);
// as mesmas descrições são comparadas muitas vezes: guarda as palavras de cada uma
const memoria = new Map();
const palavrasDe = (s) => {
  let p = memoria.get(s);
  if (!p) {
    if (memoria.size > 20000) memoria.clear();
    p = palavras(s);
    memoria.set(s, p);
  }
  return p;
};
/** Quanto da descrição mais curta aparece na outra (0 a 1). */
export function semelhanca(a, b) {
  const [x, y] = [palavrasDe(a), palavrasDe(b)];
  if (!x.size || !y.size) return 0;
  const [menor, maior] = x.size <= y.size ? [x, y] : [y, x];
  let n = 0;
  for (const t of menor) if (maior.has(t)) n++;
  return n / menor.size;
}

/** A cidade aparece no nome do arquivo, da aba ou nas linhas de cima, como palavra inteira ("uba" não é "pirauba"). */
const daCidade = (cidade, ident) => !!cidade && ` ${ident.texto.replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${cidade.replace(/[^a-z0-9]+/g, ' ')} `);

const loteDe = (v) => {
  const n = Number(String(v ?? '').replace(/^0+(?=\d)/, ''));
  return Number.isFinite(n) && String(v ?? '').trim() !== '' ? String(n) : String(v ?? '').trim();
};

/** Por que a aba é deste pregão ganho (ou null): ID do portal, processo, pregão, número solto ou data, na mesma cidade. */
export function abaDoPregao(p, ident) {
  const amm = String(p.amm || '');
  if (amm && ident.ids.includes(amm)) return { pontos: 100, como: 'ID do portal' };
  const cidade = cidadeDe(p.orgao);
  if (!daCidade(cidade, ident)) return null;
  if (amm && ident.idsSoltos.includes(amm)) return { pontos: 95, como: 'ID do portal' };
  const k = (x) => (x?.numero ? `${Number(x.numero)}/${x.ano}` : '');
  const [proc, preg] = [k(p.processo), k(p.edital)];
  if (proc && ident.processos.includes(proc)) return { pontos: 90, como: 'processo' };
  if (preg && ident.pregoes.includes(preg)) return { pontos: 85, como: 'pregão' };
  if (ident.numeros.some((n) => n === proc || n === preg)) return { pontos: 80, como: 'número do processo ou pregão' };
  const dia = String(p.dataPregao || '').slice(0, 10);
  if (dia && ident.datas.includes(dia)) return { pontos: 70, como: 'data da disputa' };
  return null;
}

/** A linha da aba que é o item ganho: mesmo número com a descrição parecida, ou a descrição quase igual. */
export function itemNaAba(it, aba) {
  const lote = loteDe(it.lote);
  let melhor = null;
  for (const q of aba.itens) {
    const mesmoNumero = loteDe(q.numero) === lote;
    const s = semelhanca(it.descricao, q.descricao);
    if (s < (mesmoNumero ? 0.34 : 0.7)) continue;
    const pontos = s + (mesmoNumero ? 1 : 0);
    if (!melhor || pontos > melhor.pontos) melhor = { pontos, q };
  }
  return melhor?.q || null;
}

/**
 * Aba sem ID nem número ("Folha3"): é do pregão quando, na planilha da mesma cidade, os itens ganhos aparecem com o mesmo
 * número e a mesma descrição (com um item só, a descrição precisa ser praticamente igual).
 */
export function abaPelosItens(p, aba) {
  const cidade = cidadeDe(p.orgao);
  const itens = p.itens || [];
  const i = aba.ident;
  if (!itens.length || !daCidade(cidade, i) || i.ids.length || i.processos.length || i.pregoes.length) return null;
  let iguais = 0;
  for (const it of itens)
    if (aba.itens.some((q) => loteDe(q.numero) === loteDe(it.lote) && semelhanca(it.descricao, q.descricao) >= (itens.length > 2 ? 0.6 : 0.9))) iguais++;
  return iguais >= Math.max(1, Math.ceil(itens.length * 0.6)) ? { pontos: 60, como: 'mesmos itens' } : null;
}

// link do produto vale mais que link de busca, que vale mais que linha sem link; empate: valor de compra e a mais nova
const nota = (x) => (x.link ? (x.busca ? 2 : 3) : x.referencia ? 1 : 0);
const melhorPesquisa = (a, b) =>
  nota(b) - nota(a) ||
  (b.compra != null) - (a.compra != null) ||
  b.pontos - a.pontos ||
  ordemDaData(b).localeCompare(ordemDaData(a)) ||
  String(b.modificado || '').localeCompare(String(a.modificado || ''));

const medidasDe = (s) =>
  tokens(s)
    .filter((t) => /^\d+(\.\d+)?[a-z]+$/.test(t))
    .sort()
    .join(' ');

// "UN", "Unid.", "FR" e "KIT" são uma unidade; caixa, pacote, fardo, quilo e metro não. "PC" (peça ou pacote) não diz.
const UNIDADES = [
  ['un', /^(un|uni|und|unid|unida|unidade|unidades|peca|kit|kt|cj|conj|conjunto|jg|jogo|fr|fra|frasco|gl|gal|galao|rl|rolo|vd|vidro|lata)\b/],
  ['cx', /^(cx|caixa)\b/],
  ['pct', /^(pct|pt|pac|pacot|pacote)\b/],
  ['fd', /^(fd|far|fardo)\b/],
  ['dz', /^(dz|duzia)\b/],
  ['par', /^(par|pr|pares)\b/],
  ['kg', /^(kg|quilo|quilograma)\b/],
  ['m', /^(m|mt|mts|metro|metros)\b/],
  ['l', /^(l|litro|litros)\b/],
  ['fl', /^(fl|fls|folha|folhas)\b/],
];
const classeDaUnidade = (u) => {
  const t = norm(u).replace(/[._]+/g, ' ').trim();
  return UNIDADES.find(([, re]) => re.test(t))?.[0] || '';
};
/** Pesquisado por unidade e pedido em caixa (ou o contrário): o valor de compra não serve sem conta. */
export function outraUnidade(a, b) {
  const [x, y] = [classeDaUnidade(a), classeDaUnidade(b)];
  return !!x && !!y && x !== y;
}

/**
 * Uma linha pesquisada com a planilha de onde veio e a data da pesquisa (a da planilha mais antiga, quando a linha é repetida dela).
 * @param {any} linha @param {any} a  a aba @param {any} [extra]
 */
export function comOrigem(linha, a, extra = {}) {
  const { desde, ...q } = linha;
  return {
    ...q,
    arquivo: a.arquivo,
    arquivoId: a.arquivoId,
    arquivoLink: a.link,
    aba: a.aba,
    data: desde ? desde.data : a.data,
    ate: desde ? desde.ate : semDataPropria(a),
    modificado: a.modificado,
    ...(a.taxas ? { taxas: a.taxas } : {}),
    ...extra,
  };
}

/**
 * Onde comprar cada item ganho: a pesquisa feita para aquele pregão.
 * @param {any[]} processos  processos ganhos (com itens)
 * @param {ReturnType<typeof pesquisasDaPlanilha>} planilhas
 * @returns {Map<string, any>}  chave "processo|lote"
 */
export function ondeComprar(processos, planilhas) {
  const out = new Map();
  for (const p of processos) {
    const abas = planilhas.map((a) => ({ a, m: abaDoPregao(p, a.ident) || abaPelosItens(p, a) })).filter((x) => x.m);
    if (!abas.length) continue;
    for (const it of p.itens || []) {
      const achados = [];
      for (const { a, m } of abas) {
        const q = itemNaAba(it, a);
        // aba sem a data da disputa: vale a do pregão ganho
        const doPregao = a.ident.datas.includes(a.data) || q?.desde ? '' : String(p.dataPregao || '').slice(0, 10);
        if (q) achados.push(comOrigem(q, a, { como: m.como, pontos: m.pontos, ...(doPregao && { data: doPregao, ate: false }) }));
      }
      if (achados.length) out.set(`${p.chave}|${it.lote ?? ''}`, achados.sort(melhorPesquisa)[0]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- termo novo: o que já foi pesquisado

const soTexto = (s) =>
  norm(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const maisNova = (a, b) =>
  nota(b) - nota(a) ||
  (b.compra != null) - (a.compra != null) ||
  ordemDaData(b).localeCompare(ordemDaData(a)) ||
  String(b.modificado || '').localeCompare(String(a.modificado || ''));

// o que vem na frente da descrição: o código do catálogo ("400798 - TONER...", "13032 Cabo de rede...") ou o número do item
// ("2. KIT MAQUIAGEM...", "ITEM 6 – FILTRO..."); "3-EM-1" fica
const NA_FRENTE = [
  /^(?:item|c[oó]d(?:igo)?)[\s.:nº°-]*\d{1,7}\s*[-–—:.)]?\s*(?=[a-zà-ú]{2})/i,
  /^\d{1,7}(?:\s+[-–—]\s*|\s*[-–—]\s+|\s*[:.)]\s*)(?=[a-zà-ú]{2})/i,
  /^\d{4,7}[-–—](?=[a-zà-ú]{2})/i,
  /^\d{5,7}\s+(?=[a-zà-ú]{3})/i,
];
/** Descrição para comparar: o mesmo produto aparece com e sem o código na frente, conforme o portal e o edital. */
const paraComparar = (d) => {
  const t = textoCerto(d).trim();
  const re = NA_FRENTE.find((r) => r.test(t));
  return re ? t.replace(re, '') : t;
};

/** Prepara as pesquisas para procurar (uma vez por leitura da base). */
export function indexarPesquisas(planilhas) {
  return planilhas.flatMap((a) =>
    a.itens
      .filter((q) => q.link || q.referencia || q.compra != null)
      .map((q) => {
        const d = paraComparar(q.descricao);
        return { ...comOrigem(q, a), descricao: textoCerto(q.descricao), tk: palavras(d), med: medidasDe(d), cod: codigosDe(d), txt: soTexto(d) };
      }),
  );
}

/**
 * O que já foi pesquisado para um item do termo.
 *   usar      a mesma descrição (o órgão repete o item) ou praticamente a mesma, com as mesmas medidas: a mais recente
 *   parecidas até 3 para a pessoa decidir: começam pelo mesmo produto, sem medida diferente
 * @param {string} descricao
 * @param {any[]} indice  o que indexarPesquisas devolve
 * @param {string} [unidade]  unidade do termo: pesquisa feita em outra (caixa x unidade) não entra sozinha
 */
export function pesquisaDoItem(descricao, indice, unidade = '') {
  descricao = paraComparar(descricao);
  const txt = soTexto(descricao);
  const tk = palavras(descricao);
  const med = medidasDe(descricao);
  const cod = codigosDe(descricao);
  const limpaIdx = ({ tk: _t, med: _m, cod: _c, txt: _x, s: _s, ...q }) => q;
  if (txt.length < 4 || !tk.size) return { usar: null, igual: false, parecidas: [] };
  const naUnidade = (q) => !outraUnidade(unidade, q.un);
  const iguais = indice.filter((q) => q.txt === txt).sort((a, b) => naUnidade(b) - naUnidade(a) || maisNova(a, b));
  if (iguais.length) {
    const serve = naUnidade(iguais[0]);
    return { usar: serve ? limpaIdx(iguais[0]) : null, igual: serve, parecidas: iguais.slice(serve ? 1 : 0, serve ? 4 : 3).map(limpaIdx) };
  }
  const primeira = txt.split(' ').find((w) => w.length > 2) || '';
  const quase = [];
  const parecidas = [];
  for (const q of indice) {
    if (!q.tk.size) continue;
    let n = 0;
    for (const t of tk) if (q.tk.has(t)) n++;
    if (!n) continue;
    const menor = n / Math.min(tk.size, q.tk.size);
    const maior = n / Math.max(tk.size, q.tk.size);
    const medidas = med === q.med;
    if (menor < 0.6 || outroCodigo(cod, q.cod, tk.size <= 8)) continue;
    if (menor >= 0.9 && maior >= 0.7 && medidas && Math.min(tk.size, q.tk.size) >= 2 && naUnidade(q)) quase.push({ ...q, s: maior });
    else if (menor >= 0.6 && (medidas || !med || !q.med) && primeira && q.txt.split(' ').slice(0, 4).includes(primeira)) parecidas.push({ ...q, s: maior });
  }
  quase.sort((a, b) => maisNova(a, b) || b.s - a.s);
  parecidas.sort((a, b) => b.s - a.s || maisNova(a, b));
  const vistos = new Set();
  const unicas = [...quase.slice(1), ...parecidas].filter((q) => {
    const k = q.link || `${q.referencia}|${q.marca}`;
    return !vistos.has(k) && vistos.add(k);
  });
  return { usar: quase.length ? limpaIdx(quase[0]) : null, igual: false, parecidas: unicas.slice(0, 3).map(limpaIdx) };
}

// ---------------------------------------------------------------- na hora do pedido: a conta e a lista de compras

/**
 * A conta de uma compra para um preço já ganho, como na planilha de custos: as despesas (frete, DIFAL e outras) sobre a compra e o
 * imposto sobre a venda.
 * @param {number | null | undefined} preco  preço unitário ganho
 * @param {number | null | undefined} compra  quanto custa comprar uma unidade
 * @param {import('./taxas.js').Taxas | null} [taxas]  as porcentagens da planilha daquele pregão; sem elas, as de sempre
 * @returns {{ custo: number | null, margem: number | null, ate: number, empata: number, taxas: import('./taxas.js').Taxas } | null}
 *   custo com despesas e imposto; margem (0 a 1); até quanto pagar para ter o lucro da planilha e para empatar
 */
export function contaDaCompra(preco, compra, taxas) {
  if (!(preco > 0)) return null;
  const t = taxas || TAXAS_PADRAO;
  const [despesas, imposto] = [t.despesas / 100, t.imposto / 100];
  // arredonda para baixo: pagar o teto ainda dá a margem prometida (centavos; item de centavos, 4 casas)
  const casas = preco < 1 ? 1e4 : 100;
  const teto = (lucro) => Math.max(0, Math.floor(((preco * (1 - imposto - lucro)) / (1 + despesas)) * casas + 1e-6) / casas);
  const custo = compra > 0 ? compra * (1 + despesas) + preco * imposto : null;
  return { custo, margem: custo == null ? null : (preco - custo) / preco, ate: teto(t.lucro / 100), empata: teto(0), taxas: t };
}

/**
 * O que comprar para um pedido: cada linha com o item ganho de onde ela veio (o preço e a unidade são os da ata) e a
 * pesquisa feita para ele antes da licitação.
 * @param {{ itens?: any[] }} pedido
 * @param {({ chave: string, k: number } | null)[] | undefined} ligados  central.pedidos.get(id).itens
 * @param {Map<string, any>} processos  chave → processo ganho
 * @param {Map<string, any>} compras  o que ondeComprar devolve
 */
export function comprasDoPedido(pedido, ligados, processos, compras) {
  return (pedido.itens || []).map((i, j) => {
    const l = ligados?.[j] || null;
    const corte = l ? l.chave.lastIndexOf('#') : -1;
    const p = l ? processos.get(l.chave.slice(0, corte)) : null;
    const ganho = p?.itens?.[Number(l.chave.slice(corte + 1))] || null;
    // pedido em caixa e ata em unidade (ou o contrário): a conta é feita na unidade da ata, que é a da pesquisa
    const k = ganho ? l.k || 1 : 1;
    const quantidade = typeof i.quantidade === 'number' ? Math.round(i.quantidade * k * 1000) / 1000 : null;
    return {
      descricao: limpa(i.descricao),
      // a descrição da ata é a do termo de referência: é com ela que se procura o que já foi pesquisado
      descricaoAta: limpa(ganho?.descricao || i.descricao),
      quantidade,
      un: (ganho && k !== 1 ? ganho.medida : i.un) || ganho?.medida || '',
      preco: ganho?.unitario ?? (k === 1 ? (i.unitario ?? null) : null),
      ligado: !!ganho,
      pesquisa: (ganho && compras.get(`${p.chave}|${ganho.lote ?? ''}`)) || null,
    };
  });
}

/** As porcentagens que as contas têm em comum; null: os itens vieram de planilhas com porcentagens diferentes */
const emComum = (todas) => (todas.every((t) => taxasIguais(t, todas[0])) ? todas[0] || TAXAS_PADRAO : null);
/** As porcentagens de um pedido (ver emComum) */
export const taxasDoPedido = (linhas) => emComum(linhas.filter((l) => l.preco > 0).map((l) => l.pesquisa?.taxas || TAXAS_PADRAO));

/** Quanto custa atender o pedido e quanto sobra, só com os itens que têm valor de compra pesquisado (`taxas`: ver emComum). */
export function totalDaCompra(linhas) {
  const t = { itens: linhas.length, comLink: 0, comValor: 0, compra: 0, custo: 0, venda: 0, lucro: 0 };
  const usadas = [];
  for (const l of linhas) {
    if (l.pesquisa?.link) t.comLink++;
    const c = contaDaCompra(l.preco, l.pesquisa?.compra, l.pesquisa?.taxas);
    if (!l.quantidade || c?.custo == null) continue;
    t.comValor++;
    t.compra += l.quantidade * l.pesquisa.compra;
    t.custo += l.quantidade * c.custo;
    t.venda += l.quantidade * l.preco;
    usadas.push(c.taxas);
  }
  for (const k of ['compra', 'custo', 'venda']) t[k] = Math.round(t[k] * 100) / 100;
  t.lucro = Math.round((t.venda - t.custo) * 100) / 100;
  return { ...t, taxas: emComum(usadas) };
}

/** @type {[RegExp, string][]} */
const LOJAS = [
  [/(^|\.)mercado(livre|libre|shops)\./, 'Mercado Livre'],
  [/(^|\.)magazine(luiza|voce)\.|(^|\.)magalu\./, 'Magalu'],
  [/(^|\.)amazon\./, 'Amazon'],
  [/(^|\.)shopee\./, 'Shopee'],
  [/(^|\.)kabum\./, 'KaBuM!'],
  [/(^|\.)casasbahia\./, 'Casas Bahia'],
  [/(^|\.)americanas\./, 'Americanas'],
  [/(^|\.)kalunga\./, 'Kalunga'],
  [/^(drive|docs)\.google\./, 'Google Drive'],
];
/** Nome da loja do link: "Mercado Livre", "Magalu" ou o endereço do site ("lojadomecanico.com.br"). */
export function lojaDoLink(link) {
  let host = '';
  try {
    host = new URL(link).hostname.toLowerCase();
  } catch {
    return '';
  }
  return LOJAS.find(([re]) => re.test(host))?.[1] || host.replace(/^www\./, '');
}

/** Busca do produto (Google Shopping): quando não há link salvo ou o anúncio saiu do ar. */
export function buscaDoProduto({ descricao = '', marca = '', modelo = '' }) {
  const curto = limpa(descricao)
    .split(' ')
    .filter((w) => /[a-z0-9]/i.test(w))
    .slice(0, 12)
    .join(' ');
  const antes = [marca, modelo].map(limpa).filter((x) => x && x.length < 40 && !norm(curto).includes(norm(x)));
  return `https://www.google.com/search?tbm=shop&q=${encodeURIComponent([curto, ...antes].join(' ').slice(0, 160))}`;
}

const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: v < 1 ? 4 : 2 }).replace(/\u00a0/g, ' ');

/**
 * A lista de compras de um pedido em texto, para copiar (WhatsApp, e-mail).
 * @param {string} titulo  "OF 123/2026 · Prefeitura Municipal de Rodeiro"
 * @param {{ descricao: string, quantidade: number | null, un?: string, preco?: number | null, pesquisa?: any }[]} linhas
 */
export function textoDaCompra(titulo, linhas) {
  const partes = [`COMPRAR · ${titulo}`];
  linhas.forEach((l, i) => {
    const q = l.pesquisa;
    const conta = contaDaCompra(l.preco, q?.compra, q?.taxas);
    const qtd = l.quantidade == null ? '' : `${l.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${l.un || 'un'}`.trim();
    const desc = limpa(l.descricao);
    partes.push(
      [
        `${i + 1}) ${[qtd, desc.length > 140 ? `${desc.slice(0, 137)}...` : desc].filter(Boolean).join(' · ')}`,
        [q?.marca && `Marca: ${q.marca}`, q?.modelo && `Modelo: ${q.modelo}`].filter(Boolean).join(' · '),
        q?.referencia && q.referencia !== q.link ? `${q.link ? 'Anúncio' : 'Onde'}: ${q.referencia}` : '',
        [q?.compra ? `Pesquisado por ${reais(q.compra)}` : '', conta ? `pagar até ${reais(conta.ate)} (lucro de ${porcentagem(conta.taxas.lucro)})` : '']
          .filter(Boolean)
          .join(' · '),
        q?.link || (q ? '' : 'Sem link salvo'),
      ]
        .filter(Boolean)
        .map((x, k) => (k ? `   ${x}` : x))
        .join('\n'),
    );
  });
  return partes.join('\n\n');
}
