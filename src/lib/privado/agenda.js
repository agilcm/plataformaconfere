// Agenda da licitação (aba Agenda da Licitações Ágil e aviso da véspera no Telegram): tudo que tem data marcada.
//   prazo    o que o portal mandou fazer até uma hora (documentos complementares, intenção de recurso, convocação)
//   disputa  data da disputa (sessão): a que o portal marcou ou remarcou e a das licitações em que a Ágil vai entrar, como as
//            que já têm planilha de custos (participacoes.js)
//   entrega  prazo de entrega de um pedido (empenho, AF, OF) ainda sem nota
//   ata      fim da validade de uma ata que ainda tem saldo a pedir
//   tarefa   pendência anotada que tem data (pendencias.js); a que já venceu fica só no Painel
// Fica fora o que já passou há mais de 7 dias (a entrega continua, até a nota sair: atrasada ou, quando as notas lidas ainda não
// chegaram ao prazo dela, em `semNota`).
import { mesmoValor } from './montagem.js';
import { nomeDoPedido } from './nomePedido.js';
import { quandoDisputa } from './participacoes.js';
import { EVENTOS_PORTAL } from './portal.js';

const dia = (iso) => String(iso || '').slice(0, 10);
/** Data e hora no fuso de Brasília ("2026-12-21T14:16:00-03:00" e "2026-12-21" valem) */
const quando = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? `${s}T12:00:00-03:00` : String(s || ''));
const diaBrasilia = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** A disputa que o portal avisou é a desta licitação? Pelo ID do portal; sem ele, pelo órgão e o número do processo ou do pregão. */
export function mesmaDisputa(d, e) {
  if (d.idPortal && e.idPortal) return d.idPortal === e.idPortal;
  const pregao = String(e.titulo || '').match(/\d+\/\d{4}/)?.[0];
  const igual = (a, b) => !!a && !!b && mesmoValor('processo', a, b);
  return !!d.orgao && mesmoValor('orgao', d.orgao, e.orgao) && (igual(d.processo, e.processo) || igual(d.pregao, pregao));
}

/**
 * @param {{ disputas?: any[], pedidos?: any[], central?: any, processos?: any[], participacoes?: any[], pendencias?: any[] }} fontes
 *   participacoes: licitações em que a Ágil vai entrar (participacoes.js); pendencias: as anotadas em aberto (pendencias.js)
 * @param {Date} [agora]
 * @returns {{ data: string, dia: string, tipo: 'prazo'|'disputa'|'entrega'|'ata'|'tarefa', titulo: string, detalhe: string, orgao: string, processo: string, chave: string, link: string, atrasado: boolean, semNota?: boolean, participacao?: string, etapa?: string, planilha?: string, doPortal?: boolean }[]}
 *   semNota: a entrega passou do prazo, mas a nota pode ter saído depois da última que a central leu;
 *   participacao: o id em Meus editais, com a etapa e o link da planilha de custos; doPortal: o portal também avisou esta disputa
 */
export function montarAgenda({ disputas = [], pedidos = [], central = null, processos = [], participacoes = [], pendencias = [] } = {}, agora = new Date()) {
  const hoje = diaBrasilia(agora);
  const limite = diaBrasilia(new Date(agora.getTime() - 7 * 864e5));
  const out = [];
  const visto = new Set();
  const por = (e) => {
    const k = `${e.tipo}|${e.data}|${e.chave}|${e.titulo}`;
    if (visto.has(k)) return;
    visto.add(k);
    out.push(e);
  };
  for (const d of disputas) {
    for (const e of d.eventos || []) {
      const link = e.link || d.link || '';
      if (e.prazo && diaBrasilia(e.prazo) >= limite)
        por({
          data: e.prazo,
          dia: diaBrasilia(e.prazo),
          tipo: 'prazo',
          titulo: EVENTOS_PORTAL[e.evento] || 'Prazo no portal',
          detalhe: e.resumo || '',
          orgao: d.orgao || '',
          processo: d.processo || '',
          chave: d.chave,
          link,
          atrasado: new Date(e.prazo) < agora,
        });
      if (e.sessao && diaBrasilia(e.sessao) >= limite)
        por({
          data: e.sessao,
          dia: diaBrasilia(e.sessao),
          tipo: 'disputa',
          titulo: e.evento === 'suspenso' ? 'O processo volta' : 'Disputa no portal',
          detalhe: e.resumo || '',
          orgao: d.orgao || '',
          processo: d.processo || '',
          chave: d.chave,
          link: d.link || link,
          atrasado: false,
        });
    }
  }
  for (const m of participacoes) {
    const e = m.edital;
    const data = quandoDisputa(e.propostasAte);
    if (!data || dia(data) < limite) continue;
    const dela = { participacao: m.id, etapa: m.etapa, planilha: e.planilha || '' };
    // o portal já avisou esta disputa para o mesmo dia: fica um compromisso só, na hora que ele disse
    const d = disputas.find((x) => mesmaDisputa(x, e));
    const doPortal = d && out.find((x) => x.tipo === 'disputa' && x.chave === d.chave && x.dia === dia(data));
    if (doPortal) {
      Object.assign(doPortal, dela, { titulo: e.titulo, doPortal: true });
      continue;
    }
    por({
      data: quando(data),
      dia: dia(data),
      tipo: 'disputa',
      titulo: e.titulo || 'Disputa',
      detalhe: [e.itens && `${e.itens} ${e.itens === 1 ? 'item' : 'itens'}`, e.valor && `referência ${moeda(e.valor)}`, e.local].filter(Boolean).join(' · '),
      orgao: e.orgao || e.municipio || '',
      processo: e.processo ? `processo ${e.processo}` : '',
      chave: m.id,
      link: e.linkLocal || e.linkOrigem || e.link || '',
      atrasado: false,
      ...dela,
    });
  }
  for (const pd of pedidos) {
    const s = central?.pedidos?.get(pd.id);
    // faturado em parte também: falta entregar o resto (o que está parado há meses fica em "a conferir")
    if (!s?.prazo || !(s.situacao === 'aberto' || s.situacao === 'atrasado' || (s.situacao === 'parcial' && !s.antigo))) continue;
    const atrasado = s.situacao === 'atrasado' || !!s.atrasou;
    por({
      data: quando(dia(s.prazo)),
      dia: dia(s.prazo),
      tipo: 'entrega',
      titulo: `Entregar ${nomeDoPedido(pd)}`,
      detalhe: `${s.falta ? `faltam ${moeda(s.falta)}` : moeda(pd.total)}${pd.empenho?.length ? ` · empenho ${pd.empenho.join(', ')}` : ''}`,
      orgao: pd.orgao || '',
      processo: pd.processo || '',
      chave: pd.id,
      link: '',
      // atrasada é o que a central diz (pedido mais novo que as notas lidas não conta como atraso)
      atrasado,
      ...(!atrasado && dia(s.prazo) < hoje ? { semNota: true } : {}),
    });
  }
  for (const p of processos) {
    const c = central?.processos?.get(p.chave);
    if (!c || p.situacao !== 'homologado' || !c.v?.validoAte || !(c.saldo > 0.009) || dia(c.v.validoAte) < hoje) continue;
    por({
      data: quando(dia(c.v.validoAte)),
      dia: dia(c.v.validoAte),
      tipo: 'ata',
      titulo: 'Ata vence',
      detalhe: `ainda falta pedir ${moeda(c.saldo)}`,
      orgao: p.orgao || '',
      processo: `${Number(p.processo?.numero) || p.processo?.numero}/${p.processo?.ano}`,
      chave: p.chave,
      link: '',
      atrasado: false,
    });
  }
  for (const p of pendencias) {
    if (!p.ate || dia(p.ate) < hoje) continue;
    por({
      data: /^\d{2}:\d{2}$/.test(p.hora || '') ? `${dia(p.ate)}T${p.hora}:00-03:00` : quando(dia(p.ate)),
      dia: dia(p.ate),
      tipo: 'tarefa',
      titulo: p.titulo,
      detalhe: p.detalhe || '',
      orgao: p.orgao || '',
      processo: '',
      chave: p.id,
      link: p.link || '',
      atrasado: false,
    });
  }
  return out.sort((a, b) => (a.atrasado === b.atrasado ? new Date(a.data) - new Date(b.data) : a.atrasado ? -1 : 1));
}

/** Próximo dia útil depois de `iso` (sábado, domingo e os feriados de `feriado` pulam) */
export function proximoDiaUtil(iso, feriado = () => false) {
  const d = new Date(`${iso}T12:00:00Z`);
  for (;;) {
    d.setUTCDate(d.getUTCDate() + 1);
    const s = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !feriado(s)) return s;
  }
}

/**
 * O que avisar na véspera: tudo de amanhã até o próximo dia útil (na sexta, sábado, domingo e segunda).
 * @param {ReturnType<typeof montarAgenda>} agenda
 */
export function daVespera(agenda, hoje, feriado = () => false) {
  const ate = proximoDiaUtil(hoje, feriado);
  return agenda.filter((e) => !e.atrasado && e.dia > hoje && e.dia <= ate);
}

/** O que ainda acontece hoje com data marcada: quem criou a planilha depois do aviso da véspera também é lembrado */
export const deHoje = (agenda, hoje, agora = new Date()) =>
  agenda.filter(
    (e) => e.dia === hoje && !e.atrasado && ['disputa', 'prazo', 'tarefa'].includes(e.tipo) && (/T12:00:00-03:00$/.test(e.data) || new Date(e.data) > agora),
  );
