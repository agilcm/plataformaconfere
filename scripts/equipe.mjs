// Chave da equipe: dados que só a equipe pode ver (notas emitidas, pedidos) entram no repositório público selados
// com a chave pública da equipe. Só quem tem a senha do Privado abre: o GitHub Actions (que tem a senha nos segredos)
// abre o selo e cifra de novo com a chave da senha, no mesmo formato das listas de possíveis clientes
// (public/prospeccao/<nome>.bin), e o navegador abre com a senha digitada no login do Privado.
//
//   node scripts/equipe.mjs publicar
//       (Actions, com PRIVADO_SENHA) grava public/privado/equipe.json (chave pública) e um .bin por selo; com
//       MEUS_EDITAIS_SENHA, também o acesso à planilha da equipe (prospeccao/meus-editais.bin)
//   node scripts/equipe.mjs selar <arquivo.json> <nome> [equipe.json | URL]
//       (quem prepara os dados) grava dados/privado/<nome>.equipe; não precisa da senha
//   node scripts/equipe.mjs liberar <código>
//       grava a chave pública do login do Privado em dados/privado/logins.json, com o código "LISTAS:..." (tela do
//       Privado quando as listas não abrem) ou "NOVO-LOGIN:sal:hash:chave" (Esqueci a senha; troca também o LOGIN)
//
// A ponte do login: quem entra no Privado com a senha do login, e não com a senha das listas, também abre as listas.
// O publicar sela a chave das listas para a chave pública de cada login de dados/privado/logins.json e grava
// public/privado/ponte.json; o navegador abre com a chave privada, que sai da senha digitada (src/lib/cofre.js).
//
// O selo: X25519 efêmero + HKDF-SHA256 + AES-256-GCM. A chave privada da equipe sai da senha do Privado
// (PBKDF2 do cofre + HKDF), então trocar a senha exige selar os dados de novo.
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chaveDaSenha, chaveDoTexto, chaveParaTexto, cifrar } from '../src/lib/cofre.js';
import { tirarArquivos } from './arquivos-pedidos.mjs';

const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const MARCA = Buffer.from('AGE1');
const INFO = 'agilcm-equipe selo v1';
export const PASTA_SELOS = 'dados/privado';
export const ARQUIVO_LOGINS = `${PASTA_SELOS}/logins.json`;
const CONFIG_LOGIN = 'src/data/privadoConfig.ts';

const bruta = (chavePublica) => chavePublica.export({ type: 'spki', format: 'der' }).subarray(-32);
const publicaDe = (raw) => createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(raw)]), format: 'der', type: 'spki' });
const chaveDoSelo = (comum, efemera, publica) => Buffer.from(hkdfSync('sha256', comum, Buffer.concat([efemera, publica]), INFO, 32));

/** Par de chaves da equipe a partir da chave AES da senha (os mesmos bytes que o navegador guarda na sessão) */
export function parDaEquipe(chaveAesBruta) {
  const semente = Buffer.from(hkdfSync('sha256', Buffer.from(chaveAesBruta), 'agilcm-equipe', 'x25519 v1', 32));
  const privada = createPrivateKey({ key: Buffer.concat([PKCS8, semente]), format: 'der', type: 'pkcs8' });
  const publica = createPublicKey(privada);
  return { privada, publica, publicaBruta: bruta(publica) };
}

/** Sela bytes para a equipe (qualquer um pode selar; só a equipe abre) */
export function selar(bytes, publicaBruta) {
  const pub = Buffer.from(publicaBruta);
  const efemera = generateKeyPairSync('x25519');
  const epub = bruta(efemera.publicKey);
  const chave = chaveDoSelo(diffieHellman({ privateKey: efemera.privateKey, publicKey: publicaDe(pub) }), epub, pub);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  const corpo = Buffer.concat([c.update(bytes), c.final()]);
  return Buffer.concat([MARCA, epub, iv, corpo, c.getAuthTag()]);
}

/** Abre um selo com o par da equipe; falha (Error) se o selo não for desta chave */
export function abrir(selo, par) {
  const s = Buffer.from(selo);
  if (!s.subarray(0, 4).equals(MARCA)) throw new Error('não é um selo da equipe');
  const epub = s.subarray(4, 36);
  const iv = s.subarray(36, 48);
  const tag = s.subarray(s.length - 16);
  const chave = chaveDoSelo(diffieHellman({ privateKey: par.privada, publicKey: publicaDe(epub) }), epub, par.publicaBruta);
  const d = createDecipheriv('aes-256-gcm', chave, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(s.subarray(48, s.length - 16)), d.final()]);
}

async function publicar() {
  const senha = process.env.PRIVADO_SENHA;
  if (!senha) {
    console.log('Chave da equipe: sem PRIVADO_SENHA; nada publicado.');
    return;
  }
  const chaveAes = await chaveDaSenha(senha);
  const brutaAes = Buffer.from(await chaveParaTexto(chaveAes), 'hex');
  const par = parDaEquipe(brutaAes);
  mkdirSync('public/privado', { recursive: true });
  writeFileSync(
    'public/privado/equipe.json',
    JSON.stringify({ versao: 1, selo: 'X25519 + HKDF-SHA256 + AES-256-GCM', chave: par.publicaBruta.toString('base64') }, null, 1),
  );
  // a senha das listas também entra no Privado: o login confere se ela abre este arquivo (src/lib/privado/auth.ts)
  writeFileSync('public/privado/acesso.bin', await cifrar(new TextEncoder().encode('agilcm-privado'), chaveAes));
  // a ponte do login: a chave das listas selada para cada login, que entra no Privado sem a senha das listas
  const ponte = [];
  for (const l of lerLogins()) {
    try {
      ponte.push(selar(brutaAes, Buffer.from(l.chave, 'base64')).toString('base64'));
    } catch {
      console.log(`Chave da equipe: a chave do login "${l.nome || ''}" não serve; refaça o código LISTAS.`);
    }
  }
  writeFileSync('public/privado/ponte.json', JSON.stringify({ versao: 1, selos: ponte }));
  console.log(`Chave da equipe: ponte do login publicada para ${ponte.length} login(s).`);
  let selos = [];
  try {
    selos = readdirSync(PASTA_SELOS).filter((n) => n.endsWith('.equipe'));
  } catch {
    /* nenhum selo ainda */
  }
  mkdirSync('public/prospeccao', { recursive: true });
  const chaveDaLista = await chaveDoTexto(brutaAes.toString('hex'));
  // a planilha da equipe (Meus editais) abre com o login do Privado, sem pedir a senha dela
  const daPlanilha = process.env.MEUS_EDITAIS_SENHA;
  if (daPlanilha) {
    const json = Buffer.from(JSON.stringify({ senha: daPlanilha }));
    writeFileSync('public/prospeccao/meus-editais.bin', await cifrar(gzipSync(json), chaveDaLista));
    console.log('Chave da equipe: acesso à planilha Meus editais publicado (cifrado com a senha do Privado).');
  }
  // "pedidos--2026-12-24.equipe", "pedidos--2026-12-25.equipe"...: lotes que viram um pedidos.bin só
  const lotes = new Map();
  // em ordem de criação: "pedidos--2026-12-24" antes de "pedidos--2026-12-24-2" e de "pedidos--2026-12-24-10"
  const semExt = (n) => n.replace(/\.equipe$/, '');
  for (const n of [...selos].sort((a, b) => semExt(a).localeCompare(semExt(b), 'en', { numeric: true }))) {
    const m = n.match(/^([a-z0-9-]+?)--.+\.equipe$/);
    if (m) lotes.set(m[1], [...(lotes.get(m[1]) || []), n]);
  }
  for (const n of selos) {
    if (/--/.test(n)) continue;
    const nome = n.replace(/\.equipe$/, '');
    // com lotes ("notas--2026-12-28.equipe"), a base entra como o primeiro lote
    if (lotes.has(nome)) continue;
    try {
      const gz = abrir(readFileSync(`${PASTA_SELOS}/${n}`), par);
      gunzipSync(gz); // confere que é um JSON compactado inteiro
      writeFileSync(`public/prospeccao/${nome}.bin`, await cifrar(gz, chaveDaLista));
      console.log(`Chave da equipe: ${nome} publicado (cifrado com a senha do Privado).`);
    } catch {
      console.log(`Chave da equipe: não abri ${n}. A senha do Privado mudou? Sele de novo com a chave pública nova.`);
    }
  }
  for (const [nome, lotesDoNome] of lotes) {
    const arquivos = selos.includes(`${nome}.equipe`) ? [`${nome}.equipe`, ...lotesDoNome] : lotesDoNome;
    const partes = [];
    for (const n of arquivos) {
      try {
        partes.push(JSON.parse(gunzipSync(abrir(readFileSync(`${PASTA_SELOS}/${n}`), par)).toString('utf8')));
      } catch {
        console.log(`Chave da equipe: não abri ${n}. A senha do Privado mudou? Sele de novo com a chave pública nova.`);
      }
    }
    if (!partes.length) continue;
    // os PDFs dos pedidos e das notas saem da lista e viram um arquivo cada um, que só baixa quando alguém clica no número
    const { inteiros, doPedido, daNota } = tirarArquivos(partes);
    const junto = juntarLotes(partes);
    if (inteiros.length) {
      mkdirSync('public/prospeccao/arquivos', { recursive: true });
      for (const a of inteiros) writeFileSync(`public/prospeccao/arquivos/${a.id}.bin`, await cifrar(a.bytes, chaveDaLista));
      for (const pd of junto.pedidos || []) if (doPedido.has(pd.id)) pd.pdf = doPedido.get(pd.id);
      for (const n of junto.notas || []) if (daNota.has(n.numero)) n.pdf = daNota.get(n.numero);
      console.log(`Chave da equipe: ${inteiros.length} PDFs de ${nome} publicados (cifrados com a senha do Privado).`);
    }
    writeFileSync(`public/prospeccao/${nome}.bin`, await cifrar(gzipSync(Buffer.from(JSON.stringify(junto)), { level: 9 }), chaveDaLista));
    console.log(`Chave da equipe: ${nome} publicado com ${partes.length} lotes (cifrado com a senha do Privado).`);
  }
}

/**
 * O mesmo pedido duas vezes (lembrete, "ENC", lote mais novo): vale o conteúdo do envio mais novo, a chegada do mais
 * antigo (é dela que contam o prazo e os dias sem nota) e cancelado continua cancelado. Sem data, vale a ordem. Quando os dois
 * trazem o carimbo de impressão ("Emitido em"), vale o impresso por último: um lembrete pode reenviar a versão velha.
 */
export function juntarPedido(antes, depois) {
  if (!antes) return depois;
  const chegou = (o) => String(o?.email?.data || '');
  const [velho, novo] = chegou(antes) && chegou(depois) && chegou(antes) > chegou(depois) ? [depois, antes] : [antes, depois];
  const reimpresso = velho.emitido && novo.emitido && velho.emitido > novo.emitido;
  const out = reimpresso ? { ...velho, email: novo.email } : { ...novo };
  if (chegou(velho) && chegou(novo) && chegou(velho) < chegou(novo)) Object.assign(out, { email: velho.email, reenviadoEm: novo.email.data });
  if (velho.cancelado || novo.cancelado) out.cancelado = true;
  return out;
}

/** A nota pela chave de acesso: "nf:<série>|<número>"; '' se não for uma chave */
const notaDaChave = (chave) => {
  const c = String(chave || '').replace(/\s/g, '');
  return /^\d{44}$/.test(c) ? `nf:${Number(c.slice(22, 25))}|${Number(c.slice(25, 34))}` : '';
};
/**
 * Identidade de um objeto nos lotes: o "id" (pedidos, alertas) ou, nas notas, o número e a série. Assim a nota do relatório, a
 * da DANFE e a do XML são a mesma, com ou sem a chave de acesso.
 */
const idDoObjeto = (x) => {
  if ('id' in x) return x.id;
  const daChave = notaDaChave(x.chave);
  return x.numero == null ? daChave || x.chave : `nf:${Number(x.serie) || daChave.match(/\d+/)?.[0] || 1}|${Number(x.numero)}`;
};
/** O que veio em "cancelados": o id de um pedido, a chave de uma nota ou "nf:<série>|<número>" */
const idCancelado = (id) => notaDaChave(id) || String(id).replace(/^nf:0*(\d*)\|0*(?=\d)/, (_, serie) => `nf:${serie || 1}|`);

/**
 * Junta lotes em ordem: as listas de objetos com "id" (as notas, pelo número e a série) somam (o mesmo id do lote mais novo
 * vale), "cancelados" marca esses ids como cancelados, "correcoes" acerta o que a primeira leitura do relatório pegou pela
 * metade numa nota ({ numero, itens, ref, obs }; a lida do XML já veio inteira) e o resto fica com o valor do último lote.
 */
export function juntarLotes(partes) {
  const out = {};
  const cancelados = new Set();
  const correcoes = new Map();
  for (const p of partes) {
    for (const [k, v] of Object.entries(p)) {
      if (k === 'cancelados' && Array.isArray(v)) v.forEach((id) => cancelados.add(id).add(idCancelado(id)));
      else if (k === 'correcoes' && Array.isArray(v)) v.forEach((c) => correcoes.set(c.numero, { ...correcoes.get(c.numero), ...c }));
      // lote sem nada novo nesta lista (só cancelamentos): a que já existe continua inteira
      else if (Array.isArray(v) && !v.length && (out[k] || []).some((x) => x && typeof x === 'object')) continue;
      else if (Array.isArray(v) && [...(out[k] || []), ...v].every((x) => x && typeof x === 'object' && ('id' in x || 'chave' in x || 'numero' in x))) {
        const porId = new Map((out[k] || []).map((x) => [idDoObjeto(x), x]));
        for (const x of v) porId.set(idDoObjeto(x), juntarPedido(porId.get(idDoObjeto(x)), x));
        out[k] = [...porId.values()];
      } else out[k] = v;
    }
  }
  const cancelada = (x) => x && typeof x === 'object' && (cancelados.has(idDoObjeto(x)) || (x.chave && cancelados.has(x.chave)));
  if (cancelados.size) for (const [k, v] of Object.entries(out)) if (Array.isArray(v)) out[k] = v.map((x) => (cancelada(x) ? { ...x, cancelado: true } : x));
  if (correcoes.size && out.notas)
    out.notas = out.notas.map((n) => (n.origem !== 'e-mail' && correcoes.has(n.numero) ? { ...n, ...correcoes.get(n.numero) } : n));
  out.lotes = partes.length;
  return out;
}

/** Logins do Privado que abrem as listas sem a senha das listas: [{ nome, chave (X25519 pública, base64) }] */
export function lerLogins(arquivo = ARQUIVO_LOGINS) {
  let logins;
  try {
    logins = JSON.parse(readFileSync(arquivo, 'utf8')).logins;
  } catch {
    return [];
  }
  return (Array.isArray(logins) ? logins : []).filter((l) => typeof l?.chave === 'string' && Buffer.from(l.chave, 'base64').length === 32);
}

/**
 * Lê o código que libera um login: "LISTAS:<chave>" ou "NOVO-LOGIN:<sal>:<hash>[:<chave>]" (src/lib/privado/auth.ts).
 * @returns {{chave?: string, salt?: string, hash?: string}}  vazio se o código não for válido
 */
export function lerCodigo(codigo) {
  const t = String(codigo || '')
    .trim()
    .replace(/\s+/g, '');
  const valida = (c) =>
    c && /^[A-Za-z0-9+/]{43}=?$/.test(c) && Buffer.from(c, 'base64').length === 32 ? Buffer.from(c, 'base64').toString('base64') : undefined;
  let m = t.match(/^LISTAS:([A-Za-z0-9+/=]+)$/);
  if (m) return valida(m[1]) ? { chave: valida(m[1]) } : {};
  m = t.match(/^NOVO-LOGIN:([0-9a-f]{32}):([0-9a-f]{64})(?::([A-Za-z0-9+/=]+))?$/);
  if (!m) return {};
  const out = { salt: m[1], hash: m[2] };
  if (m[3]) {
    if (!valida(m[3])) return {};
    out.chave = valida(m[3]);
  }
  return out;
}

/** Aplica o código: a chave do login vai para logins.json (o login é um só, então substitui) e o NOVO-LOGIN troca o LOGIN */
function liberar(codigo, hoje = new Date().toISOString().slice(0, 10)) {
  const c = lerCodigo(codigo);
  if (!c.chave && !c.hash) throw new Error('Código inválido: esperava "LISTAS:..." ou "NOVO-LOGIN:...".');
  if (c.hash) {
    const cfg = readFileSync(CONFIG_LOGIN, 'utf8');
    const novo = cfg.replace(/(LOGIN = \{\s*salt: ')[0-9a-f]{32}(',\s*hash: ')[0-9a-f]{64}(')/, `$1${c.salt}$2${c.hash}$3`);
    if (novo === cfg && !cfg.includes(c.hash)) throw new Error(`Não achei o LOGIN em ${CONFIG_LOGIN}.`);
    writeFileSync(CONFIG_LOGIN, novo);
    console.log(`LOGIN trocado em ${CONFIG_LOGIN}.`);
  }
  let atual = {};
  try {
    atual = JSON.parse(readFileSync(ARQUIVO_LOGINS, 'utf8'));
  } catch {
    /* primeiro login */
  }
  // login novo sem chave: a chave do login antigo não vale mais
  const logins = c.chave ? [{ nome: 'login do Privado', chave: c.chave, desde: hoje }] : [];
  writeFileSync(ARQUIVO_LOGINS, JSON.stringify({ ...atual, logins }, null, 2) + '\n');
  console.log(c.chave ? `Chave do login gravada em ${ARQUIVO_LOGINS}.` : `Sem chave no código: ${ARQUIVO_LOGINS} ficou sem login.`);
}

export async function chavePublicaDe(origem = 'https://www.agilcm.com.br/privado/equipe.json') {
  const texto = /^https?:/.test(origem) ? await (await fetch(`${origem}?t=${Date.now()}`, { cache: 'no-store' })).text() : readFileSync(origem, 'utf8');
  const j = JSON.parse(texto);
  if (j.versao !== 1 || !j.chave) throw new Error('equipe.json sem a chave pública');
  return Buffer.from(j.chave, 'base64');
}

async function selarArquivo(arquivo, nome, origem) {
  if (!arquivo || !/^[a-z0-9-]+$/.test(nome || '')) throw new Error('uso: node scripts/equipe.mjs selar <arquivo.json> <nome-em-minusculas> [equipe.json|URL]');
  const json = JSON.parse(readFileSync(arquivo, 'utf8'));
  const selo = selar(gzipSync(Buffer.from(JSON.stringify(json)), { level: 9 }), await chavePublicaDe(origem));
  mkdirSync(PASTA_SELOS, { recursive: true });
  writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
  console.log(`${PASTA_SELOS}/${nome}.equipe: ${selo.length} bytes.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...args] = process.argv.slice(2);
  const fazer =
    cmd === 'publicar'
      ? publicar()
      : cmd === 'selar'
        ? selarArquivo(...args)
        : cmd === 'liberar'
          ? Promise.resolve().then(() => liberar(args.join('')))
          : Promise.reject(new Error('use "publicar", "selar" ou "liberar"'));
  fazer.catch((e) => {
    console.error(`Chave da equipe: ${e.message}`);
    process.exitCode = 1;
  });
}
