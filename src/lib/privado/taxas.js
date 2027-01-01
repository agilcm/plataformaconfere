// As porcentagens da planilha de custos: as despesas sobre a compra (frete, DIFAL e outras), e o lucro e o imposto sobre o preço de
// venda. O padrão é o da planilha da Ágil. A pessoa pode trocar antes de criar cada planilha ou, depois, nas células da própria
// planilha (AA2, AC2 e AE2): as fórmulas e os títulos das colunas seguem o que estiver lá, e a central também, na hora do pedido.
// Puro, para as telas, os scripts e os testes.

/** @typedef {{ despesas: number, lucro: number, imposto: number }} Taxas  em %, como na planilha (20 = 20%) */

/** @type {Readonly<Taxas>} */
export const TAXAS_PADRAO = Object.freeze({ despesas: 20, lucro: 10, imposto: 6 });
/** Como cada uma se chama na tela */
export const NOME_DA_TAXA = Object.freeze({ despesas: 'custo', lucro: 'lucro', imposto: 'imposto' });

const numero = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
/** 12.5 → "12,5%" */
export const porcentagem = (v) => `${numero(v)}%`;
/** As porcentagens como a pessoa digita: { despesas: '20', lucro: '10', imposto: '6' } */
export const taxasDigitadas = (t = TAXAS_PADRAO) => ({ despesas: numero(t.despesas), lucro: numero(t.lucro), imposto: numero(t.imposto) });
export const taxasIguais = (a, b) => a.despesas === b.despesas && a.lucro === b.lucro && a.imposto === b.imposto;

/** "12,5", "12.5" ou "12,5%" → 12.5; vazio, negativo ou texto → null */
export function lerPorcentagem(v) {
  const t = String(v ?? '')
    .trim()
    .replace(/\s*%$/, '')
    .replace(',', '.');
  return /^\d{1,3}(\.\d{0,4})?$/.test(t) ? Number(t) : null;
}

/**
 * Confere o que foi digitado.
 * @param {{ despesas: string, lucro: string, imposto: string }} digitado
 * @returns {{ taxas: Taxas | null, erro: string, campo: '' | 'despesas' | 'lucro' | 'imposto' }}  campo: onde está o erro
 */
export function conferirTaxas(digitado) {
  const taxas = { despesas: 0, lucro: 0, imposto: 0 };
  for (const campo of /** @type {const} */ (['despesas', 'lucro', 'imposto'])) {
    const v = lerPorcentagem(digitado?.[campo]);
    if (v == null) return { taxas: null, erro: `Digite a porcentagem de ${NOME_DA_TAXA[campo]}, só com o número (exemplo: 12,5).`, campo };
    taxas[campo] = v;
  }
  // o preço é o custo dividido pelo que sobra dele depois do lucro e do imposto: com 100% não sobra nada
  if (taxas.lucro + taxas.imposto >= 100)
    return {
      taxas: null,
      erro: `Lucro e imposto somam ${porcentagem(taxas.lucro + taxas.imposto)} do preço de venda: juntos, precisam ficar abaixo de 100%.`,
      campo: 'lucro',
    };
  return { taxas, erro: '', campo: '' };
}

/**
 * Da compra ao preço de venda, como nas colunas O a S da planilha.
 * @param {number} compra @param {Taxas} [t]
 */
export function precoDeVenda(compra, t = TAXAS_PADRAO) {
  const custo = compra * (1 + t.despesas / 100);
  const venda = custo / (1 - (t.lucro + t.imposto) / 100);
  return { custo, venda, imposto: (venda * t.imposto) / 100, lucro: (venda * t.lucro) / 100 };
}

const rotulo = (x) =>
  String(x ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
/** Nas linhas de cima da planilha: o nome da porcentagem e, na célula ao lado, o número */
const ROTULOS = { despesas: /^despesas adicionais \(%\)/, lucro: /^margem de lucro\b.*\(%\)/, imposto: /^(simples nacional|impostos?)\b.*\(%\)/ };
/**
 * As porcentagens escritas na planilha; null quando ela não as traz (outro molde) ou quando o que está lá não serve.
 * @param {any[][]} linhas
 * @returns {Taxas | null}
 */
export function taxasDaPlanilha(linhas) {
  const achadas = {};
  const naCelula = (v) => String(typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : (v ?? ''));
  for (const linha of (linhas || []).slice(0, 12))
    for (const [i, cel] of (linha || []).entries())
      for (const [campo, re] of Object.entries(ROTULOS))
        if (!(campo in achadas) && typeof cel === 'string' && re.test(rotulo(cel))) achadas[campo] = naCelula(linha[i + 1]);
  return Object.keys(achadas).length === 3 ? conferirTaxas(achadas).taxas : null;
}
