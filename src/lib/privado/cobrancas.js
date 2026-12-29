// Quando cada nota foi cobrada. São duas fontes: os e-mails que a Ágil mandou (a lista selada "cobrancas", de
// scripts/cobrancas.mjs) e o que a equipe marca no site ("Cobrei hoje" na nota, "Marcar que cobrei hoje" no órgão).
// Quem lê o e-mail não sabe quais notas estão em aberto: manda a conversa e os números citados, e é aqui que cada
// cobrança vai para as notas certas. Puro, para rodar igual no navegador, no GitHub e nos testes.
import { cidadeDoOrgao } from '../historicoVitorias.js';
import { cidadeChave, refChave } from './central.js';

/** O dia em Brasília: o e-mail e a marca do site guardam a hora em UTC */
const diaEmBrasilia = (s) => {
  const t = /T/.test(String(s || '')) ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? String(s || '').slice(0, 10) : new Date(t - 3 * 3600e3).toISOString().slice(0, 10);
};

const linkDaConversa = (conversa) => (conversa ? `https://mail.google.com/mail/u/0/#all/${conversa}` : '');
const semZeros = (s) =>
  String(s || '')
    .replace(/\D/g, '')
    .replace(/^0+/, '');
/** O órgão pela cidade, com a câmara separada da prefeitura */
const lugar = (orgao, cidade) => `${cidadeChave(cidade || cidadeDoOrgao(orgao || ''))}|${/\bc[aâ]mara\b/i.test(orgao || '')}`;
/** O número citado ("OC 123/2026", "empenho 123") é um destes? Quando um dos dois não diz o ano, vale só o número */
const cita = (numeros, ref) =>
  numeros.some((v) => {
    if (!v) return false;
    const [a, b] = [refChave(v), refChave(ref)];
    return a && b ? a === b : semZeros(String(v).split('/')[0]) === semZeros(String(ref).split('/')[0]);
  });

/**
 * Leva cada e-mail de cobrança às notas que estavam em aberto naquele dia. Vale, nesta ordem: as notas escritas no e-mail; os
 * documentos citados (empenho, AF, OF, OC); todas as do órgão, quando ele cobra "as notas em aberto"; e as dos pedidos que
 * chegaram na mesma conversa. A resposta do órgão é o primeiro e-mail dele nessa conversa (os alertas do monitor).
 * @param {{ em: string, notas?: number[], refs?: string[], orgao?: string, todas?: boolean, conversa?: string, resposta?: string }[]} emails
 * @param {{ notas?: any[], pedidos?: any[], central?: any, pagamentos?: any, alertas?: any[] }} [dados]
 * @returns {{ ligadas: any[], soltas: { dia: string, link: string, orgao: string, pagas: number[] }[] }}
 *   ligadas: o e-mail com `notas`; soltas: os que não deram em nenhuma nota em aberto (pagas: as que ele cobrou já pagas)
 */
export function ligarCobrancas(emails = [], { notas = [], pedidos = [], central = null, pagamentos = null, alertas = [] } = {}) {
  const porNumero = new Map(notas.map((n) => [n.numero, n]));
  const notasDoPedido = (pd) => [...(central?.pedidos?.get(pd.id)?.notas || []), ...(central?.pedidos?.get(pd.id)?.aMais || [])];
  const pagaAntes = (numero, dia) => {
    const p = pagamentos?.notas?.get(numero);
    return p?.situacao === 'pago' && !!p.pagoEm && p.pagoEm < dia;
  };
  const emAberto = (numero, dia) => {
    const n = porNumero.get(numero);
    return !n?.cancelado && String(n?.emissao || '').slice(0, 10) <= dia && !pagaAntes(numero, dia);
  };
  const ligadas = [];
  const soltas = [];
  for (const c of emails || []) {
    const dia = diaEmBrasilia(c.em);
    const onde = c.orgao ? lugar(c.orgao) : '';
    const daqui = (x) => !onde || lugar(x.orgao, x.cidade || x.municipio) === onde;
    let achadas = [...(c.notas || [])];
    if (!achadas.length && c.refs?.length) {
      const daRef = (numeros) => c.refs.some((r) => cita(numeros, r));
      const doPedido = pedidos.filter((pd) => daqui(pd) && daRef([pd.documento?.numero, pd.solicitacao, ...(pd.empenho || [])]));
      const daNota = notas.filter((n) => daqui(n) && daRef([...(n.ref?.empenho || []), ...(n.ref?.ordem || []), ...(n.ref?.solicitacao || [])]));
      // sem saber o órgão, o número só serve se for de um lugar só
      const lugares = new Set([...doPedido, ...daNota].map((x) => lugar(x.orgao, x.cidade || x.municipio)));
      if (onde || lugares.size === 1) achadas = [...doPedido.flatMap(notasDoPedido), ...daNota.map((n) => n.numero)];
    }
    if (!achadas.length && c.todas && onde)
      achadas = notas.filter((n) => daqui(n) && (pagamentos?.notas?.get(n.numero)?.situacao || 'perda') !== 'perda').map((n) => n.numero);
    if (!achadas.length && c.conversa) achadas = pedidos.filter((pd) => pd.email?.conversa === c.conversa).flatMap(notasDoPedido);
    achadas = [...new Set(achadas)];
    const abertas = achadas.filter((k) => emAberto(k, dia));
    const respostas = (alertas || []).filter((a) => c.conversa && a.conversa === c.conversa && String(a.data) > String(c.em)).map((a) => a.data);
    if (abertas.length) ligadas.push({ ...c, notas: abertas, resposta: c.resposta || respostas.sort()[0] || '' });
    else soltas.push({ dia, link: linkDaConversa(c.conversa), orgao: c.orgao || '', pagas: achadas.filter((k) => pagaAntes(k, dia)) });
  }
  return { ligadas, soltas: soltas.sort((a, b) => b.dia.localeCompare(a.dia)) };
}

/**
 * As cobranças de cada nota, da mais nova para a mais antiga. O e-mail e a marca do site no mesmo dia são uma cobrança só.
 * @param {{ em: string, notas: number[], conversa?: string, resposta?: string }[]} emails  as "ligadas" de ligarCobrancas
 * @param {{ cobrancas?: Map<string, { em: string, por: string, notas: number[] }>, cobradas?: Map<number, { em: string, por: string }> }} [daEquipe]  pagamentosDaEquipe
 * @returns {Map<number, { em: string, dia: string, email: boolean, link: string, resposta: string, por: string, marca: '' | 'nota' | 'orgao' }[]>}
 *   resposta: o dia em que o órgão respondeu ao e-mail; marca: de onde a equipe pode desfazer
 */
export function cobrancasPorNota(emails = [], daEquipe = {}) {
  const out = new Map();
  const guardar = (numero, c) => {
    const lista = out.get(numero) || [];
    const mesmoDia = lista.find((x) => x.dia === c.dia);
    if (!mesmoDia) out.set(numero, [...lista, c]);
    // a do e-mail abre a conversa; a da equipe diz quem marcou e onde se desfaz
    else Object.assign(mesmoDia, { por: mesmoDia.por || c.por, marca: mesmoDia.marca || c.marca });
  };
  for (const e of emails || [])
    for (const numero of e.notas || [])
      guardar(numero, {
        em: e.em,
        dia: diaEmBrasilia(e.em),
        email: true,
        link: linkDaConversa(e.conversa),
        resposta: diaEmBrasilia(e.resposta),
        por: '',
        marca: '',
      });
  const daMarca = (m, marca) => ({ em: m.em, dia: diaEmBrasilia(m.em), email: false, link: '', resposta: '', por: m.por || '', marca });
  for (const [numero, m] of daEquipe.cobradas || []) guardar(numero, daMarca(m, 'nota'));
  for (const m of daEquipe.cobrancas?.values() || []) for (const numero of m.notas) guardar(numero, daMarca(m, 'orgao'));
  for (const l of out.values()) l.sort((a, b) => b.dia.localeCompare(a.dia));
  return out;
}

/** A cobrança mais nova entre estas notas (as de um pedido, por exemplo); null quando nenhuma foi cobrada */
export function ultimaCobranca(numeros, porNota) {
  const l = (numeros || []).map((k) => porNota.get(k)?.[0]).filter(Boolean);
  return l.length ? l.reduce((m, c) => (c.dia > m.dia ? c : m)) : null;
}

/** "e-mail cobrando" ou, quando foi a equipe que marcou no site, "cobrado" (pode ter sido por telefone) */
export const comoCobrou = (c) => (c.email ? 'e-mail cobrando' : 'cobrado');

/**
 * A última cobrança de cada nota de um órgão, juntando as que foram no mesmo e-mail ou na mesma marca.
 * @returns {{ feitas: any[], faltam: number[] }}  feitas: a cobrança com `notas`, da mais nova para a mais antiga; faltam: nunca cobradas
 */
export function cobrancasDoGrupo(numeros, porNota) {
  const juntas = new Map();
  const faltam = [];
  for (const k of numeros) {
    const c = porNota.get(k)?.[0];
    if (!c) {
      faltam.push(k);
      continue;
    }
    const id = `${c.dia}|${c.link}|${c.email}`;
    juntas.set(id, { ...c, ...juntas.get(id), notas: [...(juntas.get(id)?.notas || []), k] });
  }
  return { feitas: [...juntas.values()].sort((a, b) => b.dia.localeCompare(a.dia)), faltam };
}
