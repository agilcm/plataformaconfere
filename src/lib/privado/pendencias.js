// As pendências da semana e do mês, no alto do Painel da Licitações Ágil: o que está esperando alguém da equipe, numa lista só.
//   da agenda    prazo do portal, disputa marcada, entrega e ata que vence (agenda.js)
//   anotadas     o que não sai dos pedidos nem das notas: guia da contabilidade, plano do portal, resposta para um órgão. Vêm num
//                lote selado (scripts/pendencias.mjs) e saem quando alguém clica em "Feito" (um registro "funil:pendencia:<id>" na
//                lista da equipe, src/lib/meusEditais.ts) ou quando todos os pedidos de que ela fala saem da lista de entregas
//   somadas      o que a central já conta: pedidos para entregar, cobranças do órgão, notas para cobrar, retornos da prospecção
// Semana: o que já venceu e o que vence em até 7 dias. Mês: até 31 dias, e o que não tem data. Puro, para a tela, o Telegram e os testes.
import { nomeDoPedido } from './nomePedido.js';

export const PREFIXO_PENDENCIA = 'funil:pendencia:';
export const DIAS_DA_SEMANA = 7;
export const DIAS_DO_MES = 31;

const dia = (s) => {
  const d = String(s || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
};
export const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** "OF 1", "OF 1 e OF 2", "OF 1, OF 2 e OF 3" */
const lista = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);

/** @returns {Map<string, { em: string, por: string }>} id da pendência → quem marcou como feita, e quando */
export const pendenciasFeitas = (editais) =>
  new Map(
    Object.entries(editais || {})
      .filter(([id, m]) => id.startsWith(PREFIXO_PENDENCIA) && m && !m.removido)
      .map(([id, m]) => [id.slice(PREFIXO_PENDENCIA.length), { em: m.atualizadoEm || '', por: m.por || '' }]),
  );

const simples = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
/** O mesmo vencimento, o mesmo remetente, o mesmo valor e as mesmas palavras no título ("guia do ICMS" = "guia de ICMS") */
const assinatura = (p) => {
  const titulo = (simples(p.titulo).match(/[a-z0-9]+/g) || []).filter((w) => !/^(a|o|as|os|e|de|do|da|dos|das|em|no|na|para|por)$/.test(w));
  return [dia(p.ate), simples(p.orgao).trim(), Number(p.valor) || 0, [...new Set(titulo)].sort().join(' ')].join('|');
};

/**
 * As anotadas que ainda esperam alguém: sem as feitas (no site ou num lote mais novo) e sem as que só falam de pedidos que já
 * saíram da lista de entregas. A mesma pendência anotada duas vezes (o lembrete da guia chega noutro e-mail) é uma linha só, a do
 * aviso mais novo, e, com data, quem marca uma como feita resolve as duas.
 * @param {{ id: string, titulo?: string, feita?: string, pedidos?: string[] }[]} anotadas
 * @param {Map<string, any>} [feitas]   pendenciasFeitas
 * @param {Set<string> | null} [abertos]  ids dos pedidos para entregar; null: ainda não se sabe
 */
export function pendenciasAbertas(anotadas, feitas = new Map(), abertos = null) {
  const todas = (anotadas || []).filter((p) => p?.id && p.titulo && !p.feita);
  const prontas = new Set(todas.filter((p) => dia(p.ate) && feitas.has(p.id)).map(assinatura));
  const porFazer = todas.filter((p) => !feitas.has(p.id) && !prontas.has(assinatura(p)));
  // os lotes vêm do mais antigo para o mais novo: de cada uma fica o último aviso
  const ultimo = new Map(porFazer.map((p) => [assinatura(p), p.id]));
  return porFazer
    .filter((p) => ultimo.get(assinatura(p)) === p.id)
    .map((p) => (p.pedidos?.length && abertos ? { ...p, pedidos: p.pedidos.filter((id) => abertos.has(id)) } : p))
    .filter((p) => !p.pedidos || p.pedidos.length > 0);
}

/** Etapas do funil de prospecção que esperam retorno (as mesmas de src/lib/funilAviso.js) */
const ESPERA_RETORNO = new Set(['contato', 'respondeu', 'diagnostico', 'reuniao']);
/** Quantas empresas estão para retornar em cada dia: [["2027-01-04", 3], ...] */
export function retornosPorDia(funil) {
  const n = new Map();
  for (const m of Object.values(funil || {})) {
    const d = dia(m?.edital?.propostasAte);
    if (d && !m.removido && ESPERA_RETORNO.has(m.etapa)) n.set(d, (n.get(d) || 0) + 1);
  }
  return [...n].sort(([a], [b]) => a.localeCompare(b));
}

const ORDEM = { ja: 0, semana: 1, mes: 2, 'sem-data': 3 };
/**
 * @param {{ agenda?: any[], anotadas?: any[], abertos?: any[], falta?: (pd: any) => number, contas?: any[], funil?: Record<string, any> }} fontes
 *   agenda: montarAgenda; anotadas: pendenciasAbertas; abertos: pedidos para entregar; falta: o que falta em nota de um pedido;
 *   contas: linhas que a tela soma sozinha ({ id, titulo, quando, detalhe, valor, abrir })
 * @param {string} hoje  AAAA-MM-DD (Brasília)
 * @returns {{ id: string, tipo: string, quando: 'ja' | 'semana' | 'mes' | 'sem-data', dia: string, hora: string, titulo: string, orgao: string, detalhe: string, valor: number, link: string, pedidos: string[], chave: string, abrir: string }[]}
 *   quando: ja: venceu, ou não tem data e não dá para esperar; semana e mes: até 7 e até 31 dias; sem-data: só no mês
 */
export function montarPendencias({ agenda = [], anotadas = [], abertos = [], falta = (pd) => Number(pd.total) || 0, contas = [], funil = {} } = {}, hoje) {
  const semana = somaDias(hoje, DIAS_DA_SEMANA);
  const mes = somaDias(hoje, DIAS_DO_MES);
  const quando = (d) => (!d ? 'sem-data' : d < hoje ? 'ja' : d <= semana ? 'semana' : d <= mes ? 'mes' : '');
  const out = [];
  const por = (p) => {
    const q = p.quando || quando(p.dia || '');
    if (q) out.push({ dia: '', hora: '', orgao: '', detalhe: '', valor: 0, link: '', pedidos: [], chave: '', abrir: '', ...p, quando: q });
  };

  const somar = (l) => Math.round(l.reduce((s, pd) => s + falta(pd), 0) * 100) / 100;
  const porId = new Map(abertos.map((pd) => [pd.id, pd]));
  const cobertos = new Set();
  for (const p of anotadas) {
    const pds = (p.pedidos || []).map((id) => porId.get(id)).filter(Boolean);
    pds.forEach((pd) => cobertos.add(pd.id));
    por({
      id: p.id,
      tipo: 'anotada',
      dia: dia(p.ate),
      hora: /^\d{2}:\d{2}$/.test(p.hora || '') ? p.hora : '',
      titulo: p.titulo,
      orgao: p.orgao || '',
      detalhe: [p.detalhe, pds.length ? `${lista(pds.map(nomeDoPedido))}.` : ''].filter(Boolean).join(' '),
      valor: pds.length ? somar(pds) : Number(p.valor) || 0,
      link: /^https:\/\//.test(p.link || '') ? p.link : '',
      pedidos: pds.map((pd) => pd.id),
    });
  }

  // pedidos para entregar: os do mesmo órgão e do mesmo prazo numa linha só; sem prazo escrito, é para já
  const prazo = new Map(agenda.filter((e) => e.tipo === 'entrega').map((e) => [e.chave, e.dia]));
  const grupos = new Map();
  for (const pd of abertos) {
    if (cobertos.has(pd.id)) continue;
    const k = `${prazo.get(pd.id) || ''}|${pd.orgao}`;
    grupos.set(k, [...(grupos.get(k) || []), pd]);
  }
  for (const [k, pds] of grupos) {
    const d = k.slice(0, k.indexOf('|'));
    por({
      id: `entregar|${k}`,
      tipo: 'entrega',
      dia: d,
      ...(d ? {} : { quando: 'ja' }),
      titulo: pds.length === 1 ? `Entregar ${nomeDoPedido(pds[0])}` : `Entregar ${pds.length} pedidos`,
      orgao: pds[0].orgao,
      detalhe: pds.length > 1 ? `${lista(pds.map(nomeDoPedido))}.` : '',
      valor: somar(pds),
      pedidos: pds.map((pd) => pd.id),
    });
  }

  for (const e of agenda) {
    // a entrega e a anotada já entraram; do portal, o que passou não tem mais o que fazer
    if (e.tipo === 'entrega' || e.tipo === 'tarefa' || e.dia < hoje || e.atrasado) continue;
    por({
      id: `${e.tipo}|${e.data}|${e.chave}|${e.titulo}`,
      tipo: e.tipo,
      dia: e.dia,
      hora: /T12:00:00-03:00$/.test(e.data)
        ? ''
        : new Date(e.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }),
      titulo: e.titulo,
      orgao: [e.orgao, e.processo && (/^\d/.test(e.processo) ? `processo ${e.processo}` : e.processo)].filter(Boolean).join(', '),
      // a disputa que o portal avisou só repete o dia e a hora; a das planilhas de custo diz os itens e o valor
      detalhe: e.tipo === 'disputa' && !e.participacao ? '' : e.detalhe || '',
      link: e.link || '',
      chave: e.chave,
    });
  }

  for (const [d, n] of retornosPorDia(funil))
    por({
      id: `retorno|${d}`,
      tipo: 'retorno',
      dia: d,
      titulo: `Dar retorno a ${n} ${n === 1 ? 'empresa' : 'empresas'} da prospecção`,
      detalhe: 'Em CNPJ problemático ou em Possíveis clientes.',
      abrir: 'funil',
    });

  for (const c of contas) por({ tipo: 'conta', ...c });

  // no "para já", o que venceu há mais tempo primeiro e o que não tem data depois
  const vez = (p) => `${ORDEM[p.quando]}|${p.dia || '9999-99-99'}|${p.hora || '99:99'}`;
  return out.sort((a, b) => vez(a).localeCompare(vez(b)));
}

/** As linhas do Telegram na segunda-feira: as anotadas que já venceram, vencem na semana ou não têm data */
export function linhasDaSemana(anotadas, hoje) {
  const ate = somaDias(hoje, DIAS_DA_SEMANA);
  return (anotadas || [])
    .map((p) => ({ p, d: dia(p.ate) }))
    .filter(({ d }) => !d || d <= ate)
    .sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'))
    .map(({ p, d }) => ({
      quando: !d ? '' : `${d < hoje ? 'venceu em' : 'até'} ${d.slice(8, 10)}/${d.slice(5, 7)}`,
      texto: [p.titulo, p.orgao, p.valor ? moeda(p.valor) : ''].filter(Boolean).join(' · '),
    }));
}
