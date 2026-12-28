// Pedidos resolvidos à mão pela equipe (aba Pedidos da Licitações Ágil), guardados na lista compartilhada de Meus editais
// (src/lib/meusEditais.ts). Sem dependências: a página pública de editais também carrega aquela lista.
/** Pedido (empenho, AF, OF) que a equipe resolveu à mão: um registro "funil:pedido:<id do pedido>" na mesma lista */
export const PREFIXO_PEDIDO = 'funil:pedido:';
export const RESOLVIDO_COMO = [
  ['entregue', 'Entregue e com nota'],
  ['cancelado', 'Cancelado pelo órgão'],
  ['nao-vai', 'Não vou entregar'],
];
/** @returns {Map<string, { como: string, por: string, em: string }>} id do pedido → como foi resolvido (central.js, montarCentral) */
export const pedidosResolvidos = (editais) =>
  new Map(
    Object.entries(editais || {})
      .filter(([id, m]) => id.startsWith(PREFIXO_PEDIDO) && m && !m.removido && RESOLVIDO_COMO.some(([k]) => k === m.nota))
      .map(([id, m]) => [id.slice(PREFIXO_PEDIDO.length), { como: m.nota, por: m.por || '', em: m.salvoEm || '' }]),
  );
