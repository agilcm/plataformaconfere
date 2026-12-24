// Cofre da lista Possíveis clientes: o arquivo publicado no site vai cifrado (AES-GCM) com uma chave tirada da senha do
// Privado (PBKDF2). Sem a senha, o arquivo não tem leitura; com ela, o navegador decifra. Quem cifra é a publicação do
// site no GitHub, com a senha guardada no segredo PRIVADO_SENHA. Funciona no navegador e no Node (Web Crypto).

/** Sal fixo da chave da lista (público; só impede tabelas prontas). Não é o mesmo do login do Privado. */
export const SAL_PROSPECCAO = 'e8e72016b043e7834dbe7ad4f40d8fd2';
export const ITERACOES_PROSPECCAO = 210000;
/** Começo do arquivo cifrado: "AGC1" */
const MARCA = [0x41, 0x47, 0x43, 0x31];

const deHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sutil = () => globalThis.crypto.subtle;

/** Chave AES-GCM a partir da senha do Privado */
export async function chaveDaSenha(senha) {
  const base = await sutil().importKey('raw', new TextEncoder().encode(String(senha)), 'PBKDF2', false, ['deriveKey']);
  return sutil().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: deHex(SAL_PROSPECCAO), iterations: ITERACOES_PROSPECCAO },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

/** A chave em texto (para guardar na sessão do navegador) e de volta */
export const chaveParaTexto = async (chave) => hex(await sutil().exportKey('raw', chave));
export const chaveDoTexto = (texto) => sutil().importKey('raw', deHex(texto), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);

/**
 * @param {Uint8Array} dados
 * @returns {Promise<Uint8Array>}  "AGC1" + 12 bytes do vetor inicial + dados cifrados
 */
export async function cifrar(dados, chave) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await sutil().encrypt({ name: 'AES-GCM', iv }, chave, dados));
  const out = new Uint8Array(4 + 12 + c.length);
  out.set(MARCA, 0);
  out.set(iv, 4);
  out.set(c, 16);
  return out;
}

/**
 * Uma chave (em texto) guardada cifrada com outra: a chave das listas, embrulhada com a chave da senha de entrada do
 * Privado, fica no computador e só abre com o login.
 * @returns {Promise<string>}  base64
 */
export async function embrulhar(textoChave, chave) {
  const b = await cifrar(deHex(textoChave), chave);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

/** @returns {Promise<string>}  a chave em texto; falha com a chave errada */
export async function desembrulhar(embrulhada, chave) {
  const b = Uint8Array.from(atob(String(embrulhada)), (c) => c.charCodeAt(0));
  return hex(await decifrar(b, chave));
}

/**
 * @param {Uint8Array} arquivo
 * @returns {Promise<Uint8Array>}  falha (DOMException/Error) com a chave errada
 */
export async function decifrar(arquivo, chave) {
  const b = new Uint8Array(arquivo);
  if (b.length < 17 || MARCA.some((x, i) => b[i] !== x)) throw new Error('Arquivo da lista em formato desconhecido');
  return new Uint8Array(await sutil().decrypt({ name: 'AES-GCM', iv: b.subarray(4, 16) }, chave, b.subarray(16)));
}

// Ponte do login: quem entra no Privado com a senha do login (e não com a senha das listas) abre as listas sem digitar
// outra senha. Cada login tem um par de chaves X25519 tirado da chave da senha; o GitHub, que tem a senha das listas,
// sela a chave das listas para a chave pública do login (dados/privado/logins.json → privado/ponte.json, com o selo de
// scripts/equipe.mjs), e o navegador abre o selo com a chave privada, que só sai da senha digitada no login.

/** Começo do selo da equipe: "AGE1" (scripts/equipe.mjs) */
const MARCA_SELO = [0x41, 0x47, 0x45, 0x31];
const PKCS8_X25519 = '302e020100300506032b656e04220420';
const INFO_SELO = 'agilcm-equipe selo v1';
const texto8 = (t) => new TextEncoder().encode(t);

/** Bytes em base64 e de volta */
export const paraBase64 = (bytes) => {
  let s = '';
  for (const x of new Uint8Array(bytes)) s += String.fromCharCode(x);
  return btoa(s);
};
export const deBase64 = (texto) => Uint8Array.from(atob(String(texto).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** HKDF-SHA256 */
async function hkdf(segredo, sal, info, bytes = 32) {
  const base = await sutil().importKey('raw', segredo, 'HKDF', false, ['deriveBits']);
  const salt = typeof sal === 'string' ? texto8(sal) : sal;
  return new Uint8Array(await sutil().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: texto8(info) }, base, bytes * 8));
}

/**
 * Par de chaves X25519 de um login, tirado da chave AES da senha digitada (chaveDaSenha), como o par da equipe em
 * scripts/equipe.mjs, com outro sal. A chave pública não é segredo (vai no código que libera o login).
 * @param {string} textoChave  chave AES da senha, em texto (chaveParaTexto)
 * @returns {Promise<{privada: CryptoKey, publica: Uint8Array}>}
 */
export async function parDoLogin(textoChave) {
  const der = new Uint8Array(48);
  der.set(deHex(PKCS8_X25519));
  der.set(await hkdf(deHex(textoChave), 'agilcm-login', 'x25519 v1'), 16);
  const privada = await sutil().importKey('pkcs8', der, { name: 'X25519' }, true, ['deriveBits']);
  const { x } = await sutil().exportKey('jwk', privada);
  return { privada, publica: deBase64(x) };
}

/**
 * Abre um selo da equipe (X25519 efêmero + HKDF-SHA256 + AES-256-GCM, o formato de scripts/equipe.mjs) com um par de chaves.
 * @param {Uint8Array} selo
 * @param {{privada: CryptoKey, publica: Uint8Array}} par
 * @returns {Promise<Uint8Array>}  falha (Error/DOMException) se o selo não for desta chave
 */
export async function abrirSelo(selo, par) {
  const s = new Uint8Array(selo);
  if (s.length < 4 + 32 + 12 + 16 || MARCA_SELO.some((x, i) => s[i] !== x)) throw new Error('não é um selo da equipe');
  const efemera = s.slice(4, 36);
  const publicaEfemera = await sutil().importKey('raw', efemera, { name: 'X25519' }, true, []);
  const comum = new Uint8Array(await sutil().deriveBits({ name: 'X25519', public: publicaEfemera }, par.privada, 256));
  const sal = new Uint8Array(64);
  sal.set(efemera);
  sal.set(par.publica, 32);
  const chave = await sutil().importKey('raw', await hkdf(comum, sal, INFO_SELO), { name: 'AES-GCM' }, false, ['decrypt']);
  return new Uint8Array(await sutil().decrypt({ name: 'AES-GCM', iv: s.slice(36, 48) }, chave, s.slice(48)));
}
