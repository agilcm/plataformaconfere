// O status de cada nota na aba Notas da Licitações Ágil: "Concluído" quando ela foi paga e tem situação, processo, empenho e
// referência; "Pendente" quando falta algum desses, dizendo qual. Cancelada, anulada e duplicada não contam. O que não tem como
// ter (a compra avulsa não tem licitação nem empenho) não é pendência. Perda e dispensa também contam como concluídas: uma não
// vai ser paga, a outra não tem empenho. Puro, para a tela e os testes.
import { comoOF, nomeDoPedido } from './nomePedido.js';

/** Situações da nota que não contam em nada (a planilha de controle diz) */
export const NOTA_FORA = new Set(['cancelada', 'inutilizada', 'anulada', 'duplicada', 'perda']);

/** Conferências em que a nota tem o empenho, ou o número da OF quando o órgão não põe empenho, e não há o que acertar */
const EMPENHO_RESOLVIDO = new Set(['confere', 'confere-certo', 'pelo-pedido', 'so-ordem', 'a-mao', 'sem-email']);

/** O que pode faltar, na ordem das colunas da tela: [id, nome] */
export const FALTAS = [
  ['pagamento', 'pagamento'],
  ['situacao', 'situação'],
  ['processo', 'processo'],
  ['empenho', 'empenho'],
  ['referencia', 'referência'],
];

/**
 * A referência da nota: o que está escrito nela ou, quando ela não diz, o que diz o pedido ligado a ela.
 * @param {any} n
 * @param {any} [pedido]
 * @returns {{ texto: string, tem: boolean, doPedido: boolean }}
 */
export function referenciaDaNota(n, pedido = null) {
  const r = n?.ref || {};
  const daNota = [
    r.processo?.length ? `Processo ${r.processo.join(', ')}` : '',
    r.pregao?.length ? `Pregão ${r.pregao.join(', ')}` : '',
    r.ordem?.length ? `OF/AF ${r.ordem.join(', ')}` : '',
    r.solicitacao?.length ? `Solicitação ${r.solicitacao.join(', ')}` : '',
  ].filter(Boolean);
  const doPedido = daNota.length || !pedido ? [] : referenciaDoPedido(pedido);
  const partes = daNota.length ? daNota : doPedido;
  return { texto: [...partes, r.parcial ? 'nota parcial' : ''].filter(Boolean).join(' · '), tem: partes.length > 0, doPedido: doPedido.length > 0 };
}
const referenciaDoPedido = (pd) =>
  [
    pd.processo ? `Processo ${pd.processo}` : '',
    /\d/.test(pd.modalidade || '') ? pd.modalidade.replace(/^(Preg[ãa]o)\s+(?:Eletr[ôo]nico|Presencial)\b/i, '$1') : '',
    // o empenho tem a coluna dele
    pd.documento?.numero && !/^empenho$/i.test(pd.documento.tipo || '') ? comoOF(nomeDoPedido(pd)) : '',
  ].filter(Boolean);

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const porqueDoPagamento = (s) =>
  s?.id === 'parte' ? `falta receber ${moeda(s.falta)}` : s?.id === 'sem' ? 'não está no extrato do Conta Azul' : 'o órgão ainda não pagou';
function porqueDoEmpenho(n, c) {
  const i = c?.itens?.find((x) => !x.certo) || c?.itens?.[0];
  if (!c) return n.doExtrato ? 'a central ainda não leu esta nota' : 'não está na nota';
  if (c.situacao === 'cancelado') return 'o órgão cancelou o empenho';
  if (c.situacao === 'outro-orgao') return 'é de outro órgão: confira';
  if (c.situacao === 'sem-empenho') return i?.sugestao ? `não está na nota; pode ser ${i.sugestao}, pelo valor` : 'não está na nota nem no e-mail';
  if (c.situacao === 'processo') return `a nota diz ${i?.citado}, que é o nº do processo`;
  if (c.situacao === 'nao-achado') return `o ${i?.citado} não apareceu no e-mail`;
  return `a nota diz ${i?.citado}${i?.sugestao ? `; no e-mail: ${i.sugestao}` : ''}`;
}

/**
 * @param {{ nota: any, info?: any, empenho?: any, pagamento?: any, pedido?: any }} d
 *   info: o que a central sabe da nota (montarCentral); empenho: a conferência dele (conferirEmpenhos); pagamento: situacaoDaNota;
 *   pedido: o que está ligado à nota
 * @returns {{ id: 'concluida' | 'pendente', faltam: { id: string, texto: string }[], aReceber: boolean, aMao: { em: string, por: string } | null, isenta?: 'perda' | 'dispensa' } | null}
 *   null: a nota não conta (cancelada, anulada, duplicada); aReceber: o órgão ainda deve; aMao: a equipe deu por concluída mesmo
 *   faltando algo; isenta: concluída porque é perda ou dispensa
 */
export function statusDaNota({ nota, info, empenho, pagamento, pedido }) {
  if (!info || nota.cancelado) return null;
  const aReceber = pagamento?.falta > 0;
  const perda = info.estado === 'perda' || (pagamento?.id === 'perda' && !NOTA_FORA.has(info.estado || ''));
  if (!perda && NOTA_FORA.has(info.estado || '')) return null;
  // a dispensa que o órgão ainda deve só espera o pagamento
  const isenta = perda ? 'perda' : info.dispensa && !aReceber ? 'dispensa' : '';
  if (isenta) return { id: 'concluida', faltam: [], aReceber: false, aMao: null, isenta };
  const faltam = [];
  const falta = (id, texto) => faltam.push({ id, texto });
  if (pagamento?.id !== 'pago') falta('pagamento', porqueDoPagamento(pagamento));
  if (!info.estadoTexto) falta('situacao', 'não sei se foi autorizada');
  // associação, caixa escolar: pediu direto, sem licitação nem empenho
  if (!info.avulso && empenho?.situacao !== 'avulso' && !info.dispensa) {
    if (info.repetidaDe) falta('processo', `igual à nota ${info.repetidaDe}: veja se foi cancelada`);
    else if (!info.processos?.length) falta('processo', 'não achei na pasta de licitações');
    if (!EMPENHO_RESOLVIDO.has(empenho?.situacao)) falta('empenho', porqueDoEmpenho(nota, empenho));
    if (!referenciaDaNota(nota, pedido).tem)
      falta('referencia', nota.doExtrato ? 'a central ainda não leu esta nota' : 'a nota não diz, e não achei o pedido dela');
  }
  const aMao = nota.concluidaPelaEquipe || null;
  return { id: faltam.length && !aMao ? 'pendente' : 'concluida', faltam, aReceber, aMao: faltam.length ? aMao : null };
}
