// Google Drive pelo navegador: login com Google Identity Services e chamadas REST da API v3.
// O Google dá uma autorização (token) de cerca de 1 hora e só renova num clique da pessoa. Para não pedir login toda hora:
//   - a tela de permissão só aparece na primeira vez ('consent' mostraria sempre) e a conta já vai escolhida (login_hint):
//     depois disso, a janela do Google abre e fecha sozinha;
//   - a autorização vale também nas outras abas e depois de recarregar a página (googleToken.js).
import { esquecerGoogle, guardarGoogle, lerGoogle } from './googleToken.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const ESCOPO = 'https://www.googleapis.com/auth/drive';
export const PASTA = 'application/vnd.google-apps.folder';

export interface ArquivoDrive {
  id: string;
  name: string;
  mimeType: string;
  md5Checksum?: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

const CAMPOS = 'id,name,mimeType,md5Checksum,size,modifiedTime,parents,webViewLink,appProperties';

export class ErroDrive extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

declare global {
  interface Window {
    google?: any;
  }
}

let gis: Promise<void> | null = null;
/** Carrega o login do Google. Feito ao abrir a tela, a janela abre na hora do clique (e o navegador não a bloqueia). */
export function carregarGis(): Promise<void> {
  gis ??= new Promise<void>((ok, falha) => {
    if (window.google?.accounts?.oauth2) return ok();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => {
      gis = null;
      falha(new ErroDrive('Não consegui carregar o login do Google. Verifique a internet ou bloqueadores de anúncio.'));
    };
    document.head.appendChild(s);
  });
  return gis;
}

let token = '';
let expiraEm = 0;
/** De quem é a autorização em uso, e quando o Google confirmou isso pela última vez */
let quem: { nome: string; email: string; em: number } | null = null;
/** Na última vez a pessoa não marcou a permissão do Drive: a tela de permissão precisa aparecer de novo */
let faltouPermissao = false;

function usar(novo: string, ate: number) {
  token = novo;
  expiraEm = ate;
  quem = null;
}

/** @param folga  minutos que ainda precisam sobrar */
export const conectado = (folga = 0) => !!token && Date.now() + folga * 60_000 < expiraEm;

/** Conectado? Se não, aproveita, sem janela, a autorização guardada por outra aba ou por esta página antes de recarregar. */
export async function restaurar(folga = 0): Promise<boolean> {
  if (!conectado(folga)) {
    const guardada = await lerGoogle();
    if (guardada && guardada.ate > expiraEm) usar(guardada.token, guardada.ate);
  }
  return conectado(folga);
}

const ACABOU = 'O acesso ao Google terminou. Clique de novo para continuar.';
const MOTIVOS: Record<string, string> = {
  popup_failed_to_open: 'O navegador bloqueou a janela do Google. Libere os pop-ups deste site (o aviso fica na barra de endereço) e clique de novo.',
  popup_closed: 'A janela do Google foi fechada antes de terminar. Clique de novo e deixe ela fechar sozinha.',
  access_denied: 'O acesso não foi permitido na janela do Google. Clique de novo e permita.',
};

/**
 * Abre a janela do Google (só funciona a partir de um clique) e guarda a autorização.
 * @param conta   e-mail da conta usada da última vez: o Google não pergunta qual é
 * @param trocar  mostra a escolha da conta
 */
export async function conectar(clientId: string, { conta = '', trocar = false } = {}): Promise<void> {
  await carregarGis();
  const r = await new Promise<any>((ok, falha) => {
    const cliente = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: ESCOPO,
      prompt: trocar ? 'select_account' : faltouPermissao ? 'consent' : '',
      ...(conta && !trocar ? { login_hint: conta } : {}),
      callback: (r: any) => (r.error ? falha(new ErroDrive(MOTIVOS[r.error] || `O Google recusou o login: ${r.error_description || r.error}`)) : ok(r)),
      error_callback: (e: any) => falha(new ErroDrive(MOTIVOS[e?.type] || 'O login do Google não terminou. Clique de novo.')),
    });
    cliente.requestAccessToken();
  });
  faltouPermissao = !window.google.accounts.oauth2.hasGrantedAllScopes(r, ESCOPO);
  if (faltouPermissao) throw new ErroDrive('Na janela do Google, marque a permissão para ver, editar e organizar os arquivos do Drive. Clique de novo.');
  usar(r.access_token, Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60_000);
  await guardarGoogle(token, expiraEm);
}

/** O Google não aceita mais esta autorização (acabou ou foi cancelada na conta). A que outra aba renovou continua valendo. */
async function descartar(recusada: string) {
  if (token === recusada) usar('', 0);
  if ((await lerGoogle())?.token === recusada) esquecerGoogle();
}

async function chamar(url: string, init: RequestInit = {}, tentativas = 4): Promise<Response> {
  if (!(await restaurar())) throw new ErroDrive(ACABOU, 401);
  for (let t = 0; ; t++) {
    const usada = token;
    const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${usada}`, ...(init.headers || {}) } });
    if (r.ok) return r;
    if ((r.status === 429 || r.status >= 500 || r.status === 403) && t < tentativas) {
      const corpo = r.status === 403 ? await r.clone().text() : '';
      if (r.status !== 403 || /rateLimit|userRateLimit/i.test(corpo)) {
        await new Promise((ok) => setTimeout(ok, 800 * 2 ** t + Math.random() * 400));
        continue;
      }
    }
    if (r.status === 401) {
      await descartar(usada);
      if (t < tentativas && (await restaurar())) continue;
      throw new ErroDrive(ACABOU, 401);
    }
    if (r.status === 404) throw new ErroDrive('Esta conta do Google não enxerga a pasta ou o arquivo.', 404);
    const msg = await r.text().catch(() => '');
    throw new ErroDrive(`Google Drive respondeu ${r.status}${msg ? `: ${msg.slice(0, 200)}` : ''}`, r.status);
  }
}

/** A conta em uso. A pergunta ao Google também confere se a autorização ainda vale; dentro de um minuto, não repete. */
export async function usuario(): Promise<{ nome: string; email: string }> {
  if (quem && conectado() && Date.now() - quem.em < 60_000) return quem;
  const j = await (await chamar(`${API}/about?fields=user(displayName,emailAddress)`)).json();
  quem = { nome: j.user?.displayName || '', email: j.user?.emailAddress || '', em: Date.now() };
  return quem;
}

export async function obter(id: string): Promise<ArquivoDrive> {
  const r = await chamar(`${API}/files/${id}?fields=${CAMPOS}&supportsAllDrives=true`);
  return r.json();
}

export const listarFilhos = (pastaId: string) => procurarArquivos(`'${pastaId}' in parents`);

/** Arquivos que a conta enxerga (inclusive os compartilhados com ela) para uma consulta do Drive. */
export async function procurarArquivos(consulta: string): Promise<ArquivoDrive[]> {
  const out: ArquivoDrive[] = [];
  let pageToken = '';
  do {
    const p = new URLSearchParams({
      q: `(${consulta}) and trashed = false`,
      fields: `nextPageToken,files(${CAMPOS})`,
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) p.set('pageToken', pageToken);
    const j = await (await chamar(`${API}/files?${p}`)).json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

export async function baixar(id: string): Promise<Uint8Array> {
  const r = await chamar(`${API}/files/${id}?alt=media&supportsAllDrives=true`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Renomeia e/ou move um arquivo ou pasta. */
export async function atualizar(
  id: string,
  { nome, de, para, appProperties }: { nome?: string; de?: string; para?: string; appProperties?: Record<string, string | null> },
): Promise<ArquivoDrive> {
  const p = new URLSearchParams({ fields: CAMPOS, supportsAllDrives: 'true' });
  if (para && de && para !== de) {
    p.set('addParents', para);
    p.set('removeParents', de);
  }
  const corpo: Record<string, unknown> = {};
  if (nome) corpo.name = nome;
  if (appProperties) corpo.appProperties = appProperties;
  const r = await chamar(`${API}/files/${id}?${p}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  return r.json();
}

export async function criarPasta(nome: string, pai: string, appProperties: Record<string, string>): Promise<ArquivoDrive> {
  const r = await chamar(`${API}/files?fields=${CAMPOS}&supportsAllDrives=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nome, mimeType: PASTA, parents: [pai], appProperties }),
  });
  return r.json();
}

/** Cria ou substitui um arquivo de texto (JSON, CSV) na pasta. */
export async function salvarTexto(
  { id, nome, pai, mimeType, appProperties }: { id?: string; nome: string; pai: string; mimeType: string; appProperties?: Record<string, string> },
  conteudo: string,
): Promise<ArquivoDrive> {
  const meta: Record<string, unknown> = { name: nome, mimeType };
  if (!id) meta.parents = [pai];
  if (appProperties) meta.appProperties = appProperties;
  const limite = `agilcm${Math.random().toString(36).slice(2)}`;
  const corpo =
    `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${limite}\r\nContent-Type: ${mimeType}; charset=UTF-8\r\n\r\n${conteudo}\r\n--${limite}--`;
  const url = id
    ? `${UPLOAD}/files/${id}?uploadType=multipart&fields=${CAMPOS}&supportsAllDrives=true`
    : `${UPLOAD}/files?uploadType=multipart&fields=${CAMPOS}&supportsAllDrives=true`;
  const r = await chamar(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${limite}` }, body: corpo });
  return r.json();
}

/** Extrai o ID de um link de pasta do Drive (ou devolve o próprio texto, se já for um ID). */
export function idDoLink(s: string): string {
  const t = s.trim();
  return t.match(/\/folders\/([\w-]{10,})/)?.[1] || t.match(/[?&]id=([\w-]{10,})/)?.[1] || t;
}

/** Manda para a lixeira do Drive (recuperável por 30 dias). */
export async function lixeira(id: string): Promise<void> {
  await chamar(`${API}/files/${id}?supportsAllDrives=true`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

/** Exporta um arquivo do Google (Planilha, Documento) no formato pedido, ex.: Planilha Google como .xlsx. */
export async function exportar(id: string, mimeType: string): Promise<Uint8Array> {
  const r = await chamar(`${API}/files/${id}/export?mimeType=${encodeURIComponent(mimeType)}`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Pasta filha com esse nome (cria se não existir). */
export async function pastaFilha(nome: string, pai: string): Promise<ArquivoDrive> {
  const existente = (await listarFilhos(pai)).find((f) => f.mimeType === PASTA && f.name.trim().toLowerCase() === nome.toLowerCase());
  if (existente) return existente;
  return criarPasta(nome, pai, {});
}

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PLANILHA_GOOGLE = 'application/vnd.google-apps.spreadsheet';

/**
 * Envia um .xlsx e o Drive converte em Planilha Google (fórmulas e links mantidos).
 * `propriedades` ficam visíveis para outros apps do Drive (o monitor acha a planilha do pregão por elas).
 */
export async function enviarComoPlanilhaGoogle({
  nome,
  pai,
  bytes,
  propriedades,
  descricao,
}: {
  nome: string;
  pai: string;
  bytes: Uint8Array;
  propriedades?: Record<string, string>;
  descricao?: string;
}): Promise<ArquivoDrive> {
  const limite = `agilcm${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({
    name: nome,
    mimeType: PLANILHA_GOOGLE,
    parents: [pai],
    ...(propriedades ? { properties: propriedades } : {}),
    ...(descricao ? { description: descricao } : {}),
  });
  const corpo = new Blob([
    `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: ${XLSX}\r\n\r\n`,
    bytes as BlobPart,
    `\r\n--${limite}--`,
  ]);
  const r = await chamar(`${UPLOAD}/files?uploadType=multipart&fields=${CAMPOS}&supportsAllDrives=true`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${limite}` },
    body: corpo,
  });
  return r.json();
}

/** Troca o conteúdo de uma Planilha Google já criada por um novo .xlsx (o Drive converte de novo; o link continua o mesmo). */
export async function atualizarPlanilhaGoogle(id: string, bytes: Uint8Array): Promise<ArquivoDrive> {
  const r = await chamar(`${UPLOAD}/files/${id}?uploadType=media&fields=${CAMPOS}&supportsAllDrives=true`, {
    method: 'PATCH',
    headers: { 'Content-Type': XLSX },
    body: new Blob([bytes as BlobPart]),
  });
  return r.json();
}
