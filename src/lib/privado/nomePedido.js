/** Nome do pedido nas telas e nos avisos: "OC 2740/2026", "AF 23/2026 (2ª)" (a segunda AF do mesmo empenho) */
export const nomeDoPedido = (pd) => {
  const d = pd?.documento || {};
  return `${d.tipo || 'Pedido'} ${d.numero || ''}`.trim() + (d.parte ? ` (${d.parte}ª)` : '');
};
/** "SF 123/2025" (solicitação de fornecimento) é a OF desse órgão: aparece como "OF 123/2025" */
export const comoOF = (documento) => documento.replace(/^SF /, 'OF ');
const arquivoPdf = (...partes) =>
  `${partes
    .filter(Boolean)
    .join(' - ')
    .replace(/[\\/:*?"<>|\s]+/g, (x) => (x.trim() ? '-' : ' '))
    .slice(0, 120)}.pdf`;
/** O nome do PDF que a pessoa baixa: "AF 123-2026 - Prefeitura Municipal de Vila Inventada.pdf" */
export const nomeDoArquivo = (pd) => arquivoPdf(nomeDoPedido(pd), pd?.orgao);
/** "Nota 40 - MUNICIPIO DE VILA INVENTADA.pdf" */
export const nomeDaDanfe = (n) => arquivoPdf(`Nota ${n?.numero}`, n?.orgao);
