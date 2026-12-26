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
// Item sem custo digitado aparece na central com o custo estimado pela pesquisa de antes da licitação (valor de compra da
// planilha de cotação daquele pregão; scripts/pesquisas.mjs e src/lib/privado/ondeComprar.js).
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

const tabelaDe = (arquivo) => {
  const j = JSON.parse(readFileSync(arquivo, 'utf8'));
  return Array.isArray(j) ? j : j.values || j.content?.values || [];
};

async function main() {
  const [cmd, arquivo, origem] = process.argv.slice(2);
  if (!arquivo) throw new Error('uso: node scripts/custos.mjs selar|faltando <valores.json> ...');
  const tabela = tabelaDe(arquivo);
  if (cmd === 'faltando') {
    const leitura = await (await fetch(`${SITE}/privado/leitura.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    const ja = new Set(tabela.slice(1).map((l) => String(l[0] ?? '').trim()));
    const proxima = Math.max(2, tabela.length + 1);
    const linhas = linhasQueFaltam(leitura.resultado?.processos || [], ja, proxima);
    return console.log(JSON.stringify(linhas.length ? { inicio: `'Custos'!A${proxima}`, linhas } : { linhas: [] }));
  }
  if (cmd !== 'selar') throw new Error('use "selar" ou "faltando"');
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
