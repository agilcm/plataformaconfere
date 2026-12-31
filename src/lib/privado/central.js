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
//
// Como um pedido acha a nota: a que cita o empenho, a OF, a AF ou a solicitação; se a nota trocou o número (ou não cita
// nenhum), a do mesmo órgão com o mesmo valor e os mesmos itens; entrega em partes, as notas que somam o valor do pedido.
//
// A planilha de controle do Allan (dados/privado/controle.equipe, conferida pregão a pregão) manda onde ela cobre:
// a situação de cada nota (cancelada, inutilizada, anulada, duplicada, perda, dispensa), o processo de cada nota e o
// item do edital de cada linha da nota. Nota cancelada não conta em nada. Depois da última nota da planilha, a central
// liga sozinha, como acima.
import { cidadeDoOrgao } from '../historicoVitorias.js';
import { tokens } from '../termoReferencia.js';
import { DIAS_ALERTA, vigencia } from './relatorios.js';
import { nomeDoPedido } from './nomePedido.js';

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

/** "0080/2024", "80/2024" ou "Processo 080-2024" → "80/2024" */
export const numeroProcesso = (s) => {
  const m = String(s || '').match(/0*(\d{1,7})\s*[/-]\s*(\d{4})(?!\d)/);
  return m ? `${Number(m[1])}/${m[2]}` : '';
};
/** Os dois números de um processo: o do processo e o do edital (pregão, dispensa), que a planilha às vezes usa */
const numerosDoProcesso = (p) =>
  [numeroProcesso(`${p.processo?.numero}/${p.processo?.ano}`), numeroProcesso(`${p.edital?.numero}/${p.edital?.ano}`)].filter(Boolean);
/** "Câmara Municipal de Ubá" → camara; SAAE / Serviço Autônomo → saae; o resto (prefeitura, município, fundo) → prefeitura */
const tipoOrgao = (nome) => (/\bCAMARA\b/.test(sem(nome)) ? 'camara' : /\bSAAE\b|AUTONOMO DE AGUA/.test(sem(nome)) ? 'saae' : 'prefeitura');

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
/**
 * Palavras da descrição, separando o que o PDF colou ("TAM MShort" → TAM M SHORT; "AAAcondicionadas" → AA ACONDICIONADAS) e o
 * que a nota abreviou com ponto ("ADOC.LIQ." → ADOC LIQ)
 */
export const palavrasFinas = (s) =>
  memo(FINAS, s, () =>
    semAcento(s)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .toUpperCase()
      .replace(/(\d),(\d)/g, '$1.$2')
      .replace(/([A-Z])\.(?=[A-Z])/g, '$1 ')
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

/** Quanto pesa a linha do pedido no par da nota: desempata, mas não passa por cima do nome do produto */
const DO_PEDIDO = 0.5;

/**
 * Casa os itens de um documento de uma vez: cada item da ata é usado uma vez, salvo quando não sobra outro.
 * @param {any[]} itens
 * @param {any[]} candidatos
 * @param {string} data
 * @param {Set<string>} [citados]
 * @param {(item: any) => Set<string>} [noPedido]  na nota: os itens ganhos das linhas do pedido dela com a mesma quantidade e o
 *   mesmo preço. A nota abrevia o que o pedido escreve por extenso ("Tinta - Preta" para "tinta na cor preto")
 */
export function casarItens(itens, candidatos, data, citados, noPedido = () => new Set()) {
  const opcoes = (itens || []).map((it) => {
    const dele = noPedido(it);
    const ops = opcoesDoItem(it, candidatos, data, citados);
    if (!dele.size) return ops;
    return ops.map((o) => (dele.has(o.chave) ? { ...o, score: o.score + DO_PEDIDO } : o)).sort((a, b) => b.score - a.score);
  });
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
  if (ganho > 0 && pedido > ganho * 1.001) return { id: 'acima', texto: 'Pedido acima do ganho', pct: 100 };
  if (ganho > 0 && falta <= ganho * 0.001) return { id: 'esgotado', texto: 'Pediu tudo', pct: 100 };
  if (v.situacao === 'vencido') return { id: 'vencida', texto: pedido > 0 ? `Vencido · ${pct}% pedido` : 'Vencido sem pedido', pct };
  const vence = v.situacao === 'vencendo' ? ` · vence em ${v.dias} ${v.dias === 1 ? 'dia' : 'dias'}` : '';
  if (pedido <= 0) return { id: 'a-pedir', texto: `Está válido · a pedir${vence}`, pct: 0, vencendo: !!vence };
  return { id: 'parcial', texto: `Está válido · ${pct}% pedido${vence}`, pct, vencendo: !!vence };
}

export const SITUACOES_ITEM = [
  ['a-pedir', 'Está válido · a pedir'],
  ['parcial', 'Está válido · parte pedida'],
  ['esgotado', 'Pediu tudo'],
  ['vencida', 'Vencido'],
  ['acima', 'Pedido acima do ganho'],
  ['aguardando', 'Aguardando homologação'],
];

/** Situação do pregão, como na planilha de controle, com o filtro da tela Inicial */
export const ESTADOS_PREGAO = [
  ['valido', 'Válido'],
  ['verificar', 'Passível de verificar'],
  ['analise', 'Em análise'],
  ['pediu-tudo', 'Pediu tudo'],
  ['vencido', 'Vencido'],
];
const maisDias = (d, n) => new Date(Date.parse(`${dia(d)}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dataBrCurta = (d) => dia(d).split('-').reverse().join('/');

/**
 * Situação do pregão:
 *   em análise: a Ágil disputou e a homologação ainda não saiu;
 *   pediu tudo: nenhum item com saldo;
 *   válido: com saldo e valendo (um ano da homologação, ou a vigência que o pedido trouxe);
 *   vencido: com saldo e a ata já venceu;
 *   passível de verificar: com algo a conferir: item pedido acima do ganho, ou um ano do pregão (a conta da planilha)
 *   já passou e a ata, contada da homologação, ainda vale (ou o contrário), ou sem data nenhuma.
 * @param {{ situacao?: string, linhas: { falta: number, situacao: { id: string } }[], v: any, dataPregao?: string, hoje?: Date }} x
 * @returns {{ id: string, texto: string, motivos: string[] }}
 */
export function estadoDoPregao({ situacao, linhas, v, dataPregao, hoje = new Date() }) {
  const texto = (id) => ESTADOS_PREGAO.find((e) => e[0] === id)[1];
  const r = (id, motivos = []) => ({ id, texto: texto(id), motivos });
  if (situacao === 'em-processo') return r('analise', ['A Ágil disputou e a homologação ainda não saiu']);
  const acima = (linhas || []).filter((l) => l.situacao?.id === 'acima').length;
  const motivos = acima ? [`${acima} ${acima === 1 ? 'item pedido' : 'itens pedidos'} acima do ganho`] : [];
  if (!(linhas || []).some((l) => l.falta > 0.0005)) return acima ? r('verificar', motivos) : r('pediu-tudo');
  const hj = dia(hoje.toISOString());
  const fimPregao = dataPregao ? maisDias(dataPregao, 365) : '';
  // a planilha: "data do pregão + 365 > hoje"
  const pelaPlanilha = fimPregao ? fimPregao > hj : null;
  const pelaAta = !v || v.situacao === 'sem-data' ? null : v.situacao !== 'vencido';
  // vigência que veio no pedido do órgão vale por si
  if (!v?.pedido) {
    if (pelaPlanilha === false && pelaAta)
      motivos.push(`Um ano do pregão venceu em ${dataBrCurta(fimPregao)}, mas pela homologação a ata vale até ${dataBrCurta(v.validoAte)}`);
    if (pelaPlanilha && pelaAta === false) motivos.push(`A ata venceu em ${dataBrCurta(v.validoAte)}, mas um ano do pregão vai até ${dataBrCurta(fimPregao)}`);
  }
  if (motivos.length) return r('verificar', motivos);
  const valendo = pelaAta ?? pelaPlanilha;
  if (valendo == null) return r('verificar', ['Sem data do pregão nem da homologação']);
  const ate = v?.validoAte || fimPregao;
  if (!valendo) return r('vencido', [`Venceu em ${dataBrCurta(ate)}`]);
  return r('valido', [
    v?.situacao === 'vencendo'
      ? `Vence em ${v.dias} ${v.dias === 1 ? 'dia' : 'dias'} (${dataBrCurta(ate)})`
      : `Vale até ${dataBrCurta(ate)}${v?.pedido ? ' (vigência do pedido)' : ''}`,
  ]);
}

/**
 * O que a planilha de controle diz de uma nota.
 * @param {{ status?: string, processo?: string } | undefined} c  linha da aba Notas
 * @returns {{ id: string, texto: string, conta: boolean, processo?: string } | null}  conta: entra nos pedidos e itens
 */
export function estadoDaNotaNoControle(c) {
  if (!c) return null;
  const st = sem(c.status);
  const pr = sem(c.processo);
  if (/CANCELAD/.test(st) || /CANCELAD/.test(pr)) return { id: 'cancelada', texto: 'Cancelada', conta: false };
  if (/INUTILIZAD/.test(st)) return { id: 'inutilizada', texto: 'Inutilizada', conta: false };
  if (/ANULAD/.test(pr)) return { id: 'anulada', texto: 'Anulada', conta: false };
  if (/DUPLICAD/.test(pr)) return { id: 'duplicada', texto: 'Duplicada', conta: false };
  if (/PERDA/.test(pr)) return { id: 'perda', texto: 'Perda', conta: false };
  if (/DISPENSA/.test(pr)) return { id: 'dispensa', texto: 'Dispensa', conta: true };
  return { id: 'valida', texto: /CORREC/.test(st) ? 'Carta de correção' : 'Autorizada', conta: true, processo: numeroProcesso(c.processo) };
}

/** A planilha de controle arrumada para consulta */
function indiceDoControle(controle) {
  if (!controle) return null;
  const notas = new Map();
  // o mesmo número duas vezes (série diferente inutilizada depois): vale a autorizada
  for (const n of controle.notas || []) if (!notas.has(n.numero) || /AUTORIZ|CORREC/.test(sem(n.status))) notas.set(n.numero, n);
  const itensNota = new Map();
  for (const r of controle.itensNota || []) itensNota.set(r.numero, [...(itensNota.get(r.numero) || []), r]);
  return { notas, itensNota, itens: controle.itens || [], licitacoes: controle.licitacoes || [] };
}

/** A linha da planilha (aba ITEM EMITIDOS) que é este item da nota: a mesma quantidade e o mesmo preço, ou a descrição */
function linhaDaPlanilha(it, linhas, usadas) {
  const q = Number(it.quantidade) || 0;
  const u = Number(it.unitario) || 0;
  const d = sem(it.descricao);
  let melhor = null;
  let nota = 0;
  linhas.forEach((r, i) => {
    if (usadas.has(i)) return;
    const rd = sem(r.descricao);
    const mesmoTexto = rd && d && (d.startsWith(rd.slice(0, 40)) || rd.startsWith(d.slice(0, 40)));
    const mesmoNumero = Math.abs((Number(r.quantidade) || 0) - q) < 0.001 && Math.abs((Number(r.unitario) || 0) - u) < 0.011;
    const n = (mesmoNumero ? 2 : 0) + (mesmoTexto ? 2 : parecido(rd, d) >= 0.6 ? 1 : 0);
    if (n > nota) [melhor, nota] = [i, n];
  });
  if (melhor === null || nota < 2) return null;
  usadas.add(melhor);
  return linhas[melhor];
}

/** O item do processo que a planilha deu para a linha da nota (pelo nº do item da aba Itens Ganhos; senão, pela descrição) */
function itemDaPlanilha(p, r, itensCtrl) {
  const num = numeroProcesso(r.processo);
  const nome = sem(r.itemEdital);
  const ganho = itensCtrl.find(
    (x) => numeroProcesso(x.processo) === num && sem(x.descricao) === nome && (!x.cnpj || !r.cnpj || soDigitos(x.cnpj) === soDigitos(r.cnpj)),
  );
  const itens = p.itens || [];
  if (ganho) {
    const pelaPosicao = itens.findIndex((it) => String(it.lote ?? '').replace(/^0+/, '') === String(ganho.item ?? '').replace(/^0+/, ''));
    const confere = (it) =>
      Math.abs((Number(it.quantidade) || 0) - (Number(ganho.quantidade) || 0)) < 0.001 &&
      Math.abs((Number(it.unitario) || 0) - (Number(ganho.unitario) || 0)) < 0.011;
    if (pelaPosicao >= 0 && confere(itens[pelaPosicao])) return pelaPosicao;
    const pelosNumeros = itens.findIndex(confere);
    if (pelosNumeros >= 0) return pelosNumeros;
  }
  let melhor = -1;
  let nota = 0.6;
  itens.forEach((it, i) => {
    const n = Math.max(parecido(nome, it.descricao), fino(nome, it.descricao));
    if (n > nota) [melhor, nota] = [i, n];
  });
  return melhor;
}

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
  // a nota que veio só do extrato financeiro não traz os itens: duas do mesmo valor no mesmo dia são duas entregas
  for (const n of notas || []) if (!n.ref?.parcial && !n.doExtrato) grupos.set(assinatura(n), [...(grupos.get(assinatura(n)) || []), n]);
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

// ------------------------------------------------------------------ pedido ↔ nota

/** Sem nota há mais que isto, o pedido é antigo: "a conferir" (entregue de outro jeito, cancelado ou trocado por outro) */
export const DIAS_PEDIDO_ANTIGO = 180;
/** O mesmo valor, com a folga dos centavos que cada sistema arredonda (R$ 1.261,04 no pedido e R$ 1.261,02 na nota) */
const valorIgual = (a, b) => Number(a) > 0 && Number(b) > 0 && Math.abs(a - b) <= Math.max(0.021, b * 0.0001);
const perto = (a, b, folga) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= folga;

/** Quantas linhas do pedido estão na nota: a mesma quantidade e o mesmo preço, ou o mesmo total com a descrição parecida */
function linhasIguais(doPedido, daNota) {
  const livres = [...(daNota || [])];
  let iguais = 0;
  for (const it of doPedido || []) {
    let j = livres.findIndex((x) => perto(x.quantidade, it.quantidade, 0.001) && perto(x.unitario, it.unitario, 0.011));
    if (j < 0)
      j = livres.findIndex((x) => perto(x.total, it.total, 0.011) && Math.max(parecido(x.descricao, it.descricao), fino(x.descricao, it.descricao)) >= 0.5);
    if (j < 0) continue;
    iguais++;
    livres.splice(j, 1);
  }
  return iguais;
}

/**
 * A solicitação de empenho (ou a nota de empenho) que virou autorização: a AF cita a solicitação, a OF traz o empenho. É o
 * mesmo pedido: vale a ordem.
 * @returns {Map<string, string>} id da solicitação → id da ordem
 */
function solicitacoesAtendidas(pedidos) {
  const out = new Map();
  for (const pd of pedidos) {
    const tipo = pd.documento?.tipo;
    const numero = refChave(pd.documento?.numero);
    if (pd.cancelado || !numero || (tipo !== 'SE' && tipo !== 'Empenho')) continue;
    const ordem = pedidos.find(
      (o) =>
        o !== pd &&
        !o.cancelado &&
        !['SE', 'Empenho'].includes(o.documento?.tipo) &&
        soDigitos(o.cnpj) === soDigitos(pd.cnpj) &&
        (tipo === 'SE' ? refChave(o.solicitacao) === numero : (o.empenho || []).some((e) => refChave(e) === numero)),
    );
    if (ordem) out.set(pd.id, ordem.id);
  }
  return out;
}

/** As notas que, somadas, mais chegam perto do valor sem passar dele (até 12 candidatas: todas as combinações) */
function melhorSoma(cand, valor) {
  const c = cand.slice(0, 12);
  let melhor = [];
  let soma = 0;
  for (let m = 1; m < 1 << c.length; m++) {
    const grupo = c.filter((_, i) => m & (1 << i));
    const t = somar(grupo, (x) => x.total);
    // na mesma soma, fica com menos notas
    if (t <= valor * 1.001 + 0.021 && (t > soma + 0.005 || (t > soma - 0.005 && grupo.length < melhor.length))) [melhor, soma] = [grupo, t];
  }
  return melhor;
}

/** O que falta de um pedido, por preço: quantidade pedida menos a que as notas já levaram */
function restantePorPreco(pd, notas) {
  const linhas = (pd.itens || []).map((it) => ({ it, resta: Number(it.quantidade) || 0 }));
  const semPar = [];
  const parecidas = (lista, x) => [...lista].sort((a, b) => parecido(b.it.descricao, x.descricao) - parecido(a.it.descricao, x.descricao));
  for (const n of notas)
    for (const x of n.itens || []) {
      let q = Number(x.quantidade) || 0;
      const doPreco = linhas.filter((l) => perto(l.it.unitario, x.unitario, 0.011));
      if (!doPreco.length) semPar.push(x);
      for (const l of parecidas(doPreco, x)) {
        const usa = Math.min(q, l.resta);
        l.resta = arred(l.resta - usa);
        q -= usa;
      }
    }
  // a nota com outra embalagem (caixa no pedido, unidade na nota): baixa pelo valor, na linha de descrição parecida
  for (const x of semPar) {
    const l = parecidas(linhas, x).find((o) => o.resta * o.it.unitario >= x.total - 0.021 && parecido(o.it.descricao, x.descricao) >= 0.4);
    if (l) l.resta = arred(Math.max(0, l.resta - x.total / l.it.unitario));
  }
  return linhas;
}

/**
 * Liga cada nota ao pedido dela, no mesmo órgão e com a nota depois do pedido:
 *   1. a nota cita o pedido (empenho, OF, AF, solicitação, nº da ordem). O mesmo empenho com várias ordens (global): vale a
 *      do mesmo valor; senão, as notas que somam o que cabe em cada ordem. Nota de outra entrega de um empenho cuja ordem já
 *      está toda faturada fica sem pedido (a ordem dela não veio por e-mail) ou, com os mesmos itens, é nota a mais (aMais);
 *   2. a nota cita outro número (o empenho digitado errado, o pregão no lugar dele) ou nenhum, mas tem o mesmo valor e os
 *      mesmos itens de um pedido sem nota;
 *   3. entrega em partes: as notas que citam o mesmo número somam o valor do pedido; ou a nota sem pedido completa o que
 *      falta, com os mesmos preços;
 *   4. a nota não cita nada e tem o mesmo valor, quando há tantos pedidos quanto notas desse valor;
 *   5. tudo o que a nota traz (a mesma quantidade e o mesmo preço) é de um pedido só, que ainda não faturou essas linhas;
 *   6. pela sequência: notas seguidas do mesmo órgão costumam ser do mesmo e-mail, e a que ficou sem pedido é a do pedido desse
 *      e-mail que falta na sequência (o mesmo valor ou as mesmas linhas);
 *   7. a nota sem empenho nem ordem que traz tudo o que falta de um pedido faturado em parte, mesmo junto de outro produto.
 * @param {any[]} ativos      pedidos que valem
 * @param {any[]} notas       notas que contam
 * @param {any[]} cancelados  pedidos cancelados: a nota emitida para eles também se acha pelo valor e pelos itens
 */
function ligarPedidosENotas(ativos, notas, cancelados = []) {
  // o empenho que a equipe escreveu à mão vale como citado
  const citadosDe = (n) => [...(n.empenhoEscrito ? [n.empenhoEscrito] : []), ...(n.ref?.empenho || []), ...(n.ref?.ordem || []), ...(n.ref?.solicitacao || [])];
  const refsDaNota = (n) => new Set([...refsDoTexto(n.obs), ...citadosDe(n).map(refChave)].filter(Boolean));
  const refsDoPedido = (pd) => new Set([...(pd.empenho || []), pd.documento?.numero, pd.solicitacao, ...(pd.refs || [])].map(refChave).filter(Boolean));
  const semZero = (t) =>
    String(t || '')
      .split('/')[0]
      .replace(/\D/g, '')
      .replace(/^0+/, '');
  const temAno = (t) => /\d\s*\/\s*\d/.test(String(t || ''));
  const mesmoOrgao = (pd, n) => soDigitos(pd.cnpj) === soDigitos(n.cnpj) || (!!cidadeChave(pd.cidade) && cidadeChave(pd.cidade) === cidadeChave(n.municipio));
  const P = [...ativos]
    .sort((a, b) => dia(a.data).localeCompare(dia(b.data)))
    .map((pd) => ({
      pd,
      refs: refsDoPedido(pd),
      doEmpenho: new Set([...(pd.empenho || []), pd.documento?.numero].map(refChave).filter(Boolean)),
      // nº da OF ("042123"), sem ano
      soltos: new Set(
        [pd.documento?.numero, ...(pd.refs || [])]
          .filter((t) => !temAno(t))
          .map(semZero)
          .filter((t) => t.length >= 4),
      ),
      numero: semZero(pd.documento?.numero),
      total: Number(pd.total) || 0,
    }));
  const N = [...notas]
    .sort((a, b) => dia(a.emissao).localeCompare(dia(b.emissao)) || a.numero - b.numero)
    .map((n) => ({
      n,
      refs: refsDaNota(n),
      // "ORDEM DE COMPRA NUMERO: 681" na nota e "OC 681/2026" no pedido
      ordens: new Set((n.ref?.ordem || []).map(semZero).filter((x) => x.length >= 3)),
      // "Empenho No: 038510/2024" na nota, quando 038510 é o nº da OF
      empenhos: new Set((n.ref?.empenho || []).map(semZero).filter((x) => x.length >= 4)),
      // "Empenho: 2324", sem o ano: o ano da nota ou o anterior
      semAno: new Set(
        citadosDe(n)
          .filter((t) => !temAno(t) && semZero(t).length >= 3)
          .flatMap((t) => [0, 1].map((k) => `${semZero(t)}/${Number(dia(n.emissao).slice(0, 4)) - k}`)),
      ),
      texto: ` ${String(n.obs || '').replace(/\D+/g, ' ')} `,
      total: Number(n.total) || 0,
    }));
  const pedidoDaNota = new Map();
  /** @type {Map<string, { notas: number[], pelaSoma?: boolean, pelosItens?: boolean, aMais?: number[] }>} */
  const ligacao = new Map();
  const doPedido = new Map();
  const ligar = (x, y, extra) => {
    pedidoDaNota.set(x.n.numero, y.pd.id);
    const l = ligacao.get(y.pd.id) || { notas: [] };
    l.notas.push(x.n.numero);
    Object.assign(l, extra);
    ligacao.set(y.pd.id, l);
    doPedido.set(y.pd.id, [...(doPedido.get(y.pd.id) || []), x.n]);
  };
  const falta = (y) => y.total - somar(doPedido.get(y.pd.id) || [], (n) => n.total);
  const serve = (x, y) => mesmoOrgao(y.pd, x.n) && dia(x.n.emissao) >= dia(y.pd.data);
  const cita = (x, y) =>
    [...x.refs, ...x.semAno].some((r) => y.refs.has(r)) ||
    [...y.soltos].some((t) => x.texto.includes(` ${t} `) || new RegExp(` 0+${t} `).test(x.texto) || x.empenhos.has(t)) ||
    (y.numero.length >= 3 && x.ordens.has(y.numero));
  // a nota que cita o empenho de um pedido e a solicitação de outro (sobrou da nota copiada) é do primeiro
  const peloEmpenho = (x, l) => {
    const certos = l.filter((y) => [...x.refs, ...x.semAno].some((r) => y.doEmpenho.has(r)));
    return certos.length ? certos : l;
  };
  const semPedido = () => N.filter((x) => !pedidoDaNota.has(x.n.numero));
  // notas seguidas do mesmo órgão (até 6 números de distância, no mesmo dia ou no seguinte) costumam ser do mesmo e-mail: os
  // pedidos das vizinhas já ligadas e os dias em que eles chegaram
  const chegadas = (pd) => [pd.email?.data, pd.reenviadoEm].filter(Boolean).map(dia);
  const pedidoPorId = new Map(P.map((o) => [o.pd.id, o.pd]));
  const sequencia = (x) => {
    const naFila = new Set(
      N.filter(
        (o) =>
          pedidoDaNota.has(o.n.numero) &&
          soDigitos(o.n.cnpj) === soDigitos(x.n.cnpj) &&
          Math.abs(o.n.numero - x.n.numero) <= 6 &&
          Math.abs(diasEntre(o.n.emissao, x.n.emissao)) <= 1,
      ).map((o) => pedidoDaNota.get(o.n.numero)),
    );
    const dias = new Set([...naFila].flatMap((id) => (pedidoPorId.has(id) ? chegadas(pedidoPorId.get(id)) : [])));
    return { naFila, doEmail: (y) => chegadas(y.pd).some((d) => dias.has(d)) };
  };

  // 1. pela citação: primeiro a nota com o valor do pedido (o mais recente que ela cita); depois, as que juntas mais chegam
  // perto do valor dele sem passar (entrega em partes; nota errada, refeita depois com outro valor, fica de fora)
  const citadosPor = new Map(
    N.map((x) => [
      x,
      peloEmpenho(
        x,
        P.filter((y) => serve(x, y) && cita(x, y)),
      ),
    ]),
  );
  for (const x of N) {
    const certo = citadosPor.get(x).filter((y) => valorIgual(x.total, y.total) && !ligacao.has(y.pd.id));
    if (certo.length) ligar(x, certo.at(-1));
  }
  for (const y of P) {
    if (ligacao.has(y.pd.id) || !(y.total > 0)) continue;
    const cand = semPedido().filter((x) => citadosPor.get(x).includes(y) && x.total <= y.total * 1.001 + 0.021);
    for (const x of melhorSoma(cand, y.total)) ligar(x, y);
  }
  // sobraram: a que repete o valor de um pedido já faturado saiu duas vezes; as outras são de outra entrega do mesmo empenho
  // (a ordem dela não veio por e-mail) ou nota a mais, quando o pedido já está todo faturado com os mesmos itens
  const naoCabe = [];
  for (const x of semPedido()) {
    const citados = citadosPor.get(x);
    if (!citados.length) continue;
    const mesma = citados.filter((y) => valorIgual(x.total, y.total)).at(-1);
    if (mesma) ligar(x, mesma);
    else naoCabe.push([x, citados]);
  }

  // 2. pelo valor e pelos itens
  const quase = (x, y) =>
    [...x.refs].some((r) =>
      [...y.refs].some((q) => {
        const [a, b] = [r.split('/'), q.split('/')];
        return a[0] === b[0] || (a[1] === b[1] && umDigito(a[0], b[0]));
      }),
    );
  const pares = [];
  const filas = new Map(semPedido().map((x) => [x, sequencia(x)]));
  for (const y of [...P, ...cancelados.map((pd) => ({ pd, refs: refsDoPedido(pd), total: Number(pd.total) || 0, cancelado: true }))]) {
    if (ligacao.has(y.pd.id)) continue;
    for (const x of semPedido()) {
      if (!serve(x, y) || !valorIgual(x.total, y.total)) continue;
      const dias = diasEntre(y.pd.data, x.n.emissao);
      const iguais = linhasIguais(y.pd.itens, x.n.itens);
      if (dias > 365 || iguais < Math.max(1, Math.ceil((y.pd.itens || []).length / 2))) continue;
      // dois pedidos iguais sem nota: o do e-mail das notas vizinhas primeiro
      const naSequencia = filas.get(x).doEmail(y) ? 0.5 : 0;
      pares.push({ x, y, dias, peso: (y.cancelado ? -10 : 0) + (quase(x, y) ? 2 : 0) + naSequencia + iguais / y.pd.itens.length });
    }
  }
  for (const { x, y } of pares.sort((a, b) => b.peso - a.peso || a.dias - b.dias))
    if (!pedidoDaNota.has(x.n.numero) && !ligacao.has(y.pd.id)) ligar(x, y, { pelaSoma: true, pelosItens: true });

  // 3. entrega em partes, com o número trocado nas notas
  const grupos = new Map();
  for (const x of semPedido())
    for (const r of x.refs) {
      const k = `${soDigitos(x.n.cnpj)}|${r}`;
      grupos.set(k, [...(grupos.get(k) || []), x]);
    }
  for (const g of grupos.values()) {
    if (g.length < 2 || g.some((x) => pedidoDaNota.has(x.n.numero))) continue;
    const total = somar(g, (x) => x.total);
    const y = P.filter(
      (o) =>
        !ligacao.has(o.pd.id) &&
        Math.abs(total - o.total) <= 0.021 * g.length &&
        g.every((x) => serve(x, o) && x.n.itens.every((i) => o.pd.itens.some((j) => perto(i.unitario, j.unitario, 0.011)))),
    ).at(-1);
    if (y) for (const x of g) ligar(x, y, { pelaSoma: true, pelosItens: true });
  }
  // e a que completa um pedido faturado em parte: os mesmos preços, sem passar do que falta de cada um
  for (const y of P) {
    if (!ligacao.has(y.pd.id) || falta(y) <= 0.021) continue;
    for (const x of semPedido()) {
      if (!serve(x, y) || diasEntre(y.pd.data, x.n.emissao) > 365 || x.total > falta(y) + 0.021 || !(x.n.itens || []).length) continue;
      const restam = restantePorPreco(y.pd, doPedido.get(y.pd.id));
      const precos = new Map();
      for (const i of x.n.itens) precos.set(Number(i.unitario).toFixed(2), (precos.get(Number(i.unitario).toFixed(2)) || 0) + (Number(i.quantidade) || 0));
      const cabe = [...precos].every(([u, q]) => q <= somar(restam, (l) => (perto(l.it.unitario, u, 0.011) ? l.resta : 0)) + 0.001);
      // um item só, de preço comum, pode ser de outro pedido: aí o valor tem de ser o que falta
      if (cabe && (precos.size >= 3 || valorIgual(x.total, falta(y)))) ligar(x, y, { pelosItens: true });
    }
  }

  // 4. nota que não cita documento nenhum: só o valor, quando sobram tantos pedidos quanto notas desse valor
  const semReferencia = (x) =>
    !x.refs.size && !x.ordens.size && !x.semAno.size && !/\d{3,}/.test(String(x.n.obs || '').replace(/\d{2}\/\d{2}\/\d{4}|\d{5}-?\d{3}/g, ''));
  for (const y of P) {
    if (ligacao.has(y.pd.id) || !(y.total > 0)) continue;
    const doValor = semPedido().filter((x) => semReferencia(x) && mesmoOrgao(y.pd, x.n) && Math.abs(x.total - y.total) < 0.005);
    const rivais = P.filter((o) => !ligacao.has(o.pd.id) && Math.abs(o.total - y.total) < 0.005 && doValor.some((x) => mesmoOrgao(o.pd, x.n)));
    if (!doValor.length || rivais.length !== doValor.length || rivais.some((o, i) => !serve(doValor[i], o))) continue;
    rivais.forEach((o, i) => ligar(doValor[i], o, { pelaSoma: true }));
  }

  // a nota que cita um pedido, não coube nele e nenhum outro tem o valor dela: fica com o que ainda não tem nota; se todos já
  // têm, é nota a mais quando só traz itens do pedido
  for (const [x, citados] of naoCabe) {
    if (pedidoDaNota.has(x.n.numero)) continue;
    const y = citados.filter((o) => !ligacao.has(o.pd.id)).at(-1);
    if (y) ligar(x, y);
    else {
      const cheio = citados.filter(
        (o) =>
          falta(o) <= Math.max(0.5, o.total * 0.01) && (x.n.itens || []).every((i) => (o.pd.itens || []).some((j) => perto(i.unitario, j.unitario, 0.011))),
      );
      if (cheio.length) {
        const l = ligacao.get(cheio.at(-1).pd.id);
        l.aMais = [...(l.aMais || []), x.n.numero];
      }
    }
  }

  // o que sobrou não cita pedido nenhum que o e-mail tenha trazido
  const soltas = () => semPedido().filter((x) => !citadosPor.get(x).length);
  // cada linha da nota é uma linha inteira do pedido: a mesma quantidade, o mesmo preço e o mesmo produto
  const mesmaLinha = (i, j) =>
    perto(i.quantidade, j.quantidade, 0.001) &&
    perto(i.unitario, j.unitario, 0.011) &&
    Math.max(parecido(i.descricao, j.descricao), fino(i.descricao, j.descricao)) >= 0.2;
  const linhasNoPedido = (x, doDocumento) => {
    const livres = [...doDocumento];
    return (
      (x.n.itens || []).length > 0 &&
      x.n.itens.every((i) => {
        const k = livres.findIndex((j) => mesmaLinha(i, j));
        return k >= 0 && !!livres.splice(k, 1);
      })
    );
  };
  // 5. pelas linhas, num pedido só, que ainda não faturou essas linhas
  for (const x of soltas()) {
    const cand = P.filter(
      (o) =>
        serve(x, o) &&
        diasEntre(o.pd.data, x.n.emissao) <= 150 &&
        x.total <= falta(o) + 0.021 &&
        linhasNoPedido(
          x,
          restantePorPreco(o.pd, doPedido.get(o.pd.id) || [])
            .filter((l) => perto(l.resta, l.it.quantidade, 0.001))
            .map((l) => l.it),
        ),
    );
    if (cand.length === 1) ligar(x, cand[0], { pelosItens: true });
  }
  // 6. pela sequência: do e-mail das vizinhas, o único pedido com o valor ou as linhas dela que falta na fila
  for (const x of soltas()) {
    const { naFila, doEmail } = sequencia(x);
    const cand = P.filter(
      (o) =>
        !naFila.has(o.pd.id) &&
        serve(x, o) &&
        doEmail(o) &&
        ((valorIgual(x.total, o.total) && linhasIguais(o.pd.itens, x.n.itens) > 0) || linhasNoPedido(x, o.pd.itens || [])),
    );
    if (cand.length !== 1) continue;
    if (valorIgual(x.total, cand[0].total) || x.total <= falta(cand[0]) + 0.021) ligar(x, cand[0], { pelaSequencia: true });
    else {
      const l = ligacao.get(cand[0].pd.id);
      l.aMais = [...(l.aMais || []), x.n.numero];
    }
  }
  // 7. pelo que falta: a nota não cita nada e tem, com a mesma quantidade e o mesmo preço, cada linha que falta do pedido
  const trazTudo = (x, linhas) => {
    const livres = [...(x.n.itens || [])];
    return linhas.every((j) => {
      const k = livres.findIndex((i) => mesmaLinha(i, j));
      return k >= 0 && !!livres.splice(k, 1);
    });
  };
  const completam = [];
  for (const y of P) {
    const valor = falta(y);
    if (!ligacao.has(y.pd.id) || valor <= 0.021) continue;
    const linhas = restantePorPreco(y.pd, doPedido.get(y.pd.id))
      .filter((l) => l.resta > 0.001)
      .map((l) => ({ ...l.it, quantidade: l.resta }));
    // só quando a conta das linhas fecha com o valor que falta
    const soma = somar(linhas, (l) => l.quantidade * l.unitario);
    if (!linhas.length || !perto(soma, valor, Math.max(0.05, valor * 0.02))) continue;
    const cand = semPedido().filter((x) => !citadosDe(x.n).length && serve(x, y) && diasEntre(y.pd.data, x.n.emissao) <= 150 && trazTudo(x, linhas));
    if (cand.length === 1) completam.push([cand[0], y]);
  }
  // a nota que serve para dois pedidos fica para a equipe dizer
  for (const [x, y] of completam) if (completam.filter(([o]) => o === x).length === 1) ligar(x, y, { pelosItens: true });
  return { pedidoDaNota, ligacao };
}

const PUBLICO = /MUNICIP|PREFEIT|CAMARA|SAAE|AUTONOMO|FUNDO|SECRETARIA|ESCOLA|CONSORCIO|INSTITUTO|AUTARQUIA/;
/** Pedido avulso: quem pede direto, sem empenho nem ordem (associação, caixa escolar, empresa, pessoa) */
export const ehAvulso = (orgao) => /^(ASSOCIACAO|CAIXA ESCOLAR)\b/.test(sem(orgao)) || !PUBLICO.test(sem(orgao));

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
/**
 * @param {any[]} processos  leitura da pasta do Drive
 * @param {any[]} notas      notas emitidas (relatório de NF-e)
 * @param {any[]} pedidos    pedidos lidos do e-mail
 * @param {Date} hoje
 * @param {any} [controle]   planilha de controle do Allan: licitacoes, itens, notas, itensNota
 * @param {Map<string, { como: string }>} [resolvidos]  pedidos que a equipe resolveu à mão ("aberto", "entregue", "cancelado",
 *   "nao-vai"; ver pedidosResolvidos.js)
 * @param {string} [extratoAte]  dia do extrato do Conta Azul, que lista toda nota emitida, paga ou não: até ele, pedido sem nota
 *   está mesmo sem nota, ainda que a última nota seja de antes
 */
export function montarCentral(processos, notas = [], pedidos = [], hoje = new Date(), controle = null, resolvidos = null, extratoAte = '') {
  const ctrl = indiceDoControle(controle);
  // a planilha manda, mas a nota cancelada depois dela (evento da NF-e no e-mail, ou marcada pela equipe) também não conta
  const estadoNota = (n) => {
    const naPlanilha = estadoDaNotaNoControle(ctrl?.notas.get(n.numero));
    return n.cancelado && naPlanilha?.conta !== false ? { id: 'cancelada', texto: 'Cancelada', conta: false, doEmail: true } : naPlanilha;
  };
  // cancelada, inutilizada, anulada, duplicada e perda não contam em nada (nem pedido, nem item, nem repetida)
  const notasQueContam = (notas || []).filter((n) => estadoNota(n)?.conta !== false);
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
  const substituidos = solicitacoesAtendidas(pedidos || []);
  const ativos = (pedidos || []).filter((pd) => !pd.cancelado && !substituidos.has(pd.id));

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
      // de que item ganho é cada linha do pedido ("processo#posição") e o fator de unidade (caixa → unidade); null: não achou
      itens: (pd.itens || []).map((_, j) => (ligados[j] ? { chave: ligados[j].chave, k: ligados[j].k } : null)),
      notas: [],
      situacao: pd.cancelado ? 'cancelado' : substituidos.has(pd.id) ? 'substituido' : 'aberto',
      ...(substituidos.has(pd.id) ? { outro: substituidos.get(pd.id) } : {}),
    });
  }

  const { pedidoDaNota, ligacao } = ligarPedidosENotas(
    ativos,
    notasQueContam,
    (pedidos || []).filter((pd) => pd.cancelado),
  );
  for (const [id, l] of ligacao) Object.assign(pedidosOut.get(id), l);
  // a nota a mais de um pedido que já está todo em outra: não conta nele, mas a tela diz de qual é
  const aMaisDe = new Map([...ligacao].flatMap(([id, l]) => (l.aMais || []).map((k) => [k, id])));
  // a ordem emitida de novo (a prefeitura trocou o empenho, virou o ano): os mesmos itens de outra que já tem nota, e as duas
  // juntas passariam da quantidade ganha
  const pedidoPorItem = new Map();
  for (const pd of ativos)
    (ligadosDoPedido.get(pd.id) || []).forEach((m, j) => {
      if (m) pedidoPorItem.set(m.chave, (pedidoPorItem.get(m.chave) || 0) + (Number(pd.itens[j].quantidade) || 0) * m.k);
    });
  const ganhoDe = (chave) => {
    const corte = chave.lastIndexOf('#');
    return Number(porChave.get(chave.slice(0, corte))?.p.itens[Number(chave.slice(corte + 1))]?.quantidade) || 0;
  };
  const anoDe = (pd) => dia(pd.data).slice(0, 4);
  const mesmoProcesso = (a, b) => !a.processo || !b.processo || refChave(a.processo) === refChave(b.processo);
  for (const pd of ativos) {
    const s = pedidosOut.get(pd.id);
    if (s.notas.length) continue;
    const iguais = ativos.filter(
      (o) =>
        o.id !== pd.id &&
        soDigitos(o.cnpj) === soDigitos(pd.cnpj) &&
        valorIgual(o.total, pd.total) &&
        o.itens.length === pd.itens.length &&
        linhasIguais(pd.itens, o.itens) === pd.itens.length &&
        Math.abs(diasEntre(o.data, pd.data)) <= 150,
    );
    const comNota = iguais.filter((o) => pedidosOut.get(o.id).notas.length);
    const passa = (ligadosDoPedido.get(pd.id) || []).some((m) => m && ganhoDe(m.chave) > 0 && pedidoPorItem.get(m.chave) > ganhoDe(m.chave) * 1.001);
    // na virada do ano o empenho que não foi usado cai, e a prefeitura manda a mesma ordem com o empenho novo: a do ano velho,
    // sem nota, é a que ficou (se todas as outras iguais já têm nota, não há dúvida de qual é)
    const virouOAno = comNota.length === iguais.length && comNota.find((o) => anoDe(pd) && anoDe(pd) < anoDe(o) && mesmoProcesso(pd, o));
    const outro = passa ? comNota[0] : virouOAno;
    if (outro) Object.assign(s, { situacao: 'substituido', outro: outro.id });
  }
  const contam = ativos.filter((pd) => pedidosOut.get(pd.id).situacao !== 'substituido');
  const hojeTexto = dia(hoje.toISOString());
  const notasPorNumero = new Map(notasQueContam.map((n) => [n.numero, n]));
  // até quando as notas são conhecidas: depois disso, pedido sem nota não quer dizer pedido atrasado
  const doExtrato = dia(extratoAte) && dia(extratoAte) <= hojeTexto ? dia(extratoAte) : '';
  const notasAte = notasQueContam.reduce((m, n) => (dia(n.emissao) > m ? dia(n.emissao) : m), doExtrato);
  for (const pd of contam) {
    const s = pedidosOut.get(pd.id);
    const prazo = dia(pd.prazo?.ate);
    // o prazo vale quando vem depois da data do documento e de quando ele chegou: uma AF emitida meses antes e mandada
    // agora (ou com o "prazo" igual à data de emissão) não nasce atrasada
    const vale = prazo && prazo > dia(pd.data) && prazo >= (dia(pd.email?.data) || dia(pd.data));
    const atrasou = vale && prazo < hojeTexto && (!notasAte || prazo <= notasAte);
    // desde quando o pedido está com a AGIL (o e-mail; sem ele, a data do documento)
    const desde = dia(pd.email?.data) || dia(pd.data);
    const entre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5);
    // sem nota há meses: já foi entregue de outro jeito, cancelado ou trocado; é para conferir, não para correr
    const maoDaEquipe = resolvidos?.get(pd.id);
    // "continua em aberto": a equipe já conferiu, e o pedido velho volta para a lista do que entregar
    const segueAberto = maoDaEquipe?.como === 'aberto';
    const antigo = !segueAberto && !!desde && entre(desde, hojeTexto) > DIAS_PEDIDO_ANTIGO;
    const resolvido = !!maoDaEquipe && !segueAberto;
    if (s.notas.length) {
      // o que ainda não saiu em nota: pelo valor e, para dizer quais itens, pelo preço de cada linha
      const dasNotas = s.notas.map((k) => notasPorNumero.get(k));
      const falta = (Number(pd.total) || 0) - somar(dasNotas, (n) => Number(n.total) || 0);
      if (falta > Math.max(0.5, pd.total * 0.01)) {
        const itensFaltando = restantePorPreco(pd, dasNotas)
          .filter((l) => l.resta > 0.001)
          .map(({ it, resta }) => ({ descricao: it.descricao, un: it.un, quantidade: resta, total: Math.round(resta * it.unitario * 100) / 100 }));
        s.falta = Math.round(falta * 100) / 100;
        // só diz quais itens quando a conta deles fecha com o valor que falta
        if (Math.abs(somar(itensFaltando, (i) => i.total) - falta) <= Math.max(0.05, falta * 0.02)) s.itensFaltando = itensFaltando;
      }
    }
    // cancelado à mão: o que já saiu em nota continua valendo, e o resto do pedido deixa de faltar
    const cancelado = maoDaEquipe?.como === 'cancelado';
    if (cancelado) {
      delete s.falta;
      delete s.itensFaltando;
    }
    s.situacao = cancelado
      ? 'cancelado'
      : s.falta && !resolvido
        ? 'parcial'
        : s.notas.length
          ? 'faturado'
          : resolvido
            ? 'resolvido'
            : antigo
              ? 'conferir'
              : atrasou
                ? 'atrasado'
                : 'aberto';
    if (maoDaEquipe) s.resolvido = maoDaEquipe;
    // o prazo passou e o pedido ainda pede entrega. Só é atraso (atrasou) quando as notas lidas já passaram do prazo: senão a
    // nota pode ter saído depois da última que a central leu, e a tela diz isso em vez de esconder o pedido
    const pendente = s.situacao === 'aberto' || s.situacao === 'atrasado' || (s.situacao === 'parcial' && !antigo);
    s.prazoPassou = pendente && !!vale && prazo < hojeTexto;
    s.atrasou = pendente && !!atrasou;
    // parado há meses: vai para "a conferir", não para a lista do que entregar agora
    s.antigo = antigo;
    s.prazo = vale ? prazo : '';
    s.alemDasNotas = (!s.notas.length || s.situacao === 'parcial') && !!notasAte && ((!!desde && desde > notasAte) || (!!vale && prazo > notasAte));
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
  // o que a equipe resolveu como cancelado (ou que não vai entregar) não conta como pedido da ata
  for (const pd of contam.filter((x) => !['cancelado', 'nao-vai'].includes(pedidosOut.get(x.id).resolvido?.como))) {
    const s = pedidosOut.get(pd.id);
    (ligadosDoPedido.get(pd.id) || []).forEach((m, j) => {
      if (!m) return;
      const it = pd.itens[j];
      const quantidade = arred((Number(it.quantidade) || 0) * m.k);
      const x = doItem(m.chave);
      x.ligacoes.push({
        tipo: 'pedido',
        id: pd.id,
        doc: nomeDoPedido(pd),
        data: dia(pd.data),
        quantidade,
        total: Number(it.total) || 0,
        situacao: s.situacao,
      });
      if (s.situacao === 'aberto' || s.situacao === 'atrasado') x.emAberto += quantidade;
      cobertoPorPedido.add(`${pd.id}|${m.chave}`);
    });
  }

  const repetidas = notasRepetidas(notasQueContam);
  // a planilha conferiu a nota e deu um processo: ela conta, mesmo parecida com outra
  for (const n of notasQueContam) if (estadoNota(n)?.processo) repetidas.delete(n.numero);
  const notasOut = new Map();
  // o processo que a planilha deu para a nota, no órgão da nota (ou noutro CNPJ da mesma cidade: fundo, secretaria)
  const processoDaPlanilha = (num, n) => {
    if (!num) return null;
    const achar = (l) => (l || []).find((c) => numerosDoProcesso(c.p).includes(num));
    return achar(candidatosDe(n.cnpj, n.municipio).lista) || achar(porCidade.get(cidadeChave(n.municipio))) || null;
  };
  const pedidoPorId = new Map((pedidos || []).map((pd) => [pd.id, pd]));
  /** Os itens ganhos das linhas do pedido com a quantidade e o preço da linha da nota */
  const linhasDoPedido = (id, it) => {
    const ligadas = ligadosDoPedido.get(id) || [];
    const iguais = (pedidoPorId.get(id)?.itens || []).map((x) => valorIgual(x.quantidade, it.quantidade) && valorIgual(x.unitario, it.unitario));
    return new Set(ligadas.filter((m, j) => m && iguais[j]).map((m) => m.chave));
  };
  for (const lida of notas || []) {
    const pedido = pedidoDaNota.get(lida.numero) || '';
    // a nota que veio só do extrato financeiro (pagamentos.js) não tem os itens: são os do pedido ligado a ela
    const n = lida.doExtrato && pedido ? { ...lida, itens: pedidoPorId.get(pedido)?.itens || [] } : lida;
    const { modo } = candidatosDe(n.cnpj, n.municipio);
    let { lista } = candidatosDe(n.cnpj, n.municipio);
    const doControle = estadoNota(n);
    const base = {
      itens: (n.itens || []).length,
      porCidade: false,
      repetidaDe: null,
      planilha: !!doControle && !doControle.doEmail,
      ...(aMaisDe.has(n.numero) ? { aMais: aMaisDe.get(n.numero) } : {}),
    };
    // pedido avulso (associação, caixa escolar): não é de licitação nenhuma, nem da prefeitura da mesma cidade
    if (doControle?.conta !== false && !pedido && !(n.ref?.empenho || []).length && !doControle?.processo && ehAvulso(n.orgao)) {
      notasOut.set(n.numero, {
        ...base,
        processos: [],
        ligados: 0,
        semProcesso: false,
        pedido: '',
        modo: '',
        estado: 'valida',
        estadoTexto: 'Autorizada',
        avulso: true,
      });
      continue;
    }
    if (doControle && doControle.id !== 'valida') {
      // cancelada e afins: fica de fora; dispensa: venda sem processo
      notasOut.set(n.numero, {
        ...base,
        processos: [],
        ligados: 0,
        semProcesso: false,
        pedido: doControle.conta ? pedido : '',
        modo: '',
        estado: doControle.id,
        estadoTexto: doControle.texto,
      });
      continue;
    }
    const forcado = processoDaPlanilha(doControle?.processo, n);
    if (forcado) lista = [forcado];
    if (repetidas.has(n.numero)) {
      notasOut.set(n.numero, {
        ...base,
        processos: [],
        ligados: 0,
        semProcesso: false,
        pedido,
        repetidaDe: repetidas.get(n.numero),
        modo: '',
        estado: 'repetida',
        estadoTexto: 'Repetida',
      });
      continue;
    }
    const citados = forcado
      ? new Set([forcado.p.chave])
      : citadosEm([n.obs, ...(n.ref?.processo || []), ...(n.ref?.pregao || []), ...(n.ref?.empenho || [])].join(' '), lista);
    const linhasPlanilha = forcado ? ctrl.itensNota.get(n.numero) || [] : [];
    let ligados;
    let modoNota = 'itens';
    if (linhasPlanilha.length) {
      // a planilha diz de que item do edital é cada linha da nota (aba ITEM EMITIDOS)
      const usadas = new Set();
      modoNota = 'planilha';
      ligados = (n.itens || []).map((it) => {
        const r = linhaDaPlanilha(it, linhasPlanilha, usadas);
        // linha fora do edital (dispensa, brinde, cancelada) não vira item ganho
        if (!r || !r.itemEdital || /^(DISPENSA|CANCELAD)/.test(sem(r.itemEdital))) return null;
        const i = itemDaPlanilha(forcado.p, r, ctrl.itens);
        // a quantidade da planilha já vem na unidade da ata (1 caixa de cabo na nota = 300 m na planilha)
        const qNota = Number(it.quantidade) || 0;
        const qPlanilha = Number(r.quantidade);
        const k = qNota > 0 && qPlanilha > 0 ? qPlanilha / qNota : 1;
        return i < 0 ? null : { chave: `${forcado.p.chave}#${i}`, processo: forcado.p.chave, i, k, preco: 'planilha', naValidade: true, citado: true };
      });
    } else ligados = lista.length ? casarItens(n.itens, lista, n.emissao, citados, (it) => linhasDoPedido(pedido, it)) : [];
    if (modoNota === 'itens' && lista.length && !ligados.some(Boolean) && !n.doExtrato) {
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
    if (modoNota === 'itens' || modoNota === 'planilha')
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
          ...(m.preco === 'planilha' ? { planilha: true } : {}),
        });
      });
    // a planilha deu o processo: a nota é dele mesmo quando nenhuma linha virou item ganho
    const processosDaNota = forcado ? [forcado.p.chave] : [...new Set(ligados.filter(Boolean).map((m) => m.processo))];
    // cada linha é um item ganho, no mesmo preço, em licitação do próprio destinatário (e não de outro CNPJ da cidade)
    const doDestinatario = (m) => soDigitos(porChave.get(m.processo)?.p.cnpjOrgao) === soDigitos(n.cnpj);
    const noPreco = (it, m) => {
      if (m.preco !== 'planilha') return m.preco === 'igual';
      const ganho = Number(porChave.get(m.processo)?.p.itens[m.i]?.unitario) || 0;
      return ganho > 0 && Math.abs((Number(it.unitario) || 0) / m.k - ganho) < PRECO + 0.001 * m.k;
    };
    const conferem = modoNota !== 'total' && ligados.length > 0 && ligados.every((m, j) => !!m && doDestinatario(m) && noPreco(n.itens[j], m));
    notasOut.set(n.numero, {
      ...base,
      processos: processosDaNota,
      ligados: modoNota === 'total' ? (n.itens || []).length : ligados.filter(Boolean).length,
      semProcesso: !processosDaNota.length,
      porCidade: !forcado && modo === 'cidade',
      ...(conferem ? { conferem } : {}),
      pedido,
      modo: processosDaNota.length ? modoNota : '',
      estado: 'valida',
      estadoTexto: doControle?.texto || 'Autorizada',
    });
  }

  // venda por dispensa: a planilha diz, ou o processo (ou o pedido) da nota é uma
  const ehDispensa = (modalidade) => /DISPENSA/.test(sem(modalidade || ''));
  for (const i of notasOut.values())
    if (
      i.estado === 'dispensa' ||
      (i.processos.length > 0 && i.processos.every((k) => ehDispensa(porChave.get(k)?.p.modalidade))) ||
      ehDispensa(pedidoPorId.get(i.pedido)?.modalidade)
    )
      i.dispensa = true;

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
    const naPlanilha = (ctrl?.licitacoes || []).find(
      (l) =>
        numerosDoProcesso(c.p).includes(numeroProcesso(l.processo)) &&
        ((soDigitos(l.cnpj) && soDigitos(l.cnpj) === c.cnpj) ||
          (tipoOrgao(l.orgao) === tipoOrgao(c.p.orgao) && cidadeChave(cidadeDoOrgao(l.orgao)) === c.cidade)),
    );
    const doPregao = naPlanilha
      ? (ctrl.itens.find(
          (x) => numeroProcesso(x.processo) === numeroProcesso(naPlanilha.processo) && x.dataPregao && cidadeChave(cidadeDoOrgao(x.orgao)) === c.cidade,
        )?.dataPregao ?? '')
      : '';
    const dataPregao = doPregao || dia(c.p.dataPregao);
    processosOut.set(c.p.chave, {
      v: c.v,
      conferido: !!naPlanilha,
      numeroPlanilha: naPlanilha ? numeroProcesso(naPlanilha.processo) : '',
      dataPregao,
      estado: estadoDoPregao({ situacao: c.p.situacao, linhas, v: c.v, dataPregao, hoje }),
      completos: linhas.filter((l) => l.falta <= 0.0005).length,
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

/** Situações da conferência do empenho citado na nota, da mais grave para a mais leve */
export const SITUACOES_EMPENHO = [
  ['cancelado', 'Empenho cancelado pelo órgão'],
  ['sem-empenho', 'Sem empenho, e não achei o pedido'],
  ['outro-orgao', 'Empenho de outro órgão'],
  ['outro-campo', 'Cita a OF/OC/solicitação no lugar do empenho'],
  ['processo', 'Cita o número do processo'],
  ['ano', 'Ano errado'],
  ['perto', 'Número parecido no e-mail'],
  ['nao-achado', 'Não achei no e-mail'],
  ['sem-email', 'Órgão não manda empenho por e-mail'],
  // o documento do órgão não traz o empenho: vale o número dele (OF, OC, solicitação)
  ['so-ordem', 'Documento sem empenho: vale o nº da OF'],
  ['avulso', 'Pedido avulso, sem empenho'],
  ['dispensa', 'Dispensa, sem empenho'],
  ['a-mao', 'Empenho escrito pela equipe'],
  // só cita o pregão (ou nem isso), mas já foi paga, com os itens, os preços e o destinatário dele
  ['pelo-pregao', 'Paga, com os itens do pregão'],
  // a nota trocou o número, e o e-mail prova qual é o empenho certo
  ['confere-certo', 'Confere com o e-mail, com o empenho certo'],
  // a nota não diz o empenho, mas é de um pedido do e-mail, que diz
  ['pelo-pedido', 'Empenho pelo pedido do e-mail'],
  ['confere', 'Confere com o e-mail'],
];
const ehCamaraNome = (s) => /\bCAMARA\b/.test(sem(s));
const digitosSemZero = (s) => soDigitos(s).replace(/^0+/, '');
/** Números a uma letra de distância (um dígito trocado, sobrando ou faltando, ou dois vizinhos invertidos) */
function umDigito(a, b) {
  if (a === b || !a || !b) return false;
  if (a.length === b.length) {
    const d = [...a].map((c, i) => (c !== b[i] ? i : -1)).filter((i) => i >= 0);
    return d.length === 1 || (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]);
  }
  const [curto, longo] = a.length < b.length ? [a, b] : [b, a];
  if (longo.length - curto.length !== 1) return false;
  for (let i = 0; i < longo.length; i++) if (longo.slice(0, i) + longo.slice(i + 1) === curto) return true;
  return false;
}

/**
 * Confere o empenho citado em cada nota de órgão público com os documentos que chegaram por e-mail (empenho, AF, OF,
 * OC, solicitação): confere, ano errado, número parecido, OF/OC/solicitação no lugar do empenho, número do processo,
 * empenho de outro órgão da cidade, sem empenho (com o empenho provável pelo valor) ou não achado.
 * Nota sem o empenho escrito, mas de um pedido do e-mail: o empenho é o do pedido (pelo-pedido). Documento do órgão que não traz o
 * empenho: vale o número dele, em `documento` (so-ordem: "SF 123/2025"). Associação e caixa escolar: pedido avulso, sem empenho.
 * O que a equipe escreveu à mão (empenhoEscrito) vale mais que tudo isso.
 * Quando a nota trocou o número e o e-mail prova o empenho certo, também confere, e `certo` diz qual é. Prova: o documento
 * citado (OC, OF, AF, solicitação) traz o empenho; ou, com o ano ou um dígito trocado (ou o empenho escrito no lugar do
 * processo), o valor do empenho é o da nota ou o da soma das notas que citam aquele mesmo número (entrega em partes); ou o
 * empenho citado é de um pedido menor que a nota, e um só empenho sem nota tem o valor dela.
 * Se o órgão cancelou o empenho da nota (o citado ou o certo), a situação é essa, e não "confere".
 * Nota já paga, com os itens, os preços e o destinatário do pregão, não tem o que acertar, mesmo sem o empenho (pelo-pregao).
 * @param {any[]} notas
 * @param {any[]} documentos  { orgao, cnpj, cidade, data, tipo, numero, empenho[], solicitacao, refs[], total, cancelado }
 * @param {any[]} processos   leitura da pasta (para reconhecer o número do processo)
 * @param {any} [controle]    planilha de controle (nota cancelada não entra; carta de correção avisa)
 * @param {Map<number, any>} [pedidoDaNota]  nota → o pedido que a central ligou a ela (montarCentral): quando a nota cita outro
 *   número ou nenhum, o empenho certo é o dele
 * @param {Set<number>} [dispensas]  notas de venda por dispensa: sem empenho na nota, não há o que procurar
 * @param {Set<number>} [doPregao]  notas pagas em que tudo bate com o pregão (pagasPeloPregao, em pagamentos.js)
 * @returns {Map<number, { situacao: string, itens: { citado: string, situacao: string, sugestao: string, certo?: string, erro?: string, cancelado?: boolean, documento?: string, nomeDocumento?: string }[], carta: boolean }>}
 *   certo: o empenho que a nota devia citar; erro: o que é o número que ela cita ("nº da OC", "ano trocado"...); documento: o pedido
 *   de onde veio o empenho (pelo-pedido) ou o número que vale quando ele não traz empenho (so-ordem)
 */
export function conferirEmpenhos(notas, documentos = [], processos = [], controle = null, pedidoDaNota = null, dispensas = null, doPregao = null) {
  const ctrl = indiceDoControle(controle);
  const itensDoPedido = (n, pd) =>
    (n.itens || []).length > 0 && n.itens.every((i) => (pd?.itens || []).some((j) => Math.abs((Number(i.unitario) || 0) - (Number(j.unitario) || 0)) < 0.011));
  const docs = (documentos || []).map((d) => ({
    ...d,
    cidadeK: cidadeChave(d.cidade || cidadeDoOrgao(d.orgao || '')),
    camara: ehCamaraNome(d.orgao),
    emp: (d.empenho || []).map(refChave).filter(Boolean),
  }));
  const dias = (a, b) => Math.round((Date.parse(dia(b)) - Date.parse(dia(a))) / 864e5);
  const ordem = new Map(SITUACOES_EMPENHO.map(([id], i) => [id, i]));
  const out = new Map();
  const conta = (n) => !n.cancelado && estadoDaNotaNoControle(ctrl?.notas.get(n.numero))?.conta !== false;
  const chaveCitada = (bruto, n) => refChave(bruto) || `${digitosSemZero(bruto)}/${dia(n.emissao).slice(0, 4)}`;
  // as notas do órgão que citam cada número
  const quemCita = new Map();
  for (const n of (notas || []).filter(conta))
    for (const k of new Set((n.ref?.empenho || []).map((b) => `${soDigitos(n.cnpj)}|${chaveCitada(b, n)}`))) quemCita.set(k, [...(quemCita.get(k) || []), n]);
  // de que notas é cada empenho (citado, ou do pedido ligado): o provável pelo valor não pode ser o de outra nota
  const donas = new Map();
  for (const n of (notas || []).filter(conta))
    for (const e of [...(n.ref?.empenho || []).map((b) => chaveCitada(b, n)), ...(pedidoDaNota?.get(n.numero)?.empenho || []).map(refChave)])
      donas.set(`${soDigitos(n.cnpj)}|${e}`, new Set([...(donas.get(`${soDigitos(n.cnpj)}|${e}`) || []), n.numero]));
  const mesmoValor = (a, b) => a > 0 && Math.abs(a - b) <= Math.max(0.01, b * 0.001);
  const somar = (l) => l.reduce((s, v) => s + (v || 0), 0);
  const unico = (l) => (l.length === 1 ? l[0] : '');
  for (const n of notas || []) {
    if (!conta(n)) continue;
    const cidadeN = cidadeChave(n.municipio) || cidadeChave(cidadeDoOrgao(n.orgao));
    const camaraN = ehCamaraNome(n.orgao);
    const doOrgao = docs.filter((d) => (soDigitos(d.cnpj) && soDigitos(d.cnpj) === soDigitos(n.cnpj)) || (d.cidadeK === cidadeN && d.camara === camaraN));
    const daCidade = docs.filter((d) => d.cidadeK === cidadeN && d.camara !== camaraN);
    const emails = new Set(doOrgao.flatMap((d) => d.emp));
    const cancelados = new Set(doOrgao.filter((d) => d.cancelado).flatMap((d) => d.emp));
    const procs = new Set(
      (processos || [])
        .filter((p) => cidadeChave(cidadeDoOrgao(p.orgao)) === cidadeN)
        .flatMap((p) => [numeroProcesso(`${p.processo?.numero}/${p.processo?.ano}`), numeroProcesso(`${p.edital?.numero}/${p.edital?.ano}`)])
        .filter(Boolean),
    );
    const carta = /CORREC/.test(sem(ctrl?.notas.get(n.numero)?.status));
    const citados = n.ref?.empenho || [];
    const itens = [];
    const citam = (k) => quemCita.get(`${soDigitos(n.cnpj)}|${k}`) || [];
    // os valores dos documentos de um empenho (o mesmo pode ter vindo no histórico e na caixa de pedidos: conta uma vez)
    const valoresDe = (emp) => [
      ...new Map(doOrgao.filter((d) => d.total && d.emp.includes(emp)).map((d) => [`${d.tipo}|${d.numero}|${d.total}`, d.total])).values(),
    ];
    // os empenhos com o valor da nota, nos 150 dias antes dela
    const peloValor = () => [
      ...new Set(
        doOrgao.filter((d) => mesmoValor(d.total, n.total) && d.data && dia(d.data) <= dia(n.emissao) && dias(d.data, n.emissao) <= 150).flatMap((d) => d.emp),
      ),
    ];
    const livre = (e) => [...(donas.get(`${soDigitos(n.cnpj)}|${e}`) || [])].every((k) => k === n.numero);
    const pedido = pedidoDaNota?.get(n.numero) || null;
    const doPedido = (pedido?.empenho || []).map(refChave).filter(Boolean);
    const documento = pedido ? { documento: nomeDoPedido(pedido), nomeDocumento: pedido.documento?.nome || '' } : {};
    if (n.empenhoEscrito) {
      out.set(n.numero, { situacao: 'a-mao', itens: [{ citado: citados.join(', '), situacao: 'a-mao', sugestao: '', certo: n.empenhoEscrito }], carta });
      continue;
    }
    const semEmpenhoMesmo = !citados.length && !n.ref?.ordem?.length && !pedido;
    if (!citados.length && !pedido && ehAvulso(n.orgao)) {
      out.set(n.numero, { situacao: 'avulso', itens: [], carta });
      continue;
    }
    if (semEmpenhoMesmo && dispensas?.has(n.numero)) {
      out.set(n.numero, { situacao: 'dispensa', itens: [], carta });
      continue;
    }
    if (!citados.length) {
      const ordem = n.ref?.ordem?.[0];
      if (doPedido.length)
        itens.push({
          citado: '',
          situacao: 'pelo-pedido',
          sugestao: '',
          certo: doPedido.join(', '),
          ...documento,
          ...(pedido.cancelado || doPedido.some((e) => cancelados.has(e)) ? { cancelado: true } : {}),
        });
      else if (pedido) itens.push({ citado: '', situacao: 'so-ordem', sugestao: '', ...documento });
      // a ordem não veio por e-mail, mas a nota diz qual é
      else if (ordem) itens.push({ citado: '', situacao: 'so-ordem', sugestao: '', documento: `OF ${ordem}`, nomeDocumento: '' });
      // sem um número que leve ao empenho, só dá para dizer o provável
      else itens.push({ citado: '', situacao: 'sem-empenho', sugestao: peloValor().filter(livre).join(' ou ') });
    }
    const citaOPedido = citados.some((b) => doPedido.includes(chaveCitada(b, n)));
    for (const bruto of citados) {
      const anoNota = dia(n.emissao).slice(0, 4);
      const semAno = !refChave(bruto);
      const nr = digitosSemZero(bruto);
      const k = chaveCitada(bruto, n);
      const [numero, ano] = k.split('/');
      const item = { citado: semAno ? String(bruto) : k, situacao: 'nao-achado', sugestao: '' };
      const achado = [k, semAno ? `${nr}/${Number(anoNota) - 1}` : ''].find((x) => emails.has(x));
      if (achado) {
        item.situacao = 'confere';
        // o empenho existe, mas é de um pedido menor que a nota: se um só, sem nota nenhuma, tem o valor dela, o certo é esse
        const valor = somar(valoresDe(achado));
        const outro = citados.length === 1 && valor && n.total > valor * 1.001 + 0.01 ? unico(peloValor().filter((e) => e !== achado && !citam(e).length)) : '';
        if (outro)
          Object.assign(item, {
            situacao: 'outro-pedido',
            sugestao: outro,
            certo: outro,
            erro: `de outro pedido, de R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          });
        // duas notas com o mesmo número: a que tem os itens de outro pedido copiou o empenho da outra
        const dona =
          !outro && citados.length === 1 && doPedido.length && !citaOPedido
            ? citam(k).find((m) => m.numero !== n.numero && (pedidoDaNota.get(m.numero)?.empenho || []).map(refChave).includes(achado))
            : null;
        if (dona) Object.assign(item, { situacao: 'outro-pedido', sugestao: doPedido.join(', '), certo: doPedido.join(', '), erro: `da nota ${dona.numero}` });
      } else {
        const perto = (d) => d.data && Math.abs(dias(d.data, n.emissao)) <= 150;
        const outroAno = [...emails].filter((x) => x.split('/')[0] === numero && x !== k);
        const outroCampo = doOrgao.filter(
          (d) =>
            !d.emp.includes(k) &&
            [d.solicitacao, d.numero, ...(d.refs || [])].some((r) => r && (refChave(r) === k || (!refChave(r) && digitosSemZero(r) === numero && perto(d)))),
        );
        // o valor do empenho é o da nota, ou o de todas as que citam o mesmo número
        const provadoPeloValor = (emp) => {
          const valores = valoresDe(emp);
          return [...valores, somar(valores)].some((v) => mesmoValor(v, n.total) || mesmoValor(v, somar(citam(k).map((x) => x.total))));
        };
        const deOutro = daCidade.filter((d) => d.emp.includes(k));
        const parecidos = [...new Set(doOrgao.filter(perto).flatMap((d) => d.emp))].filter((x) => x.split('/')[1] === ano && umDigito(x.split('/')[0], numero));
        if (outroCampo.length) {
          item.situacao = 'outro-campo';
          item.sugestao = outroCampo
            .map(
              (d) =>
                `${d.tipo || 'documento'} ${d.numero || d.solicitacao || ''}`.trim() +
                (d.emp.length ? ` → empenho ${d.emp.join(', ')}` : ' (o empenho não veio no documento)'),
            )
            .join('; ');
          const doDocumento = [...new Set(outroCampo.flatMap((d) => d.emp))];
          item.certo = outroCampo.length === 1 ? doDocumento.join(', ') : unico(doDocumento) || unico(doDocumento.filter(provadoPeloValor));
          const d = outroCampo.find((x) => x.emp.includes(item.certo)) || outroCampo[0];
          const ehEle = (r) => !!r && (refChave(r) === k || (!refChave(r) && digitosSemZero(r) === numero));
          item.erro = ehEle(d.numero)
            ? `nº da ${d.tipo || 'ordem'}`
            : ehEle(d.solicitacao)
              ? 'nº da solicitação'
              : `outro nº da ${d.tipo || 'ordem'} ${d.numero || ''}`.trim();
          // o documento veio sem o empenho: o número que vale é o dele
          if (!doDocumento.length)
            Object.assign(item, { situacao: 'so-ordem', sugestao: '', documento: nomeDoPedido({ documento: d }), nomeDocumento: d.nome || '' });
        } else if (procs.has(k)) {
          [item.situacao, item.sugestao, item.erro] = ['processo', peloValor().filter(livre).join(' ou '), 'nº do processo'];
          // campos trocados: o empenho está escrito na nota, mas no lugar do processo
          item.certo = unico([...emails].filter((e) => (n.ref?.processo || []).some((r) => refChave(r) === e) && provadoPeloValor(e)));
        } else if (deOutro.length) [item.situacao, item.sugestao] = ['outro-orgao', [...new Set(deOutro.map((d) => d.orgao))].join(', ')];
        else if (outroAno.length) {
          [item.situacao, item.sugestao, item.erro] = ['ano', outroAno.join(', '), 'ano trocado'];
          item.certo = unico(outroAno.filter(provadoPeloValor));
        } else if (parecidos.length) {
          [item.situacao, item.sugestao, item.erro] = ['perto', parecidos.join(', '), 'dígito trocado'];
          item.certo = unico(parecidos.filter(provadoPeloValor));
        } else if (!doOrgao.length) item.situacao = 'sem-email';
        // o número não leva a lugar nenhum, mas a nota tem o valor e os itens de um pedido: o empenho é o dele
        if (!item.certo && doPedido.length && !citaOPedido)
          Object.assign(item, {
            certo: doPedido.join(', '),
            // "34/2026" no lugar de 1234/2026
            erro: item.erro || (doPedido.some((e) => e.endsWith(k) || e.startsWith(numero)) ? 'faltou parte do número' : 'não é o empenho deste pedido'),
          });
        else if (!item.certo && pedido && !doPedido.length && item.situacao !== 'outro-orgao')
          Object.assign(item, { situacao: 'so-ordem', sugestao: '', ...documento });
        // cita também o empenho do pedido dela, e os itens são os dele: o de outro órgão sobrou de outra nota
        else if (!item.certo && item.situacao === 'outro-orgao' && citaOPedido && itensDoPedido(n, pedido))
          Object.assign(item, { certo: doPedido.join(', '), erro: 'de outro órgão' });
      }
      if ((item.certo ? item.certo.split(', ') : achado ? [achado] : []).some((e) => cancelados.has(e))) item.cancelado = true;
      itens.push(item);
    }
    const pior = itens
      .map((x) => (x.cancelado ? 'cancelado' : x.certo && x.situacao !== 'pelo-pedido' ? 'confere-certo' : x.situacao))
      .reduce((m, s) => (ordem.get(s) < ordem.get(m) ? s : m), 'confere');
    const resolve = doPregao?.has(n.numero) && pior !== 'cancelado' && ordem.get(pior) < ordem.get('sem-email');
    out.set(n.numero, { situacao: resolve ? 'pelo-pregao' : pior, itens, carta });
  }
  return out;
}

/** Por quantos dias a cobrança do órgão fica no Painel e no resumo da semana */
export const DIAS_COBRANCA = 90;

/**
 * Os pedidos que pedem ação, na ordem do que fazer: os atrasados (o prazo mais velho primeiro), os que passaram do prazo depois
 * da última nota lida, os que têm prazo pela frente e, por fim, os sem prazo, do mais novo para o mais velho.
 * @param {any[]} pedidos
 * @param {any} central  montarCentral
 * @param {(pd: any) => boolean} [fora]  pedidos que ficam de fora (a nota deles foi achada com um dígito trocado)
 * @returns {{ abertos: any[], antigos: any[], atrasados: number, valor: number }}
 *   antigos: sem nota (ou com parte sem nota) há mais de seis meses, para dizer como ficaram; valor: o que falta faturar dos abertos
 */
export function pedidosParaEntregar(pedidos, central, fora = () => false) {
  const de = (pd) => central?.pedidos?.get(pd.id) || { situacao: pd.cancelado ? 'cancelado' : 'aberto' };
  const chegada = (pd) => String(pd.email?.data || pd.data || '');
  const antigo = (pd) => de(pd).situacao === 'conferir' || (de(pd).situacao === 'parcial' && !!de(pd).antigo);
  const vez = (pd) => (de(pd).situacao === 'atrasado' || de(pd).atrasou ? 0 : de(pd).prazoPassou ? 1 : de(pd).prazo ? 2 : 3);
  const semNota = pedidos.filter((pd) => ['aberto', 'atrasado', 'parcial', 'conferir'].includes(de(pd).situacao) && !fora(pd));
  const abertos = semNota
    .filter((pd) => !antigo(pd))
    .sort((a, b) => vez(a) - vez(b) || (vez(a) < 3 ? de(a).prazo.localeCompare(de(b).prazo) : 0) || chegada(b).localeCompare(chegada(a)));
  return {
    abertos,
    antigos: semNota.filter(antigo).sort((a, b) => chegada(b).localeCompare(chegada(a))),
    atrasados: abertos.filter((pd) => vez(pd) === 0).length,
    valor: somar(abertos, (pd) => de(pd).falta ?? (Number(pd.total) || 0)),
  };
}

/**
 * A situação que a aba Pedidos mostra. O faturado em parte entra em "A conferir", junto com o que não tem nota há meses (a linha
 * diz quanto falta em nota); o que a equipe marcou "Continua em aberto" volta para "Em aberto", atrasado se o prazo passou.
 * @param {{ situacao: string, atrasou?: boolean, resolvido?: { como: string } }} [s]  o pedido em montarCentral
 */
export function situacaoNaTela(s) {
  if (s?.situacao !== 'parcial') return s?.situacao || '';
  if (s.resolvido?.como !== 'aberto') return 'conferir';
  return s.atrasou ? 'atrasado' : 'aberto';
}

/**
 * Os pedidos em que o órgão escreveu nos últimos meses e que ainda pedem resposta, do recado mais novo para o mais velho. O que já
 * tem nota só entra quando o recado veio depois dela.
 * @param {any[]} pedidos
 * @param {Map<string, any[]>} recados  recadosDosPedidos
 */
export function pedidosCobrados(pedidos, recados, central, agora = new Date()) {
  const desde = dia(new Date(agora.getTime() - DIAS_COBRANCA * 864e5).toISOString());
  return pedidos
    .filter((pd) => {
      const r = recados.get(pd.id)?.[0];
      const situacao = central?.pedidos?.get(pd.id)?.situacao || (pd.cancelado ? 'cancelado' : 'aberto');
      if (!r || dia(r.data) < desde || ['resolvido', 'cancelado', 'substituido'].includes(situacao)) return false;
      return situacao !== 'faturado' || !!r.depoisDaNota;
    })
    .sort((a, b) => recados.get(b.id)[0].data.localeCompare(recados.get(a.id)[0].data));
}

/**
 * O que o órgão escreveu sobre cada pedido depois de mandar (cobrança, notificação, divergência): os recados que vieram com
 * o lote de pedidos e os alertas do monitor da mesma conversa de e-mail ou que citam o número do documento.
 * @param {any[]} pedidos
 * @param {any[]} alertas   { data, assunto, resumo, conversa, tipo, orgao, link }
 * @param {any} central
 * @returns {Map<string, { data: string, texto: string, link: string, depoisDaNota: boolean }[]>}  id do pedido → do mais novo para o mais velho
 */
export function recadosDosPedidos(pedidos, alertas = [], central = null, notas = []) {
  const emissao = new Map((notas || []).map((n) => [n.numero, dia(n.emissao)]));
  const out = new Map();
  for (const pd of pedidos || []) {
    if (pd.cancelado) continue;
    const s = central?.pedidos.get(pd.id);
    const ultimaNota =
      (s?.notas || [])
        .map((k) => emissao.get(k) || '')
        .sort()
        .at(-1) || '';
    const numero = refChave(pd.documento?.numero);
    const solto = numero ? '' : soDigitos(pd.documento?.numero).replace(/^0+/, '');
    const cidade = cidadeChave(pd.cidade);
    const chegou = dia(pd.email?.data) || dia(pd.data);
    const daConversa = (a) => a.conversa && a.conversa === pd.email?.conversa;
    const cita = (a) => {
      const texto = `${a.assunto || ''} ${a.resumo || ''}`;
      if (cidade && !sem(`${texto} ${a.orgao || ''} ${a.origem || ''}`).includes(cidade)) return false;
      if (numero) return refsDoTexto(texto).has(numero);
      return solto.length >= 5 && new RegExp(`(?<!\\d)0*${solto}(?!\\d)`).test(texto);
    };
    const lista = [
      ...(pd.recados || []).map((r) => ({ data: r.data, texto: r.texto, link: r.conversa ? `https://mail.google.com/mail/u/0/#all/${r.conversa}` : '' })),
      ...(alertas || [])
        .filter((a) => a.tipo === 'orgao' && dia(a.data) > chegou && (daConversa(a) || cita(a)))
        .map((a) => ({
          data: a.data,
          texto: a.resumo || a.assunto,
          link: a.link || (a.conversa ? `https://mail.google.com/mail/u/0/#all/${a.conversa}` : ''),
        })),
    ]
      .sort((a, b) => String(b.data).localeCompare(String(a.data)))
      // o recado do lote e o alerta do monitor do mesmo dia são o mesmo e-mail
      .filter((r, i, l) => l.findIndex((x) => dia(x.data) === dia(r.data)) === i);
    if (lista.length)
      out.set(
        pd.id,
        lista.map((r) => ({ ...r, depoisDaNota: !!ultimaNota && dia(r.data) > ultimaNota })),
      );
  }
  return out;
}

/** Quanto tempo sem pedido já merece aviso numa ata valendo */
export const DIAS_SEM_PEDIDO = 60;

const rotulo = (p) => `${p.orgao} · ${p.processo?.numero}/${p.processo?.ano}`;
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
        texto: `${pd.orgao}: ${nomeDoPedido(pd)} passou do prazo de entrega (${dataBr(pd.prazo?.ate)}) e não tem nota`,
        valor: pd.total,
      });
  }
  for (const p of processos || []) {
    const c = central.processos.get(p.chave);
    if (!c || p.situacao === 'em-processo') continue;
    // dado a conferir (planilha ou leitura da nota), não uma urgência
    if (c.acima)
      avisos.push({
        nivel: 'medio',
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
  const umAnoAtras = new Date(Date.parse(central.notasAte || new Date().toISOString()) - 365 * 864e5).toISOString().slice(0, 10);
  for (const pd of pedidos || []) {
    const s = central.pedidos.get(pd.id);
    for (const k of s?.aMais || []) {
      const n = porNumero.get(k);
      if (!n || dia(n.emissao) < umAnoAtras) continue;
      avisos.push({
        nivel: 'medio',
        tipo: 'nota-a-mais',
        pedido: pd.id,
        texto: `${pd.orgao}: a nota ${k} (${dataBr(n.emissao)}) cita a ${nomeDoPedido(pd)}, que já está toda ${s.notas.length === 1 ? `na nota ${s.notas[0]}` : `nas notas ${s.notas.join(', ')}`}. Confira se a ${k} foi cancelada.`,
        valor: n.total,
      });
    }
  }
  const antigos = (pedidos || []).filter((pd) => central.pedidos.get(pd.id)?.situacao === 'conferir');
  if (antigos.length)
    avisos.push({
      nivel: 'medio',
      tipo: 'antigos',
      texto: `${antigos.length} ${antigos.length === 1 ? 'pedido antigo sem nota' : 'pedidos antigos sem nota'} (mais de ${DIAS_PEDIDO_ANTIGO / 30} meses): confira se foi entregue, cancelado ou trocado por outro`,
      valor: somar(antigos, (pd) => pd.total),
    });
  for (const pd of pedidos || []) {
    const s = central.pedidos.get(pd.id);
    if (s?.situacao !== 'aberto') continue;
    const ate = central.notasAte ? ` (as notas conhecidas vão até ${dataBr(central.notasAte)})` : '';
    if (!s.alemDasNotas && s.diasSemNota != null && s.diasSemNota > DIAS_PEDIDO_PARADO)
      avisos.push({ nivel: 'medio', tipo: 'aberto', pedido: pd.id, texto: `${pd.orgao}: ${nomeDoPedido(pd)} sem nota há ${s.dias} dias`, valor: pd.total });
    else
      avisos.push({
        nivel: 'info',
        tipo: 'aberto',
        pedido: pd.id,
        texto: `${pd.orgao}: ${nomeDoPedido(pd)} ainda sem nota${s.prazo ? `, prazo ${dataBr(s.prazo)}` : ''}${ate}`,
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
