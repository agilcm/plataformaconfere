// Completa os processos da AGIL com o que os termos não trazem: CNPJ do órgão, ID do processo no portal e data da
// sessão do pregão. Fontes (todas públicas): a tabela src/data/orgaosCnpj.json, o cadastro de entes do Tesouro
// (SICONFI: CNPJ de cada município) e o PNCP, com o que já foi achado guardado em src/data/processosPncp.json e no
// cache do Actions. O PNCP às vezes leva um minuto por consulta: cada execução consulta só o que cabe no tempo.
import { readFileSync } from 'node:fs';
import { slug } from '../src/lib/privado/plano.js';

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

/** A compra do processo no PNCP: publicada até 6 meses antes do termo, com o mesmo número de edital ou de processo */
async function buscarCompra(cnpj, p, ate) {
  const ref = Date.parse(p.dataHomologacao || p.dataAdjudicacao || p.dataTermo || '') || Date.now();
  const ini = ymd(ref - 180 * DIA);
  const fim = ymd(Math.min(ref + 5 * DIA, Date.now()));
  const edital = p.edital ? { numero: Number(p.edital.numero), ano: String(p.edital.ano) } : null;
  const processo = /^\d+$/.test(String(p.processo.numero)) ? { numero: Number(p.processo.numero), ano: String(p.processo.ano) } : null;
  for (const mod of MODALIDADES[p.modalidade] || [6, 8, 4]) {
    for (let pagina = 1; pagina <= 4; pagina++) {
      const r = await json(
        `${PNCP}/consulta/v1/contratacoes/publicacao?dataInicial=${ini}&dataFinal=${fim}&codigoModalidadeContratacao=${mod}&cnpj=${soDigitos(cnpj)}&pagina=${pagina}&tamanhoPagina=50`,
        ate,
      );
      const achada = (r?.data || []).find((c) => {
        const pr = numeroDe(c.processo);
        const porProcesso = processo && pr && pr.numero === processo.numero && pr.ano === processo.ano;
        const porEdital = edital && Number(c.numeroCompra) === edital.numero && String(c.anoCompra) === edital.ano;
        return porProcesso || porEdital;
      });
      if (achada) return achada;
      if (!r || pagina >= (r.totalPaginas || 1)) break;
    }
  }
  return null;
}

const resumoCompra = (c) => ({
  ok: true,
  em: new Date().toISOString(),
  id: c.numeroControlePNCP,
  cnpj: formatarCnpj(c.orgaoEntidade?.cnpj),
  ano: c.anoCompra,
  seq: c.sequencialCompra,
  sessao: c.dataEncerramentoProposta || null,
  origem: c.linkSistemaOrigem || '',
});

/**
 * Preenche cnpjOrgao, amm/linkAmm, dataPregao e pncp nos processos (altera a lista).
 * @param {any[]} processos  saída de planejar()
 * @param {{ orgaos?: Record<string, any>, compras?: Record<string, any> }} cache  guardado entre execuções
 */
export async function completarProcessos(processos, cache, { limiteMs = 120_000 } = {}) {
  const ate = Date.now() + limiteMs;
  cache.orgaos ||= {};
  cache.compras = { ...SEMENTE.compras, ...(cache.compras || {}) };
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

  // compra no PNCP: só para quem ainda está sem data do pregão ou sem ID
  for (const p of processos) {
    if (p.cnpjOrgao && (!p.dataPregao || !p.amm) && vencido(cache.compras[p.chave]) && temTempo()) {
      try {
        consultas++;
        const c = await buscarCompra(p.cnpjOrgao, p, ate);
        cache.compras[p.chave] = c ? resumoCompra(c) : { ok: false, em: new Date().toISOString() };
      } catch {
        /* PNCP fora do ar ou lento: tenta na próxima */
      }
    }
    const c = cache.compras[p.chave];
    if (!c?.ok) continue;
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
