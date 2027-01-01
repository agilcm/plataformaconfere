// O que a Ágil já pesquisou (link, fornecedor, marca e valor de compra de cada item, nas planilhas de cotação) vira a lista
// selada "pesquisas" (dados/privado/pesquisas*.equipe → prospeccao/pesquisas.bin). A central usa para mostrar onde
// comprar cada item ganho e pedido, meses depois da licitação, e a área Planilha de custos para não pesquisar de novo.
// As planilhas são particulares: quem baixa é uma sessão com o conector do Google Drive, para fora do repositório.
//
//   node scripts/pesquisas.mjs vistas
//       data de alteração da última planilha já selada: buscar no Drive só o que mudou depois dela, com
//       fullText contains '"Unitário referência"' and modifiedTime > '<data>'
//   node scripts/pesquisas.mjs selar <pasta> [--lote] [equipe.json|URL]
//       <pasta>/lista.json: [{ "id", "nome", "mod" (modifiedTime) }] e <pasta>/<id>.xlsx de cada uma (Planilha Google
//       exportada em .xlsx). Sem --lote grava a base inteira (pesquisas.equipe); com --lote, um lote do dia só com as
//       abas que mudaram (nada mudou: não grava lote).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';
import { lerXlsxAbas } from '../src/lib/planilhaLeitura.js';
import { pesquisasDaPlanilha, semCopias } from '../src/lib/privado/ondeComprar.js';

const LIDAS = `${PASTA_SELOS}/pesquisas-lidas.json`;

/** Impressão digital do conteúdo da aba (12 letras): diz se mudou (os itens ou as porcentagens), sem dizer o que tem nela. */
export const impressao = (aba) =>
  createHash('sha256')
    .update(JSON.stringify(aba.taxas ? [aba.itens, aba.taxas] : aba.itens))
    .digest('hex')
    .slice(0, 12);

/**
 * As abas que entram no selo: sem as que já foram seladas com o mesmo conteúdo e sem as cópias, cada uma com um id
 * estável (arquivo e nome da aba), para o lote mais novo valer no lugar do antigo.
 * @param {any[]} abas  o que pesquisasDaPlanilha devolve
 * @param {Set<string>} [jaSeladas]  impressões do que já foi selado
 */
export function abasParaSelar(abas, jaSeladas = new Set()) {
  return semCopias(abas.filter((a) => !jaSeladas.has(impressao(a)))).map((a) => ({
    ...a,
    id: `${a.arquivoId}#${a.aba}`,
    ident: { ...a.ident, texto: a.ident.texto.slice(0, 400) },
    itens: a.itens.map((q) => (q.descricao.length > 2000 ? { ...q, descricao: q.descricao.slice(0, 2000) } : q)),
  }));
}

async function main() {
  const args = process.argv.slice(2);
  const lote = args.includes('--lote');
  const [cmd, pasta, origem] = args.filter((a) => a !== '--lote');
  const lidas = existsSync(LIDAS) ? JSON.parse(readFileSync(LIDAS, 'utf8')) : {};
  if (cmd === 'vistas') return console.log(lidas.ate || '');
  if (cmd !== 'selar' || !pasta) throw new Error('uso: node scripts/pesquisas.mjs selar <pasta> [--lote] [equipe.json|URL] | vistas');
  const lista = JSON.parse(readFileSync(`${pasta}/lista.json`, 'utf8'));
  const abas = [];
  const arquivos = [];
  let semArquivo = 0;
  for (const f of lista) {
    const caminho = [`${pasta}/${f.id}.xlsx`, `${pasta}/xlsx/${f.id}.xlsx`].find((c) => existsSync(c));
    if (!caminho) {
      semArquivo++;
      continue;
    }
    const link = `https://docs.google.com/spreadsheets/d/${f.id}/edit`;
    abas.push(...pesquisasDaPlanilha(await lerXlsxAbas(readFileSync(caminho)), { arquivo: f.nome, arquivoId: f.id, link, modificado: f.mod }));
    arquivos.push({ id: f.id, mod: f.mod });
  }
  const falta = semArquivo ? ` Faltou baixar ${semArquivo} da lista: elas não contam como lidas.` : '';
  const jaSeladas = new Set(lote ? lidas.impressoes || [] : []);
  const novas = abasParaSelar(abas, jaSeladas);
  // com planilha faltando, a data não avança: na próxima vez ela aparece de novo na busca
  const ate = semArquivo ? lidas.ate || '' : [lidas.ate || '', ...arquivos.map((a) => a.mod || '')].sort().pop();
  const anotar = (impressoes) => {
    const sobre = 'Planilhas de cotação já seladas: data da última e impressão digital de cada aba (nada do conteúdo).';
    writeFileSync(LIDAS, `${JSON.stringify({ versao: 1, sobre, ate, impressoes }, null, 1)}\n`);
  };
  if (!abas.length || (lote && !novas.length)) {
    // planilha mexida sem mudar a pesquisa: a data avança, para ela não ser baixada de novo todo dia
    if (lote && ate !== (lidas.ate || '')) anotar(lidas.impressoes || []);
    return console.log(`Pesquisas: ${lote ? 'nada mudou nas abas de cotação' : 'nenhuma aba de cotação'}; nada selado.${falta}`);
  }
  const dados = { versao: 1, atualizadoEm: new Date().toISOString(), arquivos, abas: novas };
  const gz = gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 });
  let destino = `${PASTA_SELOS}/pesquisas.equipe`;
  if (lote) {
    const dia = dados.atualizadoEm.slice(0, 10);
    destino = `${PASTA_SELOS}/pesquisas--${dia}.equipe`;
    for (let n = 2; existsSync(destino); n++) destino = `${PASTA_SELOS}/pesquisas--${dia}-${n}.equipe`;
  }
  writeFileSync(destino, selar(gz, await chavePublicaDe(origem)));
  anotar([...new Set([...jaSeladas, ...abas.map(impressao)])].sort());
  // só contagens: este registro pode ser público
  const itens = novas.flatMap((a) => a.itens);
  console.log(
    `Pesquisas: ${novas.length} abas e ${itens.length} itens (${itens.filter((q) => q.link).length} com link) de ${arquivos.length} planilhas, selados em ${destino} (${Math.round(gz.length / 1024)} KB).${falta}`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Pesquisas: ${e.message}`);
    process.exitCode = 1;
  });
