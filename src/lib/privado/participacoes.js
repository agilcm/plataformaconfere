// Licitações em que a Ágil vai entrar: as de Meus editais (src/lib/meusEditais.ts) nas etapas "Vamos participar" e "Proposta
// enviada". Entram sozinhas quando a planilha de custos é criada (PlanilhaCustosArea.tsx) ou pela mão da pessoa, na lista.
// Delas saem as próximas disputas da Agenda (agenda.js), o aviso no Telegram (scripts/avisos-licitacoes.mjs) e o que o monitor
// acompanha no PNCP (scripts/monitor-pregoes.mjs). Puro, para rodar igual no navegador, no GitHub e nos testes.
import { cidadeDe } from './ondeComprar.js';
import { linkNoPncp, linkNoPortal } from './pncpDoPregao.js';

export const VAI_DISPUTAR = ['participar', 'enviada'];

/** @param {Record<string, any>} editais  { id: registro }, como em Meus editais (o funil de prospecção usa a mesma lista) */
export const participacoes = (editais) =>
  Object.entries(editais || {})
    .filter(([id, m]) => m?.edital && !m.removido && !id.startsWith('funil:') && VAI_DISPUTAR.includes(m.etapa))
    .map(([id, m]) => ({ ...m, id }));

/** "11222333000181-1-000009/2026" (o id do edital no PNCP) → { cnpj, ano, seq }; null quando a licitação não está lá */
export function refDoPncp(id) {
  const m = String(id || '').match(/^(\d{14})-1-(\d+)\/(\d{4})$/);
  return m ? { cnpj: m[1], ano: m[3], seq: String(Number(m[2])) } : null;
}

/** Data da disputa no horário de Brasília: "2026-12-14T09:00" → "2026-12-14T09:00:00-03:00"; só o dia, sem inventar a hora */
export function quandoDisputa(s) {
  const m = String(s || '').match(/^(20\d{2}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/);
  return m ? (m[2] ? `${m[1]}T${m[2]}:00-03:00` : m[1]) : '';
}

/** "Prefeitura Municipal de Ubá" → "Ubá" (com os acentos) */
const cidadeEscrita = (orgao) =>
  String(orgao || '')
    .replace(/^\s*((prefeitura|c[aâ]mara)(\s+municipal)?|munic[ií]pio|saae|servi[cç]o\s+aut[oô]nomo.*?esgoto)\s+(de|do|da)\s+/i, '')
    .replace(/\s*[-/]\s*MG\s*$/i, '')
    .trim();

/** Quem licita além da prefeitura ("câmara", "saae"...): a câmara e a prefeitura da mesma cidade têm números iguais */
export function tipoDoOrgao(orgao) {
  const t = String(orgao || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/\bcamara\b/.test(t)) return 'câmara';
  if (/\bsaae\b|\bservico autonomo\b/.test(t)) return 'saae';
  if (/\bconsorcio\b/.test(t)) return 'consórcio';
  return /\bfundo\b|\bfundacao\b|\binstituto\b/.test(t) ? t.match(/\b(fundo|fundacao|instituto)\b/)[1] : '';
}

/**
 * O pregão da planilha de custos como um edital de Meus editais.
 * @param {{ dados: any, itens: any[], compra?: any }} t  o trabalho da área Planilha de custos (montagem.js)
 * @param {string} [planilha]  o link da planilha criada
 * @returns {any}  `provisorio` é o id sem o PNCP: com ele se reconhece o mesmo pregão guardado antes de aparecer lá
 */
export function editalDaPlanilha({ dados, itens, compra }, planilha = '') {
  const modalidade = dados.modalidade || 'Pregão';
  const provisorio = `planilha:${`${tipoDoOrgao(dados.orgao)} ${cidadeDe(dados.orgao)}`.trim()}|${modalidade}|${dados.pregao.trim()}`.toLowerCase();
  const noPortal = linkNoPortal(dados.idPortal, dados.portal) || compra?.link || '';
  const valor = itens.reduce((s, i) => s + (i.valorUnit || 0) * (i.quantidade || 0), 0);
  return {
    id: compra ? `${compra.cnpj}-1-${String(compra.seq).padStart(6, '0')}/${compra.ano}` : provisorio,
    provisorio,
    titulo: `${modalidade} ${dados.pregao.trim()}`,
    objeto: compra?.objeto || '',
    orgao: dados.orgao,
    municipio: cidadeEscrita(dados.orgao),
    uf: 'MG',
    modalidade,
    valor: Math.round(valor * 100) / 100 || null,
    propostasAte: dados.data ? `${dados.data}${dados.hora ? `T${dados.hora}` : ''}` : null,
    link: compra ? linkNoPncp(compra) : noPortal,
    linkOrigem: noPortal || null,
    local: dados.portal || '',
    linkLocal: noPortal || null,
    processo: dados.processo,
    idPortal: dados.idPortal,
    itens: itens.length,
    planilha,
  };
}
