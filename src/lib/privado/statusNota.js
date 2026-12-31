// O status de cada nota na aba Notas (e a conta das pendentes no Painel) da Licitações Ágil: "Concluído" quando ela foi paga e tem situação, processo, empenho e
// referência; "A receber" quando só falta o órgão pagar; "Pendente" quando falta outra coisa, dizendo qual. Cancelada, anulada e
// duplicada não contam. O que não tem como ter (a compra avulsa não tem licitação nem empenho) não é pendência. Também contam
// como concluídas a perda, a dispensa, a nota refeita em outra (ou de pedido cancelado) que não está no extrato e a paga que só
// cita o pregão, quando os itens, os preços e o destinatário são os dele. Puro, para a tela e os testes.
import { comoOF, nomeDoPedido } from './nomePedido.js';

/** Situações da nota que não contam em nada (a planilha de controle diz) */
export const NOTA_FORA = new Set(['cancelada', 'inutilizada', 'anulada', 'duplicada', 'perda']);

/** Conferências em que a nota tem o empenho, ou o número da OF quando o órgão não põe empenho, e não há o que acertar */
const EMPENHO_RESOLVIDO = new Set(['confere', 'confere-certo', 'pelo-pedido', 'so-ordem', 'a-mao', 'sem-email', 'pelo-pregao']);

/** O que pode faltar, na ordem das colunas da tela: [id, nome] */
export const FALTAS = [
  ['pagamento', 'pagamento'],
  ['lancamento', 'lançamento no Conta Azul'],
  ['entrega', 'resolver a entrega'],
  ['validade', 'saber se ela ainda vale'],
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
/** O que falta para receber: resolver algo com o órgão, saber se a nota vale, lançar no Conta Azul ou, se está tudo certo, ele pagar */
function faltaPagar(s, impede) {
  if (s?.falta > 0 && impede?.motivo === 'entrega') return ['entrega', `o órgão reclamou. ${impede.porque}`];
  if (s?.falta > 0 && impede) return ['validade', impede.porque];
  if (s?.id === 'sem') return ['lancamento', 'ela não está no extrato do Conta Azul. Veja no banco se foi paga; se não foi, é para lançar e cobrar'];
  return ['pagamento', s?.id === 'parte' ? `falta receber ${moeda(s.falta)}` : 'o órgão ainda não pagou'];
}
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
 * @param {{ nota: any, info?: any, empenho?: any, pagamento?: any, pedido?: any, fora?: { porque: string, tipo: string } | null, impede?: { motivo: string, porque: string } | null }} d
 *   info: o que a central sabe da nota (montarCentral); empenho: a conferência dele (conferirEmpenhos); pagamento: situacaoDaNota;
 *   pedido: o que está ligado à nota; fora: por que ela não está no extrato (semLancamento); impede: o que resolver antes de
 *   cobrar (impedeCobrar)
 * @returns {{ id: 'concluida' | 'receber' | 'pendente', faltam: { id: string, texto: string }[], aReceber: boolean, aMao: { em: string, por: string } | null, isenta?: 'perda' | 'dispensa' | 'refeita' | 'cancelado', porque?: string } | null}
 *   null: a nota não conta (cancelada, anulada, duplicada); receber: só falta o órgão pagar; aReceber: o órgão ainda deve; aMao: a
 *   equipe deu por concluída mesmo faltando algo; isenta: concluída porque é perda ou dispensa, foi refeita ou o pedido foi
 *   cancelado (porque diz em qual, ou por quem)
 */
export function statusDaNota({ nota, info, empenho, pagamento, pedido, fora = null, impede = null }) {
  if (!info || nota.cancelado) return null;
  const aReceber = pagamento?.falta > 0;
  const perda = info.estado === 'perda' || (pagamento?.id === 'perda' && !NOTA_FORA.has(info.estado || ''));
  if (!perda && NOTA_FORA.has(info.estado || '')) return null;
  // a dispensa que o órgão ainda deve só espera o pagamento
  const isenta = perda ? 'perda' : info.dispensa && !aReceber ? 'dispensa' : '';
  if (isenta) return { id: 'concluida', faltam: [], aReceber: false, aMao: null, isenta };
  // fora do extrato, e a central sabe por quê: outra nota tomou o lugar dela, ou o pedido foi cancelado. Não há o que receber
  if (pagamento?.id === 'sem' && fora?.tipo) return { id: 'concluida', faltam: [], aReceber: false, aMao: null, isenta: fora.tipo, porque: fora.porque };
  const faltam = [];
  const falta = (id, texto) => faltam.push({ id, texto });
  if (pagamento?.id !== 'pago') falta(...faltaPagar(pagamento, impede));
  if (!info.estadoTexto) falta('situacao', 'não sei se foi autorizada');
  // associação, caixa escolar: pediu direto, sem licitação nem empenho
  if (!info.avulso && empenho?.situacao !== 'avulso' && !info.dispensa) {
    if (info.repetidaDe) falta('processo', `igual à nota ${info.repetidaDe}: veja se foi cancelada`);
    else if (!info.processos?.length) falta('processo', 'não achei na pasta de licitações');
    if (!EMPENHO_RESOLVIDO.has(empenho?.situacao)) falta('empenho', porqueDoEmpenho(nota, empenho));
    // paga, com os itens do pregão: é dele mesmo, ainda que a nota não diga
    if (empenho?.situacao !== 'pelo-pregao' && !referenciaDaNota(nota, pedido).tem)
      falta('referencia', nota.doExtrato ? 'a central ainda não leu esta nota' : 'a nota não diz, e não achei o pedido dela');
  }
  const aMao = nota.concluidaPelaEquipe || null;
  const soEspera = aReceber && faltam.every((f) => f.id === 'pagamento');
  return {
    id: !faltam.length || aMao ? 'concluida' : soEspera ? 'receber' : 'pendente',
    faltam,
    aReceber,
    aMao: faltam.length ? aMao : null,
  };
}
