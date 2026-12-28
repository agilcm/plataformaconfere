/** Nome do pedido nas telas e nos avisos: "OC 2740/2026", "AF 23/2026 (2ª)" (a segunda AF do mesmo empenho) */
export const nomeDoPedido = (pd) => {
  const d = pd?.documento || {};
  return `${d.tipo || 'Pedido'} ${d.numero || ''}`.trim() + (d.parte ? ` (${d.parte}ª)` : '');
};
