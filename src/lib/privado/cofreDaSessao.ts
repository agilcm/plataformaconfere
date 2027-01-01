// Dados da equipe guardados cifrados fora do servidor (no navegador, na planilha da equipe ou nas listas publicadas), com a chave que o
// login do Privado deixa na sessão. Fora do Privado não há chave: nada é guardado nem aberto.
import { chaveDoTexto, cifrar, decifrar } from '../cofre.js';
import { CHAVE_LOGIN, CHAVE_PROSPECCAO } from './chaves.js';

const BASE = import.meta.env?.BASE_URL || '/';

/** A chave das listas desta sessão (quem entrou no Privado); null fora dele */
export async function chaveDaSessao(): Promise<CryptoKey | null> {
  try {
    const texto = sessionStorage.getItem(CHAVE_PROSPECCAO);
    return texto ? await chaveDoTexto(texto) : null;
  } catch {
    return null;
  }
}

const passar = async (bytes: Uint8Array, fluxo: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(fluxo as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());

/** Compacta e cifra */
export const fecharJson = async (dados: unknown, chave: CryptoKey): Promise<Uint8Array> =>
  (await cifrar(await passar(new TextEncoder().encode(JSON.stringify(dados)), new CompressionStream('gzip')), chave)) as Uint8Array;

/** Decifra e descompacta; null se não abrir com esta chave */
export async function abrirJson<T>(bytes: Uint8Array, chave: CryptoKey): Promise<T | null> {
  try {
    return JSON.parse(new TextDecoder().decode(await passar(await decifrar(bytes, chave), new DecompressionStream('gzip'))));
  } catch {
    return null;
  }
}

/** Entrou no Privado nesta aba? Sem isso não há lista para abrir, e quem só visita o site não baixa nada. */
const noPrivado = () => {
  try {
    return !!(sessionStorage.getItem(CHAVE_PROSPECCAO) || sessionStorage.getItem(CHAVE_LOGIN));
  } catch {
    return false;
  }
};

/**
 * Uma lista só da equipe (prospeccao/<nome>.bin), fora das telas: abre com a chave da sessão ou, se a senha de entrada não for a das
 * listas, pela ponte do login (auth.ts). null: fora do Privado, lista ainda não publicada, sem rede ou login ainda não liberado.
 */
export async function abrirListaDaEquipe<T>(nome: string): Promise<T | null> {
  if (!noPrivado()) return null;
  try {
    const r = await fetch(`${BASE}prospeccao/${nome}.bin?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    const daSessao = await chaveDaSessao();
    const lista = daSessao && (await abrirJson<T>(bytes, daSessao));
    if (lista) return lista;
    const peloLogin = await (await import('./auth.ts')).chavePeloLogin();
    return peloLogin ? await abrirJson<T>(bytes, await chaveDoTexto(peloLogin)) : null;
  } catch {
    return null;
  }
}
