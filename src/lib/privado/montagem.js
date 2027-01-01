// O trabalho em andamento na área Planilha de custos: junta num pregão só o que vem do edital, do termo de referência, da
// planilha de itens do portal e do PNCP. O que a pessoa digitou nunca é trocado; entre os arquivos, o edital manda (menos na
// data: pregão adiado muda primeiro no PNCP); quando dois discordam, o outro valor fica guardado para a tela mostrar. A lista
// de itens do termo vale mais que a do PNCP, que entra quando o edital vem sem a tabela ou sem os valores de referência.
// Puro, para rodar igual no navegador e nos testes.
import { conferirTotal, semDisputa } from './dadosPregao.js';
import { cidadeDe } from './ondeComprar.js';
import { dadosDaCompra, idDaCompra } from './pncpDoPregao.js';
import { taxasDigitadas } from './taxas.js';
import { juntarListas, mesmoItem, separarLotes } from './termoItens.js';

export const DADOS_VAZIOS = { orgao: '', cnpj: '', modalidade: '', pregao: '', processo: '', data: '', hora: '', portal: '', idPortal: '', gov: '' };
export const TRABALHO_NOVO = {
  arquivos: [], // { nome, tipo, origem, onde, itens, preencheu, acao }
  itens: [],
  dados: DADOS_VAZIOS,
  fonte: {}, // campo -> de onde veio: 'edital', 'termo', 'planilha', 'pncp' ou 'voce'
  outros: {}, // campo -> { valor, junto, fonte }: o que o outro arquivo diz de diferente
  declarados: [], // totais que os documentos informam
  apagados: [], // itens que a pessoa tirou: não voltam com o próximo arquivo
  pendentes: [], // arquivos esperando a pessoa decidir: { lido, motivo: 'outro' | 'itens' }
  compra: null, // a licitação achada no PNCP e como: { cnpj, ano, seq, pregao, data, valores, como... }
  recusadas: [], // licitações do PNCP que a pessoa disse que não são esta: "cnpj/ano/seq"
  total: null, // a soma dos itens bate com o total do documento (ou com o do PNCP)?
  nomeLivre: null,
  taxas: taxasDigitadas(), // custo, lucro e imposto como a pessoa digitou: cada planilha nova começa do padrão
  criado: null,
};

/** Os campos da tela e o que anda junto com cada um. */
export const CAMPOS = { orgao: 'cnpj', pregao: 'modalidade', processo: null, data: 'hora', idPortal: 'portal' };
const PESO = { voce: 9, edital: 4, planilha: 3, pncp: 2, termo: 1, arquivo: 1 };

const sem = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Para comparar: "018/2026" = "18/2026"; "Município de X" = "Prefeitura Municipal de X" (e não é a Câmara de X). */
function chave(campo, valor) {
  const v = sem(valor);
  if (!v) return '';
  if (campo === 'orgao') return `${/^camara/.test(v) ? 'camara ' : /^(saae|servico autonomo)/.test(v) ? 'saae ' : ''}${cidadeDe(v)}`;
  if (campo === 'pregao' || campo === 'processo') {
    const m = v.match(/(\d+)\s*[/-]\s*(\d{4}|\d{2})/);
    return m ? `${Number(m[1])}/${m[2].length === 2 ? `20${m[2]}` : m[2]}` : v;
  }
  return v;
}
export const mesmoValor = (campo, a, b) => chave(campo, a) === chave(campo, b);

/** Os dados do arquivo são de outro pregão? 'nao' e 'sim' quando dá para saber; '' quando falta informação. */
export function outroPregao(atual, novo) {
  const compara = (campo) => (atual[campo] && novo[campo] ? (mesmoValor(campo, atual[campo], novo[campo]) ? 1 : -1) : 0);
  if (compara('idPortal') > 0) return 'nao';
  if (compara('orgao') < 0 || compara('idPortal') < 0) return 'sim';
  const numero = compara('pregao');
  const processo = compara('processo');
  if (numero > 0 || processo > 0) return 'nao';
  // sem o número num dos dois, processo diferente não prova: o termo às vezes traz o da requisição
  if (numero < 0) return 'sim';
  return '';
}

/**
 * A fonte nova vale mais que a que está na tela? Entre um arquivo e o PNCP, a data mais adiante: pregão adiado muda lá. O ID do
 * portal que o órgão publicou no PNCP vale mais que o da planilha de itens, que pode ser de outro pregão.
 */
function valeMais(campo, fonte, valor, fonteAtual, valorAtual) {
  if (campo === 'data' && fonteAtual !== 'voce' && (fonte === 'pncp') !== (fonteAtual === 'pncp')) return valor > valorAtual;
  const par = [fonte, fonteAtual].sort().join();
  if (campo === 'idPortal' && par === 'planilha,pncp') return fonte === 'pncp';
  return (PESO[fonte] || 0) > (PESO[fonteAtual] || 0);
}

/** Põe os dados de uma fonte no trabalho: preenche o vazio, a fonte mais forte manda e a diferença fica em `outros`. */
export function juntarDados(t, novos, fonte) {
  const dados = { ...t.dados };
  const fontes = { ...t.fonte };
  const outros = { ...t.outros };
  const preencheu = [];
  for (const [campo, par] of Object.entries(CAMPOS)) {
    const valor = novos[campo];
    if (!valor) continue;
    const junto = (par && novos[par]) || '';
    if (!dados[campo]) {
      Object.assign(dados, { [campo]: valor }, par && { [par]: junto || dados[par] });
      fontes[campo] = fonte;
      preencheu.push(campo);
    } else if (mesmoValor(campo, dados[campo], valor)) {
      if (fontes[campo] === 'pncp' && fonte !== 'pncp') {
        // o arquivo confirma o que veio do PNCP: passa a valer o dele (a hora de lá é a do fim do prazo das propostas)
        fontes[campo] = fonte;
        preencheu.push(campo);
        if (junto) dados[par] = junto;
      } else if (par && !dados[par]) dados[par] = junto;
      // a data confere, mas a hora não: também é diferença (menos a do PNCP)
      else if (campo === 'data' && junto && dados.hora !== junto && fonte !== 'pncp') outros.data = { valor, junto, fonte };
    } else if (valeMais(campo, fonte, valor, fontes[campo], dados[campo])) {
      outros[campo] = { valor: dados[campo], junto: (par && dados[par]) || '', fonte: fontes[campo] };
      Object.assign(dados, { [campo]: valor }, par && { [par]: junto });
      fontes[campo] = fonte;
      preencheu.push(campo);
    } else outros[campo] = { valor, junto, fonte };
  }
  // o portal pode vir sem o ID ("a disputa será na AMM Licita"); a modalidade, sem o número; o CNPJ, sem o nome do órgão
  for (const c of ['portal', 'modalidade', 'cnpj']) if (!dados[c] && novos[c]) dados[c] = novos[c];
  // o número da compra no Compras.gov.br vale mais que só o código do órgão
  if (novos.gov?.startsWith(dados.gov || '')) dados.gov = novos.gov;
  return { trabalho: { ...t, dados, fonte: fontes, outros }, preencheu };
}

/** A pessoa digitou: o valor é dela, e o que anda junto (CNPJ do órgão antigo, por exemplo) deixa de valer. */
export function mudarDado(t, campo, valor) {
  const dados = { ...t.dados, [campo]: valor };
  if (campo === 'orgao' && !mesmoValor('orgao', t.dados.orgao, valor)) dados.cnpj = '';
  // corrigiu o que o arquivo dizia: o número da compra no Compras.gov.br, que veio do mesmo arquivo, também fica em dúvida
  const doArquivo = t.fonte[campo] && t.fonte[campo] !== 'voce';
  if (doArquivo && ['orgao', 'pregao', 'processo'].includes(campo) && !mesmoValor(campo, t.dados[campo], valor)) dados.gov = '';
  const dono = campo === 'hora' ? 'data' : campo === 'modalidade' ? 'pregao' : campo;
  return { ...t, dados, fonte: { ...t.fonte, [dono]: 'voce' } };
}
/** "Usar" o valor do outro arquivo: os dois trocam de lugar. */
export function usarOutro(t, campo) {
  const o = t.outros[campo];
  if (!o) return t;
  const par = CAMPOS[campo];
  return {
    ...t,
    dados: { ...t.dados, [campo]: o.valor, ...(par ? { [par]: o.junto } : {}) },
    fonte: { ...t.fonte, [campo]: o.fonte },
    outros: { ...t.outros, [campo]: { valor: t.dados[campo], junto: (par && t.dados[par]) || '', fonte: t.fonte[campo] } },
  };
}
/** Tira da tela tudo o que veio da licitação do PNCP: dados, itens e valores. */
export function tirarCompra(t) {
  const itens = t.itens
    .filter((i) => !i.doPncp)
    .map(({ valorDoPncp, ...i }) =>
      valorDoPncp ? { ...i, ...Object.fromEntries(valorDoPncp.filter((c) => i.mexido?.[c] === undefined).map((c) => [c, null])) } : i,
    );
  return comTotal({ ...tirarFonte(t, 'pncp'), itens, compra: null, arquivos: t.arquivos.filter((a) => a.tipo !== 'pncp') });
}
/** "Não é este": a licitação do PNCP era outra. A próxima busca não traz ela de novo. */
export const recusarCompra = (t) => ({ ...tirarCompra(t), recusadas: [...t.recusadas, ...[t.compra, ...(t.compra?.outras || [])].map(idDaCompra)] });
/** A licitação achada no PNCP completa os dados, e o valor publicado confere a soma dos itens. */
export function juntarCompra(t, compra, como) {
  const base = t.compra && idDaCompra(t.compra) !== idDaCompra(compra) ? tirarCompra(t) : t;
  return comTotal({ ...juntarDados(base, dadosDaCompra(compra, base.dados), 'pncp').trabalho, compra: { ...compra, como } });
}
function tirarFonte(t, fonte) {
  const dados = { ...t.dados };
  const fontes = { ...t.fonte };
  const outros = { ...t.outros };
  for (const [campo, par] of Object.entries(CAMPOS)) {
    if (fontes[campo] === fonte) {
      const antes = outros[campo];
      Object.assign(dados, { [campo]: antes?.valor || '' }, par && { [par]: antes?.junto || '' });
      fontes[campo] = antes?.fonte;
      delete outros[campo];
    } else if (outros[campo]?.fonte === fonte) delete outros[campo];
  }
  return { ...t, dados, fonte: fontes, outros };
}
/** A lista da planilha do portal saiu da tela: o ID que veio com ela também sai (o outro arquivo ou o PNCP preenche). */
function tirarIdDaPlanilha(t) {
  if (t.fonte.idPortal !== 'planilha') return t;
  const { idPortal: outro, ...outros } = t.outros;
  return {
    ...t,
    dados: { ...t.dados, idPortal: outro?.valor || '', portal: outro?.junto || '' },
    fonte: { ...t.fonte, idPortal: outro?.fonte },
    outros,
  };
}
/** O que o outro arquivo diz, só quando é mesmo diferente do que está na tela. */
export function diferenca(t, campo) {
  const o = t.outros[campo];
  if (!o?.valor) return null;
  const par = CAMPOS[campo];
  const igual = mesmoValor(campo, o.valor, t.dados[campo]) && !(campo === 'data' && o.junto && o.junto !== t.dados[par]);
  return igual ? null : o;
}

// falta na linha, e não foi a pessoa que apagou
const vazio = (i, campo) => i[campo] == null && i.mexido?.[campo] === undefined;
const incompleto = (i) => vazio(i, 'valorUnit') || vazio(i, 'quantidade');
/** A lista precisa dos itens do PNCP? Quando não há nenhum, ou quando há item sem a quantidade ou o valor de referência. */
export const precisaDoPncp = (t) => !t.itens.length || t.itens.some(incompleto);
export const LISTA_DO_PNCP = 'Itens publicados no PNCP';
const registroDoPncp = (t, itens, acao) => [
  ...t.arquivos.filter((a) => a.tipo !== 'pncp'),
  { nome: LISTA_DO_PNCP, tipo: 'pncp', origem: 'PNCP', onde: '', itens, preencheu: [], avisos: [], acao },
];

/** Os itens publicados no PNCP: sem lista na tela, entram todos; na lista do termo, entram o valor e a quantidade que faltam. */
export function juntarItensDoPncp(t, itens) {
  if (!t.itens.length) {
    const chegam = itens.filter((n) => !t.apagados.some((a) => mesmoItem(a, n))).map((i) => ({ ...i, doPncp: true }));
    return chegam.length ? comTotal({ ...t, itens: comIds(chegam, []), arquivos: registroDoPncp(t, chegam.length, 'novos') }) : t;
  }
  const r = completarComPncp(t.itens, itens);
  return r.quantos ? comTotal({ ...t, itens: r.itens, arquivos: registroDoPncp(t, r.quantos, 'valores') }) : t;
}
/**
 * Cada item de uma lista com o seu par na outra: pelo número ou, quando uma recomeça a numeração em cada lote e a outra numera
 * corrido (o PNCP não separa por lote), pela posição.
 */
function parear(itens, outra) {
  const pares = (chave) => {
    const livres = new Set(outra);
    const achados = new Map();
    itens.forEach((i, k) => {
      const par = [...livres].find((x) => mesmoItem(x, chave(i, k)));
      if (!par) return;
      livres.delete(par);
      achados.set(i, par);
    });
    return achados;
  };
  let certos = pares((i) => i);
  if (certos.size < itens.length * 0.6) {
    const pelaPosicao = pares((i, k) => ({ ...i, lote: '', numero: String(k + 1) }));
    if (pelaPosicao.size > certos.size) certos = pelaPosicao;
  }
  // a mesma lista, com um ou outro nome escrito diferente ("Desengripante" e "Desingripante")
  if (itens.length === outra.length && certos.size >= itens.length * 0.9) {
    const usados = new Set(certos.values());
    itens.forEach((i, k) => {
      if (!certos.has(i) && !usados.has(outra[k]) && i.quantidade === outra[k].quantidade) certos.set(i, outra[k]);
    });
  }
  return certos;
}
/** Preenche o que falta com a lista do PNCP. Se ela não é a mesma (menos da metade dos itens iguais), não mexe em nada. */
function completarComPncp(itens, doPncp) {
  const pares = parear(itens, doPncp);
  if (pares.size < itens.length / 2) return { itens, quantos: 0 };
  let quantos = 0;
  const completo = itens.map((i) => {
    const p = pares.get(i);
    const campos = p ? ['valorUnit', 'quantidade'].filter((c) => vazio(i, c) && p[c] != null) : [];
    if (!campos.length) return i;
    quantos++;
    return { ...i, ...Object.fromEntries(campos.map((c) => [c, p[c]])), valorTotal: i.valorTotal ?? p.valorTotal, valorDoPncp: campos };
  });
  return { itens: completo, quantos };
}
/** A soma não bate: a lista do PNCP fica ao lado da que está na tela, para a pessoa escolher. */
export const compararComPncp = (t, itens) => ({
  ...t,
  pendentes: [
    ...t.pendentes.filter((p) => p.lido.tipo !== 'pncp'),
    { lido: { nome: LISTA_DO_PNCP, tipo: 'pncp', itens, dados: DADOS_VAZIOS, declarados: [], avisos: [], origem: 'PNCP', onde: '' }, motivo: 'itens' },
  ],
});

/** A lista nova no lugar da que estava, com a pesquisa que a pessoa já tinha escolhido em cada item (e as correções, se `tudo`). */
function noLugar(atuais, chegam, tudo) {
  const pares = parear(chegam, atuais);
  const itens = chegam.map((n) => {
    const a = pares.get(n);
    if (!a) return n;
    const { id, base, igual, parecidas, decidido, mexido } = a;
    return { ...n, id, base, igual, parecidas, decidido, ...(tudo && mexido ? { mexido, ...mexido } : {}) };
  });
  return { itens: comIds(itens, itens), iguais: pares.size };
}

const comIds = (itens, usados) => {
  let id = Math.max(0, ...usados.map((i) => i.id || 0));
  return itens.map((it) => (it.id ? it : { ...it, id: ++id }));
};

/**
 * Os itens do arquivo novo com os que já estavam. O que a pessoa corrigiu (`mexido`) e a pesquisa escolhida em cada linha
 * continuam valendo, mesmo quando a lista nova é a mais completa.
 */
function juntarItens(t, novos, como) {
  const atuais = t.itens.map((i) => ({ ...i }));
  const chegam = novos.filter((n) => !t.apagados.some((a) => mesmoItem(a, n))).map((i) => ({ ...i }));
  if (!chegam.length || como === 'manter') return { itens: t.itens, acao: chegam.length ? 'manteve' : '' };
  // o termo chegou depois da lista do PNCP: vale a dele (a não ser que seja só uma tabela pequena de um anexo qualquer)
  if (!como && atuais.length && atuais.every((i) => i.doPncp)) {
    const { itens, iguais } = noLugar(atuais, chegam, true);
    if (iguais < chegam.length * 0.6 && chegam.length < atuais.length * 0.5) return null;
    const r = completarComPncp(itens, atuais);
    return { itens: r.itens, acao: 'novos', doPncp: r.quantos };
  }
  if (!atuais.length || como === 'trocar') return { itens: noLugar(atuais, chegam, false).itens, acao: 'novos' };
  if (como === 'somar')
    return { itens: separarLotes(comIds([...atuais, ...chegam], atuais), (it) => (it.id <= Math.max(...atuais.map((i) => i.id)) ? 0 : 1)), acao: 'somou' };
  const r = juntarListas(atuais, chegam);
  if (!r.igual) return null;
  const itens = r.itens.map((i) => (i.mexido ? { ...i, ...i.mexido } : i));
  return { itens: comIds(itens, itens), acao: 'completou' };
}

/** A soma dos itens bate com o total do documento ou, se ele não informa, com o valor publicado no PNCP? */
function comTotal(t) {
  // mexeu nas linhas: a soma já não é a do documento
  if (t.apagados.length || t.itens.some((i) => i.mexido)) return { ...t, total: null };
  const doArquivo = conferirTotal(t.itens, t.declarados);
  if (doArquivo?.bate) return { ...t, total: doArquivo };
  const doPncp = conferirTotal(t.itens, t.compra?.valores);
  // no PNCP há órgão que publica só parte dos itens: a diferença só interessa quando pode faltar item aqui
  const serve = doPncp && (doPncp.bate || (!doArquivo && doPncp.declarado > doPncp.soma * 1.005));
  return { ...t, total: serve ? { ...doPncp, fonte: 'pncp' } : doArquivo };
}

/**
 * Junta um arquivo lido ao trabalho. Quando parece ser de outro pregão, ou quando traz uma lista de itens diferente, ele
 * fica em `pendentes` até a pessoa decidir.
 * @param {typeof TRABALHO_NOVO} t
 * @param {any} lido  o que lerTermo devolve
 * @param {'' | 'juntar' | 'somar' | 'trocar' | 'manter'} [como]  a decisão da pessoa
 */
export function juntarArquivo(t, lido, como = '') {
  if (!como && (t.itens.length || t.arquivos.length) && outroPregao(t.dados, lido.dados) === 'sim') {
    return { ...t, pendentes: [...t.pendentes.filter((p) => p.lido.nome !== lido.nome), { lido, motivo: 'outro' }] };
  }
  const r = juntarItens(t, lido.itens, como === 'juntar' ? '' : como);
  // o ID da planilha de itens do portal só vale junto com a lista dela: se a lista não entrou, pode ser de outro pregão
  const semId = lido.tipo === 'planilha' && (!r || r.acao === 'manteve');
  const { trabalho, preencheu } = juntarDados(
    r && como === 'trocar' ? tirarIdDaPlanilha(t) : t,
    semId ? { ...lido.dados, idPortal: '', portal: '' } : lido.dados,
    lido.tipo,
  );
  const antes = trabalho.arquivos.find((a) => a.nome === lido.nome);
  const registro = {
    nome: lido.nome,
    tipo: lido.tipo,
    origem: lido.origem,
    onde: lido.onde,
    itens: lido.itens.length,
    preencheu: [...new Set([...(antes?.preencheu || []), ...preencheu])],
    avisos: lido.avisos.filter((a) => /escaneado/.test(a)),
    acao: '',
  };
  const arquivos = [...trabalho.arquivos.filter((a) => a.nome !== lido.nome), registro];
  const base = { ...trabalho, arquivos, declarados: [...new Set([...t.declarados, ...(lido.declarados || [])])], criado: t.criado };
  if (!r) return { ...base, pendentes: [...t.pendentes.filter((p) => p.lido.nome !== lido.nome), { lido, motivo: 'itens' }] };
  registro.acao = r.acao;
  if (lido.tipo === 'pncp' && como === 'trocar') {
    registro.acao = 'escolhida';
    r.itens = r.itens.map((i) => ({ ...i, doPncp: true }));
  }
  // a lista do PNCP saiu: na relação dos arquivos fica só o que ela ainda preenche
  else if (r.doPncp) base.arquivos = registroDoPncp(base, r.doPncp, 'valores');
  else if (!r.itens.some((i) => i.doPncp || i.valorDoPncp)) base.arquivos = arquivos.filter((a) => a.tipo !== 'pncp' || a === registro);
  return comTotal({ ...base, itens: r.itens });
}

/**
 * Chegou um arquivo. Com a planilha já criada, ele começa um trabalho novo, a não ser que seja do mesmo pregão (o edital que
 * faltava, por exemplo).
 */
export function receberArquivo(t, lido) {
  if (t.criado && outroPregao(t.dados, lido.dados) !== 'nao') return juntarArquivo(TRABALHO_NOVO, lido);
  return juntarArquivo(t, lido);
}

/** A pessoa decidiu o que fazer com o arquivo que estava esperando. */
export function resolverPendente(t, nome, decisao) {
  const p = t.pendentes.find((x) => x.lido.nome === nome);
  if (!p) return t;
  const resto = { ...t, pendentes: t.pendentes.filter((x) => x !== p) };
  if (decisao === 'ignorar') return resto;
  if (decisao === 'novo') return juntarArquivo(TRABALHO_NOVO, p.lido);
  return juntarArquivo(resto, p.lido, decisao);
}

/** A pessoa corrigiu a linha: fica anotado, para o próximo arquivo não desfazer. */
export const mudarItem = (t, id, campo, valor) =>
  comTotal({
    ...t,
    itens: t.itens.map((it) => (it.id === id && it[campo] !== valor ? { ...it, [campo]: valor, mexido: { ...it.mexido, [campo]: valor } } : it)),
  });
export function apagarItem(t, id) {
  const fora = t.itens.find((it) => it.id === id);
  return comTotal({ ...t, itens: t.itens.filter((it) => it.id !== id), apagados: fora?.descricao ? [...t.apagados, fora] : t.apagados });
}
export function novoItem(t) {
  const ult = t.itens[t.itens.length - 1];
  const numero = ult && /^\d+$/.test(ult.numero) ? String(Number(ult.numero) + 1) : String(t.itens.length + 1);
  const vazio = {
    lote: ult?.lote || '',
    loteNome: ult?.loteNome || '',
    numero,
    descricao: '',
    unidade: 'UN',
    quantidade: null,
    valorUnit: null,
    valorTotal: null,
    marcaRef: '',
    codigo: '',
    mexido: {},
  };
  return comTotal({ ...t, itens: comIds([...t.itens, vazio], t.itens) });
}

/** O que ainda falta dos dados do pregão (o ID não conta: nem todo portal tem). */
export const faltando = (dados) =>
  ['orgao', 'pregao', 'processo', 'data'].filter((c) => !String(dados[c] || '').trim() && !(c === 'data' && semDisputa(dados.modalidade)));

/** "ID do portal_número.xlsx" ("123456_1700000000.xlsx"): a planilha de itens exportada do portal leva o ID no nome. */
export const idDoArquivo = (nome) => String(nome || '').match(/^(\d{5,6})_\d{9,}/)?.[1] || '';
