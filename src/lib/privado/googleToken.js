// O que fica guardado do login do Google (drive.ts), para o Google não pedir para entrar toda hora:
//   - a autorização (token) de cerca de 1 hora, que passa a valer também nas outras abas e depois de recarregar a página.
//     Fica cifrada com a chave do login do Privado, que só existe nas abas de quem entrou, e some no Sair. Sem esse login
//     (Painel de Licitações), fica só na própria aba;
//   - o e-mail da última conta usada, para o Google não perguntar de novo qual é.
import { chaveDoTexto, cifrar, deBase64, decifrar, paraBase64 } from '../cofre.js';

/** Chave tirada da senha com que a pessoa entrou no Privado, só na sessão da aba (auth.ts) */
export const CHAVE_LOGIN = 'agilcm:privado:chave-login';
const GUARDA = 'agilcm:privado:google';
const CONTA = 'agilcm:privado:google-conta';

const ler = (onde, chave) => {
  try {
    return globalThis[onde].getItem(chave) || '';
  } catch {
    return '';
  }
};
/** Vazio apaga; sem armazenamento, vale só enquanto a página estiver aberta */
const gravar = (onde, chave, valor) => {
  try {
    if (valor) globalThis[onde].setItem(chave, valor);
    else globalThis[onde].removeItem(chave);
  } catch {
    /* segue sem guardar */
  }
};

/** @param {number} ate  até quando a autorização vale (milissegundos) */
export async function guardarGoogle(token, ate) {
  const texto = JSON.stringify({ token, ate });
  const login = ler('sessionStorage', CHAVE_LOGIN);
  if (!login) return gravar('sessionStorage', GUARDA, texto);
  try {
    const cifrado = paraBase64(await cifrar(new TextEncoder().encode(texto), await chaveDoTexto(login)));
    gravar('localStorage', GUARDA, cifrado);
    gravar('sessionStorage', GUARDA, '');
  } catch {
    /* não deu para cifrar: não guarda */
  }
}

const seValer = (texto, agora) => {
  try {
    const g = JSON.parse(texto);
    return g?.token && g.ate > agora ? { token: String(g.token), ate: Number(g.ate) } : null;
  } catch {
    return null;
  }
};

/** A autorização guardada, se ainda valer e for deste login. @returns {Promise<{ token: string, ate: number } | null>} */
export async function lerGoogle(agora = Date.now()) {
  const login = ler('sessionStorage', CHAVE_LOGIN);
  const cifrado = login && ler('localStorage', GUARDA);
  if (cifrado) {
    try {
      const g = seValer(new TextDecoder().decode(await decifrar(deBase64(cifrado), await chaveDoTexto(login))), agora);
      if (g) return g;
    } catch {
      /* de outro login: não abre */
    }
  }
  return seValer(ler('sessionStorage', GUARDA), agora);
}

/** Apaga a autorização guardada (a conta continua lembrada) */
export function esquecerGoogle() {
  gravar('localStorage', GUARDA, '');
  gravar('sessionStorage', GUARDA, '');
}

export const contaDoGoogle = () => ler('localStorage', CONTA);
export const lembrarConta = (email) => gravar('localStorage', CONTA, email);

/** O link da planilha já na conta certa, para quem tem mais de uma conta do Google aberta no navegador */
export function linkNaConta(link, conta) {
  try {
    const u = new URL(link);
    if (!conta || !/(^|\.)google\.com$/.test(u.hostname)) return link;
    u.searchParams.set('authuser', conta);
    return u.href;
  } catch {
    return link;
  }
}
