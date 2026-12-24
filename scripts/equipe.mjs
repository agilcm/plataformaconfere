// Chave da equipe: dados que só a equipe pode ver (notas emitidas, pedidos) entram no repositório público selados
// com a chave pública da equipe. Só quem tem a senha do Privado abre: o GitHub Actions (que tem a senha nos segredos)
// abre o selo e cifra de novo com a chave da senha, no mesmo formato das listas de possíveis clientes
// (public/prospeccao/<nome>.bin), e o navegador abre com a senha digitada no login do Privado.
//
//   node scripts/equipe.mjs publicar
//       (Actions, com PRIVADO_SENHA) grava public/privado/equipe.json (chave pública) e um .bin por selo
//   node scripts/equipe.mjs selar <arquivo.json> <nome> [equipe.json | URL]
//       (quem prepara os dados) grava dados/privado/<nome>.equipe; não precisa da senha
//
// O selo: X25519 efêmero + HKDF-SHA256 + AES-256-GCM. A chave privada da equipe sai da senha do Privado
// (PBKDF2 do cofre + HKDF), então trocar a senha exige selar os dados de novo.
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chaveDaSenha, chaveDoTexto, chaveParaTexto, cifrar } from '../src/lib/cofre.js';

const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const MARCA = Buffer.from('AGE1');
const INFO = 'agilcm-equipe selo v1';
export const PASTA_SELOS = 'dados/privado';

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
  let selos = [];
  try {
    selos = readdirSync(PASTA_SELOS).filter((n) => n.endsWith('.equipe'));
  } catch {
    /* nenhum selo ainda */
  }
  mkdirSync('public/prospeccao', { recursive: true });
  const chaveDaLista = await chaveDoTexto(brutaAes.toString('hex'));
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
    try {
      const gz = abrir(readFileSync(`${PASTA_SELOS}/${n}`), par);
      gunzipSync(gz); // confere que é um JSON compactado inteiro
      writeFileSync(`public/prospeccao/${nome}.bin`, await cifrar(gz, chaveDaLista));
      console.log(`Chave da equipe: ${nome} publicado (cifrado com a senha do Privado).`);
    } catch {
      console.log(`Chave da equipe: não abri ${n}. A senha do Privado mudou? Sele de novo com a chave pública nova.`);
    }
  }
  for (const [nome, arquivos] of lotes) {
    const partes = [];
    for (const n of arquivos) {
      try {
        partes.push(JSON.parse(gunzipSync(abrir(readFileSync(`${PASTA_SELOS}/${n}`), par)).toString('utf8')));
      } catch {
        console.log(`Chave da equipe: não abri ${n}. A senha do Privado mudou? Sele de novo com a chave pública nova.`);
      }
    }
    if (!partes.length) continue;
    const junto = juntarLotes(partes);
    writeFileSync(`public/prospeccao/${nome}.bin`, await cifrar(gzipSync(Buffer.from(JSON.stringify(junto)), { level: 9 }), chaveDaLista));
    console.log(`Chave da equipe: ${nome} publicado com ${partes.length} lotes (cifrado com a senha do Privado).`);
  }
}

/**
 * Junta lotes em ordem: as listas de objetos com "id" somam (o mesmo id do lote mais novo vale), "cancelados" marca
 * os ids como cancelados e o resto fica com o valor do último lote.
 */
/**
 * O mesmo pedido duas vezes (lembrete, "ENC", lote mais novo): vale o conteúdo do envio mais novo, a chegada do mais
 * antigo (é dela que contam o prazo e os dias sem nota) e cancelado continua cancelado. Sem data, vale a ordem.
 */
export function juntarPedido(antes, depois) {
  if (!antes) return depois;
  const chegou = (o) => String(o?.email?.data || '');
  const [velho, novo] = chegou(antes) && chegou(depois) && chegou(antes) > chegou(depois) ? [depois, antes] : [antes, depois];
  const out = { ...novo };
  if (chegou(velho) && chegou(novo) && chegou(velho) < chegou(novo)) Object.assign(out, { email: velho.email, reenviadoEm: novo.email.data });
  if (velho.cancelado || novo.cancelado) out.cancelado = true;
  return out;
}

export function juntarLotes(partes) {
  const out = {};
  const cancelados = new Set();
  for (const p of partes) {
    for (const [k, v] of Object.entries(p)) {
      if (k === 'cancelados' && Array.isArray(v)) v.forEach((id) => cancelados.add(id));
      else if (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'id' in x)) {
        const porId = new Map((out[k] || []).map((x) => [x.id, x]));
        for (const x of v) porId.set(x.id, juntarPedido(porId.get(x.id), x));
        out[k] = [...porId.values()];
      } else out[k] = v;
    }
  }
  for (const v of Object.values(out)) if (Array.isArray(v)) for (const x of v) if (x && typeof x === 'object' && cancelados.has(x.id)) x.cancelado = true;
  out.lotes = partes.length;
  return out;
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
  const fazer = cmd === 'publicar' ? publicar() : cmd === 'selar' ? selarArquivo(...args) : Promise.reject(new Error('use "publicar" ou "selar"'));
  fazer.catch((e) => {
    console.error(`Chave da equipe: ${e.message}`);
    process.exitCode = 1;
  });
}
