// Completa os processos da AGIL com o que os termos não trazem: CNPJ do órgão, ID do processo no portal, data da
// sessão do pregão e o preço unitário estimado de cada lote ganho (o "preço inicial" dos relatórios de desconto).
// Fontes (todas públicas): a tabela src/data/orgaosCnpj.json, o cadastro de entes do Tesouro (SICONFI: CNPJ de cada
// município) e o PNCP, com o que já foi achado guardado em src/data/processosPncp.json e no cache do Actions. O PNCP
// às vezes leva um minuto por consulta: cada execução consulta só o que cabe no tempo.
import { readFileSync } from 'node:fs';
import { slug } from '../src/lib/privado/plano.js';
import { consertarAcentos } from '../src/lib/privado/texto.js';

const ler = (arquivo) => JSON.parse(readFileSync(new URL(arquivo, import.meta.url), 'utf8'));
const MAPA = ler('../src/data/orgaosCnpj.json');
const SEMENTE = ler('../src/data/processosPncp.json');
const PNCP = 'https://pncp.gov.br/api';
const SICONFI = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/entes';
const DIA = 86_400_000;
/** Busca sem resultado é repetida depois deste prazo (o processo pode ser publicado no PNCP mais tarde) */
const REPETIR_EM = 7 * DIA;

const soDigitos = (s) => String(s || '').replace(/\D/g, '');
export const formatarCnpj = (c) => soDigitos(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const sem = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

async function json(url, ate, tentativas = 2) {
  for (let t = 0; ; t++) {
    const resta = ate - Date.now();
    if (resta < 5000) throw new Error('sem tempo');
    try {
      const r = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'agilcm.com.br (licitacoes)' },
        signal: AbortSignal.timeout(Math.min(resta, 90_000)),
      });
      if (r.status === 204) return null;
      if (r.ok) return await r.json();
      if (r.status < 500 && r.status !== 429) return null;
      throw new Error(`respondeu ${r.status}`);
    } catch (e) {
      if (t >= tentativas || Date.now() > ate - 5000) throw e;
      await new Promise((ok) => setTimeout(ok, 1500 * 2 ** t));
    }
  }
}

/** "Prefeitura Municipal de Ubá" -> { tipo: 'prefeitura', cidade: 'UBA' } */
export function tipoECidade(orgao) {
  const s = sem(orgao);
  const m = s.match(/^(PREFEITURA MUNICIPAL|CAMARA MUNICIPAL|SAAE|SERVICO AUTONOMO DE AGUA E ESGOTO)\s+(?:DE |DO |DA |DOS |DAS )?(.+)$/);
  if (!m) return null;
  const tipo = /^PREFEITURA/.test(m[1]) ? 'prefeitura' : /^CAMARA/.test(m[1]) ? 'camara' : 'saae';
  return { tipo, cidade: m[2].replace(/\s*[-/]\s*[A-Z]{2}$/, '').trim() };
}

/** CNPJ do município (a prefeitura) pelo cadastro de entes do Tesouro; em Minas quando houver nome repetido */
export function cnpjDoMunicipio(entes, cidade) {
  const achados = (entes || []).filter((e) => e.esfera === 'M' && sem(e.ente) === sem(cidade));
  const e = achados.find((x) => x.uf === 'MG') || (achados.length === 1 ? achados[0] : null);
  return e?.cnpj ? formatarCnpj(e.cnpj) : null;
}

/** O órgão do PNCP é o mesmo do termo? (o PNCP chama a prefeitura de "MUNICIPIO DE ...") */
function mesmoOrgao(item, orgao) {
  const alvo = tipoECidade(orgao);
  const nome = sem(item.orgao_nome || '');
  if (!alvo) return nome === sem(orgao);
  if (item.municipio_nome && sem(item.municipio_nome) !== alvo.cidade) return false;
  if (alvo.tipo === 'prefeitura') return /^(MUNICIPIO|PREFEITURA)/.test(nome) && nome.endsWith(alvo.cidade);
  if (alvo.tipo === 'camara') return /^CAMARA/.test(nome) && nome.endsWith(alvo.cidade);
  return /^(SAAE|SERVICO AUTONOMO)/.test(nome) && nome.endsWith(alvo.cidade);
}

/** CNPJ de câmara ou autarquia pela busca do PNCP (editais publicados pelo órgão) */
async function buscarCnpj(orgao, ate) {
  const r = await json(`${PNCP}/search/?q=${encodeURIComponent(orgao)}&tipos_documento=edital&pagina=1&tam_pagina=20&status=todos`, ate);
  const item = (r?.items || []).find((i) => mesmoOrgao(i, orgao));
  return item ? formatarCnpj(item.orgao_cnpj) : null;
}

const MODALIDADES = { Pregão: [6, 7], Dispensa: [8], Concorrência: [4, 5], Credenciamento: [12], Inexigibilidade: [9] };
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
const numeroDe = (s) => {
  const m = String(s || '').match(/(\d+)\s*\/\s*(\d{4})/);
  return m ? { numero: Number(m[1]), ano: m[2] } : null;
};

/**
 * Quanto uma compra do PNCP parece ser o processo: 3 = o link de origem é o do processo no portal (o ID da AMM Licita /
 * Licitar Digital); 2 = mesmo número de processo e de edital; 1 = só um dos dois; 0 = outra compra. O número do edital pode
 * vir com texto depois e o do processo dentro dele ("20 | Processo 86").
 */
export function notaDaCompra(c, p) {
  if (p.amm && new RegExp(`/pesquisa/${p.amm}(?!\\d)`).test(c.linkSistemaOrigem || '')) return 3;
  const edital = p.edital ? { numero: Number(p.edital.numero), ano: String(p.edital.ano) } : null;
  const processo = /^\d+$/.test(String(p.processo?.numero)) ? { numero: Number(p.processo.numero), ano: String(p.processo.ano) } : null;
  const nc = String(c.numeroCompra || '');
  const ano = String(c.anoCompra);
  const pr = numeroDe(c.processo);
  const procNoNumero = nc.match(/processo\D{0,4}(\d+)/i)?.[1];
  const porProcesso =
    !!processo &&
    ((pr && pr.numero === processo.numero && pr.ano === processo.ano) ||
      (procNoNumero != null && Number(procNoNumero) === processo.numero && ano === processo.ano));
  const porEdital = !!edital && parseInt(nc, 10) === edital.numero && ano === edital.ano;
  return porProcesso && porEdital ? 2 : porProcesso || porEdital ? 1 : 0;
}

/**
 * As compras do PNCP que podem ser o processo, da mais provável para a menos: publicadas nos 6 meses antes do termo ou,
 * sem nada aí, no ano depois dele (há órgão que só publica no PNCP depois da homologação).
 */
async function buscarCompras(cnpj, p, ate) {
  const ref = Date.parse(p.dataHomologacao || p.dataAdjudicacao || p.dataTermo || '') || Date.now();
  const janelas = [
    [ref - 180 * DIA, Math.min(ref + 5 * DIA, Date.now())],
    [ref + 5 * DIA, Math.min(ref + 365 * DIA, Date.now())],
  ].filter(([a, b]) => b > a);
  for (const [a, b] of janelas) {
    const achadas = [];
    const doPortal = () => achadas.some((x) => x.nota === 3);
    for (const mod of MODALIDADES[p.modalidade] || [6, 8, 4]) {
      for (let pagina = 1; pagina <= 6; pagina++) {
        const r = await json(
          `${PNCP}/consulta/v1/contratacoes/publicacao?dataInicial=${ymd(a)}&dataFinal=${ymd(b)}&codigoModalidadeContratacao=${mod}&cnpj=${soDigitos(cnpj)}&pagina=${pagina}&tamanhoPagina=50`,
          ate,
        );
        for (const c of r?.data || []) {
          const nota = notaDaCompra(c, p);
          if (nota) achadas.push({ c, nota });
        }
        if (doPortal() || !r || pagina >= (r.totalPaginas || 1)) break;
      }
      if (doPortal()) break;
    }
    if (achadas.length) return achadas.sort((x, y) => y.nota - x.nota).map((x) => x.c);
  }
  return [];
}

const palavras = (s) =>
  sem(consertarAcentos(String(s || '')))
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => /[A-Z]{3}/.test(w));

/**
 * Quanto das primeiras palavras da descrição do termo aparece na descrição do PNCP (0 a 1). Só palavras (sem números): o
 * termo às vezes traz o cabeçalho da página colado na descrição ("CNPJ:18.128.249/0001-42 - tel: (032) ...").
 */
export function parecido(a, b) {
  const pa = [...new Set(palavras(a))].slice(0, 8);
  if (!pa.length) return 0;
  const pb = new Set(palavras(b));
  return pa.filter((w) => pb.has(w)).length / pa.length;
}

/**
 * Preço unitário estimado de cada lote da AGIL, pelos itens da compra no PNCP. O lote do termo é o número do item no
 * PNCP: vale com a mesma quantidade e descrição parecida; sem isso, o item de mesma quantidade com a descrição mais
 * parecida (só se não houver empate).
 * @param {{ itens?: any[], estimadoAgil?: number | null }} p  processo (itens do termo)
 * @param {{ numero: number, descricao: string, quantidade: number, valorUnitarioEstimado: number }[]} itensPncp
 * @returns {{ estimados: Record<string, number>, conferido: boolean }}  conferido: a soma de estimado × quantidade bate
 *   com o estimado da AGIL no quadro "Resumo" do termo
 */
export function estimadosDosItens(p, itensPncp) {
  const porNumero = new Map(itensPncp.map((i) => [Number(i.numero), i]));
  const estimados = {};
  let soma = 0;
  let todos = (p.itens || []).length > 0;
  for (const it of p.itens || []) {
    const q = Number(it.quantidade);
    const serve = (i) => i && i.valorUnitarioEstimado > 0 && Number.isFinite(q) && Math.abs(Number(i.quantidade) - q) < 0.001;
    let achado = porNumero.get(Number(it.lote));
    if (!(serve(achado) && parecido(it.descricao, achado.descricao) >= 0.35)) {
      const candidatos = itensPncp
        .filter(serve)
        .map((i) => ({ i, nota: parecido(it.descricao, i.descricao) }))
        .filter((c) => c.nota >= 0.6)
        .sort((a, b) => b.nota - a.nota);
      achado = candidatos.length && (candidatos.length === 1 || candidatos[0].nota > candidatos[1].nota) ? candidatos[0].i : null;
    }
    if (!achado) {
      todos = false;
      continue;
    }
    estimados[String(it.lote)] = achado.valorUnitarioEstimado;
    soma += achado.valorUnitarioEstimado * q;
  }
  const alvo = Number(p.estimadoAgil);
  return { estimados, conferido: todos && alvo > 0 && Math.abs(soma - alvo) <= Math.max(0.05, alvo * 0.002) };
}

/** Itens da compra no PNCP (número, descrição, quantidade e preço unitário estimado) */
async function itensDaCompra(c, ate) {
  const itens = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await json(`${PNCP}/pncp/v1/orgaos/${soDigitos(c.cnpj)}/compras/${c.ano}/${c.seq}/itens?pagina=${pagina}&tamanhoPagina=100`, ate);
    const arr = Array.isArray(r) ? r : [];
    for (const i of arr)
      itens.push({
        numero: i.numeroItem,
        descricao: i.descricao || '',
        quantidade: Number(i.quantidade),
        valorUnitarioEstimado: Number(i.valorUnitarioEstimado) || 0,
      });
    if (arr.length < 100) break;
  }
  return itens;
}

const resumoCompra = (c) => ({
  ok: true,
  em: new Date().toISOString(),
  id: c.numeroControlePNCP,
  cnpj: formatarCnpj(c.orgaoEntidade?.cnpj),
  ano: c.anoCompra,
  seq: c.sequencialCompra,
  sessao: c.dataEncerramentoProposta || null,
  origem: String(c.linkSistemaOrigem || '').trim(),
});

/**
 * Entre as candidatas, a compra do processo. Na licitação ganha, confere pelos itens: vale a que tem o link do processo
 * no portal ou cujos lotes batem com o termo (a soma conferida; sem isso, a que casar mais lotes). Número de processo
 * igual não basta: há órgão que repete o número em outra compra. Sem itens para conferir, vale a mais provável.
 */
async function escolherCompra(p, candidatas, ganha, ate) {
  const agora = () => new Date().toISOString();
  if (!candidatas.length) return { ok: false, em: agora() };
  if (!ganha) return resumoCompra(candidatas[0]);
  let melhor = null;
  for (const c of candidatas.slice(0, 4)) {
    const r = resumoCompra(c);
    const e = estimadosDosItens(p, await itensDaCompra(r, ate));
    const escolha = { ...r, ...e, emItens: agora() };
    if (e.conferido || notaDaCompra(c, p) === 3) return escolha;
    if (Object.keys(e.estimados).length > Object.keys(melhor?.estimados || {}).length) melhor = escolha;
  }
  return melhor || { ok: false, em: agora() };
}

/**
 * Preenche cnpjOrgao, amm/linkAmm, dataPregao e pncp nos processos (altera a lista).
 * @param {any[]} processos  saída de planejar()
 * @param {{ orgaos?: Record<string, any>, compras?: Record<string, any> }} cache  guardado entre execuções
 */
export async function completarProcessos(processos, cache, { limiteMs = 120_000 } = {}) {
  const ate = Date.now() + limiteMs;
  cache.orgaos ||= {};
  // o que já está no repositório vale junto com o cache (o cache não apaga os estimados guardados lá)
  const compras = { ...(cache.compras || {}) };
  for (const [k, s] of Object.entries(SEMENTE.compras)) {
    const c = compras[k];
    compras[k] = !c?.ok ? s : { ...s, ...c, ...(c.estimados ? {} : { estimados: s.estimados, conferido: s.conferido, emItens: s.emItens }) };
  }
  cache.compras = compras;
  let consultas = 0;
  const vencido = (x) => !x || (!x.ok && Date.now() - Date.parse(x.em || 0) > REPETIR_EM);
  const temTempo = () => Date.now() < ate - 10_000;

  // CNPJ: tabela, cadastro de entes do Tesouro (prefeituras) e PNCP (câmaras e autarquias)
  const semCnpj = processos.filter((p) => !p.cnpjOrgao && !MAPA[slug(p.orgao)] && !cache.orgaos[slug(p.orgao)]?.cnpj);
  let entes = null;
  if (semCnpj.some((p) => tipoECidade(p.orgao)?.tipo === 'prefeitura') && temTempo()) {
    try {
      consultas++;
      entes = (await json(SICONFI, Math.min(ate, Date.now() + 60_000)))?.items || null;
    } catch {
      /* Tesouro fora do ar: tenta na próxima */
    }
  }
  for (const p of processos) {
    const k = slug(p.orgao);
    if (!p.cnpjOrgao && MAPA[k]) p.cnpjOrgao = MAPA[k];
    const tc = tipoECidade(p.orgao);
    if (!p.cnpjOrgao && !cache.orgaos[k]?.cnpj && entes && tc?.tipo === 'prefeitura') {
      const cnpj = cnpjDoMunicipio(entes, tc.cidade);
      if (cnpj) cache.orgaos[k] = { ok: true, cnpj, em: new Date().toISOString(), fonte: 'siconfi' };
    }
    if (!p.cnpjOrgao && vencido(cache.orgaos[k]) && temTempo()) {
      try {
        consultas++;
        const cnpj = await buscarCnpj(p.orgao, ate);
        cache.orgaos[k] = { ok: !!cnpj, cnpj, em: new Date().toISOString(), fonte: 'pncp' };
      } catch {
        /* PNCP fora do ar ou lento: tenta na próxima */
      }
    }
    if (!p.cnpjOrgao && cache.orgaos[k]?.cnpj) p.cnpjOrgao = cache.orgaos[k].cnpj;
  }

  // compra no PNCP: para quem está sem data do pregão ou sem ID e para as homologadas (preço estimado dos lotes)
  for (const p of processos) {
    const ganha = p.situacao === 'homologado' && (p.itens || []).length > 0;
    if (p.cnpjOrgao && (!p.dataPregao || !p.amm || ganha) && vencido(cache.compras[p.chave]) && temTempo()) {
      try {
        consultas++;
        cache.compras[p.chave] = await escolherCompra(p, await buscarCompras(p.cnpjOrgao, p, ate), ganha, ate);
      } catch {
        /* PNCP fora do ar ou lento: tenta na próxima */
      }
    }
    const c = cache.compras[p.chave];
    if (!c?.ok) continue;
    // estimado de cada lote: lido uma vez; relido em 7 dias se algum lote do termo ficou sem
    const faltaLote = (p.itens || []).some((it) => c.estimados?.[String(it.lote)] == null);
    const reler = !c.estimados || (faltaLote && Date.now() - Date.parse(c.emItens || 0) > REPETIR_EM);
    if (ganha && reler && temTempo()) {
      try {
        consultas++;
        const itens = await itensDaCompra(c, ate);
        Object.assign(c, estimadosDosItens(p, itens), { emItens: new Date().toISOString() });
      } catch {
        /* PNCP fora do ar ou lento: tenta na próxima */
      }
    }
    for (const it of p.itens || []) {
      const e = c.estimados?.[String(it.lote)];
      if (e != null) it.estimado = e;
    }
    if (c.estimados) p.estimadosConferidos = !!c.conferido;
    p.pncp = { id: c.id, link: `https://pncp.gov.br/app/editais/${soDigitos(c.cnpj)}/${c.ano}/${c.seq}` };
    if (!p.dataPregao && c.sessao) p.dataPregao = c.sessao.slice(0, 16);
    const amm = String(c.origem).match(/ammlicita\.org\.br\/pesquisa\/(\d+)/i)?.[1];
    if (!p.amm && amm) {
      p.amm = amm;
      p.linkAmm = `https://app2.ammlicita.org.br/pesquisa/${amm}`;
    }
    if (!p.linkAmm && c.origem) p.linkSistema = c.origem;
  }
  return { consultas };
}
