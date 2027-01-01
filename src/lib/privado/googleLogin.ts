// Login do Google das telas que leem ou criam planilhas no Drive (Planilha de custos, Licitações Ágil, Contratos e Super
// Sugestão). O Client ID (o código do app no Google) vem pronto para quem entra no Privado, e a janela do Google só abre quando a
// autorização de 1 hora acabou.
import { abrirListaDaEquipe } from './cofreDaSessao.ts';
import { carregarGis, conectar, ErroDrive, restaurar, usuario } from './drive.ts';
import { contaDoGoogle, lembrarConta } from './googleToken.js';

const CHAVE_CLIENT = 'agilcm:privado:clientId';
/** O último que veio da lista da equipe: enquanto for ele o guardado, um novo da lista entra no lugar */
const CHAVE_CLIENT_EQUIPE = 'agilcm:privado:clientId-equipe';
const CLIENT_ID = /^\d+-[\w-]+\.apps\.googleusercontent\.com$/;
/** Minutos de autorização que precisam sobrar para começar: ler as planilhas e criar a nova não pode parar no meio */
const FOLGA = 5;

export function lerClientId(): string {
  try {
    return localStorage.getItem(CHAVE_CLIENT) || '';
  } catch {
    return '';
  }
}

/** Guarda o Client ID neste navegador (não é segredo; vazio apaga). O digitado à mão vale mais que o da equipe. */
export function salvarClientId(id: string) {
  try {
    if (id.trim()) localStorage.setItem(CHAVE_CLIENT, id.trim());
    else localStorage.removeItem(CHAVE_CLIENT);
  } catch {
    /* sem armazenamento: vale só enquanto a página estiver aberta */
  }
}

let recebendo: Promise<string> | null = null;
/**
 * Traz o Client ID da lista da equipe (dados/privado/google.equipe) para este navegador: quem entra no Privado não cola nada. Entra
 * quando não há nenhum ou quando o guardado também veio dela. Fora do Privado não busca nada.
 * @returns o Client ID que ficou valendo ('' se nenhum)
 */
export function receberClientId(): Promise<string> {
  recebendo ??= (async () => {
    const id = String((await abrirListaDaEquipe<{ clientId?: string }>('google'))?.clientId || '').trim();
    if (CLIENT_ID.test(id)) {
      try {
        const atual = lerClientId();
        if (!atual || atual === localStorage.getItem(CHAVE_CLIENT_EQUIPE)) salvarClientId(id);
        if (lerClientId() === id) localStorage.setItem(CHAVE_CLIENT_EQUIPE, id);
      } catch {
        /* sem armazenamento */
      }
    }
    // não veio (sem rede, ou ainda não entrou no Privado): tenta de novo da próxima vez
    else recebendo = null;
    return lerClientId();
  })();
  return recebendo;
}

interface Entrada {
  /** mostra a escolha da conta, mesmo já conectado */
  trocar?: boolean;
  /** fora de um clique (leitura automática): se precisar da janela, dá erro 401 em vez de abrir */
  semJanela?: boolean;
}

/** O e-mail da conta em uso, lembrado para a próxima vez */
async function daConta(): Promise<string> {
  const { email } = await usuario();
  if (email) lembrarConta(email);
  return email;
}

async function entrar({ trocar = false, semJanela = false }: Entrada): Promise<string> {
  if (!trocar && (await restaurar(FOLGA))) {
    try {
      return await daConta();
    } catch (e) {
      // acesso cancelado na conta do Google: pede de novo. Outro erro (sem internet) não se resolve com login
      if ((e as ErroDrive).status !== 401) throw e;
    }
  }
  if (semJanela) throw new ErroDrive('O Google só renova o acesso num clique.', 401);
  const clientId = lerClientId() || (await receberClientId());
  if (!clientId)
    throw new Error('Falta o login do Google neste navegador. Entre no Privado uma vez (se já está nele, saia e entre de novo): o acesso vem pronto.');
  await conectar(clientId, { conta: contaDoGoogle(), trocar });
  return daConta();
}

let emCurso: Promise<string> | null = null;
/**
 * Entra no Google se precisar e devolve o e-mail da conta. Enquanto a autorização valer (também em outra aba ou depois de
 * recarregar), não abre nada; depois, a janela abre e fecha sozinha. A tela de permissão é só na primeira vez.
 */
export function garantirGoogle(como: Entrada = {}): Promise<string> {
  if (como.semJanela) return entrar(como);
  // dois pedidos ao mesmo tempo: uma janela só
  emCurso ??= entrar(como).finally(() => {
    emCurso = null;
  });
  return emCurso;
}

/** Ao abrir a tela: aproveita a autorização guardada ou deixa o login carregado, para a janela abrir na hora do clique. */
export async function prepararGoogle(): Promise<void> {
  if (await restaurar()) return;
  if (lerClientId() || (await receberClientId())) await carregarGis().catch(() => {});
}
