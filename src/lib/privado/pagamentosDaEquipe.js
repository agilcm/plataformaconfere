// O que a equipe registra sobre as notas e os pagamentos no site. Mora na mesma lista de Meus editais (src/lib/meusEditais.ts), para valer em
// todos os computadores e no Telegram:
//   funil:nota:<número>     nota marcada como paga à mão; o dia do pagamento fica em edital.propostasAte. Paga em parte (nota
//                           "parte"), quanto entrou fica cifrado com a chave das listas (edital.cofre)
//   funil:cobranca:<CNPJ>   quando o órgão foi cobrado; as notas da cobrança ficam em edital.objeto ("NF 40, 51")
//   funil:extrato           o último extrato do Conta Azul importado no site, cifrado com a chave das listas (edital.cofre)
//   funil:nf-cancelada:<nº> nota que foi cancelada: não conta como faturada nem a receber
//   funil:nf-empenho:<nº>   empenho escrito à mão numa nota (edital.objeto), quando o e-mail não diz qual é
//   funil:nf-cobrada:<nº>   quando esta nota foi cobrada, sem ser junto com as outras do órgão
//   funil:nf-concluida:<nº> nota que a equipe deu por concluída mesmo faltando alguma coisa (statusNota.js)
// Puro, para rodar igual no navegador, no GitHub e nos testes.
export const PREFIXO_NOTA = 'funil:nota:';
export const PREFIXO_COBRANCA = 'funil:cobranca:';
export const ID_EXTRATO = 'funil:extrato';
export const PREFIXO_CANCELADA = 'funil:nf-cancelada:';
export const PREFIXO_EMPENHO = 'funil:nf-empenho:';
export const PREFIXO_COBRADA = 'funil:nf-cobrada:';
export const PREFIXO_CONCLUIDA = 'funil:nf-concluida:';

/** O registro é da central (nota ou pagamento), e não uma empresa do funil nem um edital? */
export const ehPagamento = (id) =>
  id === ID_EXTRATO || [PREFIXO_NOTA, PREFIXO_COBRANCA, PREFIXO_CANCELADA, PREFIXO_EMPENHO, PREFIXO_COBRADA, PREFIXO_CONCLUIDA].some((p) => id.startsWith(p));

/** O empenho que a pessoa digitou: "0123 / 25" → "123/2025"; só o número ganha o ano da nota; "OF 123/2025" fica com a sigla */
export function lerEmpenhoEscrito(texto, emissao = '') {
  const t = String(texto || '')
    .trim()
    .toUpperCase()
    .slice(0, 40);
  const m = t.match(/^(?:EMPENHO\s*)?(?:N[º°O.]*\s*)?((?:OF|OC|AF|NAF|SF|SE)\s+)?0*(\d{1,7})(?:\s*[/-]\s*(\d{4}|\d{2}))?$/);
  if (!m) return '';
  const ano = m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : String(emissao || '').slice(0, 4);
  return `${m[1] ? `${m[1].trim()} ` : ''}${m[2]}${ano ? `/${ano}` : ''}`;
}

/**
 * @param {Record<string, any>} editais  a lista da equipe ({ id: registro }, com `removido`)
 * @returns {{ notas: Map<number, { pago: string, em: string, por: string, cofre?: string }>, concluidas: Map<number, { em: string, por: string }>, cobrancas: Map<string, { em: string, por: string, notas: number[] }>, extrato: { em: string, cofre: string } | null, canceladas: Map<number, { em: string, por: string }>, cobradas: Map<number, { em: string, por: string }>, empenhos: Map<number, { empenho: string, em: string, por: string }> }}
 */
export function pagamentosDaEquipe(editais) {
  const out = {
    notas: new Map(),
    cobrancas: new Map(),
    extrato: null,
    canceladas: new Map(),
    cobradas: new Map(),
    empenhos: new Map(),
    concluidas: new Map(),
  };
  const quem = (m) => ({ em: m.atualizadoEm || '', por: m.por || '' });
  for (const [id, m] of Object.entries(editais || {})) {
    if (!ehPagamento(id) || !m?.edital || m.removido) continue;
    if (id === ID_EXTRATO) {
      if (m.edital.cofre) out.extrato = { em: String(m.nota || m.atualizadoEm || ''), cofre: m.edital.cofre };
    } else if (id.startsWith(PREFIXO_NOTA)) {
      const numero = Number(id.slice(PREFIXO_NOTA.length));
      const parte = m.nota === 'parte' ? { cofre: String(m.edital.cofre || '') } : {};
      if (numero > 0) out.notas.set(numero, { pago: String(m.edital.propostasAte || '').slice(0, 10), ...quem(m), ...parte });
    } else if (id.startsWith(PREFIXO_CANCELADA)) {
      const numero = Number(id.slice(PREFIXO_CANCELADA.length));
      if (numero > 0) out.canceladas.set(numero, quem(m));
    } else if (id.startsWith(PREFIXO_CONCLUIDA)) {
      const numero = Number(id.slice(PREFIXO_CONCLUIDA.length));
      if (numero > 0) out.concluidas.set(numero, quem(m));
    } else if (id.startsWith(PREFIXO_COBRADA)) {
      const numero = Number(id.slice(PREFIXO_COBRADA.length));
      if (numero > 0) out.cobradas.set(numero, quem(m));
    } else if (id.startsWith(PREFIXO_EMPENHO)) {
      const numero = Number(id.slice(PREFIXO_EMPENHO.length));
      const empenho = lerEmpenhoEscrito(m.edital.objeto);
      if (numero > 0 && empenho) out.empenhos.set(numero, { empenho, ...quem(m) });
    } else
      out.cobrancas.set(id.slice(PREFIXO_COBRANCA.length), {
        em: m.atualizadoEm || '',
        por: m.por || '',
        notas: (String(m.edital.objeto || '').match(/\d+/g) || []).map(Number),
      });
  }
  return out;
}

/** As notas com o que a equipe disse delas: cancelada, o empenho escrito à mão e a dada por concluída */
export function comOQueAEquipeDisse(notas, daEquipe) {
  if (!daEquipe?.canceladas?.size && !daEquipe?.empenhos?.size && !daEquipe?.concluidas?.size) return notas;
  return notas.map((n) => {
    const c = daEquipe.canceladas.get(n.numero);
    const e = daEquipe.empenhos.get(n.numero);
    const f = daEquipe.concluidas?.get(n.numero);
    if (!c && !e && !f) return n;
    return {
      ...n,
      ...(c ? { cancelado: true, canceladaPelaEquipe: c } : {}),
      ...(e ? { empenhoEscrito: e.empenho, empenhoPor: e.por } : {}),
      ...(f ? { concluidaPelaEquipe: f } : {}),
    };
  });
}
