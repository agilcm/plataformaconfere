// Os PDFs dos pedidos (empenho, AF, OF...) e das notas (DANFE) vão selados com os lotes deles, para baixar com um clique no
// número. Quase todo o peso é repetido: o brasão e as fontes que o sistema de cada prefeitura põe em todo documento.
// Por isso o PDF vai em pedaços, cortado nos objetos grandes, e cada pedaço entra uma vez só. Na publicação
// (scripts/equipe.mjs publicar) os pedaços voltam a ser o arquivo inteiro, conferido pelo SHA-256 e cifrado com a chave das
// listas (public/prospeccao/arquivos/<id>.bin); o pedido ou a nota leva o id em "pdf".
//
// No lote: "arquivos": [{ id, pedidos: [ids] ou notas: [números], pedacos: [marcas, na ordem] }] e "pedacos": { marca: base64 }.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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
 * @param {{ bytes: Buffer, pedidos?: string[], notas?: number[] }[]} lista
 * @returns {{ arquivos: { id: string, pedidos?: string[], notas?: number[], pedacos: string[] }[], pedacos: Record<string, string> }}
 */
export function empacotar(lista) {
  const arquivos = new Map();
  const pedacos = {};
  for (const { bytes, pedidos, notas } of lista) {
    const id = idDoArquivo(bytes);
    const antes = arquivos.get(id);
    const de = {
      ...(pedidos || antes?.pedidos ? { pedidos: [...new Set([...(antes?.pedidos || []), ...(pedidos || [])])] } : {}),
      ...(notas || antes?.notas ? { notas: [...new Set([...(antes?.notas || []), ...(notas || [])])] } : {}),
    };
    if (antes) {
      Object.assign(antes, de);
      continue;
    }
    const marcas = cortarPdf(bytes).map((p) => {
      const k = marca(p);
      pedacos[k] ??= p.toString('base64');
      return k;
    });
    arquivos.set(id, { id, ...de, pedacos: marcas });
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
 * As DANFEs de uma pasta: o arquivo com a chave de acesso no nome (o "NFe<chave>.pdf" do Conta Azul) ou com o número da nota
 * ("325.pdf").
 * @param {string} pasta
 * @param {{ numero: number, chave?: string }[]} [notas]  só estas; sem a lista, todo "<número>.pdf"
 */
export function danfesDaPasta(pasta, notas = null, maximo = MAIOR_LOTE) {
  const nomes = existsSync(pasta) ? readdirSync(pasta).filter((f) => /\.pdf$/i.test(f)) : [];
  const doNumero = (n) => nomes.find((f) => f.toLowerCase() === `${n}.pdf`);
  const daChave = (chave) => (/^\d{44}$/.test(String(chave || '')) ? nomes.find((f) => f.replace(/\D/g, '').includes(chave)) : undefined);
  const pares = notas
    ? notas.map((n) => [n.numero, daChave(n.chave) || doNumero(n.numero)])
    : nomes.map((f) => [Number(f.match(/^(\d{1,9})\.pdf$/i)?.[1] || 0), f]).filter(([n]) => n > 0);
  const lista = [];
  const fora = [];
  let peso = 0;
  for (const [numero, nome] of pares.sort((a, b) => a[0] - b[0])) {
    const tamanho = nome ? statSync(join(pasta, nome)).size : 0;
    if (!tamanho || tamanho > MAIOR_PDF || peso + tamanho > maximo) {
      fora.push(numero);
      continue;
    }
    peso += tamanho;
    lista.push({ bytes: readFileSync(join(pasta, nome)), notas: [numero] });
  }
  return { lista, fora };
}

/**
 * Na publicação: tira os PDFs dos lotes abertos (mexe neles) e devolve os arquivos inteiros. O que não conferir com o id fica
 * de fora, e o pedido (ou a nota) aparece sem o PDF.
 * @param {any[]} lotes
 * @returns {{ inteiros: { id: string, bytes: Buffer }[], doPedido: Map<string, string>, daNota: Map<number, string> }}
 *   doPedido: id do pedido → id do arquivo; daNota: número da nota → id do arquivo
 */
export function tirarArquivos(lotes) {
  const pedacos = new Map();
  const arquivos = new Map();
  const doPedido = new Map();
  const daNota = new Map();
  for (const l of lotes) {
    for (const [k, v] of Object.entries(l.pedacos || {})) pedacos.set(k, v);
    for (const a of l.arquivos || []) {
      arquivos.set(a.id, a);
      for (const id of a.pedidos || []) doPedido.set(id, a.id);
      for (const numero of a.notas || []) daNota.set(numero, a.id);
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
  const soBons = (m) => new Map([...m].filter(([, id]) => bons.has(id)));
  return { inteiros, doPedido: soBons(doPedido), daNota: soBons(daNota) };
}
