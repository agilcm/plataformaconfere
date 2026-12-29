// O que a equipe registra sobre os pagamentos no site. Mora na mesma lista de Meus editais (src/lib/meusEditais.ts), para valer em
// todos os computadores e no Telegram:
//   funil:nota:<número>     nota marcada como paga à mão; o dia do pagamento fica em edital.propostasAte
//   funil:cobranca:<CNPJ>   quando o órgão foi cobrado; as notas da cobrança ficam em edital.objeto ("NF 40, 51")
//   funil:extrato           o último extrato do Conta Azul importado no site, cifrado com a chave das listas (edital.cofre)
// Puro, para rodar igual no navegador, no GitHub e nos testes.
export const PREFIXO_NOTA = 'funil:nota:';
export const PREFIXO_COBRANCA = 'funil:cobranca:';
export const ID_EXTRATO = 'funil:extrato';

/** O registro é da central (pagamento), e não uma empresa do funil nem um edital? */
export const ehPagamento = (id) => id === ID_EXTRATO || id.startsWith(PREFIXO_NOTA) || id.startsWith(PREFIXO_COBRANCA);

/**
 * @param {Record<string, any>} editais  a lista da equipe ({ id: registro }, com `removido`)
 * @returns {{ notas: Map<number, { pago: string, em: string, por: string }>, cobrancas: Map<string, { em: string, por: string, notas: number[] }>, extrato: { em: string, cofre: string } | null }}
 */
export function pagamentosDaEquipe(editais) {
  const out = { notas: new Map(), cobrancas: new Map(), extrato: null };
  for (const [id, m] of Object.entries(editais || {})) {
    if (!ehPagamento(id) || !m?.edital || m.removido) continue;
    if (id === ID_EXTRATO) {
      if (m.edital.cofre) out.extrato = { em: String(m.nota || m.atualizadoEm || ''), cofre: m.edital.cofre };
    } else if (id.startsWith(PREFIXO_NOTA)) {
      const numero = Number(id.slice(PREFIXO_NOTA.length));
      if (numero > 0) out.notas.set(numero, { pago: String(m.edital.propostasAte || '').slice(0, 10), em: m.atualizadoEm || '', por: m.por || '' });
    } else
      out.cobrancas.set(id.slice(PREFIXO_COBRANCA.length), {
        em: m.atualizadoEm || '',
        por: m.por || '',
        notas: (String(m.edital.objeto || '').match(/\d+/g) || []).map(Number),
      });
  }
  return out;
}
