// O pregão no PNCP, consultado pelo navegador (dados públicos): com o órgão e o número (ou o processo) acha a licitação e
// traz o que o edital não diz (o ID no portal), a data e a hora da disputa, e os itens com o valor de referência quando o
// edital vem sem a tabela. Termo sem número: lista as licitações do órgão que combinam com os itens, para a pessoa
// escolher a dela.
import { fetchItensCompra, fetchJson, fixText } from '../pncp.js';
import { semDisputa, tituloOrgao } from './dadosPregao.js';

const BUSCA = 'https://pncp.gov.br/api/search/';
const COMPRAS = 'https://pncp.gov.br/api/consulta/v1/orgaos';

const sem = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
const soDigitos = (s) => String(s || '').replace(/\D/g, '');

/** "Prefeitura Municipal de Ubá" -> { tipo: 'prefeitura', cidade: 'UBA' } */
export function tipoECidade(orgao) {
  const s = sem(orgao);
  const m = s.match(/^(PREFEITURA MUNICIPAL|CAMARA MUNICIPAL|SAAE|SERVICO AUTONOMO DE AGUA E ESGOTO)\s+(?:DE |DO |DA |DOS |DAS )?(.+)$/);
  if (!m) return null;
  const tipo = /^PREFEITURA/.test(m[1]) ? 'prefeitura' : /^CAMARA/.test(m[1]) ? 'camara' : 'saae';
  return { tipo, cidade: m[2].replace(/\s*[-/]\s*[A-Z]{2}$/, '').trim() };
}

/** O órgão do PNCP é o mesmo do termo? (o PNCP chama a prefeitura de "MUNICIPIO DE ...") */
export function mesmoOrgao(item, orgao) {
  const alvo = tipoECidade(orgao);
  const nome = sem(item.orgao_nome || '');
  if (!alvo) return nome === sem(orgao);
  if (item.municipio_nome && sem(item.municipio_nome) !== alvo.cidade) return false;
  if (alvo.tipo === 'prefeitura') return /^(MUNICIPIO|PREFEITURA)/.test(nome) && nome.endsWith(alvo.cidade);
  if (alvo.tipo === 'camara') return /^CAMARA/.test(nome) && nome.endsWith(alvo.cidade);
  return /^(SAAE|SERVICO AUTONOMO)/.test(nome) && nome.endsWith(alvo.cidade);
}

const MODALIDADES = [
  [/PREGAO/, 'Pregão'],
  [/CONCORRENCIA/, 'Concorrência'],
  [/DISPENSA/, 'Dispensa'],
  [/CREDENCIAMENTO/, 'Credenciamento'],
  [/INEXIGIBILIDADE/, 'Inexigibilidade'],
  [/CHAMAMENTO|CHAMADA/, 'Chamamento Público'],
];
export const modalidadeDoPncp = (nome) => MODALIDADES.find(([re]) => re.test(sem(nome)))?.[1] || '';
// "Chamamento" no edital pode ser "Credenciamento" no PNCP: contam como iguais
const familia = (m) => (semDisputa(m) ? 'Credenciamento' : m);

/** "018/2026" → { numero: 18, ano: '2026' } */
const numeroAno = (s) => {
  const m = String(s || '').match(/(\d+)\s*[/-]\s*(\d{4})/);
  return m ? { numero: Number(m[1]), ano: m[2] } : null;
};
const mesmoNumero = (a, b) => !!a && !!b && a.numero === b.numero && a.ano === b.ano;

/**
 * Um dos números que o órgão publica no PNCP: "018/2026", "72-2026", "037" (vale o ano da compra), "PRE 109", "PROCESSO
 * LICITATORIO 098" ou "00010226", o código que o sistema de algumas prefeituras dá ao processo 102 de 2026.
 */
function lerNumero(s, ano) {
  const t = sem(s);
  if (/^\d{8}$/.test(t) && t.endsWith(ano.slice(2)) && Number(t.slice(0, 6))) return { numero: Number(t.slice(0, 6)), ano, de: 'processo' };
  const m = t.match(/(\d{1,6})\s*[/-]\s*(\d{4})(?!\d)/) || t.match(/(?<!\d)(\d{1,6})(?!\d)/);
  if (!m || !Number(m[1])) return null;
  const antes = t.slice(0, m.index);
  return { numero: Number(m[1]), ano: m[2] || ano, de: /PROC|\bPRC\b/.test(antes) ? 'processo' : /PREG|\bPR?E\b/.test(antes) ? 'pregao' : '' };
}
/**
 * Qual dos dois é o do pregão e qual é o do processo. Há prefeitura que troca os campos no PNCP, a que repete o do processo
 * nos dois e a que põe os dois no mesmo ("60 | Processo 284"). Todo pregão tem o seu processo, então o número do processo
 * nunca é menor que o do pregão no mesmo ano.
 */
export function numerosDaCompra(numero, processo, ano) {
  const [doPregao, doProcesso] = String(numero ?? '').split('|');
  let [a, b] = [lerNumero(doPregao, ano), lerNumero(processo || doProcesso, ano)];
  const trocados = a?.de === 'processo' || b?.de === 'pregao' || (a && b && !a.de && !b.de && a.ano === b.ano && a.numero > b.numero);
  if (trocados) [a, b] = [b, a];
  if (mesmoNumero(a, b)) a = null;
  const texto = (n) => (n ? `${String(n.numero).padStart(2, '0')}/${n.ano}` : '');
  return { pregao: texto(a), processo: texto(b) };
}

const PORTAIS = [
  [/ammlicita\.org\.br/i, 'AMM Licita'],
  [/licitardigital\.com\.br/i, 'Licitar Digital'],
  [/portaldecompraspublicas\.com\.br/i, 'Portal de Compras Públicas'],
  [/estaleiro\.serpro\.gov\.br|comprasnet/i, 'Compras.gov.br'],
  [/licitanet\.com\.br/i, 'Licitanet'],
];
/** Portal, ID e página da licitação pelo link de origem ("https://app2.ammlicita.org.br/pesquisa/123456") */
export function portalDoLink(link) {
  const url = String(link || '').trim();
  // só serve a página da própria licitação: muito órgão põe só o endereço do site
  const pagina = /^(?:https?:\/\/)?[\w.-]+\/\S*\d{4}/i.test(url) ? url.replace(/^(?!https?:\/\/)/i, 'https://') : '';
  return {
    portal: (pagina && PORTAIS.find(([re]) => re.test(url))?.[1]) || '',
    idPortal: url.match(/(?:ammlicita\.org\.br|licitardigital\.com\.br)\/pesquisa\/(\d{4,7})(?!\d)/i)?.[1] || '',
    link: pagina,
  };
}
/** O endereço da licitação no portal, para abrir com um clique */
export const linkNoPortal = (idPortal, portal) =>
  !/^\d{4,7}$/.test(String(idPortal || ''))
    ? ''
    : portal === 'AMM Licita'
      ? `https://app2.ammlicita.org.br/pesquisa/${idPortal}`
      : portal === 'Licitar Digital'
        ? `https://app2.licitardigital.com.br/pesquisa/${idPortal}`
        : '';

const quando = (s) => {
  const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/);
  // "23:59" é o fim do prazo de credenciamento, não a hora de uma disputa
  return { data: m?.[1] || '', hora: m?.[2] && m[2] !== '23:59' ? m[2] : '' };
};

/** "MUNICIPIO DE UBA" → "Prefeitura Municipal de Ubá" (o nome da cidade vem com os acentos) */
const orgaoDoPncp = (it) =>
  /^(MUNICIPIO|PREFEITURA)/.test(sem(it.orgao_nome)) && it.municipio_nome
    ? `Prefeitura Municipal de ${it.municipio_nome}`
    : tituloOrgao(fixText(it.orgao_nome));
/** O número da compra no Compras.gov.br pelo link dela ("?compra=99976705001902026"), como dadosDoTexto devolve */
function compraNoGov(link) {
  const [, uasg, n, ano] = String(link || '').match(/[?&]compra=(\d{6})\d{2}(\d{5})(\d{4})(?!\d)/) || [];
  return uasg ? `${uasg}-${String(Number(n)).padStart(2, '0')}/${ano}` : '';
}

/** O que interessa de um resultado da busca do PNCP. */
export function compraDaBusca(it) {
  const [, cnpj = '', ano = '', seq = ''] = String(it.item_url || '').match(/(\d{14})\/(\d{4})\/(\d+)/) || [];
  const doAno = String(it.ano || ano);
  return {
    orgao: orgaoDoPncp(it),
    cnpj: cnpj || soDigitos(it.orgao_cnpj),
    ano: ano || String(it.ano || ''),
    seq: seq || String(it.numero_sequencial || ''),
    modalidade: modalidadeDoPncp(it.modalidade_licitacao_nome),
    numero: String(it.numero ?? ''), // como o órgão publicou
    ...numerosDaCompra(it.numero, '', doAno),
    ...quando(it.data_fim_recebimento_propostas || it.data_fim_vigencia),
    ...portalDoLink(it.link_sistema_origem),
    gov: compraNoGov(it.link_sistema_origem),
    objeto: fixText(it.description).replace(/^\[[^\]]{2,60}\]\s*[-–]?\s*/, ''),
    valores: [Number(it.valor_total_estimado)].filter(Boolean),
    cancelada: it.cancelado === true,
    outras: [], // a mesma licitação publicada de novo: { cnpj, ano, seq }
  };
}

export const idDaCompra = (c) => (c ? `${c.cnpj}/${c.ano}/${c.seq}` : '');
const mesmaPublicacao = (a, b) => idDaCompra(a) === idDaCompra(b);
/**
 * É a mesma licitação publicada duas vezes? Acontece quando o sistema da prefeitura publica (com o valor e todos os itens) e o
 * portal também (com o ID): mesmo dia, mesmo objeto e números que não se contradizem.
 */
function mesmaLicitacao(a, b) {
  const objeto = (c) =>
    sem(c.objeto)
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 60);
  // um dos dois pode trazer o número do processo no lugar do número do pregão
  const cabe = (n, c) => !n || n === c.pregao || n === c.processo || !c.pregao || !c.processo;
  const numeros =
    (!a.pregao || !b.pregao || a.pregao === b.pregao || a.pregao === b.processo || a.processo === b.pregao) && cabe(a.processo, b) && cabe(b.processo, a);
  return (
    a.cnpj === b.cnpj &&
    !!a.data &&
    a.data === b.data &&
    familia(a.modalidade) === familia(b.modalidade) &&
    numeros &&
    (!a.idPortal || !b.idPortal || a.idPortal === b.idPortal) &&
    objeto(a) === objeto(b)
  );
}
function unir(a, b) {
  const [c, x] = a.idPortal || !b.idPortal ? [a, b] : [b, a];
  const processo = c.processo || x.processo;
  return {
    ...c,
    processo,
    pregao: c.pregao || (x.pregao === processo ? '' : x.pregao),
    hora: c.hora || x.hora,
    portal: c.portal || x.portal,
    link: c.link || x.link,
    gov: c.gov || x.gov,
    valores: [...new Set([...c.valores, ...x.valores])],
    outras: [...c.outras, ...x.outras, { cnpj: x.cnpj, ano: x.ano, seq: x.seq }],
  };
}
function juntarPublicacoes(compras) {
  const out = [];
  for (const c of compras) {
    const k = out.findIndex((x) => mesmaLicitacao(x, c));
    if (k < 0) out.push(c);
    else out[k] = unir(out[k], c);
  }
  return out;
}

const mesmoValor = (c, totais) => c.valores.some((v) => v > 500 && totais.some((t) => Math.abs(t - v) <= 1));

// palavras que todo objeto de licitação tem: não dizem o que está sendo comprado
const COMUNS = new Set(
  'aquisicao contratacao empresa especializada especializado fornecimento prestacao servico registro preco futura futuro eventual parcelada parcelado atender atendimento necessidade demanda municipal municipio prefeitura camara secretaria setor diversa diverso objeto presente edital anexo termo referencia conforme condicao especificacao quantidade quantitativo estabelecida visando destinado destinada para pelo pela uso material produto item unidade tipo cor medindo minimo minima maximo sobre entre como sera serao deve devera possuir demais instrumento exigencia'.split(
    ' ',
  ),
);
const palavras = (s) =>
  (
    sem(s)
      .toLowerCase()
      .match(/[a-z]{4,}/g) || []
  )
    .map((p) => p.replace(/(?:oes|aes)$/, 'ao').replace(/s$/, ''))
    .filter((p) => p.length > 3 && !COMUNS.has(p));

/**
 * Quanto o objeto da licitação fala dos itens do termo: para cada palavra do objeto, a parte dos itens que a cita ("toner" em 20
 * de 26 itens vale 0,77). Só o começo da descrição conta (o nome do produto): a especificação longa tem palavra de tudo.
 */
export function combinaComItens(objeto, itens) {
  if (!itens.length) return 0;
  const dosItens = itens.map((i) => new Set(palavras(String(i.descricao || '').slice(0, 90))));
  return [...new Set(palavras(objeto))].reduce((s, p) => s + dosItens.filter((d) => d.has(p)).length / itens.length, 0);
}

/**
 * As licitações do órgão que podem ser a do documento, da mais provável para a menos: a do mesmo número (o do processo também
 * serve: há órgão que publica com ele), a de mesmo valor, a da mesma data, as que falam dos itens e as que ainda recebem
 * proposta. Contratação sem disputa (inexigibilidade) só entra quando o documento diz que é uma.
 */
function possiveis(compras, { itens = [], totais = [], pregao = null, processo = null, modalidade = '', data = '', hoje }) {
  return compras
    .filter((c) => c.modalidade && (modalidade ? familia(c.modalidade) === familia(modalidade) : c.modalidade !== 'Inexigibilidade'))
    .map((c) => {
      const pistas = {
        aberta: !!c.data && c.data >= hoje,
        combina: combinaComItens(c.objeto, itens),
        peloNumero: mesmoNumero(numeroAno(c.pregao), pregao),
        peloValor: mesmoValor(c, totais),
      };
      const doProcesso = [c.pregao, c.processo].some((n) => mesmoNumero(numeroAno(n), processo));
      const nota =
        (pistas.peloNumero ? 8 : 0) +
        (doProcesso ? 8 : 0) +
        (pistas.peloValor ? 8 : 0) +
        (data && c.data === data ? 4 : 0) +
        (pistas.combina >= 0.1 ? 2 : 0) +
        (pistas.aberta ? 1 : 0);
      return { ...c, ...pistas, nota };
    })
    .sort((x, y) => y.nota - x.nota || y.combina - x.combina || String(y.data).localeCompare(String(x.data)));
}
/** As que podem ser, para a pessoa escolher. Com o número no documento, só as que têm o mesmo número, valor ou data. */
export function sugerirCompras(compras, o) {
  const anoPassado = Number(o.hoje.slice(0, 4)) - 1;
  return possiveis(compras, o)
    .filter((c) => c.nota >= (o.pregao ? 4 : 1) && (c.aberta || Number(c.ano) >= anoPassado))
    .slice(0, 4);
}

/** A data do PNCP pode ser a do documento? A disputa é adiada (até uns meses), nunca adiantada. */
function dataPossivel(c, data) {
  if (!data || !c.data) return true;
  const dias = (Date.parse(c.data) - Date.parse(data)) / 864e5;
  return dias >= -1 && dias <= 150;
}
/** Uma só, ou a única que ainda não aconteceu (pregão deserto é publicado de novo com o mesmo valor). */
const unica = (xs) => (xs.length === 1 ? xs[0] : xs.filter((c) => c.aberta).length === 1 ? xs.find((c) => c.aberta) : null);

/**
 * A licitação do documento entre as do órgão. O número do processo decide, porque o do pregão engana: há órgão que publica no
 * PNCP com o número do edital, e aí o "74/2026" de lá é outra licitação. Sem o processo no documento (ou no PNCP), vale o
 * número ou o valor total, ao centavo.
 * @param {any[]} compras  de compraDaBusca
 * @param {any} o  o que se sabe do documento (ver possiveis)
 * @param {(c: any) => Promise<any>} detalhe
 * @param {number} [minimo]  nota mínima para conferir o processo (4: mesmo número, valor ou data)
 */
export async function escolherCompra(compras, o, detalhe, minimo = 0) {
  // o documento diz o número da compra no Compras.gov.br: é ela, a não ser que o processo seja outro (número copiado de um modelo)
  const doGov = o.gov && compras.find((c) => c.gov === o.gov);
  if (doGov) {
    const c = { ...doGov, ...(await detalhe(doGov)) };
    if (!o.processo || !c.processo || mesmoNumero(numeroAno(c.processo), o.processo)) return { compra: c, como: 'gov' };
  }
  const fila = possiveis(compras, o).filter((c) => c.nota >= minimo);
  const como = (c) => (c.peloNumero ? 'numero' : c.peloValor ? 'valor' : 'processo');
  const certa = (c) => (c ? { compra: c, como: como(c) } : null);
  const doNumero = fila.filter((c) => c.peloNumero && dataPossivel(c, o.data));
  const peloNumero = () => unica(doNumero.filter((c) => !o.modalidade || c.modalidade === o.modalidade)) || unica(doNumero);
  if (!o.processo) {
    // o mesmo valor com outro número: pode ser a licitação anterior, que deu deserta. Só vale se ainda recebe proposta
    const c = peloNumero() || unica(fila.filter((x) => x.peloValor && (!o.pregao || x.aberta)));
    return c && certa({ ...c, ...(await detalhe(c)) });
  }
  // confere o processo das mais prováveis: a primeira sozinha, quando ela se destaca, e depois de quatro em quatro
  const vistas = [];
  for (let i = 0, quantas = fila[0]?.nota >= 8 && fila[0].nota > (fila[1]?.nota || 0) ? 1 : 4; i < Math.min(fila.length, 12); i += quantas, quantas = 4) {
    const lote = await Promise.all(fila.slice(i, i + quantas).map(async (c) => ({ ...c, ...(await detalhe(c)) })));
    const iguais = lote.filter((c) => mesmoNumero(numeroAno(c.processo), o.processo));
    if (iguais.length) return certa(iguais.find((c) => c.peloNumero) || unica(iguais) || iguais[0]);
    vistas.push(...lote);
  }
  // o termo às vezes traz o processo da requisição, e nem todo órgão publica o processo
  const outra = vistas.find((c) => c.peloNumero && (!c.processo || (o.data && c.data === o.data))) || unica(vistas.filter((c) => c.peloValor));
  return certa(outra);
}

/**
 * Consulta o PNCP. Ele derruba parte das conexões: por isso as várias tentativas.
 * @param {{ orgao?: string, cnpj?: string, gov?: string, modalidade?: string, pregao?: string, processo?: string, data?: string }} dados
 * @param {{ itens?: any[], totais?: number[], fora?: string[], fetchImpl?: typeof fetch, agora?: Date, retries?: number }} [o]
 *   totais: a soma dos itens e o total que o documento informa; fora: licitações que não são ("cnpj/ano/seq")
 * @returns {Promise<{ compra: any, como: '' | 'gov' | 'numero' | 'valor' | 'processo', sugestoes: any[] }>} a licitação certa e por que
 *   é ela, ou as que podem ser (a pessoa escolhe)
 */
export async function procurarNoPncp(dados, { itens = [], totais = [], fora = [], fetchImpl = fetch, agora = new Date(), retries = 5 } = {}) {
  const cnpj = soDigitos(dados.cnpj);
  const [uasg, compraGov] = String(dados.gov || '').split('-');
  let orgao = dados.orgao;
  const nada = { compra: null, como: '', sugestoes: [] };
  if (!cnpj && !uasg && !tipoECidade(orgao)) return nada;
  const buscar = async (q, doOrgao) => {
    const p = new URLSearchParams({ q, tipos_documento: 'edital', ordenacao: '-data', pagina: '1', tam_pagina: '50', status: 'todos' });
    const r = await fetchJson(`${BUSCA}?${p}`, { fetchImpl, retries });
    const compras = (r?.items || []).filter((i) => i?.item_url && doOrgao(i)).map(compraDaBusca);
    return juntarPublicacoes(compras.filter((c) => !c.cancelada && !fora.includes(idDaCompra(c))));
  };
  const doCnpj = (i) => !!cnpj && soDigitos(i.orgao_cnpj).slice(0, 8) === cnpj.slice(0, 8);
  const doGov = (i) => !!uasg && String(i.unidade_codigo) === uasg;
  const detalhe = (c) => detalheDaCompra(c, { fetchImpl, retries: Math.min(3, retries) });
  const pistas = {
    itens,
    totais,
    pregao: numeroAno(dados.pregao),
    processo: numeroAno(dados.processo),
    gov: compraGov && dados.gov,
    modalidade: dados.modalidade,
    data: dados.data,
    hoje: new Date(agora.getTime() - 3 * 3600e3).toISOString().slice(0, 10), // no horário de Brasília
  };

  const doOrgao = (i) => doCnpj(i) || doGov(i) || (!!orgao && mesmoOrgao(i, orgao));
  let compras = [];
  let certa = null;
  /** Mais publicações entram na lista, e as novas são conferidas. */
  const conferir = async (buscas, minimo) => {
    const achadas = (await Promise.all(buscas)).flat();
    const novas = achadas.filter((a, i) => ![...compras, ...achadas.slice(0, i)].some((c) => mesmaPublicacao(a, c)));
    compras = [...compras, ...novas];
    certa = await escolherCompra(novas, pistas, detalhe, minimo);
  };
  // a busca do PNCP entende o código do órgão no Compras.gov.br, e por ele se sabe o nome que o documento não diz
  if (uasg && (compraGov || !tipoECidade(orgao))) {
    await conferir([buscar(uasg, doGov)], pistas.pregao ? 4 : 0);
    orgao ||= compras[0]?.orgao;
  }
  if (!certa && cnpj) await conferir([buscar(cnpj, doCnpj)], pistas.pregao ? 4 : 0);
  const alvo = tipoECidade(orgao);
  // sem o CNPJ, com o de outra empresa que o documento cita ou quando a prefeitura publica com o CNPJ de uma filial: pelo nome
  if (!certa && alvo) {
    const nome = alvo.tipo === 'camara' ? 'camara municipal' : alvo.tipo === 'saae' ? 'saae' : 'municipio';
    await conferir([buscar(`${nome} de ${alvo.cidade.toLowerCase()}`, doOrgao)], pistas.pregao ? 4 : 0);
  }
  if (!certa && pistas.pregao && alvo) {
    // edital mais antigo que as 50 últimas publicações do órgão: pelo número, com e sem os zeros na frente
    const { numero, ano } = pistas.pregao;
    const numeros = [...new Set([`${String(numero).padStart(3, '0')}/${ano}`, `${numero}/${ano}`, compraGov].filter(Boolean))];
    await conferir(
      numeros.map((n) => buscar(`${alvo.cidade.toLowerCase()} ${n}`, doOrgao)),
      4,
    );
    // o órgão publica com outro número, e a data mudou: só o processo diz qual é
    if (!certa && pistas.processo) certa = await escolherCompra(compras, pistas, detalhe);
  }
  if (!certa) return { ...nada, sugestoes: sugerirCompras(compras, pistas) };
  // com o processo conferido, dá para reconhecer a outra publicação que veio com outro número
  const outras = compras.filter((c) => !mesmaPublicacao(c, certa.compra) && mesmaLicitacao(certa.compra, c));
  return { ...nada, ...certa, compra: outras.reduce(unir, certa.compra) };
}

/** O número do processo só vem no detalhe da licitação. Sem resposta, segue com o que a busca trouxe. */
export async function detalheDaCompra(c, { fetchImpl = fetch, retries = 3 } = {}) {
  try {
    const d = await fetchJson(`${COMPRAS}/${c.cnpj}/compras/${c.ano}/${c.seq}`, { fetchImpl, retries });
    if (!d) return c;
    const portal = portalDoLink(d.linkSistemaOrigem);
    const dia = quando(d.dataEncerramentoProposta);
    const { pregao, processo } = numerosDaCompra(d.numeroCompra ?? c.numero, d.processo, String(d.anoCompra || c.ano));
    return {
      ...c,
      processo: processo || c.processo,
      // o número pode ter vindo da outra publicação da mesma licitação
      pregao: pregao || (c.pregao === processo ? '' : c.pregao),
      ...(portal.link ? portal : {}),
      ...(dia.data ? dia : {}),
    };
  } catch {
    return c;
  }
}

/**
 * Os itens publicados no PNCP, no formato dos itens do termo (com o valor de referência, quando não é sigiloso). Licitação
 * publicada duas vezes: vale a lista maior (o portal às vezes publica só os lotes).
 */
export async function itensDaCompra(c, { fetchImpl = fetch, retries = 5 } = {}) {
  const listas = await Promise.all([c, ...(c.outras || [])].map((x) => fetchItensCompra(x, fetchImpl, 10, { retries })));
  return listas
    .reduce((a, b) => (b.length > a.length ? b : a))
    .filter((i) => i.descricao && !/cancelad|anulad|revogad/i.test(i.situacao))
    .map((i) => ({
      lote: '',
      loteNome: '',
      numero: String(i.numero),
      // "12 , ANEL DE VEDACAO": há portal que repete o número do item na descrição
      descricao: i.descricao.replace(new RegExp(`^0*${i.numero}\\s*[,.)–-]\\s*(?=\\D)`), ''),
      unidade: i.unidade.slice(0, 40),
      quantidade: i.quantidade,
      valorUnit: (!i.sigiloso && i.valorUnitarioEstimado) || null,
      valorTotal: (!i.sigiloso && i.valorTotalEstimado) || null,
      marcaRef: '',
      codigo: '',
    }));
}

/**
 * O que a licitação do PNCP preenche na tela. O número e o processo só entram quando faltam (há órgão que publica com outros),
 * e o prazo final de um credenciamento não é data de disputa.
 */
export function dadosDaCompra(c, dados = {}) {
  const semData = semDisputa(c.modalidade);
  return {
    orgao: dados.orgao ? '' : c.orgao || '',
    cnpj: c.cnpj,
    modalidade: c.modalidade,
    pregao: dados.pregao ? '' : c.pregao,
    processo: dados.processo ? '' : c.processo,
    data: semData ? '' : c.data,
    hora: semData ? '' : c.hora,
    portal: c.portal,
    idPortal: c.idPortal,
  };
}
/** A página da licitação no PNCP */
export const linkNoPncp = (c) =>
  c?.cnpj && c.ano && c.seq ? `https://pncp.gov.br/app/editais/${c.cnpj}/${c.ano}/${c.seq}` : 'https://pncp.gov.br/app/editais';
