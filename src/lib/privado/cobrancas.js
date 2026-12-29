// Quando cada nota foi cobrada. São duas fontes: os e-mails que a Ágil mandou (a lista selada "cobrancas", de
// scripts/cobrancas.mjs) e o que a equipe marca no site ("Cobrei hoje" na nota, "Marcar que cobrei hoje" no órgão).
// Puro, para rodar igual no navegador, no GitHub e nos testes.

/** O dia em Brasília: o e-mail e a marca do site guardam a hora em UTC */
const diaEmBrasilia = (s) => {
  const t = /T/.test(String(s || '')) ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? String(s || '').slice(0, 10) : new Date(t - 3 * 3600e3).toISOString().slice(0, 10);
};

/**
 * As cobranças de cada nota, da mais nova para a mais antiga. O e-mail e a marca do site no mesmo dia são uma cobrança só.
 * @param {{ em: string, notas: number[], conversa?: string, resposta?: string }[]} emails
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
        link: e.conversa ? `https://mail.google.com/mail/u/0/#all/${e.conversa}` : '',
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
