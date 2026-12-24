// Análise de cada arquivo da pasta de licitações. A mesma no GitHub Actions (scripts/privado-dados.mjs) e no
// navegador (organizar.ts), para os dois chegarem ao mesmo resultado.
import { linhasDoPdf } from './pdfTexto.js';
import { pelaNome } from './plano.js';
import { AGIL_CNPJ_RAIZ, classificar, lerAta, lerHabilitados, lerTermo } from './termo.js';

/** Suba este número quando o leitor mudar: os PDFs são lidos de novo (no Actions e no navegador). */
export const VERSAO_LEITOR = 2;

/**
 * Análise que não precisa baixar o arquivo: atas de propostas (grandes e sem dado que a central use) e o que não é PDF.
 * @returns {object | null}  null quando é preciso baixar e ler
 */
export function analiseSemBaixar(nome, mimeType) {
  if (pelaNome(nome)?.tipo === 'propostas') return { v: VERSAO_LEITOR, tipo: 'propostas' };
  if (!(mimeType === 'application/pdf' || /\.pdf$/i.test(String(nome || '')))) return { v: VERSAO_LEITOR, tipo: 'nao-pdf' };
  return null;
}

/**
 * Tipo do documento e os dados que interessam: termo (homologação/adjudicação), fornecedores habilitados ou ata.
 * @param {any} lib  pdf.js
 * @param {Uint8Array} bytes
 */
export async function analisarPdf(lib, bytes, { cnpjRaiz = AGIL_CNPJ_RAIZ } = {}) {
  // o pdf.js toma posse do buffer: cada leitura recebe uma cópia
  const inicio = await linhasDoPdf(lib, bytes.slice(), { maxPaginas: 2 });
  if (!inicio.linhas.length) return { v: VERSAO_LEITOR, tipo: 'ilegivel' };
  const tipo = classificar(inicio.linhas);
  const tudo = async () => (inicio.paginas > 2 ? (await linhasDoPdf(lib, bytes.slice())).linhas : inicio.linhas);
  if (tipo === 'homologacao' || tipo === 'adjudicacao') return { v: VERSAO_LEITOR, tipo, termo: lerTermo(await tudo(), { cnpjRaiz }) };
  if (tipo === 'habilitados') return { v: VERSAO_LEITOR, tipo, habilitados: lerHabilitados(await tudo(), { cnpjRaiz }) };
  if (tipo === 'ata') return { v: VERSAO_LEITOR, tipo, ata: lerAta(inicio.linhas) };
  if (tipo === 'propostas') return { v: VERSAO_LEITOR, tipo };
  return { v: VERSAO_LEITOR, tipo: 'outro' };
}
