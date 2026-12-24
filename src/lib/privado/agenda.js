// Agenda da licitação (aba Agenda da Licitações Ágil e aviso da véspera no Telegram): tudo que tem data marcada.
//   prazo    o que o portal mandou fazer até uma hora (documentos complementares, intenção de recurso, convocação)
//   disputa  data da disputa (sessão) marcada ou remarcada pelo portal
//   entrega  prazo de entrega de um pedido (empenho, AF, OF) ainda sem nota
//   ata      fim da validade de uma ata que ainda tem saldo a pedir
// Fica fora o que já passou há mais de 7 dias (entrega atrasada continua, até a nota sair).
import { EVENTOS_PORTAL } from './portal.js';

const dia = (iso) => String(iso || '').slice(0, 10);
/** Data e hora no fuso de Brasília ("2026-12-21T14:16:00-03:00" e "2026-12-21" valem) */
const quando = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? `${s}T12:00:00-03:00` : String(s || ''));
const diaBrasilia = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * @param {{ disputas?: any[], pedidos?: any[], central?: any, processos?: any[] }} fontes
 * @param {Date} [agora]
 * @returns {{ data: string, dia: string, tipo: 'prazo'|'disputa'|'entrega'|'ata', titulo: string, detalhe: string, orgao: string, processo: string, chave: string, link: string, atrasado: boolean }[]}
 */
export function montarAgenda({ disputas = [], pedidos = [], central = null, processos = [] } = {}, agora = new Date()) {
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
          titulo: 'Disputa no portal',
          detalhe: e.resumo || '',
          orgao: d.orgao || '',
          processo: d.processo || '',
          chave: d.chave,
          link: d.link || link,
          atrasado: false,
        });
    }
  }
  for (const pd of pedidos) {
    const s = central?.pedidos?.get(pd.id);
    if (!s || (s.situacao !== 'aberto' && s.situacao !== 'atrasado') || !s.prazo) continue;
    if (s.situacao === 'aberto' && dia(s.prazo) < limite) continue;
    por({
      data: quando(dia(s.prazo)),
      dia: dia(s.prazo),
      tipo: 'entrega',
      titulo: `Entregar ${pd.documento?.tipo || 'pedido'} ${pd.documento?.numero || ''}`.trim(),
      detalhe: `${moeda(pd.total)}${pd.empenho?.length ? ` · empenho ${pd.empenho.join(', ')}` : ''}`,
      orgao: pd.orgao || '',
      processo: pd.processo || '',
      chave: pd.id,
      link: '',
      // atrasada é o que a central diz (pedido mais novo que as notas lidas não conta como atraso)
      atrasado: s.situacao === 'atrasado',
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
