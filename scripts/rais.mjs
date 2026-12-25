// RAIS (Ministério do Trabalho, microdados públicos de estabelecimentos, PDET): quantos vínculos ativos tem cada
// estabelecimento no fim do ano. O arquivo público não traz o CNPJ; este script guarda os estabelecimentos da Zona da
// Mata com mais de 50 vínculos (cidade, CEP, atividade, natureza jurídica, Simples e vínculos) em rais-zm.json, para o
// Cadastro CNPJ achar a empresa pelo mesmo CEP, atividade e natureza jurídica (scripts/cadastro-cnpj.mjs).
//
//   node scripts/rais.mjs            acha no FTP do PDET o ano mais recente com RAIS_ESTAB_PUB.7z, baixa, extrai e filtra
//   RAIS_ARQUIVO=<arquivo .txt|.7z>  usa um arquivo já baixado (para testar)
//   RAIS_SAIDA=<json>                onde gravar (padrão rais-zm.json)
//
// Roda no GitHub Actions (workflow "RAIS"): o FTP do Ministério não responde por HTTP. O log mostra só contagens.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import readline from 'node:readline';
import { CIDADES_MG } from '../src/data/coordenadasMunicipios.js';
import { microrregiaoDe } from '../src/data/zonaDaMata.js';

const FTP = 'ftp://ftp.mtps.gov.br/pdet/microdados/RAIS/';
const SAIDA = process.env.RAIS_SAIDA || 'rais-zm.json';
/** Mais de 50 vínculos ativos no fim do ano */
export const MINIMO_VINCULOS = 51;

/** Municípios da Zona da Mata pelo código IBGE de 6 dígitos (o da RAIS, sem o dígito verificador) → nome */
export const ZM_IBGE6 = new Map(CIDADES_MG.filter(([nome]) => microrregiaoDe(nome)).map(([nome, cod]) => [String(cod).slice(0, 6), nome]));

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
export const soDigitos = (s, n) =>
  String(s ?? '')
    .replace(/\D/g, '')
    .padStart(n, '0');

/** O separador das colunas: o que mais aparece no cabeçalho (";" nos anos antigos; outros arquivos usam "," ou tab) */
export function separadorDe(cabecalho) {
  return [';', ',', '\t', '|'].reduce((m, c) => (String(cabecalho).split(c).length > String(cabecalho).split(m).length ? c : m), ';');
}

/** Posição de cada coluna que interessa, pelo cabeçalho (os nomes mudam um pouco de um ano para outro) */
export function colunasDaRais(cabecalho) {
  const sep = separadorDe(cabecalho);
  const nomes = cabecalho
    .replace(/^\uFEFF/, '')
    .split(sep)
    .map(norm);
  const achar = (...res) => nomes.findIndex((n) => res.some((re) => re.test(n)));
  return {
    municipio: achar(/^MUNICIPIO( CODIGO)?$/, /^MUNICIPIO\b(?! TRAB)/),
    uf: achar(/^UF( CODIGO)?$/, /^UF\b/),
    cep: achar(/^CEP ESTAB/, /^CEP\b/),
    cnae: achar(/^CNAE 2 0 SUBCLASSE/, /SUBCLASSE/),
    natureza: achar(/^NATUREZA JURIDICA\b/),
    simples: achar(/^IND SIMPLES/, /PARTICIPANTE SIMPLES/),
    vinculos: achar(/^QTD VINCULOS ATIVOS\b/),
    tipo: achar(/^TIPO ESTAB/),
    ativo: achar(/^IND ATIVIDADE ANO/),
    negativa: achar(/^IND RAIS NEGATIVA/),
    sep,
    nomes,
  };
}

/**
 * Lê as linhas da RAIS (com o cabeçalho na primeira) e devolve os estabelecimentos da Zona da Mata com mais de 50
 * vínculos: [município IBGE 6, CEP, CNAE 7 dígitos, natureza jurídica, Simples (1/0), vínculos ativos].
 * @param {AsyncIterable<string> | Iterable<string>} linhas
 */
export async function filtrarRais(linhas) {
  let col = null;
  const lista = [];
  const conta = { linhas: 0, mg: 0, zm: 0, acima: 0 };
  for await (const linha of linhas) {
    if (!col) {
      col = colunasDaRais(linha);
      continue;
    }
    const v = linha.split(col.sep);
    conta.linhas++;
    if (col.uf >= 0 && soDigitos(v[col.uf], 2) !== '31') continue;
    conta.mg++;
    const mun = soDigitos(v[col.municipio], 6);
    if (!ZM_IBGE6.has(mun)) continue;
    conta.zm++;
    if (col.tipo >= 0 && soDigitos(v[col.tipo], 1) !== '1') continue; // só CNPJ (não CEI, CAEPF ou CNO)
    if (col.negativa >= 0 && soDigitos(v[col.negativa], 1) === '1') continue;
    const vinc = Number(String(v[col.vinculos] ?? '').replace(/\D/g, '')) || 0;
    if (vinc < MINIMO_VINCULOS) continue;
    conta.acima++;
    lista.push([
      mun,
      col.cep >= 0 ? soDigitos(v[col.cep], 8) : '',
      col.cnae >= 0 ? soDigitos(v[col.cnae], 7) : '',
      col.natureza >= 0 ? soDigitos(v[col.natureza], 4) : '',
      col.simples >= 0 && soDigitos(v[col.simples], 1) === '1' ? 1 : 0,
      vinc,
    ]);
  }
  return { col, conta, lista };
}

/** Pastas de ano no FTP, da mais nova para a mais velha (o ano fechado antes do parcial) */
function anosNoFtp() {
  const nomes = execFileSync('curl', ['-s', '--max-time', '120', '--list-only', FTP], { encoding: 'utf8' })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^\d{4}(-parcial)?$/i.test(s));
  return nomes.sort((a, b) => b.slice(0, 4).localeCompare(a.slice(0, 4)) || a.length - b.length);
}

function baixar() {
  for (const pasta of anosNoFtp()) {
    const arquivos = execFileSync('curl', ['-s', '--max-time', '120', '--list-only', `${FTP}${pasta}/`], { encoding: 'utf8' }).split(/\r?\n/);
    const estab = arquivos.map((s) => s.trim()).find((s) => /ESTAB.*\.7z$/i.test(s));
    if (!estab) continue;
    console.log(`RAIS: ${pasta}/${estab}`);
    execFileSync('curl', ['-s', '-f', '--retry', '3', '--max-time', '3000', '-o', 'rais-estab.7z', `${FTP}${pasta}/${estab}`], { stdio: 'inherit' });
    return { arquivo: 'rais-estab.7z', ano: pasta, fonte: `${FTP}${pasta}/${estab}` };
  }
  throw new Error('Não achei RAIS_ESTAB_PUB.7z no FTP do PDET');
}

async function main() {
  const t0 = Date.now();
  const origem = process.env.RAIS_ARQUIVO ? { arquivo: process.env.RAIS_ARQUIVO, ano: process.env.RAIS_ANO || '', fonte: 'arquivo local' } : baixar();
  const ehSete = /\.7z$/i.test(origem.arquivo);
  const proc = ehSete ? spawn('7z', ['x', '-so', origem.arquivo], { stdio: ['ignore', 'pipe', 'inherit'] }) : null;
  const entrada = proc ? proc.stdout : fs.createReadStream(origem.arquivo);
  entrada.setEncoding('latin1');
  const { col, conta, lista } = await filtrarRais(readline.createInterface({ input: entrada, crlfDelay: Infinity }));
  const faltam = ['municipio', 'cep', 'cnae', 'natureza', 'vinculos'].filter((k) => col[k] < 0);
  console.log(
    `RAIS: separador ${JSON.stringify(col.sep)}; ${col.nomes.length} colunas (${faltam.length ? `::warning::sem ${faltam.join(', ')}` : 'com município, CEP, CNAE, natureza e vínculos'}): ${col.nomes.join(' | ').slice(0, 900)}`,
  );
  console.log(`RAIS: ${conta.linhas} estabelecimentos; MG ${conta.mg}; Zona da Mata ${conta.zm}; com mais de 50 vínculos ${conta.acima}.`);
  fs.writeFileSync(
    SAIDA,
    JSON.stringify({
      versao: 1,
      ano: origem.ano,
      fonte: origem.fonte,
      geradoEm: new Date().toISOString(),
      minimo: MINIMO_VINCULOS,
      colunas: Object.fromEntries(Object.entries(col).filter(([k]) => k !== 'nomes' && k !== 'sep')),
      contagem: conta,
      estabelecimentos: lista,
    }),
  );
  console.log(`RAIS: ${lista.length} gravados em ${SAIDA} em ${Math.round((Date.now() - t0) / 1000)} s.`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) await main();
