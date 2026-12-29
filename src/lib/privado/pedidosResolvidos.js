// Pedidos que a equipe resolveu à mão (aba Pedidos da Licitações Ágil), guardados na lista compartilhada de Meus editais
// (src/lib/meusEditais.ts) ou, quando o Allan pede por fora, num lote selado dos pedidos ("resolvidos": [{ id, como, em }]).
// Sem dependências: a página pública de editais também carrega aquela lista.
/** Pedido (empenho, AF, OF) que a equipe resolveu à mão: um registro "funil:pedido:<id do pedido>" na mesma lista */
export const PREFIXO_PEDIDO = 'funil:pedido:';
/** [id, botão, o que aparece embaixo da situação] */
export const RESOLVIDO_COMO = [
  ['aberto', 'Continua em aberto', 'em aberto, marcado manualmente'],
  ['entregue', 'Entregue e com nota', 'entregue e com nota'],
  ['cancelado', 'Cancelado', 'cancelado manualmente'],
  ['nao-vai', 'Não vou entregar', 'não vou entregar'],
];
/** Desfaz no site a marca que veio num lote selado (a que foi feita no site é só apagar) */
export const DESFEITO = 'desfeito';
export const comoFoiResolvido = (como) => RESOLVIDO_COMO.find(([k]) => k === como)?.[2] || '';

/** @returns {Map<string, { como: string, por: string, em: string }>} id do pedido → como a equipe marcou no site */
export const pedidosResolvidos = (editais) =>
  new Map(
    Object.entries(editais || {})
      .filter(([id, m]) => id.startsWith(PREFIXO_PEDIDO) && m && !m.removido && (m.nota === DESFEITO || comoFoiResolvido(m.nota)))
      .map(([id, m]) => [id.slice(PREFIXO_PEDIDO.length), { como: m.nota, por: m.por || '', em: m.salvoEm || '' }]),
  );

/**
 * As marcas do lote selado e as do site: para cada pedido vale a mais nova. O resultado vai para montarCentral (central.js).
 * @param {{ id: string, como: string, em?: string, por?: string }[]} [doLote]
 * @param {Map<string, { como: string, por: string, em: string }>} [doSite]
 * @returns {Map<string, { como: string, por: string, em: string, doLote?: boolean }>}  doLote: o lote também diz algo deste pedido
 */
export function juntarResolvidos(doLote = [], doSite = new Map()) {
  const out = new Map();
  for (const r of doLote || []) if (r?.id && comoFoiResolvido(r.como)) out.set(r.id, { como: r.como, por: r.por || '', em: r.em || '', doLote: true });
  for (const [id, r] of doSite || []) {
    const antes = out.get(id);
    if (antes && antes.em > r.em) continue;
    if (r.como === DESFEITO) out.delete(id);
    else out.set(id, { ...r, ...(antes ? { doLote: true } : {}) });
  }
  return out;
}
