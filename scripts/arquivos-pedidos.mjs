// Os PDFs dos pedidos (empenho, AF, OF...) vão selados com os lotes de pedidos, para baixar com um clique no número do
// empenho. Quase todo o peso deles é repetido: o brasão e as fontes que o sistema de cada prefeitura põe em todo documento.
// Por isso o PDF vai em pedaços, cortado nos objetos grandes, e cada pedaço entra uma vez só. Na publicação
// (scripts/equipe.mjs publicar) os pedaços voltam a ser o arquivo inteiro, conferido pelo SHA-256 e cifrado com a chave das
// listas (public/prospeccao/arquivos/<id>.bin); o pedido leva o id em "pdf".
//
// No lote: "arquivos": [{ id, pedidos: [ids], pedacos: [marcas, na ordem] }] e "pedacos": { marca: base64 }.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Objeto menor que isto fica junto com o resto do arquivo */
const PEDACO_MINIMO = 6000;
/** PDF maior que isto (digitalização pesada) fica só no e-mail */
export const MAIOR_PDF = 12e6;
/** Num lote cabem até tantos bytes de PDF: o GitHub não aceita arquivo de mais de 100 MB */
export const MAIOR_LOTE = 40e6;

const marca = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 20);
export const idDoArquivo = marca;

/** Corta o PDF nos objetos grandes ("stream ... endstream"); os pedaços, na ordem, são os mesmos bytes */
export function cortarPdf(bytes) {
  const pedacos = [];
  let inicio = 0;
  let i = 0;
  while ((i = bytes.indexOf('stream', i)) >= 0) {
    const dentro = i + 6;
    if (i >= 3 && bytes.toString('latin1', i - 3, i) === 'end') {
      i = dentro;
      continue;
    }
    const fim = bytes.indexOf('endstream', dentro);
    if (fim < 0) break;
    if (fim - dentro >= PEDACO_MINIMO) {
      pedacos.push(bytes.subarray(inicio, dentro), bytes.subarray(dentro, fim));
      inicio = fim;
    }
    i = fim + 9;
  }
  pedacos.push(bytes.subarray(inicio));
  return pedacos;
}

/**
 * @param {{ bytes: Buffer, pedidos: string[] }[]} lista
 * @returns {{ arquivos: { id: string, pedidos: string[], pedacos: string[] }[], pedacos: Record<string, string> }}
 */
export function empacotar(lista) {
  const arquivos = new Map();
  const pedacos = {};
  for (const { bytes, pedidos } of lista) {
    const id = idDoArquivo(bytes);
    const antes = arquivos.get(id);
    if (antes) {
      antes.pedidos = [...new Set([...antes.pedidos, ...pedidos])];
      continue;
    }
    const marcas = cortarPdf(bytes).map((p) => {
      const k = marca(p);
      pedacos[k] ??= p.toString('base64');
      return k;
    });
    arquivos.set(id, { id, pedidos: [...pedidos], pedacos: marcas });
  }
  return { arquivos: [...arquivos.values()], pedacos };
}

/** Divide um pacote grande em lotes de até tantos bytes: um pedaço que já foi num lote não vai de novo nos seguintes */
export function dividirPacote({ arquivos, pedacos }, maximo = 8e6) {
  const lotes = [];
  const foram = new Set();
  let atual = null;
  let peso = 0;
  for (const a of arquivos) {
    const novos = [...new Set(a.pedacos)].filter((k) => !foram.has(k));
    const mais = novos.reduce((s, k) => s + pedacos[k].length, 0);
    if (!atual || (peso && peso + mais > maximo)) {
      atual = { versao: 1, arquivos: [], pedacos: {} };
      peso = 0;
      lotes.push(atual);
    }
    atual.arquivos.push(a);
    for (const k of novos) {
      atual.pedacos[k] = pedacos[k];
      foram.add(k);
    }
    peso += mais;
  }
  return lotes;
}

/** Os PDFs dos pedidos de um lote que estão na pasta: um por arquivo, com os pedidos que saíram dele (até tantos bytes) */
export function arquivosDaPasta(pasta, pedidos, maximo = MAIOR_LOTE) {
  const por = new Map();
  for (const pd of pedidos) {
    const nome = basename(String(pd.email?.arquivo || ''));
    if (/\.pdf$/i.test(nome)) por.set(nome, [...(por.get(nome) || []), pd.id]);
  }
  const lista = [];
  const fora = [];
  let peso = 0;
  for (const [nome, ids] of por) {
    const caminho = join(pasta, nome);
    const tamanho = existsSync(caminho) ? statSync(caminho).size : 0;
    if (!tamanho || tamanho > MAIOR_PDF || peso + tamanho > maximo) {
      fora.push(...ids);
      continue;
    }
    peso += tamanho;
    lista.push({ bytes: readFileSync(caminho), pedidos: ids });
  }
  return { lista, fora };
}

/**
 * Na publicação: tira os PDFs dos lotes abertos (mexe neles) e devolve os arquivos inteiros. O que não conferir com o id fica
 * de fora, e o pedido aparece sem o PDF.
 * @param {any[]} lotes
 * @returns {{ inteiros: { id: string, bytes: Buffer }[], doPedido: Map<string, string> }}  doPedido: id do pedido → id do arquivo
 */
export function tirarArquivos(lotes) {
  const pedacos = new Map();
  const arquivos = new Map();
  const doPedido = new Map();
  for (const l of lotes) {
    for (const [k, v] of Object.entries(l.pedacos || {})) pedacos.set(k, v);
    for (const a of l.arquivos || []) {
      arquivos.set(a.id, a);
      for (const id of a.pedidos || []) doPedido.set(id, a.id);
    }
    delete l.pedacos;
    delete l.arquivos;
  }
  const inteiros = [];
  for (const a of arquivos.values()) {
    if (!/^[0-9a-f]{20}$/.test(a.id) || a.pedacos.some((k) => !pedacos.has(k))) continue;
    const bytes = Buffer.concat(a.pedacos.map((k) => Buffer.from(pedacos.get(k), 'base64')));
    if (idDoArquivo(bytes) === a.id) inteiros.push({ id: a.id, bytes });
  }
  const bons = new Set(inteiros.map((x) => x.id));
  return { inteiros, doPedido: new Map([...doPedido].filter(([, id]) => bons.has(id))) };
}
