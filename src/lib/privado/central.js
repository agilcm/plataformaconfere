// Central das licitações ganhas: liga as notas emitidas e os pedidos (AF, OF, OC, solicitação de empenho...) aos itens
// que a AGIL ganhou em cada processo. É daqui que saem PEDIDO, Falta Pedir e SITUAÇÃO dos itens ganhos e o
// acompanhamento das atas (saldo, validade, sem pedido, notas sem processo).
//
// Como um item de nota (ou de pedido) acha o item ganho:
//   1. o órgão: o mesmo CNPJ do processo; se nenhum processo tiver esse CNPJ, a mesma cidade (fundo municipal,
//      secretaria e caixa escolar têm CNPJ próprio);
//   2. o preço: o unitário da nota é o da homologação; caixa ou fardo na nota ("CAIXA COM 20", "C/50") divide pela
//      embalagem, e item da ata em caixa vendido por unidade multiplica; até 3% de diferença só com a descrição parecida;
//   3. a descrição: palavras em comum, cor e tamanho ("AZUL", "TAM M", "AAA") e códigos ("TN750");
//   4. o processo citado na nota ou no pedido ("PROCESSO LICITATORIO No. 0125/2024") e a ata que valia no dia.
// Numa mesma nota cada item da ata é usado uma vez (três canetas de cores diferentes vão para os três itens).
// Notas iguais com o mesmo empenho contam uma vez só: quase sempre uma foi cancelada e emitida de novo.
// O que não acha nada fica como "sem processo na pasta": venda direta, dispensa ou processo que não está no Drive.
import { cidadeDoOrgao } from '../historicoVitorias.js';
import { tokens } from '../termoReferencia.js';
import { DIAS_ALERTA, vigencia } from './relatorios.js';

const soDigitos = (s) => String(s || '').replace(/\D/g, '');
const semAcento = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const sem = (s) => semAcento(s).toUpperCase().replace(/\s+/g, ' ').trim();
const dia = (d) => String(d || '').slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(dia(b)) - Date.parse(dia(a))) / 86400000);
const somar = (lista, f) => lista.reduce((s, x, i) => s + (f(x, i) || 0), 0);
const arred = (n) => Math.round(n * 1000) / 1000;
const memo = (mapa, k, f) => {
  let v = mapa.get(k);
  if (v === undefined) {
    v = f();
    if (mapa.size > 20000) mapa.clear();
    mapa.set(k, v);
  }
  return v;
};
const TOKENS = new Map();
const FINAS = new Map();

/** "Rodeiro-MG" ou "Prefeitura Municipal de Rodeiro" → "RODEIRO" */
export const cidadeChave = (s) => sem(String(s || '').replace(/\s*-\s*[A-Z]{2}\s*$/i, ''));

/** "001782/2024" → "1782/2024" (processo, empenho, OF, AF e solicitação escritos de jeitos diferentes) */
export const refChave = (s) => {
  const m = String(s || '').match(/(\d{1,7})\s*\/\s*(\d{2,4})/);
  if (!m) return '';
  return `${Number(m[1])}/${m[2].length === 2 ? `20${m[2]}` : m[2]}`;
};

/** Todos os "número/ano" de um texto, normalizados */
export const refsDoTexto = (texto) =>
  new Set([...String(texto || '').matchAll(/(\d{1,7})\s*\/\s*(\d{4}|\d{2})(?!\d)/g)].map((m) => refChave(m[0])).filter(Boolean));

/** Quantas unidades vêm na embalagem ("CAIXA COM 20 U", "FARDO COM 6", "C/50"); 1 quando não diz */
export function pacote(descricao) {
  const m = sem(descricao).match(
    /(?:\bC\/\s*|\bCOM\s+|\bCX\s*C?\/?\s*|\bFARDO\s+(?:COM\s+)?|\bPCT?\s*C?\/?\s*)(\d{1,3})\s*(?:U\b|UN\b|UND|UNID|UNIDADES?\b|PCT|PACOTES?\b|ROLOS?\b|FOLHAS?\b|PECAS?\b)?/,
  );
  const k = m ? Number(m[1]) : 1;
  return k > 1 && k <= 500 ? k : 1;
}

const tokensDe = (s) => memo(TOKENS, s, () => new Set(tokens(s)));

/** Quanto duas descrições têm em comum (0 a 1), medido pela menor delas */
export function parecido(a, b) {
  const A = tokensDe(a);
  const B = tokensDe(b);
  if (!A.size || !B.size) return 0;
  let comum = 0;
  for (const t of A) if (B.has(t)) comum++;
  return comum / Math.min(A.size, B.size);
}

const PARADAS = new Set(
  'DE DA DO DAS DOS E EM COM PARA A O AS OS NO NA NOS NAS UM UMA C X UN UND UNID UNIDADE UNIDADES CX CAIXA PCT PACOTE PC PCS FD FARDO KIT'.split(' '),
);
/** Palavras da descrição, separando o que o PDF colou ("TAM MShort" → TAM M SHORT; "AAAcondicionadas" → AA ACONDICIONADAS) */
export const palavrasFinas = (s) =>
  memo(FINAS, s, () =>
    semAcento(s)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .toUpperCase()
      .replace(/(\d),(\d)/g, '$1.$2')
      .split(/[^A-Z0-9.]+/)
      .map((w) => w.replace(/^\.+|\.+$/g, ''))
      .filter((w) => w && !PARADAS.has(w)),
  );

/**
 * Quanto da descrição curta (nota, pedido) aparece na do item ganho (0 a 1). Palavra curta (tamanho P, M, AA)
 * tem de estar inteira; palavra longa pode estar colada a outra ("AZULCAIXA").
 */
export function fino(curta, longa) {
  const A = palavrasFinas(curta);
  if (!A.length) return 0;
  const B = palavrasFinas(longa);
  const inteiras = new Set(B);
  const colado = B.join('');
  let ok = 0;
  for (const w of A) if (w.length <= 3 ? inteiras.has(w) : colado.includes(w)) ok++;
  return ok / A.length;
}

const PRECO = 0.006;
/** Entregas de empenhos tirados no fim da ata ainda contam por este tempo depois do vencimento */
const FOLGA_DIAS = 60;

/** Mais que isto além de um ano da homologação é prorrogação; menos é só a ata assinada uns dias depois */
export const DIAS_PRORROGACAO = 60;

/**
 * Vigência com outra data final, vista na "Vigência Final" do pedido: a data em que a ata foi de fato assinada ou a
 * ata prorrogada
 */
export function vigenciaAte(base, validoAte, hoje = new Date(), antes = validoAte) {
  const hj = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const dias = Math.round((Date.parse(validoAte) - hj) / 86400000);
  const aMais = antes ? Math.round((Date.parse(validoAte) - Date.parse(antes)) / 86400000) : 0;
  return {
    base,
    validoAte,
    dias,
    situacao: dias < 0 ? 'vencido' : dias <= DIAS_ALERTA ? 'vencendo' : 'vigente',
    pedido: true,
    prorrogada: aMais > DIAS_PRORROGACAO,
  };
}

/**
 * Os itens ganhos que podem ser o item de nota ou de pedido, do mais provável para o menos.
 * @param {{ descricao: string, unitario?: number }} item
 * @param {any[]} candidatos  processos do órgão ({ p, v })
 * @param {string} data       emissão da nota ou data do pedido
 * @param {Set<string>} citados  chaves dos processos citados no documento
 */
export function opcoesDoItem(item, candidatos, data, citados = new Set()) {
  const unit = Number(item.unitario) || 0;
  const k = pacote(item.descricao);
  const out = [];
  for (const c of candidatos) {
    const base = dia(c.v.base);
    const naValidade = !!base && dia(data) >= base && (!c.v.validoAte || diasEntre(c.v.validoAte, data) <= FOLGA_DIAS);
    // ata mais recente (que já valia no dia) desempata
    const recente = base && dia(data) >= base ? 0.2 - Math.min(0.2, diasEntre(base, data) / 3650) : 0;
    const citado = citados.has(c.p.chave);
    c.p.itens.forEach((pi, i) => {
      const u = Number(pi.unitario) || 0;
      const s1 = parecido(item.descricao, pi.descricao);
      const s2 = fino(item.descricao, pi.descricao);
      const s = Math.max(s1, s2);
      let preco = 'sem';
      let fator = 1;
      if (unit > 0 && u > 0) {
        const kp = pacote(pi.descricao);
        if (Math.abs(u - unit) < PRECO) preco = 'igual';
        else if (k > 1 && Math.abs(u - unit / k) < PRECO + 0.001 * k) {
          preco = 'igual';
          fator = k;
        } else if (kp > 1 && Math.abs(u / kp - unit) < PRECO + 0.001 * kp) {
          preco = 'igual';
          fator = 1 / kp;
        } else if (Math.abs(u - unit) / u <= 0.03) preco = 'perto';
        else return;
        if (s < (preco === 'igual' ? (citado ? 0 : 0.2) : 0.5)) return;
      } else if (s < 0.7 || !(naValidade || citado)) return; // sem preço: só com descrição bem parecida
      const score = (preco === 'igual' ? 2 : preco === 'perto' ? 1 : 0) + s1 + s2 + (naValidade ? 0.5 : 0) + recente + (citado ? 1 : 0);
      out.push({ chave: `${c.p.chave}#${i}`, processo: c.p.chave, i, k: fator, preco, naValidade, citado, score });
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

const semScore = (o) => {
  if (!o) return null;
  const { score: _score, ...resto } = o;
  return resto;
};

/** O item ganho mais provável para um item avulso */
export function casarItem(item, candidatos, data, citados) {
  return semScore(opcoesDoItem(item, candidatos, data, citados)[0]);
}

/** Casa os itens de um documento de uma vez: cada item da ata é usado uma vez, salvo quando não sobra outro */
export function casarItens(itens, candidatos, data, citados) {
  const opcoes = (itens || []).map((it) => opcoesDoItem(it, candidatos, data, citados));
  const escolha = opcoes.map(() => null);
  const usados = new Set();
  const pares = opcoes.flatMap((ops, j) => ops.map((o) => ({ j, o }))).sort((a, b) => b.o.score - a.o.score || a.j - b.j);
  for (const { j, o } of pares) {
    if (escolha[j] || usados.has(o.chave)) continue;
    escolha[j] = o;
    usados.add(o.chave);
  }
  opcoes.forEach((ops, j) => {
    if (!escolha[j] && ops.length) escolha[j] = ops[0];
  });
  return escolha.map(semScore);
}

/**
 * Situação de um item ganho pelo que já foi pedido e pela validade da ata.
 * @param {{ ganho: number, pedido: number }} q  quantidades na unidade da ata
 * @param {{ situacao: string, dias: number | null }} v  vigência do processo
 * @param {string} [situacaoProcesso]  'homologado' | 'em-processo'
 */
export function situacaoItem({ ganho, pedido }, v, situacaoProcesso = 'homologado') {
  const falta = Math.max(0, ganho - pedido);
  const pct = ganho > 0 ? Math.round((Math.min(pedido, ganho) / ganho) * 100) : 0;
  if (situacaoProcesso === 'em-processo') return { id: 'aguardando', texto: 'Aguardando homologação', pct };
  if (ganho > 0 && pedido > ganho * 1.001) return { id: 'acima', texto: 'Acima do ganho', pct: 100 };
  if (ganho > 0 && falta <= ganho * 0.001) return { id: 'esgotado', texto: 'Esgotado', pct: 100 };
  if (v.situacao === 'vencido') return { id: 'vencida', texto: pedido > 0 ? `Vencida · ${pct}% pedido` : 'Vencida sem pedido', pct };
  const vence = v.situacao === 'vencendo' ? ` · vence em ${v.dias} ${v.dias === 1 ? 'dia' : 'dias'}` : '';
  if (pedido <= 0) return { id: 'a-pedir', texto: `A pedir${vence}`, pct: 0, vencendo: !!vence };
  return { id: 'parcial', texto: `Parcial · ${pct}%${vence}`, pct, vencendo: !!vence };
}

export const SITUACOES_ITEM = [
  ['a-pedir', 'A pedir'],
  ['parcial', 'Parcial'],
  ['esgotado', 'Esgotado'],
  ['vencida', 'Vencida'],
  ['acima', 'Acima do ganho'],
  ['aguardando', 'Aguardando homologação'],
];

const ordensDoTexto = (texto) =>
  [...String(texto || '').matchAll(/\b(?:OF|AF|OC|OS|SE)\b\.?\s*(?:N[º°o.]*\s*)?:?\s*(\d{4,})/gi)].map((m) => `#${Number(m[1])}`);
const refsDaNotaTexto = (n) =>
  [
    ...new Set(
      [...ordensDoTexto(n.obs), ...[...(n.ref?.empenho || []), ...(n.ref?.ordem || []), ...(n.ref?.solicitacao || [])].map((r) => refChave(r) || r)].filter(
        Boolean,
      ),
    ),
  ]
    .sort()
    .join(',');
/** A observação da nota sem a linha de tributos (que muda com o valor) */
const obsDaNota = (n) => sem(String(n.obs || '').replace(/(Total aproximado de tributos|Tributos aproximados|Inf\. Contribuinte)[^·]*·?/gi, ''));
const assinatura = (n) =>
  `${soDigitos(n.cnpj)}|${Number(n.total || 0).toFixed(2)}|${refsDaNotaTexto(n)}|${obsDaNota(n)}|${(n.itens || [])
    .map((it) => `${sem(it.descricao)}~${it.quantidade}~${it.unitario}`)
    .sort()
    .join('§')}`;

/**
 * Notas repetidas: o mesmo órgão, os mesmos itens, o mesmo valor, o mesmo empenho/OF e a mesma observação (ou nenhuma
 * referência e o mesmo dia). Notas iguais com empenho, OF ou local de entrega diferentes são vendas separadas (uma por
 * secretaria ou escola) e contam todas; nota parcial também.
 * @returns {Map<number, number>} número da repetida → número da que ficou
 */
export function notasRepetidas(notas) {
  const grupos = new Map();
  for (const n of notas || []) if (!n.ref?.parcial) grupos.set(assinatura(n), [...(grupos.get(assinatura(n)) || []), n]);
  const repetidas = new Map();
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const janela = refsDaNotaTexto(g[0]) ? 120 : 0;
    g.sort((a, b) => dia(a.emissao).localeCompare(dia(b.emissao)) || a.numero - b.numero);
    let ficou = g[0];
    for (const n of g.slice(1)) {
      if (Math.abs(diasEntre(ficou.emissao, n.emissao)) <= janela) repetidas.set(n.numero, ficou.numero);
      else ficou = n;
    }
  }
  return repetidas;
}

/** Os processos que um texto cita (número do processo ou do pregão/edital) */
const citadosEm = (texto, lista) => {
  const refs = refsDoTexto(texto);
  const out = new Set();
  if (!refs.size) return out;
  for (const c of lista) {
    const chaves = [refChave(`${c.p.processo?.numero}/${c.p.processo?.ano}`), c.p.edital ? refChave(`${c.p.edital.numero}/${c.p.edital.ano}`) : ''];
    if (chaves.some((k) => k && refs.has(k))) out.add(c.p.chave);
  }
  return out;
};

/**
 * Junta processos (leitura do Drive), notas emitidas e pedidos do e-mail.
 * @param {any[]} processos  leitura.resultado.processos
 * @param {any[]} notas      notas emitidas (prospeccao/notas.bin)
 * @param {any[]} pedidos    pedidos lidos do e-mail (prospeccao/pedidos.bin)
 */
export function montarCentral(processos, notas = [], pedidos = [], hoje = new Date()) {
  const cands = (processos || []).map((p) => ({ p, v: vigencia(p, hoje), cnpj: soDigitos(p.cnpjOrgao), cidade: cidadeChave(cidadeDoOrgao(p.orgao)) }));
  const porChave = new Map(cands.map((c) => [c.p.chave, c]));
  const agrupar = (f) => {
    const m = new Map();
    for (const c of cands) if (f(c)) m.set(f(c), [...(m.get(f(c)) || []), c]);
    return m;
  };
  const porCnpj = agrupar((c) => c.cnpj);
  const porCidade = agrupar((c) => c.cidade);
  const candidatosDe = (cnpj, cidade) => {
    const doCnpj = porCnpj.get(soDigitos(cnpj));
    if (doCnpj?.length) return { lista: doCnpj, modo: 'cnpj' };
    const daCidade = porCidade.get(cidadeChave(cidade));
    return daCidade?.length ? { lista: daCidade, modo: 'cidade' } : { lista: [], modo: '' };
  };
  const ativos = (pedidos || []).filter((pd) => !pd.cancelado);

  // pedidos primeiro: a "Vigência Final" do pedido mostra a ata prorrogada
  const pedidosOut = new Map();
  const ligadosDoPedido = new Map();
  for (const pd of pedidos || []) {
    const { lista } = candidatosDe(pd.cnpj, pd.cidade);
    const citados = citadosEm([pd.processo, pd.ata, pd.modalidade].join(' '), lista);
    const ligados = lista.length ? casarItens(pd.itens, lista, pd.data, citados) : [];
    ligadosDoPedido.set(pd.id, ligados);
    const processosDoPedido = [...new Set(ligados.filter(Boolean).map((m) => m.processo))];
    if (!pd.cancelado && pd.vigencia?.fim)
      for (const k of processosDoPedido) {
        const c = porChave.get(k);
        // compara sempre com um ano da homologação, mesmo depois de outro pedido já ter mudado a data
        if (c && c.v.validoAte && dia(pd.vigencia.fim) > c.v.validoAte) c.v = vigenciaAte(c.v.base, dia(pd.vigencia.fim), hoje, vigencia(c.p, hoje).validoAte);
      }
    pedidosOut.set(pd.id, {
      processos: processosDoPedido,
      ligados: ligados.filter(Boolean).length,
      notas: [],
      situacao: pd.cancelado ? 'cancelado' : 'aberto',
    });
  }

  // pedido ↔ nota: o mesmo empenho, OF/AF ou solicitação, no mesmo órgão, com a nota depois do pedido
  const refsDaNota = (n) =>
    new Set([...refsDoTexto(n.obs), ...[...(n.ref?.empenho || []), ...(n.ref?.ordem || []), ...(n.ref?.solicitacao || [])].map(refChave)].filter(Boolean));
  const refsDoPedido = (pd) => new Set([...(pd.empenho || []), pd.documento?.numero, pd.solicitacao, ...(pd.refs || [])].map(refChave).filter(Boolean));
  const numerosSoltos = (pd) =>
    new Set(
      [pd.documento?.numero, ...(pd.refs || [])]
        .filter((s) => !/\//.test(String(s || '')))
        .map((s) =>
          String(s || '')
            .replace(/\D/g, '')
            .replace(/^0+/, ''),
        )
        .filter((s) => s.length >= 4),
    );
  // "ORDEM DE COMPRA NUMERO: 681" na nota e "OC 681/2026" no pedido
  const ordensDaNota = (n) =>
    new Set((n.ref?.ordem || []).map((o) => String(o).split('/')[0].replace(/\D/g, '').replace(/^0+/, '')).filter((x) => x.length >= 3));
  const numeroDoDoc = (pd) =>
    String(pd.documento?.numero || '')
      .split('/')[0]
      .replace(/\D/g, '')
      .replace(/^0+/, '');
  const mesmoOrgao = (pd, n) => soDigitos(pd.cnpj) === soDigitos(n.cnpj) || (!!cidadeChave(pd.cidade) && cidadeChave(pd.cidade) === cidadeChave(n.municipio));
  const pedidoDaNota = new Map();
  for (const pd of [...ativos].sort((a, b) => dia(a.data).localeCompare(dia(b.data)))) {
    const refs = refsDoPedido(pd);
    const soltos = numerosSoltos(pd);
    for (const n of notas || []) {
      if (pedidoDaNota.has(n.numero) || !mesmoOrgao(pd, n) || dia(n.emissao) < dia(pd.data)) continue;
      const textoNota = ` ${String(n.obs || '').replace(/\D+/g, ' ')} `;
      const cita =
        [...refsDaNota(n)].some((r) => refs.has(r)) ||
        [...soltos].some((s) => textoNota.includes(` ${s} `) || new RegExp(` 0+${s} `).test(textoNota)) ||
        (numeroDoDoc(pd).length >= 3 && ordensDaNota(n).has(numeroDoDoc(pd)));
      if (!cita) continue;
      pedidoDaNota.set(n.numero, pd.id);
      pedidosOut.get(pd.id).notas.push(n.numero);
    }
  }
  // nota que não cita documento nenhum (nem empenho, nem ordem): vale o mesmo órgão e o mesmo valor, com a nota depois
  // do pedido, quando só um pedido e só uma nota se encaixam
  const semReferencia = (n) =>
    !refsDaNota(n).size && !ordensDaNota(n).size && !/\d{3,}/.test(String(n.obs || '').replace(/\d{2}\/\d{2}\/\d{4}|\d{5}-?\d{3}/g, ''));
  const mesmoValor = (pd, n) => Math.abs((Number(n.total) || 0) - (Number(pd.total) || 0)) < 0.005 && Number(pd.total) > 0;
  const soltosPed = [...ativos].filter((pd) => !pedidosOut.get(pd.id).notas.length);
  for (const pd of soltosPed) {
    const cand = (notas || []).filter(
      (n) => !pedidoDaNota.has(n.numero) && semReferencia(n) && mesmoOrgao(pd, n) && dia(n.emissao) >= dia(pd.data) && mesmoValor(pd, n),
    );
    if (cand.length !== 1) continue;
    const rivais = soltosPed.filter((o) => o !== pd && mesmoOrgao(o, cand[0]) && dia(cand[0].emissao) >= dia(o.data) && mesmoValor(o, cand[0]));
    if (rivais.length) continue;
    pedidoDaNota.set(cand[0].numero, pd.id);
    pedidosOut.get(pd.id).notas.push(cand[0].numero);
    pedidosOut.get(pd.id).pelaSoma = true;
  }
  const hojeTexto = dia(hoje.toISOString());
  // até quando as notas foram lidas: depois disso, pedido sem nota não quer dizer pedido atrasado
  const notasAte = (notas || []).reduce((m, n) => (dia(n.emissao) > m ? dia(n.emissao) : m), '');
  for (const pd of ativos) {
    const s = pedidosOut.get(pd.id);
    const prazo = dia(pd.prazo?.ate);
    // o prazo vale quando vem depois da data do documento e de quando ele chegou: uma AF emitida meses antes e mandada
    // agora (ou com o "prazo" igual à data de emissão) não nasce atrasada
    const vale = prazo && prazo > dia(pd.data) && prazo >= (dia(pd.email?.data) || dia(pd.data));
    const atrasou = vale && prazo < hojeTexto && (!notasAte || prazo <= notasAte);
    s.situacao = s.notas.length ? 'faturado' : atrasou ? 'atrasado' : 'aberto';
    s.prazo = vale ? prazo : '';
    // desde quando o pedido está com a AGIL (o e-mail; sem ele, a data do documento)
    const desde = dia(pd.email?.data) || dia(pd.data);
    const entre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5);
    s.alemDasNotas = !s.notas.length && !!notasAte && ((!!desde && desde > notasAte) || (!!vale && prazo > notasAte));
    s.dias = desde ? entre(desde, hojeTexto) : null;
    // dias sem nota que dá para afirmar: até a última nota lida
    s.diasSemNota = desde ? entre(desde, notasAte && notasAte < hojeTexto ? notasAte : hojeTexto) : null;
  }

  /** @type {Map<string, { pedido: number, faturado: number, valorFaturado: number, emAberto: number, ligacoes: any[] }>} */
  const itens = new Map();
  const doItem = (chave) => {
    if (!itens.has(chave)) itens.set(chave, { pedido: 0, faturado: 0, valorFaturado: 0, emAberto: 0, ligacoes: [] });
    return itens.get(chave);
  };
  const cobertoPorPedido = new Set();
  for (const pd of ativos) {
    const s = pedidosOut.get(pd.id);
    (ligadosDoPedido.get(pd.id) || []).forEach((m, j) => {
      if (!m) return;
      const it = pd.itens[j];
      const quantidade = arred((Number(it.quantidade) || 0) * m.k);
      const x = doItem(m.chave);
      x.ligacoes.push({
        tipo: 'pedido',
        id: pd.id,
        doc: `${pd.documento?.tipo || 'Pedido'} ${pd.documento?.numero || ''}`.trim(),
        data: dia(pd.data),
        quantidade,
        total: Number(it.total) || 0,
        situacao: s.situacao,
      });
      if (s.situacao !== 'faturado') x.emAberto += quantidade;
      cobertoPorPedido.add(`${pd.id}|${m.chave}`);
    });
  }

  const repetidas = notasRepetidas(notas);
  const notasOut = new Map();
  for (const n of notas || []) {
    const { lista, modo } = candidatosDe(n.cnpj, n.municipio);
    const pedido = pedidoDaNota.get(n.numero) || '';
    if (repetidas.has(n.numero)) {
      notasOut.set(n.numero, {
        processos: [],
        ligados: 0,
        itens: (n.itens || []).length,
        semProcesso: false,
        porCidade: false,
        pedido,
        repetidaDe: repetidas.get(n.numero),
        modo: '',
      });
      continue;
    }
    const citados = citadosEm([n.obs, ...(n.ref?.processo || []), ...(n.ref?.pregao || []), ...(n.ref?.empenho || [])].join(' '), lista);
    let ligados = lista.length ? casarItens(n.itens, lista, n.emissao, citados) : [];
    let modoNota = 'itens';
    if (lista.length && !ligados.some(Boolean)) {
      // a nota inteira é um processo (ou um item) com outro detalhamento: o mesmo valor total
      const alvo = lista
        .flatMap((c) => [
          { c, total: c.p.valorAgil || somar(c.p.itens, (it) => it.subtotal), itens: c.p.itens.map((_, i) => i) },
          ...c.p.itens.map((it, i) => ({ c, total: Number(it.subtotal) || 0, itens: [i] })),
        ])
        .filter((a) => a.total > 0 && Math.abs(n.total - a.total) / a.total <= 0.01 && dia(n.emissao) >= dia(a.c.v.base))
        .sort((a, b) => Number(citados.has(b.c.p.chave)) - Number(citados.has(a.c.p.chave)) || b.itens.length - a.itens.length)[0];
      if (alvo) {
        modoNota = 'total';
        ligados = alvo.itens.map((i) => ({
          chave: `${alvo.c.p.chave}#${i}`,
          processo: alvo.c.p.chave,
          i,
          k: 1,
          preco: 'total',
          naValidade: true,
          citado: false,
        }));
        for (const m of ligados) {
          const pi = alvo.c.p.itens[m.i];
          const x = doItem(m.chave);
          const quantidade = Number(pi.quantidade) || 0;
          const parte = (n.total * (Number(pi.subtotal) || 0)) / alvo.total;
          x.faturado += quantidade;
          x.valorFaturado += parte;
          x.ligacoes.push({
            tipo: 'nota',
            numero: n.numero,
            data: dia(n.emissao),
            quantidade,
            total: parte,
            pedido,
            coberta: !!pedido && cobertoPorPedido.has(`${pedido}|${m.chave}`),
            pelaNota: true,
          });
        }
      }
    }
    if (modoNota === 'itens')
      ligados.forEach((m, j) => {
        if (!m) return;
        const it = n.itens[j];
        const quantidade = arred((Number(it.quantidade) || 0) * m.k);
        const x = doItem(m.chave);
        x.faturado += quantidade;
        x.valorFaturado += Number(it.total) || 0;
        x.ligacoes.push({
          tipo: 'nota',
          numero: n.numero,
          data: dia(n.emissao),
          quantidade,
          total: Number(it.total) || 0,
          pedido,
          coberta: !!pedido && cobertoPorPedido.has(`${pedido}|${m.chave}`),
        });
      });
    const processosDaNota = [...new Set(ligados.filter(Boolean).map((m) => m.processo))];
    notasOut.set(n.numero, {
      processos: processosDaNota,
      ligados: modoNota === 'total' ? (n.itens || []).length : ligados.filter(Boolean).length,
      itens: (n.itens || []).length,
      semProcesso: !processosDaNota.length,
      porCidade: modo === 'cidade',
      pedido,
      repetidaDe: null,
      modo: processosDaNota.length ? modoNota : '',
    });
  }

  // PEDIDO = o que os pedidos pediram + o que as notas entregaram sem um pedido lido (ou fora do pedido lido)
  for (const x of itens.values()) {
    x.pedido = arred(somar(x.ligacoes, (l) => (l.tipo === 'pedido' ? l.quantidade : l.coberta ? 0 : l.quantidade)));
    x.faturado = arred(x.faturado);
    x.emAberto = arred(x.emAberto);
    x.ligacoes.sort((a, b) => b.data.localeCompare(a.data));
  }

  const processosOut = new Map();
  for (const c of cands) {
    const linhas = (c.p.itens || []).map((it, i) => {
      const x = itens.get(`${c.p.chave}#${i}`) || { pedido: 0, faturado: 0, valorFaturado: 0, emAberto: 0, ligacoes: [] };
      const ganho = Number(it.quantidade) || 0;
      const unitario = Number(it.unitario) || 0;
      const falta = Math.max(0, ganho - x.pedido);
      return {
        ...x,
        ganho,
        falta: arred(falta),
        saldo: falta * unitario,
        valorPedido: Math.min(x.pedido, ganho) * unitario,
        emAbertoValor: x.emAberto * unitario,
        situacao: situacaoItem({ ganho, pedido: x.pedido }, c.v, c.p.situacao),
      };
    });
    const datas = linhas.flatMap((l) => l.ligacoes.map((g) => g.data)).sort();
    const ultima = datas.at(-1) || '';
    const ganhoValor = c.p.valorAgil || somar(c.p.itens || [], (it) => it.subtotal);
    const pedidoValor = somar(linhas, (l) => l.valorPedido);
    processosOut.set(c.p.chave, {
      v: c.v,
      itens: linhas,
      ganho: ganhoValor,
      pedidoValor,
      faturado: somar(linhas, (l) => l.valorFaturado),
      saldo: somar(linhas, (l) => l.saldo),
      emAbertoValor: somar(linhas, (l) => l.emAbertoValor),
      pct: ganhoValor > 0 ? Math.min(100, Math.round((pedidoValor / ganhoValor) * 100)) : 0,
      ultima,
      diasSemPedido: ultima ? diasEntre(ultima, hojeTexto) : null,
      acima: linhas.filter((l) => l.situacao.id === 'acima').length,
    });
  }

  return { itens, notas: notasOut, pedidos: pedidosOut, processos: processosOut, repetidas, notasAte };
}

/** Quanto tempo sem pedido já merece aviso numa ata valendo */
export const DIAS_SEM_PEDIDO = 60;

const rotulo = (p) => `${p.orgao} · ${p.processo?.numero}/${p.processo?.ano}`;
const docDe = (pd) => `${pd.documento?.tipo || 'Pedido'} ${pd.documento?.numero || ''}`.trim();
const dataBr = (d) => dia(d).split('-').reverse().join('/');

/**
 * Avisos do acompanhamento, do mais urgente para o menos.
 * @returns {{ nivel: 'alto' | 'medio' | 'info', tipo: string, processo?: string, pedido?: string, texto: string, valor?: number }[]}
 */
/** Pedido sem nota há mais que isto (e sem prazo no documento) vira "Atenção" */
export const DIAS_PEDIDO_PARADO = 30;

export function avisosDaCentral(processos, central, notas = [], pedidos = []) {
  const avisos = [];
  for (const pd of pedidos || []) {
    if (central.pedidos.get(pd.id)?.situacao === 'atrasado')
      avisos.push({
        nivel: 'alto',
        tipo: 'atrasado',
        pedido: pd.id,
        texto: `${pd.orgao}: ${docDe(pd)} passou do prazo de entrega (${dataBr(pd.prazo?.ate)}) e não tem nota`,
        valor: pd.total,
      });
  }
  for (const p of processos || []) {
    const c = central.processos.get(p.chave);
    if (!c || p.situacao === 'em-processo') continue;
    if (c.acima)
      avisos.push({
        nivel: 'alto',
        tipo: 'acima',
        processo: p.chave,
        texto: `${rotulo(p)}: ${c.acima} ${c.acima === 1 ? 'item pedido' : 'itens pedidos'} acima da quantidade ganha`,
      });
    if (c.v.situacao === 'vencendo' && c.saldo > 0.009)
      avisos.push({
        nivel: 'alto',
        tipo: 'vencendo',
        processo: p.chave,
        texto: `${rotulo(p)}: a ata vence em ${c.v.dias} ${c.v.dias === 1 ? 'dia' : 'dias'} e ainda tem saldo a pedir`,
        valor: c.saldo,
      });
    if (c.v.situacao !== 'vencido' && c.saldo > 0.009 && (c.diasSemPedido === null || c.diasSemPedido >= DIAS_SEM_PEDIDO))
      avisos.push({
        nivel: 'medio',
        tipo: 'parado',
        processo: p.chave,
        texto: c.diasSemPedido === null ? `${rotulo(p)}: ata valendo e nenhum pedido ainda` : `${rotulo(p)}: ${c.diasSemPedido} dias sem pedido`,
        valor: c.saldo,
      });
  }
  const porNumero = new Map((notas || []).map((n) => [n.numero, n]));
  for (const [rep, ficou] of central.repetidas || []) {
    const n = porNumero.get(rep);
    avisos.push({
      nivel: 'medio',
      tipo: 'repetida',
      texto: `${n?.orgao || ''}: as notas ${ficou} e ${rep} têm os mesmos itens e valor (${dataBr(n?.emissao)}). A central contou só uma; confira se uma foi cancelada.`,
      valor: n?.total,
    });
  }
  for (const pd of pedidos || []) {
    const s = central.pedidos.get(pd.id);
    if (s?.situacao !== 'aberto') continue;
    const ate = central.notasAte ? ` (as notas lidas vão até ${dataBr(central.notasAte)})` : '';
    if (!s.alemDasNotas && s.diasSemNota != null && s.diasSemNota > DIAS_PEDIDO_PARADO)
      avisos.push({ nivel: 'medio', tipo: 'aberto', pedido: pd.id, texto: `${pd.orgao}: ${docDe(pd)} sem nota há ${s.dias} dias`, valor: pd.total });
    else
      avisos.push({
        nivel: 'info',
        tipo: 'aberto',
        pedido: pd.id,
        texto: `${pd.orgao}: ${docDe(pd)} ainda sem nota${s.prazo ? `, prazo ${dataBr(s.prazo)}` : ''}${ate}`,
        valor: pd.total,
      });
  }
  const semProcesso = new Map();
  for (const n of notas || []) {
    if (!central.notas.get(n.numero)?.semProcesso) continue;
    const k = n.orgao || n.cnpj;
    const g = semProcesso.get(k) || { notas: 0, valor: 0 };
    semProcesso.set(k, { notas: g.notas + 1, valor: g.valor + (Number(n.total) || 0) });
  }
  for (const [orgao, g] of [...semProcesso].sort((a, b) => b[1].valor - a[1].valor))
    avisos.push({
      nivel: 'info',
      tipo: 'sem-processo',
      texto: `${orgao}: ${g.notas} ${g.notas === 1 ? 'nota' : 'notas'} sem processo na pasta (venda direta, dispensa ou processo fora do Drive)`,
      valor: g.valor,
    });
  const ordem = { alto: 0, medio: 1, info: 2 };
  return avisos.sort((a, b) => ordem[a.nivel] - ordem[b.nivel] || (b.valor || 0) - (a.valor || 0));
}
