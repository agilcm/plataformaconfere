// Pago ou não pago, nota por nota: sai do "Extrato financeiro" do Conta Azul (exportado em Excel), que diz o que entrou, o que
// está em aberto e o que virou perda. Daqui saem a coluna Pago das telas da central, a lista de quem cobrar e o resumo da
// semana no Telegram. Só as notas de venda da Ágil entram: PIX de pessoa, aporte, transferência entre contas e saldo do banco
// são descartados na leitura. Puro: roda igual no navegador, no GitHub e nos testes.

import { nomeDoPedido } from './nomePedido.js';

const sem = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const digitos = (s) => String(s ?? '').replace(/\D/g, '');
const dia = (s) => String(s || '').slice(0, 10);
const arred = (v) => Math.round((Number(v) || 0) * 100) / 100;
const somar = (lista, f) => lista.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const diasEntre = (a, b) => Math.round((Date.parse(`${dia(b)}T12:00:00Z`) - Date.parse(`${dia(a)}T12:00:00Z`)) / 864e5);
const dataBr = (iso) => dia(iso).split('-').reverse().join('/');
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const diaBrasilia = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10);

/** "31/10/2025", "2025-10-31" ou o número de dias do Excel → "2025-10-31"; '' se não for data */
export function dataDoExtrato(v) {
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = t.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const n = Number(t);
  return n > 36000 && n < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10) : '';
}
const numero = (v) => {
  if (typeof v === 'number') return v;
  const t = String(v ?? '')
    .replace(/[R$\s]/g, '')
    .trim();
  const n = Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : 0;
};
const cnpjFormatado = (s) => {
  const d = digitos(s);
  return d.length >= 12 && d.length <= 14 ? d.padStart(14, '0').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '';
};

/**
 * O número da NF-e do lançamento: "NF 12", "NF 13 -Perda", "Venda 5 / NF-e:14" ou a coluna "Nota fiscal" ("NFE - 14"). A nota
 * de serviço ("NFS-e:3") tem numeração própria e fica de fora.
 */
export function notaDoLancamento(descricao, coluna = '') {
  const d = String(descricao ?? '');
  const m =
    d.match(/^\s*NF\s*n?[º°.]*\s*(\d{1,6})\b/i) || d.match(/\bNF-?e\s*:\s*(\d{1,6})\b/i) || String(coluna ?? '').match(/^\s*NF-?E\s*[-:]?\s*(\d{1,6})\b/i);
  return m ? Number(m[1]) : 0;
}

/** @returns {'pago' | 'aberto' | 'perda' | ''} a situação do Conta Azul; '' para o que não é recebimento (transferido, cancelado) */
export function situacaoDoLancamento(texto) {
  const t = sem(texto);
  if (/perdid|desconsiderad/.test(t)) return 'perda';
  if (/^(conciliado|quitado|recebido|pago)\b/.test(t)) return 'pago';
  if (/^(em aberto|atrasad|vencid|a receber|previsto|agendado|parcial)/.test(t)) return 'aberto';
  return '';
}

const COLUNAS = {
  movimento: 'data movimento',
  cnpj: 'identificador do fornecedor/cliente',
  cliente: 'nome do fornecedor/cliente',
  descricao: 'descricao',
  tipo: 'tipo',
  origem: 'origem do lancamento',
  valor: 'valor (r$)',
  original: 'valor original (r$)',
  situacao: 'situacao',
  emitida: 'data de competencia',
  vencimento: 'data original de vencimento',
  notaFiscal: 'nota fiscal',
};

/**
 * Lê o extrato do Conta Azul: uma entrada por nota e as vendas em aberto que ainda não têm nota.
 * @param {{ nome: string, linhas: any[][] }[]} abas  o que lerXlsxAbas devolve
 * @returns {{ notas: any[], semNota: any[], linhas: number } | null}  null: não é o extrato financeiro
 */
export function lerExtrato(abas) {
  const lancamentos = [];
  let achou = false;
  for (const aba of abas || []) {
    const topo = aba.linhas.slice(0, 10).findIndex((l) => {
      const c = (l || []).map(sem);
      return c.includes(COLUNAS.situacao) && c.includes(COLUNAS.descricao) && (c.includes(COLUNAS.original) || c.includes(COLUNAS.valor));
    });
    if (topo < 0) continue;
    achou = true;
    const nomes = aba.linhas[topo].map(sem);
    const col = Object.fromEntries(Object.entries(COLUNAS).map(([k, n]) => [k, nomes.indexOf(n)]));
    for (const l of aba.linhas.slice(topo + 1)) {
      const v = (k) => (col[k] >= 0 ? (l?.[col[k]] ?? '') : '');
      if (sem(v('tipo')) && sem(v('tipo')) !== 'receita') continue;
      const situacao = situacaoDoLancamento(v('situacao'));
      if (!situacao) continue;
      const nf = notaDoLancamento(v('descricao'), v('notaFiscal'));
      const venda = nf ? 0 : Number(String(v('descricao')).match(/^\s*Venda\s+(\d+)\s*$/i)?.[1] || 0);
      if (!nf && !(venda && situacao === 'aberto')) continue;
      const original = numero(v('original')) || numero(v('valor'));
      lancamentos.push({
        nf,
        venda,
        situacao,
        valor: arred(original),
        recebido: situacao === 'pago' ? arred(numero(v('valor'))) : 0,
        pagoEm: situacao === 'pago' ? dataDoExtrato(v('movimento')) : '',
        vencimento: dataDoExtrato(v('vencimento')),
        emitida: dataDoExtrato(v('emitida')),
        cnpj: cnpjFormatado(v('cnpj')),
        cliente: String(v('cliente') || '').trim(),
      });
    }
  }
  if (!achou) return null;
  const porNota = new Map();
  for (const x of lancamentos) if (x.nf) porNota.set(x.nf, [...(porNota.get(x.nf) || []), x]);
  const notas = [...porNota].map(([nf, l]) => {
    // parcelas da mesma nota: paga só quando todas entraram
    const pagas = l.filter((x) => x.situacao === 'pago');
    const abertas = l.filter((x) => x.situacao === 'aberto');
    const situacao = abertas.length ? (pagas.length ? 'parte' : 'aberto') : pagas.length ? 'pago' : 'perda';
    const datas = (k) =>
      l
        .map((x) => x[k])
        .filter(Boolean)
        .sort();
    return {
      numero: nf,
      situacao,
      valor: arred(somar(l, (x) => x.valor)),
      recebido: arred(somar(pagas, (x) => x.recebido)),
      ...(situacao === 'parte' ? { falta: arred(somar(abertas, (x) => x.valor)) } : {}),
      pagoEm: datas('pagoEm').at(-1) || '',
      vencimento:
        (abertas.length
          ? abertas
              .map((x) => x.vencimento)
              .filter(Boolean)
              .sort()[0]
          : datas('vencimento').at(-1)) || '',
      emitida: datas('emitida')[0] || '',
      cnpj: l.find((x) => x.cnpj)?.cnpj || '',
      cliente: l.find((x) => x.cliente)?.cliente || '',
    };
  });
  return {
    notas: notas.sort((a, b) => a.numero - b.numero),
    semNota: lancamentos
      .filter((x) => !x.nf)
      .map(({ venda, valor, vencimento, emitida, cnpj, cliente }) => ({ venda, valor, vencimento, emitida, cnpj, cliente })),
    linhas: lancamentos.length,
  };
}

const PESO = { pago: 3, parte: 2, aberto: 1, perda: 0 };
/**
 * A mesma nota em dois arquivos: o que já entrou vale mais que o que ainda aparecia em aberto no outro. Mas a nota recebida em
 * partes tem uma parcela em cada arquivo, e o que falta não pode sumir.
 */
function mesmaNota(a, b) {
  const [x, y] = PESO[a.situacao] >= PESO[b.situacao] ? [a, b] : [b, a];
  if (x.situacao !== 'pago' || !['parte', 'aberto'].includes(y.situacao)) return x;
  if (y.situacao === 'parte') return x.recebido >= y.valor - 0.01 ? x : y;
  if (x.valor === y.valor && x.vencimento === y.vencimento) {
    // a mesma parcela: recebida inteira, ou só um pedaço dela
    if (x.recebido >= x.valor - 0.01) return x;
    return { ...x, situacao: 'parte', falta: arred(x.valor - x.recebido) };
  }
  return { ...x, situacao: 'parte', valor: arred(x.valor + y.valor), falta: y.valor, vencimento: y.vencimento };
}

/** Os arquivos do mesmo dia viram um extrato só (o Conta Azul exporta o recebido e o em aberto em arquivos separados) */
export function juntarArquivos(lidos, em) {
  const notas = new Map();
  const semNota = new Map();
  for (const l of lidos.filter(Boolean)) {
    for (const n of l.notas) notas.set(n.numero, notas.has(n.numero) ? mesmaNota(notas.get(n.numero), n) : n);
    for (const v of l.semNota) semNota.set(v.venda, v);
  }
  return { versao: 1, em, notas: [...notas.values()].sort((a, b) => a.numero - b.numero), semNota: [...semNota.values()] };
}

/**
 * A situação de cada nota: o extrato publicado, o que a equipe importou no site e as notas marcadas à mão; vale o mais novo.
 * @param {({ em: string, notas: any[], semNota?: any[] } | null | undefined)[]} extratos
 * @param {Map<number, { pago: string, em: string, por: string, cofre?: string, recebido?: number }>} [marcas]  notas marcadas como
 *   pagas à mão; com "cofre", pagas em parte: "recebido" é quanto entrou (abrirParciais)
 * @returns {{ em: string, notas: Map<number, any>, semNota: any[] }}  em: o extrato mais novo ('' se não há nenhum)
 */
export function montarPagamentos(extratos, marcas = new Map()) {
  const lista = extratos.filter((e) => e?.em && Array.isArray(e.notas)).sort((a, b) => a.em.localeCompare(b.em));
  const notas = new Map();
  for (const e of lista) for (const n of e.notas) notas.set(n.numero, { ...n, em: e.em });
  for (const [k, m] of marcas) {
    const antes = notas.get(k);
    const parte = m.cofre != null;
    // o extrato mais novo manda, a não ser que ele ainda mostre inteira em aberto a nota que a equipe disse que foi paga em parte
    if (antes && antes.em > m.em && !(parte && antes.situacao === 'aberto')) continue;
    const valor = antes?.valor ?? null;
    const base = antes || { numero: k, valor, vencimento: '', emitida: '', cnpj: '', cliente: '' };
    if (parte) {
      notas.set(k, { ...base, situacao: 'parte', recebido: m.recebido ?? 0, falta: undefined, pagoEm: m.pago, em: m.em, aMao: true, por: m.por });
      continue;
    }
    notas.set(k, {
      ...base,
      situacao: 'pago',
      recebido: valor ?? 0,
      pagoEm: m.pago,
      em: m.em,
      aMao: true,
      por: m.por,
    });
  }
  // a venda que ganhou nota depois sai da lista: vale a do extrato mais novo
  return { em: lista.at(-1)?.em || '', notas, semNota: lista.at(-1)?.semNota || [] };
}

/** As marcas de "pago parcialmente" guardam quanto entrou cifrado: abre cada uma (abrir devolve { recebido }, ou null) */
export async function abrirParciais(marcas, abrir) {
  const out = new Map(marcas);
  for (const [k, m] of marcas) {
    if (!m.cofre) continue;
    const d = await Promise.resolve(abrir(m.cofre)).catch(() => null);
    if (d?.recebido > 0) out.set(k, { ...m, recebido: Number(d.recebido) });
  }
  return out;
}

/** "1.234,56", "1234,56", "1234.56" ou "R$ 500" → o valor; 0 se não for um valor */
export function lerValor(texto) {
  const t = String(texto || '').replace(/[R$\s]/gi, '');
  if (!/^\d[\d.,]*$/.test(t)) return 0;
  // com vírgula, ela é a dos centavos; só com ponto, é a dos centavos quando sobram um ou dois dígitos
  const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /\.\d{1,2}$/.test(t) && t.split('.').length === 2 ? t : t.replace(/\./g, '');
  return arred(Number(n) || 0);
}

/** A nota que só o extrato conhece (a central ainda não leu o XML nem o relatório): sem os itens, com o órgão, a data e o valor */
export function notasDoExtrato(pagamentos, notas = []) {
  const tem = new Set(notas.map((n) => n.numero));
  // o nome e a cidade como estão na nota mais nova do mesmo CNPJ
  const irmas = new Map([...notas].sort((a, b) => a.numero - b.numero).map((n) => [digitos(n.cnpj), n]));
  return [...pagamentos.notas.values()]
    .filter((p) => !tem.has(p.numero) && p.situacao !== 'perda' && p.emitida && p.valor > 0)
    .map((p) => {
      const irma = irmas.get(digitos(p.cnpj));
      return {
        numero: p.numero,
        serie: '1',
        emissao: p.emitida,
        orgao: irma?.orgao || p.cliente,
        cnpj: p.cnpj,
        municipio: irma?.municipio || '',
        total: p.valor,
        natureza: '',
        chave: '',
        obs: '',
        ref: { processo: [], empenho: [], ordem: [], solicitacao: [], pregao: [], parcial: false },
        itens: [],
        doExtrato: true,
      };
    });
}

/** Não pagou em tantos dias depois da nota: passa a ser atraso (o prazo comum dos editais é de 30 dias) */
export const DIAS_PARA_PAGAR = 30;

/** Emitida no dia do último extrato, ou depois: ele ainda não tinha como trazer a nota, e ela está por receber */
const depoisDoExtrato = (n, pagamentos) => !pagamentos.notas.has(n.numero) && !!dia(n.emissao) && dia(n.emissao) >= diaBrasilia(pagamentos.em);

/**
 * A situação de uma nota para a tela.
 * @param {any} n  a nota (número, emissão, total)
 * @param {ReturnType<typeof montarPagamentos> | null} pagamentos
 * @param {string} [hoje]
 * @returns {{ id: 'pago' | 'aberto' | 'parte' | 'perda' | 'sem', texto: string, detalhe: string, atrasada: boolean, dias: number | null, falta: number, pagoEm: string, vencimento: string, aMao: boolean } | null}
 *   null: ainda não há extrato; sem: a nota não aparece no extrato, e já devia (a emitida depois dele vem em aberto, com `depoisDoExtrato`)
 */
export function situacaoDaNota(n, pagamentos, hoje = diaBrasilia(new Date())) {
  if (!n || !pagamentos?.em) return null;
  const p = pagamentos.notas.get(n.numero);
  // cancelada: não há o que receber, mesmo que o extrato ainda a mostre em aberto
  if (n.cancelado && p?.situacao !== 'pago') return null;
  const emitida = dia(n.emissao) || p?.emitida || '';
  const dias = emitida ? Math.max(0, diasEntre(emitida, hoje)) : null;
  const ha = dias == null ? '' : dias === 0 ? 'emitida hoje' : `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  const base = { atrasada: false, dias, falta: 0, pagoEm: p?.pagoEm || '', vencimento: p?.vencimento || '', aMao: !!p?.aMao };
  const nova = depoisDoExtrato(n, pagamentos);
  if (!p && !nova) return { ...base, id: 'sem', texto: 'Sem lançamento', detalhe: 'não está no extrato do Conta Azul' };
  if (p?.situacao === 'pago')
    return {
      ...base,
      id: 'pago',
      texto: 'Pago',
      detalhe: `${p.pagoEm ? `em ${dataBr(p.pagoEm)}` : ''}${p.aMao ? `${p.pagoEm ? ' · ' : ''}marcado à mão` : ''}`,
    };
  if (p?.situacao === 'perda') return { ...base, id: 'perda', texto: 'Perda', detalhe: 'não vai receber' };
  const total = p?.valor ?? n.total ?? 0;
  const falta = p?.situacao === 'parte' ? (p.falta ?? arred(Math.max(0, total - (p.recebido || 0)))) : total;
  const atrasada = dias != null && dias > DIAS_PARA_PAGAR;
  if (p?.situacao === 'parte')
    return { ...base, id: 'parte', texto: 'Pago parcialmente', detalhe: `faltam ${moeda(falta)}`, falta, atrasada, recebido: p.recebido || 0 };
  return { ...base, id: 'aberto', texto: 'Não pago', detalhe: ha, falta, atrasada, ...(nova ? { depoisDoExtrato: true } : {}) };
}

/** O pagamento de um pedido, pelas notas dele: pago, pago parcialmente, não pago, perda; null sem nota (ou sem extrato) */
export function situacaoDoPedido(numeros, notasPorNumero, pagamentos, hoje) {
  const l = (numeros || []).map((k) => situacaoDaNota(notasPorNumero.get(k), pagamentos, hoje)).filter(Boolean);
  if (!l.length) return null;
  const falta = arred(somar(l, (x) => x.falta));
  const dias = Math.max(...l.filter((x) => x.falta).map((x) => x.dias ?? 0), 0);
  const junto = {
    falta,
    dias: falta ? dias : null,
    atrasada: l.some((x) => x.atrasada),
    aMao: l.some((x) => x.aMao),
    pagoEm:
      l
        .map((x) => x.pagoEm)
        .sort()
        .at(-1) || '',
    vencimento: '',
  };
  if (l.length === 1) return { ...l[0] };
  if (l.every((x) => x.id === 'pago')) return { ...junto, id: 'pago', texto: 'Pago', detalhe: `em ${dataBr(junto.pagoEm)}` };
  // uma em aberto e a outra sem lançamento (ou perdida): nada entrou
  if (falta && !l.some((x) => x.id === 'pago' || x.id === 'parte'))
    return { ...junto, id: 'aberto', texto: 'Não pago', detalhe: `há ${dias} ${dias === 1 ? 'dia' : 'dias'}` };
  if (falta) return { ...junto, id: 'parte', texto: 'Pago parcialmente', detalhe: `faltam ${moeda(falta)}` };
  if (l.some((x) => x.id === 'pago')) return { ...junto, id: 'pago', texto: 'Pago', detalhe: `em ${dataBr(junto.pagoEm)}` };
  return { ...junto, ...l[0] };
}

/** Quanto entrou e quanto falta em cada licitação, pelas notas ligadas a ela (a nota de duas licitações se divide pelos itens) */
export function pagamentosPorProcesso(notas, central, pagamentos, hoje) {
  const out = new Map();
  if (!pagamentos?.em || !central) return out;
  const partes = new Map();
  for (const [chave, c] of central.processos)
    for (const l of c.itens || [])
      for (const g of l.ligacoes || []) if (g.tipo === 'nota') partes.set(`${g.numero}|${chave}`, (partes.get(`${g.numero}|${chave}`) || 0) + (g.total || 0));
  for (const n of notas) {
    const procs = central.notas.get(n.numero)?.processos || [];
    const s = procs.length ? situacaoDaNota(n, pagamentos, hoje) : null;
    if (!s) continue;
    const total = somar(procs, (k) => partes.get(`${n.numero}|${k}`));
    for (const k of procs) {
      const fatia = procs.length === 1 ? 1 : total > 0 ? (partes.get(`${n.numero}|${k}`) || 0) / total : 1 / procs.length;
      const x = out.get(k) || { recebido: 0, falta: 0, perda: 0, notasEmAberto: 0, dias: 0 };
      if (s.id === 'pago' || s.id === 'parte') x.recebido += ((Number(n.total) || 0) - s.falta) * fatia;
      if (s.id === 'perda') x.perda += (Number(n.total) || 0) * fatia;
      if (s.falta) Object.assign(x, { falta: x.falta + s.falta * fatia, notasEmAberto: x.notasEmAberto + 1, dias: Math.max(x.dias, s.dias ?? 0) });
      out.set(k, x);
    }
  }
  for (const x of out.values()) for (const k of ['recebido', 'falta', 'perda']) x[k] = arred(x[k]);
  return out;
}

/** Em quantos dias cada CNPJ costuma pagar (a mediana, da emissão ao recebimento), com pelo menos três notas pagas */
export function prazoDePagamento(notas, pagamentos) {
  const por = new Map();
  for (const n of notas) {
    const p = pagamentos?.notas.get(n.numero);
    if (p?.situacao !== 'pago' || p.aMao || !p.pagoEm || !n.emissao) continue;
    const d = diasEntre(n.emissao, p.pagoEm);
    if (d < 0) continue;
    por.set(digitos(n.cnpj), [...(por.get(digitos(n.cnpj)) || []), d]);
  }
  const out = new Map();
  for (const [k, l] of por) {
    if (l.length < 3) continue;
    l.sort((a, b) => a - b);
    const meio = l.length / 2;
    out.set(k, { dias: Math.round(l.length % 2 ? l[Math.floor(meio)] : (l[meio - 1] + l[meio]) / 2), notas: l.length });
  }
  return out;
}

const emLista = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);
/** "a nota 40, do mesmo pedido, já foi paga" ou "as notas 40 e 51, do mesmo pedido, já foram pagas" */
export const outrasPagas = (l) => (l.length === 1 ? `a nota ${l[0]}, do mesmo pedido, já foi paga` : `as notas ${emLista(l)}, do mesmo pedido, já foram pagas`);

/**
 * O que falta receber, separado pelo que fazer:
 *   cobrar    a nota está em aberto e nada impede a cobrança. Na entrega em partes, `irmas` são as outras notas do pedido que já
 *             foram pagas, quando alguma foi paga com esta já emitida: ela ficou para trás
 *   entrega   o órgão reclamou da entrega depois da nota: resolver antes
 *   conferir  o pedido foi cancelado, a nota repete outra (ou é do mesmo pedido de outra mais nova): talvez nem seja para receber
 * A nota cancelada não entra em nada.
 * @param {{ notas: any[], pedidos?: any[], processos?: any[], central: any, pagamentos: any, recados?: Map<string, any[]> }} d
 * @param {string} [hoje]
 * @returns {{ total: number, notas: number, cobrar: any[], entrega: any[], conferir: any[], semNota: any[], valorCobrar: number }}
 *   cobrar: um grupo por órgão ({ cnpj, orgao, valor, dias, costuma, notas }), o de maior valor primeiro; nos outros, uma linha por nota
 */
export function aReceber({ notas, pedidos = [], processos = [], central, pagamentos, recados = new Map() }, hoje = diaBrasilia(new Date())) {
  const vazio = { total: 0, notas: 0, cobrar: [], entrega: [], conferir: [], semNota: [], valorCobrar: 0 };
  if (!pagamentos?.em) return vazio;
  const porId = new Map(pedidos.map((pd) => [pd.id, pd]));
  const nomes = new Map();
  for (const x of [...processos.map((p) => [p.cnpjOrgao, p.orgao]), ...pedidos.map((pd) => [pd.cnpj, pd.orgao])])
    if (digitos(x[0]) && x[1]) nomes.set(digitos(x[0]), x[1]);
  // a nota a mais de um pedido que já está todo em outra
  const aMais = new Map();
  for (const [id, s] of central?.pedidos || []) for (const k of s.aMais || []) aMais.set(k, { pd: porId.get(id), notas: s.notas });
  const costuma = prazoDePagamento(notas, pagamentos);
  // duas notas para o mesmo pedido, que juntas passam do valor dele: a velha foi refeita na nova
  const refeitaEm = new Map();
  const porNumero = new Map(notas.map((n) => [n.numero, n]));
  for (const [id, s] of central?.pedidos || []) {
    const total = porId.get(id)?.total || 0;
    if (!(total > 0) || (s.notas || []).length < 2) continue;
    const valem = s.notas.filter((k) => porNumero.has(k) && pagamentos.notas.get(k)?.situacao !== 'perda');
    // as pagas primeiro; das que esperam, a mais nova
    valem.sort((a, b) => Number(pagamentos.notas.get(b)?.situacao === 'pago') - Number(pagamentos.notas.get(a)?.situacao === 'pago') || b - a);
    let coberto = 0;
    for (const k of valem) {
      const valor = porNumero.get(k).total || 0;
      if (coberto + valor <= total * 1.01 + 0.021) coberto += valor;
      else refeitaEm.set(k, { pedido: porId.get(id), nota: valem[0] });
    }
  }
  const linhas = [];
  for (const n of notas) {
    const s = situacaoDaNota(n, pagamentos, hoje);
    if (!s?.falta) continue;
    const info = central?.notas.get(n.numero);
    if (info?.estado === 'cancelada') continue;
    const pd = porId.get(info?.pedido || '') || null;
    const cnpj = digitos(n.cnpj);
    const recado = pd ? recados.get(pd.id)?.[0] : null;
    let motivo = 'cobrar';
    let porque = '';
    if (pd?.cancelado) [motivo, porque] = ['conferir', 'o órgão cancelou este pedido: confira se a nota também foi cancelada'];
    else if (aMais.has(n.numero)) {
      const x = aMais.get(n.numero);
      const uma = x.notas.length === 1;
      const pagas = x.notas.every((k) => pagamentos.notas.get(k)?.situacao === 'pago');
      [motivo, porque] = [
        'conferir',
        `o pedido já está todo ${uma ? `na nota ${x.notas[0]}` : `nas notas ${x.notas.join(', ')}`}${pagas ? (uma ? ', que já foi paga' : ', que já foram pagas') : ''}: confira se esta não é repetida`,
      ];
    } else if (refeitaEm.has(n.numero)) {
      const x = refeitaEm.get(n.numero);
      [motivo, porque] = ['conferir', `a nota ${x.nota} é do mesmo pedido (${nomeDoPedido(x.pedido)}): veja qual das duas vale`];
    } else if (info?.repetidaDe) [motivo, porque] = ['conferir', `tem os mesmos itens e o mesmo valor da nota ${info.repetidaDe}`];
    else if (['cancelada', 'inutilizada', 'anulada', 'duplicada', 'perda'].includes(info?.estado || ''))
      [motivo, porque] = ['conferir', `na planilha de controle ela está como ${String(info.estadoTexto || info.estado).toLowerCase()}`];
    else if (recado?.depoisDaNota) [motivo, porque] = ['entrega', recado.texto];
    const pagas = (motivo === 'cobrar' && pd ? central.pedidos.get(pd.id)?.notas || [] : []).filter(
      (k) => k !== n.numero && pagamentos.notas.get(k)?.situacao === 'pago',
    );
    const irmas = pagas.some((k) => (pagamentos.notas.get(k).pagoEm || '') > dia(n.emissao)) ? pagas.sort((a, b) => a - b) : [];
    if (irmas.length) porque = `${outrasPagas(irmas)}: esta ficou para trás`;
    linhas.push({
      numero: n.numero,
      nota: n,
      pedido: pd || aMais.get(n.numero)?.pd || null,
      cnpj,
      orgao: nomes.get(cnpj) || n.orgao,
      valor: s.falta,
      emissao: dia(n.emissao),
      dias: s.dias ?? 0,
      atrasada: s.atrasada,
      motivo,
      porque,
      irmas,
      recado: motivo === 'entrega' ? recado : null,
    });
  }
  linhas.sort((a, b) => b.dias - a.dias || a.numero - b.numero);
  const grupos = new Map();
  for (const l of linhas.filter((x) => x.motivo === 'cobrar')) grupos.set(l.cnpj, [...(grupos.get(l.cnpj) || []), l]);
  const cobrar = [...grupos]
    .map(([cnpj, l]) => ({
      cnpj,
      orgao: l[0].orgao,
      valor: arred(somar(l, (x) => x.valor)),
      dias: l[0].dias,
      atrasadas: l.filter((x) => x.atrasada).length,
      costuma: costuma.get(cnpj) || null,
      notas: l,
    }))
    .sort((a, b) => b.valor - a.valor);
  const semNota = (pagamentos.semNota || []).map((v) => {
    const cnpj = digitos(v.cnpj);
    // a venda sem nota costuma ser um pedido que ainda está sem nota na central: o mesmo órgão e o mesmo valor
    const pd = pedidos.filter(
      (x) => digitos(x.cnpj) === cnpj && Math.abs((x.total || 0) - v.valor) < 0.005 && !(central?.pedidos.get(x.id)?.notas || []).length && !x.cancelado,
    );
    return { ...v, orgao: nomes.get(cnpj) || v.cliente, pedido: pd.length === 1 ? pd[0] : null };
  });
  return {
    total: arred(somar(linhas, (x) => x.valor)),
    notas: linhas.length,
    valorCobrar: arred(somar(cobrar, (g) => g.valor)),
    cobrar,
    entrega: linhas.filter((x) => x.motivo === 'entrega'),
    conferir: linhas.filter((x) => x.motivo === 'conferir'),
    semNota,
  };
}

/**
 * O que impede a cobrança de cada nota em aberto: a entrega de que o órgão reclamou, ou a dúvida se ela ainda vale.
 * @param {ReturnType<typeof aReceber> | null} [r]
 * @returns {Map<number, { motivo: 'entrega' | 'conferir', porque: string }>}  a que só espera o órgão pagar não entra
 */
export const impedeCobrar = (r) => new Map([...(r?.entrega || []), ...(r?.conferir || [])].map((l) => [l.numero, { motivo: l.motivo, porque: l.porque }]));

/**
 * As notas já pagas em que cada linha é um item ganho, no mesmo preço, em licitação do próprio destinatário (`conferem`, de
 * montarCentral). São daquele pregão mesmo quando a nota só cita o processo, e não há mais empenho a procurar.
 */
export const pagasPeloPregao = (notas, central, pagamentos) =>
  new Set(notas.map((n) => n.numero).filter((k) => central?.notas.get(k)?.conferem && pagamentos?.notas.get(k)?.situacao === 'pago'));

/** "a Prefeitura…", "a Câmara…", "o Fundo…", "o SAAE…" */
const comArtigo = (orgao) =>
  `${/^(prefeitura|camara|secretaria|associacao|caixa|fundacao|escola|creche|autarquia|empresa)\b/.test(sem(orgao)) ? 'a' : 'o'} ${orgao}`;

/**
 * As notas que valem na central e não estão no extrato, nem pagas nem em aberto. Quase sempre foram refeitas ou canceladas; as
 * que sobram podem ter ficado sem lançar no Conta Azul, e sem cobrar.
 * @returns {{ nota: any, porque: string, tipo: 'refeita' | 'cancelado' | '' }[]}  porque: a explicação que a central achou; '' é para
 *   conferir. tipo: outra nota tomou o lugar dela, ou o pedido foi cancelado (pelo órgão ou pela equipe)
 */
export function semLancamento(notas, central, pagamentos, pedidos = []) {
  if (!pagamentos?.em) return [];
  const porId = new Map(pedidos.map((pd) => [pd.id, pd]));
  const aMais = new Map();
  for (const s of central?.pedidos?.values() || []) for (const k of s.aMais || []) aMais.set(k, s.notas);
  const itens = (n) => new Set((n.itens || []).map((i) => sem(i.descricao).slice(0, 20)));
  const naNota = (l) => `${l.length === 1 ? 'na nota' : 'nas notas'} ${emLista(l)}`;
  const porNumero = new Map(notas.map((n) => [n.numero, n]));
  // o pedido dela já foi pago inteiro em outra nota (ou noutras): esta foi refeita, mesmo com os itens escritos de outro jeito
  const pagaEm = (n) => {
    const id = central?.notas.get(n.numero)?.pedido || '';
    const irmas = (central?.pedidos?.get(id)?.notas || []).filter((k) => k !== n.numero && pagamentos.notas.get(k)?.situacao === 'pago');
    const total = Number(porId.get(id)?.total) || 0;
    return total > 0 && somar(irmas, (k) => porNumero.get(k)?.total) >= total * 0.99 ? irmas.sort((a, b) => a - b) : [];
  };
  // refeita: outra nota do mesmo órgão, até dois meses depois, com o mesmo valor (1% de folga) e a maior parte dos itens
  const refeitaEm = (n) => {
    const meus = itens(n);
    return notas.find((m) => {
      if (m.numero <= n.numero || digitos(m.cnpj) !== digitos(n.cnpj) || !pagamentos.notas.has(m.numero)) return false;
      if (Math.abs((m.total || 0) - (n.total || 0)) > (n.total || 0) * 0.01 || Math.abs(diasEntre(n.emissao, m.emissao)) > 60) return false;
      const dela = itens(m);
      return meus.size > 0 && [...meus].filter((x) => dela.has(x)).length >= meus.size * 0.6;
    });
  };
  return notas
    .filter((n) => !pagamentos.notas.has(n.numero) && !depoisDoExtrato(n, pagamentos) && central?.notas.get(n.numero)?.estado === 'valida')
    .map((n) => {
      const paga = pagaEm(n);
      const outra = paga.length ? null : refeitaEm(n);
      const id = central.notas.get(n.numero)?.pedido || '';
      if (paga.length) return { nota: n, porque: `o pedido já foi pago ${naNota(paga)}`, tipo: 'refeita' };
      if (outra) return { nota: n, porque: `refeita na nota ${outra.numero}`, tipo: 'refeita' };
      if (aMais.has(n.numero)) return { nota: n, porque: `o pedido já está todo ${naNota(aMais.get(n.numero))}`, tipo: 'refeita' };
      if (porId.get(id)?.cancelado) return { nota: n, porque: 'o órgão cancelou o pedido', tipo: 'cancelado' };
      // cancelado pela equipe na aba Pedidos (ou a pedido do Allan)
      if (central?.pedidos?.get(id)?.situacao === 'cancelado') return { nota: n, porque: 'o pedido foi cancelado', tipo: 'cancelado' };
      return { nota: n, porque: '', tipo: '' };
    });
}

/**
 * Só o que o extrato novo traz de diferente do que a central já sabe (para guardar pouco na planilha da equipe).
 * @param {{ em: string, notas: any[], semNota: any[] }} novo
 * @param {ReturnType<typeof montarPagamentos>} antes
 */
export function soOQueMudou(novo, antes) {
  const igual = (a, b) => !!b && !b.aMao && ['situacao', 'valor', 'recebido', 'pagoEm', 'vencimento'].every((k) => (a[k] ?? '') === (b[k] ?? ''));
  return { ...novo, notas: novo.notas.filter((n) => !igual(n, antes.notas.get(n.numero))) };
}

/** O que mudou de um extrato para o outro, para contar a quem importou */
export function novidades(novo, antes) {
  const abertas = (m) => [...m.values()].filter((p) => p.situacao === 'aberto' || p.situacao === 'parte');
  const doNovo = new Map(novo.notas.map((n) => [n.numero, n]));
  const pagas = abertas(antes.notas).filter((p) => doNovo.get(p.numero)?.situacao === 'pago');
  return {
    lidas: novo.notas.length,
    pagas: pagas.map((p) => p.numero),
    valorPago: arred(somar(pagas, (p) => p.falta ?? p.valor)),
    novas: novo.notas.filter((n) => !antes.notas.has(n.numero)).map((n) => n.numero),
    // estavam em aberto e o arquivo não fala delas: faltou exportar o outro período ou a outra situação
    faltaram: abertas(antes.notas)
      .filter((p) => !doNovo.has(p.numero))
      .map((p) => p.numero),
  };
}

/** Texto da cobrança de um órgão, para o e-mail (a pessoa lê e muda o que quiser antes de mandar) */
export function textoDaCobranca(grupo, nomeDoPedido = (pd) => pd?.documento?.numero || '') {
  const linhas = grupo.notas.map((l) => {
    const doc = l.pedido
      ? [nomeDoPedido(l.pedido), ...(l.pedido.empenho || []).map((e) => `empenho ${e}`)].filter(
          (t, i, a) => i === 0 || !a[0].includes(t.replace('empenho ', '')),
        )
      : [];
    // na entrega em partes, dizer quais notas do pedido já foram pagas ajuda o órgão a achar a que ficou para trás
    const detalhe = [doc.join(', '), l.irmas?.length ? outrasPagas(l.irmas) : ''].filter(Boolean).join('; ');
    return `- NF-e ${l.numero}, de ${dataBr(l.emissao)}, ${moeda(l.valor)}${detalhe ? ` (${detalhe})` : ''}`;
  });
  const uma = grupo.notas.length === 1;
  return [
    'Prezados, bom dia!',
    '',
    uma
      ? `Consta em aberto em nosso controle a nota fiscal abaixo, emitida para ${comArtigo(grupo.orgao)}:`
      : `Constam em aberto em nosso controle as notas fiscais abaixo, emitidas para ${comArtigo(grupo.orgao)}:`,
    '',
    ...linhas,
    ...(uma ? [] : ['', `Total: ${moeda(grupo.valor)}`]),
    '',
    `Poderiam nos informar a previsão de pagamento? Se ${uma ? 'ela já foi paga' : 'alguma já foi paga'}, pedimos a data e o comprovante, para darmos baixa.`,
    '',
    'Desde já agradecemos.',
    '',
    'AGIL CM Soluções Integradas',
    'CNPJ 51.328.978/0001-18',
  ].join('\n');
}
