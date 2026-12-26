// Custos dos itens ganhos: a planilha Google "Custos dos itens ganhos (Ágil)" (no Drive do Allan, privada) vira a lista
// selada para a equipe (dados/privado/custos.equipe → prospeccao/custos.bin), que a central usa para mostrar a margem
// e o lucro de cada pregão e avisar quando o custo passou do preço da ata (reequilíbrio). Quem lê a planilha é o
// monitor de e-mail (conector do Google Sheets, get_values na aba Custos) e passa os valores para este script.
//
//   node scripts/custos.mjs selar <valores.json> [equipe.json|URL]
//       valores.json: o que o get_values devolveu (o objeto com "values" ou só a tabela). Sela os custos preenchidos;
//       se nada mudou desde a última vez, não sela de novo (dados/privado/custos-lidos.json guarda só um hash).
//   node scripts/custos.mjs faltando <valores.json>
//       os itens das licitações homologadas (valendo ou vencidas) que ainda não estão na planilha, no formato para
//       escrever na aba Custos
//       (update_formulas a partir da célula que sai em "inicio"); nada faltando: { "linhas": [] }
//   node scripts/custos.mjs do-pregao <valores.json> <planilha-do-pregao.json> [AAAA-MM-DD]
//       planilha-do-pregao.json: o get_values da planilha de custos do pregão (a da área Planilha de custos, com
//       "Pregão: N/AAAA" e "Órgão: ..." na primeira linha). Quando esse pregão já está homologado na central, devolve
//       as células da aba Custos para preencher com o VALOR DE COMPRA, a marca/link e a data (só onde o custo está vazio):
//       { "pregao", "orgao", "chave", "atualizacoes": [{ "celula": "'Custos'!I12", "valor": 7.2 }, ...], "semPar": [...] }
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';
import { consertarAcentos } from '../src/lib/privado/texto.js';

const LIDOS = `${PASTA_SELOS}/custos-lidos.json`;
const SITE = process.env.SITE_URL || 'https://www.agilcm.com.br';
const sem = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** "R$ 1.234,56", "1234,56", "1,5" e "12.5" viram número; vazio vira null */
export function numeroBr(s) {
  let t = String(s ?? '')
    .replace(/[^\d,.-]/g, '')
    .trim();
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
/** "24/12/2026" → "2026-12-24" */
const dataIso = (s) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s ?? '').trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
};

/**
 * Custos preenchidos na planilha.
 * @param {string[][]} tabela  a primeira linha é o cabeçalho
 * @returns {{ chave: string, custo: number, fornecedor?: string, data?: string }[]}
 */
export function custosDaTabela(tabela) {
  const [cab = [], ...linhas] = tabela || [];
  const col = (re) => cab.findIndex((c) => re.test(sem(c)));
  const iChave = col(/^chave/);
  const iCusto = col(/^custo/);
  const iForn = col(/^fornecedor/);
  const iData = col(/^data/);
  if (iChave < 0 || iCusto < 0) throw new Error('a planilha precisa das colunas "Chave" e "Custo unitário"');
  const out = [];
  for (const l of linhas) {
    const chave = String(l[iChave] ?? '').trim();
    const custo = numeroBr(l[iCusto]);
    if (!/^[a-z0-9-]+\|\d+\|\d{4}\|.+$/.test(chave) || !(custo > 0)) continue;
    const forn =
      iForn >= 0
        ? String(l[iForn] ?? '')
            .trim()
            .slice(0, 80)
        : '';
    const data = iData >= 0 ? dataIso(l[iData]) : '';
    out.push({ chave, custo: Math.round(custo * 10000) / 10000, ...(forn ? { fornecedor: forn } : {}), ...(data ? { data } : {}) });
  }
  return out.sort((a, b) => a.chave.localeCompare(b.chave));
}

/**
 * Linhas para a aba Custos: os itens das licitações homologadas que ainda não estão lá (fórmulas com ";", a planilha é
 * pt-BR). Entram as atas vencidas também: o lucro de cada pregão fica completo.
 * @param {any[]} processos  privado/leitura.json → resultado.processos
 * @param {Set<string>} ja  chaves que a planilha já tem
 * @param {number} proxima  número da próxima linha livre
 */
export function linhasQueFaltam(processos, ja, proxima) {
  const linhas = [];
  for (const p of processos.filter((x) => x.situacao === 'homologado'))
    for (const it of p.itens || []) {
      const chave = `${p.chave}|${it.lote ?? ''}`;
      if (ja.has(chave) || it.unitario == null) continue;
      const i = proxima + linhas.length;
      const desc = consertarAcentos(
        String(it.descricao || '')
          .replace(/\s+/g, ' ')
          .trim(),
      );
      const curta = desc.length > 110 ? `${desc.slice(0, 107)}...` : desc;
      linhas.push([
        `'${chave}`,
        p.orgao,
        `'${Number(p.processo?.numero) || p.processo?.numero}/${p.processo?.ano}`,
        Number(it.lote) || `'${it.lote ?? ''}`,
        /^[=+\-@]/.test(curta) ? `'${curta}` : curta,
        it.medida || '',
        it.quantidade,
        it.unitario,
        null,
        null,
        null,
        `=IF(OR(I${i}="";H${i}=0);"";(H${i}-I${i})/H${i})`,
        `=IF(I${i}="";"";(H${i}-I${i})*G${i})`,
      ]);
    }
  return linhas;
}

const letraDe = (i) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** Palavras do começo da descrição (para conferir que o item da planilha do pregão é o mesmo item ganho). */
const palavras = (s) =>
  sem(s)
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w))
    .slice(0, 6);

/**
 * Custos da planilha do pregão para a aba Custos: o pregão (edital) e o órgão da planilha acham o processo homologado
 * na central; cada item ganho recebe o VALOR DE COMPRA do item de mesmo número na planilha (conferindo a descrição).
 * Nunca escreve por cima de um custo já preenchido.
 * @param {string[][]} custos  aba Custos (cabeçalho na primeira linha)
 * @param {string[][]} planilha  planilha de custos do pregão
 * @param {any[]} processos  privado/leitura.json → resultado.processos
 * @param {string} [hoje]  AAAA-MM-DD da cotação
 */
export function custosDoPregao(custos, planilha, processos, hoje = new Date().toISOString().slice(0, 10)) {
  const topo = (planilha || [])
    .slice(0, 3)
    .flat()
    .map((c) => String(c ?? ''));
  const achar = (re) => topo.map((c) => c.match(re)).find(Boolean);
  const mp = achar(/preg[aã]o:?\s*(?:n[º°o.]*\s*)?(\d{1,4})\s*[/-]\s*(\d{4})/i);
  const orgao = (achar(/^[oó]rg[aã]o:\s*(.+)$/i)?.[1] || '').trim();
  if (!mp) return { erro: 'a planilha não tem "Pregão: N/AAAA" na primeira linha' };
  const [numero, ano] = [String(Number(mp[1])), mp[2]];
  const cidade = (o) =>
    sem(o)
      .replace(/^(prefeitura|camara) municipal de |^municipio de /, '')
      .trim();
  const candidatos = (processos || []).filter(
    (p) =>
      p.situacao === 'homologado' &&
      String(Number(p.edital?.numero)) === numero &&
      String(p.edital?.ano) === ano &&
      (!orgao || sem(p.orgao) === sem(orgao) || cidade(p.orgao) === cidade(orgao)),
  );
  const pregao = `${numero.padStart(2, '0')}/${ano}`;
  if (!candidatos.length) return { pregao, orgao, erro: `o Pregão ${pregao}${orgao ? ` (${orgao})` : ''} ainda não está homologado para a Ágil na central` };
  // cabeçalho da planilha do pregão
  const iCab = planilha.findIndex((l) => (l || []).some((c) => /^valor de compra/.test(sem(c))));
  if (iCab < 0) return { pregao, orgao, erro: 'a planilha do pregão não tem a coluna "VALOR DE COMPRA"' };
  const cab = planilha[iCab].map((c) => sem(c));
  const col = (re) => cab.findIndex((c) => re.test(c));
  const [cNum, cDesc, cMarca, cRef, cCompra] = [
    col(/^numero do lote|^item$/),
    col(/^descricao do item/),
    col(/^marca$/),
    col(/^referencia$/),
    col(/^valor de compra/),
  ];
  const daPlanilha = new Map();
  for (const l of planilha.slice(iCab + 1)) {
    const compra = numeroBr(l[cCompra]);
    const n = String(Number(String(l[cNum] ?? '').trim()));
    if (!(compra > 0) || n === 'NaN') continue;
    daPlanilha.set(n, {
      descricao: String(l[cDesc] ?? ''),
      compra: Math.round(compra * 10000) / 10000,
      fornecedor: [l[cMarca], l[cRef]]
        .map((x) => String(x ?? '').trim())
        .filter((x) => x && !/^link do produto$/i.test(x))
        .join(' · ')
        .slice(0, 80),
    });
  }
  // colunas da aba Custos
  const cabC = (custos[0] || []).map((c) => sem(c));
  const colC = (re) => cabC.findIndex((c) => re.test(c));
  const [iChave, iCusto, iForn, iData, iDesc] = [colC(/^chave/), colC(/^custo/), colC(/^fornecedor/), colC(/^data/), colC(/^descricao/)];
  if (iChave < 0 || iCusto < 0) return { pregao, orgao, erro: 'a aba Custos precisa das colunas "Chave" e "Custo unitário"' };
  const dataBr = hoje.split('-').reverse().join('/');
  const atualizacoes = [];
  const semPar = [];
  for (const p of candidatos)
    custos.forEach((l, i) => {
      if (i === 0) return;
      const chave = String(l[iChave] ?? '').trim();
      if (!chave.startsWith(`${p.chave}|`) || numeroBr(l[iCusto]) > 0) return;
      const lote = String(Number(chave.split('|').pop()));
      const it = daPlanilha.get(lote);
      const desc = iDesc >= 0 ? String(l[iDesc] ?? '') : '';
      if (!it) return void semPar.push(`item ${lote}: sem valor de compra na planilha do pregão`);
      // mesmo número, outro produto (a numeração do sistema às vezes difere da do termo): não preenche
      const a = palavras(desc);
      const b = new Set(palavras(it.descricao));
      if (a.length && b.size && !a.slice(0, 3).some((w) => b.has(w))) return void semPar.push(`item ${lote}: a descrição não confere (${desc.slice(0, 40)})`);
      const linha = i + 1;
      atualizacoes.push({ celula: `'Custos'!${letraDe(iCusto)}${linha}`, valor: it.compra });
      if (iForn >= 0 && it.fornecedor && !String(l[iForn] ?? '').trim())
        atualizacoes.push({ celula: `'Custos'!${letraDe(iForn)}${linha}`, valor: it.fornecedor });
      if (iData >= 0 && !String(l[iData] ?? '').trim()) atualizacoes.push({ celula: `'Custos'!${letraDe(iData)}${linha}`, valor: dataBr });
    });
  return { pregao, orgao, chave: candidatos.map((p) => p.chave).join(', '), atualizacoes, semPar };
}

const tabelaDe = (arquivo) => {
  const j = JSON.parse(readFileSync(arquivo, 'utf8'));
  return Array.isArray(j) ? j : j.values || j.content?.values || [];
};

async function main() {
  const [cmd, arquivo, origem] = process.argv.slice(2);
  if (!arquivo) throw new Error('uso: node scripts/custos.mjs selar|faltando|do-pregao <valores.json> ...');
  const tabela = tabelaDe(arquivo);
  if (cmd === 'do-pregao') {
    if (!origem) throw new Error('uso: node scripts/custos.mjs do-pregao <valores.json> <planilha-do-pregao.json> [AAAA-MM-DD]');
    const leitura = await (await fetch(`${SITE}/privado/leitura.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    const hoje = process.argv[5] || new Date().toISOString().slice(0, 10);
    return console.log(JSON.stringify(custosDoPregao(tabela, tabelaDe(origem), leitura.resultado?.processos || [], hoje)));
  }
  if (cmd === 'faltando') {
    const leitura = await (await fetch(`${SITE}/privado/leitura.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    const ja = new Set(tabela.slice(1).map((l) => String(l[0] ?? '').trim()));
    const proxima = Math.max(2, tabela.length + 1);
    const linhas = linhasQueFaltam(leitura.resultado?.processos || [], ja, proxima);
    return console.log(JSON.stringify(linhas.length ? { inicio: `'Custos'!A${proxima}`, linhas } : { linhas: [] }));
  }
  if (cmd !== 'selar') throw new Error('use "selar", "faltando" ou "do-pregao"');
  const itens = custosDaTabela(tabela);
  const hash = createHash('sha256').update(JSON.stringify(itens)).digest('hex');
  const antes = existsSync(LIDOS) ? JSON.parse(readFileSync(LIDOS, 'utf8')) : {};
  if (antes.hash === hash) return console.log(`Custos: ${itens.length} itens com custo, sem mudança desde ${antes.em}.`);
  const dados = { versao: 1, atualizadoEm: new Date().toISOString(), itens };
  writeFileSync(`${PASTA_SELOS}/custos.equipe`, selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), await chavePublicaDe(origem)));
  writeFileSync(
    LIDOS,
    `${JSON.stringify({ versao: 1, sobre: 'Hash dos custos já selados (nada do conteúdo).', hash, em: dados.atualizadoEm.slice(0, 10) }, null, 1)}\n`,
  );
  console.log(`Custos: ${itens.length} itens com custo selados em ${PASTA_SELOS}/custos.equipe.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Custos: ${e.message}`);
    process.exitCode = 1;
  });
