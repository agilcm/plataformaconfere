// Porta de entrada da área Privado. Confere o login no navegador comparando o hash (PBKDF2), sem guardar a senha.
// Atenção: num site estático isto só esconde a tela. O que é sigiloso vai cifrado com a senha das listas (src/lib/cofre.js)
// e só abre com a chave que o login libera: a própria senha, se for a das listas, ou a ponte do login (privado/ponte.json),
// que o GitHub sela para a chave pública do login (dados/privado/logins.json). Assim o login basta, sem outra senha.
import { LOGIN } from '../../data/privadoConfig.ts';
import { abrirSelo, chaveDaSenha, chaveDoTexto, chaveParaTexto, deBase64, decifrar, desembrulhar, embrulhar, paraBase64, parDoLogin } from '../cofre.js';

const CHAVE = 'agilcm:privado:sessao';
/** Chave das listas da equipe (cifradas com a senha do PRIVADO_SENHA), guardada só enquanto a aba do navegador estiver aberta */
export const CHAVE_PROSPECCAO = 'agilcm:prospeccao:chave';
/** Chave tirada da senha com que a pessoa entrou (sessão): abre a ponte do login e a chave lembrada neste computador */
const CHAVE_LOGIN = 'agilcm:privado:chave-login';
/** Chave das listas lembrada neste computador, cifrada com a chave do login (localStorage) */
const LEMBRADA = 'agilcm:privado:listas';
const BASE = import.meta.env.BASE_URL;
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const deHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

/** privado/acesso.bin, publicado pelo GitHub cifrado com a senha das listas: é com ele que se confere uma chave */
async function baixarAcesso(): Promise<Uint8Array | null> {
  try {
    const r = await fetch(`${BASE}privado/acesso.bin?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** A chave (em texto) abre as listas? */
async function abre(acesso: Uint8Array, texto: string): Promise<boolean> {
  try {
    await decifrar(acesso, await chaveDoTexto(texto));
    return true;
  } catch {
    return false;
  }
}

async function abrirPonte(textoLogin: string): Promise<string> {
  try {
    const r = await fetch(`${BASE}privado/ponte.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return '';
    const { selos } = (await r.json()) as { selos?: string[] };
    if (!selos?.length) return '';
    const par = await parDoLogin(textoLogin);
    for (const selo of selos) {
      try {
        const chave = await abrirSelo(deBase64(selo), par);
        if (chave.length === 32) return hex(chave);
      } catch {
        /* selo de outro login */
      }
    }
  } catch {
    /* sem rede ou navegador sem X25519: fica a senha das listas */
  }
  return '';
}

let ponteEmCurso: { login: string; chave: Promise<string> } | null = null;
/**
 * A chave das listas que o GitHub selou para este login (privado/ponte.json); '' se o login ainda não foi liberado.
 * As listas da mesma página pedem juntas: baixa uma vez só.
 * @param textoLogin  chave da senha digitada no login, em texto
 */
export function chaveDaPonte(textoLogin: string): Promise<string> {
  if (ponteEmCurso?.login !== textoLogin) {
    const chave = abrirPonte(textoLogin);
    ponteEmCurso = { login: textoLogin, chave };
    // não abriu: tenta de novo da próxima vez (a ponte pode ter sido publicada depois)
    void chave.then((c) => {
      if (!c && ponteEmCurso?.chave === chave) ponteEmCurso = null;
    });
  }
  return ponteEmCurso.chave;
}

export async function conferirLogin(email: string, senha: string): Promise<boolean> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${email.trim().toLowerCase()}\n${senha}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deHex(LOGIN.salt), iterations: LOGIN.iteracoes }, base, 256);
  const texto = await chaveParaTexto(await chaveDaSenha(senha));
  const acesso = await baixarAcesso();
  const daLista = !!acesso && (await abre(acesso, texto));
  // entra com o login (e-mail e senha) ou com a senha das listas da equipe, que já abre tudo o que é sigiloso
  if (hex(bits) !== LOGIN.hash && !daLista) return false;
  // as listas abrem sem outra senha: pela própria senha (a das listas) ou pela ponte do login
  let listas = texto;
  if (acesso && !daLista) {
    const daPonte = await chaveDaPonte(texto);
    listas = daPonte && (await abre(acesso, daPonte)) ? daPonte : '';
  }
  try {
    sessionStorage.setItem(CHAVE, LOGIN.hash.slice(0, 16));
    sessionStorage.setItem(CHAVE_LOGIN, texto);
    if (listas) sessionStorage.setItem(CHAVE_PROSPECCAO, listas);
    else sessionStorage.removeItem(CHAVE_PROSPECCAO);
  } catch {
    /* sem armazenamento: vale só enquanto a página estiver aberta */
  }
  return true;
}

/**
 * A chave das listas pelo login desta aba, quando a senha de entrada não é a das listas: a da ponte do login (vale em
 * qualquer computador) ou a que este computador guardou quando alguém digitou a senha das listas.
 * @param tentada  chave da sessão que não abriu: numa sessão antiga, é a do login
 */
export async function chavePeloLogin(tentada = ''): Promise<string> {
  try {
    if (tentada && !sessionStorage.getItem(CHAVE_LOGIN) && sessaoAtiva()) sessionStorage.setItem(CHAVE_LOGIN, tentada);
    const login = sessionStorage.getItem(CHAVE_LOGIN);
    if (!login) return '';
    const daPonte = await chaveDaPonte(login);
    if (daPonte) return daPonte;
    const guardada = localStorage.getItem(LEMBRADA);
    return guardada ? await desembrulhar(guardada, await chaveDoTexto(login)) : '';
  } catch {
    return '';
  }
}

/**
 * As listas da equipe abrem com o login desta aba? Confere no privado/acesso.bin e deixa na sessão a chave que abrir.
 * @returns 'ok'; 'falta' (o login ainda não foi liberado: código LISTAS) ou 'sem' (não deu para conferir agora)
 */
export async function listasDoLogin(): Promise<'ok' | 'falta' | 'sem'> {
  const acesso = await baixarAcesso();
  if (!acesso) return 'sem';
  let daSessao = '';
  try {
    daSessao = sessionStorage.getItem(CHAVE_PROSPECCAO) || '';
  } catch {
    /* sem armazenamento */
  }
  if (daSessao && (await abre(acesso, daSessao))) return 'ok';
  const peloLogin = await chavePeloLogin(daSessao);
  if (!peloLogin || !(await abre(acesso, peloLogin))) return 'falta';
  try {
    sessionStorage.setItem(CHAVE_PROSPECCAO, peloLogin);
  } catch {
    /* vale só enquanto a página estiver aberta */
  }
  return 'ok';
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
 * Código que libera o login desta aba a abrir as listas sem a senha das listas, em qualquer computador: "LISTAS:" e a
 * chave pública do login. Não revela a senha. Quem cuida do site grava com node scripts/equipe.mjs liberar <código>.
 * @returns '' se a aba não guardou a chave do login (sessão antiga: sair e entrar de novo) ou o navegador não tem X25519
 */
export async function codigoDasListas(): Promise<string> {
  try {
    const login = sessionStorage.getItem(CHAVE_LOGIN);
    return login ? `LISTAS:${paraBase64((await parDoLogin(login)).publica)}` : '';
  } catch {
    return '';
  }
}

/**
 * Senha esquecida: gera, no navegador, o código de um login novo (sal e PBKDF2 de "email\nsenha", mais a chave pública
 * do login, que libera as listas), para quem cuida do site trocar com node scripts/equipe.mjs liberar <código>. O código
 * não revela a senha, e a senha não sai do navegador.
 */
export async function codigoNovoLogin(email: string, senha: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${email.trim().toLowerCase()}\n${senha}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: LOGIN.iteracoes }, base, 256);
  let chave = '';
  try {
    chave = `:${paraBase64((await parDoLogin(await chaveParaTexto(await chaveDaSenha(senha)))).publica)}`;
  } catch {
    /* navegador sem X25519: o código sai sem a chave, e as listas pedem a senha das listas */
  }
  return `NOVO-LOGIN:${hex(salt)}:${hex(bits)}${chave}`;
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
