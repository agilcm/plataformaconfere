// Datas e validade dos processos ganhos pela AGIL (a central Licitações Ágil e a Super Sugestão usam).
// Os relatórios antigos (PDF consolidado e planilhas CSV) saíram: virão modelos novos.

const EM_BRASILIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * "2025-07-04T08:41:22" -> "04/07/2025 08:41" (sem hora: só a data).
 * Com o fuso no fim ("...T16:45:11Z", a hora dos e-mails e das leituras), a hora sai no horário de Brasília: 13:45.
 */
export function dataBR(iso, comHora = false) {
  const s = String(iso || '');
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/);
  if (!m) return '';
  if (comHora && m[4] && /(?:Z|[+-]\d{2}:?\d{2})$/.test(s) && !Number.isNaN(Date.parse(s))) return EM_BRASILIA.format(new Date(s)).replace(', ', ' ');
  return `${m[3]}/${m[2]}/${m[1]}${comHora && m[4] ? ` ${m[4]}` : ''}`;
}

/** Avisar quando faltar até este número de dias para vencer */
export const DIAS_ALERTA = 60;

/**
 * Validade do registro: 1 ano a partir da homologação (sem homologação, da adjudicação/termo).
 * @returns {{ base: string | null, validoAte: string | null, dias: number | null, situacao: 'vigente' | 'vencendo' | 'vencido' | 'sem-data' }}
 */
export function vigencia(p, hoje = new Date()) {
  const base = p.dataHomologacao || p.dataTermo || p.dataDocumento || null;
  const m = String(base || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return { base: null, validoAte: null, dias: null, situacao: 'sem-data' };
  const fim = Date.UTC(Number(m[1]) + 1, Number(m[2]) - 1, Number(m[3]));
  const validoAte = new Date(fim).toISOString().slice(0, 10); // 29/02 vira 01/03
  const hj = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const dias = Math.round((fim - hj) / 86400000);
  return { base, validoAte, dias, situacao: dias < 0 ? 'vencido' : dias <= DIAS_ALERTA ? 'vencendo' : 'vigente' };
}

export function textoVigencia(v) {
  if (v.situacao === 'sem-data') return 'Sem data de homologação';
  if (v.situacao === 'vencido') return `Vencido em ${dataBR(v.validoAte)}`;
  if (v.situacao === 'vencendo') return v.dias === 0 ? 'Vence hoje' : `Vence em ${v.dias} ${v.dias === 1 ? 'dia' : 'dias'} (${dataBR(v.validoAte)})`;
  return `Válido até ${dataBR(v.validoAte)}`;
}
