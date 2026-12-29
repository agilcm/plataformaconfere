// Dados da equipe guardados cifrados fora do servidor (no navegador ou na planilha da equipe), com a chave das listas que o login do
// Privado deixa na sessão. Fora do Privado não há chave: nada é guardado nem aberto.
import { chaveDoTexto, cifrar, decifrar } from '../cofre.js';
import { CHAVE_PROSPECCAO } from './auth.ts';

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
