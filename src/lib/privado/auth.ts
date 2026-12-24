// Porta de entrada da área Privado. Confere o login no navegador comparando o hash (PBKDF2), sem guardar a senha.
// Atenção: num site estático isto só esconde a tela; a proteção dos documentos é o login Google com acesso à pasta.
import { LOGIN } from '../../data/privadoConfig.ts';
import { chaveDaSenha, chaveDoTexto, chaveParaTexto, decifrar, desembrulhar, embrulhar } from '../cofre.js';

const CHAVE = 'agilcm:privado:sessao';
/** Chave das listas da equipe (cifradas com a senha do PRIVADO_SENHA), guardada só enquanto a aba do navegador estiver aberta */
export const CHAVE_PROSPECCAO = 'agilcm:prospeccao:chave';
/** Chave tirada da senha com que a pessoa entrou (sessão): abre a chave das listas lembrada neste computador */
const CHAVE_LOGIN = 'agilcm:privado:chave-login';
/** Chave das listas lembrada neste computador, cifrada com a chave do login (localStorage) */
const LEMBRADA = 'agilcm:privado:listas';
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const deHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

/** A senha abre as listas da equipe? (privado/acesso.bin, publicado pelo GitHub cifrado com o PRIVADO_SENHA) */
async function abreAsListas(chave: CryptoKey): Promise<boolean> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}privado/acesso.bin?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return false;
    await decifrar(new Uint8Array(await r.arrayBuffer()), chave);
    return true;
  } catch {
    return false;
  }
}

export async function conferirLogin(email: string, senha: string): Promise<boolean> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${email.trim().toLowerCase()}\n${senha}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deHex(LOGIN.salt), iterations: LOGIN.iteracoes }, base, 256);
  const chave = await chaveDaSenha(senha);
  // entra com o login (e-mail e senha) ou com a senha das listas da equipe, que já abre tudo o que é sigiloso
  const ok = hex(bits) === LOGIN.hash || (await abreAsListas(chave));
  if (ok) {
    try {
      const texto = await chaveParaTexto(chave);
      sessionStorage.setItem(CHAVE, LOGIN.hash.slice(0, 16));
      // quem entra no Privado abre as listas da equipe sem digitar a senha de novo
      sessionStorage.setItem(CHAVE_PROSPECCAO, texto);
      sessionStorage.setItem(CHAVE_LOGIN, texto);
    } catch {
      /* sem armazenamento: vale só enquanto a página estiver aberta */
    }
  }
  return ok;
}

/**
 * Chave das listas que este computador guardou para este login (quando a senha de entrada não é a das listas).
 * @param tentada  chave da sessão que não abriu: numa sessão antiga, é a do login
 */
export async function chaveLembrada(tentada = ''): Promise<string> {
  try {
    if (tentada && !sessionStorage.getItem(CHAVE_LOGIN) && sessaoAtiva()) sessionStorage.setItem(CHAVE_LOGIN, tentada);
    const login = sessionStorage.getItem(CHAVE_LOGIN);
    const guardada = localStorage.getItem(LEMBRADA);
    if (!login || !guardada) return '';
    return await desembrulhar(guardada, await chaveDoTexto(login));
  } catch {
    return '';
  }
}

/** Guarda neste computador a chave das listas, cifrada com a chave do login: da próxima vez, entrar no Privado basta */
export async function lembrarChave(textoChave: string): Promise<void> {
  try {
    const login = sessionStorage.getItem(CHAVE_LOGIN);
    if (!login || login === textoChave) return;
    localStorage.setItem(LEMBRADA, await embrulhar(textoChave, await chaveDoTexto(login)));
  } catch {
    /* sem armazenamento: pede a senha de novo da próxima vez */
  }
}

/**
 * Senha esquecida: gera, no navegador, o código de um login novo (sal e PBKDF2 de "email\nsenha"), para quem cuida do
 * site trocar em src/data/privadoConfig.ts (LOGIN). O código não revela a senha, e a senha não sai do navegador.
 */
export async function codigoNovoLogin(email: string, senha: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${email.trim().toLowerCase()}\n${senha}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: LOGIN.iteracoes }, base, 256);
  return `NOVO-LOGIN:${hex(salt.buffer)}:${hex(bits)}`;
}

export function sessaoAtiva(): boolean {
  try {
    return sessionStorage.getItem(CHAVE) === LOGIN.hash.slice(0, 16);
  } catch {
    return false;
  }
}

export function sair() {
  try {
    sessionStorage.removeItem(CHAVE);
    sessionStorage.removeItem(CHAVE_PROSPECCAO);
    sessionStorage.removeItem(CHAVE_LOGIN);
  } catch {
    /* nada a limpar */
  }
}
