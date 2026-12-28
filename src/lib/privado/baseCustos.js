// Base de custos: as cotações das planilhas "PLANILHAS PARA LICITAÇÕES" (cada aba é uma licitação), no formato da Super
// Sugestão e do termo de referência: descrição, link, marca e valor de compra de cada item já cotado.
// Quem lê a aba (cabeçalho, link em qualquer coluna, fornecedor, data) é ondeComprar.js.
import { aderencia, escolherMelhor, medidas, palavrasChave, tokens, tokensEspec } from '../termoReferencia.js';
import { pesquisasDaPlanilha, semDataPropria } from './ondeComprar.js';

/**
 * Cotações de um arquivo. Planilha antiga, sem a coluna "VALOR DE COMPRA", entra com o lance máximo da época, marcada
 * (compraEhLance): serve para comparar, mas não é custo.
 */
export function extrairCotacoes(abas, origem) {
  return cotacoesDe(pesquisasDaPlanilha(abas, origem));
}

/** Abas pesquisadas → uma cotação por item que tem preço e algum rastro (link, marca ou fornecedor). */
export function cotacoesDe(planilhas) {
  const out = [];
  for (const a of planilhas)
    for (const q of a.itens) {
      const compra = q.compra ?? q.lance;
      if (compra == null || (!q.link && !q.marca && !q.referencia)) continue;
      out.push({
        descricao: q.descricao,
        marca: q.marca,
        referencia: q.referencia,
        link: q.link,
        compra: Math.round(compra * 100) / 100,
        compraEhLance: q.compra == null,
        colunaCompra: q.compra == null ? 'LANCE MÁXIMO' : 'VALOR DE COMPRA',
        arquivo: a.arquivo,
        arquivoId: a.arquivoId || '',
        arquivoLink: a.link || '',
        modificado: a.modificado || '',
        data: (q.desde || a).data || '',
        ate: q.desde ? q.desde.ate : semDataPropria(a),
        aba: a.aba,
        linha: q.linha,
      });
    }
  return out;
}

/** Pré-calcula as palavras de cada item da base (para buscar rápido em termos grandes). */
export const indexar = (base) => base.map((b) => ({ ...b, tk: new Set(tokens(b.descricao)) }));

/**
 * Procura um item do termo na base de custos.
 * Escolhe o menor valor de compra que encaixa na especificação (mesma regra da pesquisa de contratos)
 * e devolve também as alternativas, da mais parecida para a menos. `confiavel` = encaixa sem ressalva
 * (só esses entram sozinhos na planilha; os outros ficam como sugestão para escolher).
 */
export function buscarNaBase(item, base) {
  const chave = palavrasChave(item);
  if (!chave.length) return { melhor: null, alternativas: [] };
  const espec = tokensEspec(item);
  const cands = [];
  for (const b of base) {
    const tk = b.tk || new Set(tokens(b.descricao));
    if (!chave.every((w) => tk.has(w))) continue;
    cands.push({ ...b, tk: undefined, valorUnitario: b.compra, aderencia: aderencia(espec, b.descricao) });
  }
  cands.sort((a, b) => b.aderencia - a.aderencia || a.compra - b.compra);
  const escolhido = escolherMelhor(item, cands);
  // medida diferente (9.000 × 12.000 BTUs) não serve; aderência parcial fica só como sugestão
  const melhor = escolhido && !/^nenhum com a mesma medida/.test(escolhido.criterio || '') ? escolhido : null;
  // a medida do nome (9.000 BTUs, 48 portas) bate: é o mesmo produto, mesmo com a descrição mais curta
  const medNome = medidas(tokens(item.produto || '')).filter((t) => !t.endsWith('v'));
  const mesmaMedida = !!melhor && medNome.length > 0 && medNome.every((m) => new Set(tokens(melhor.descricao)).has(m));
  // lance máximo de planilha antiga não é valor de compra: fica só como sugestão
  const confiavel = !!melhor && !melhor.compraEhLance && (!/confira/.test(melhor.criterio || '') || mesmaMedida);
  return { melhor, confiavel, alternativas: cands.slice(0, 12) };
}
