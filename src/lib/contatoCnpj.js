// Telefone e e-mail de uma empresa no cadastro público do CNPJ (Receita Federal), consultados na hora pelo navegador
// na BrasilAPI ou, se ela falhar, no minhareceita.org (os dois devolvem o mesmo formato). Nada fica gravado no site:
// a lista publicada continua sem telefone e sem e-mail.

const FONTES = ['https://brasilapi.com.br/api/cnpj/v1/', 'https://minhareceita.org/'];

const CAMPOS_TELEFONE = ['ddd_telefone_1', 'ddd_telefone_2'];
const soDigitos = (v) => String(v || '').replace(/\D/g, '');

/** DDDs que existem no Brasil */
const DDDS = new Set(
  '11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(
    ' ',
  ),
);

/**
 * O número pode existir? Não pode: DDD que não existe, fixo que não começa de 2 a 5 e número só de preenchimento, comum no
 * cadastro da Receita (0000-0000, 99999-9999, 1234-5678).
 */
const podeExistir = (ddd, resto) =>
  DDDS.has(ddd) && /^(9\d{8}|[2-5]\d{7})$/.test(resto) && !/^9?(\d)\1{7}$/.test(resto) && !/^9?(12345678|87654321)$/.test(resto);

/** Um telefone do cadastro (só dígitos) pronto para mostrar; null se o número não pode existir */
function lerTelefone(n) {
  if (n.length < 10 || n.length > 11) return null;
  const ddd = n.slice(0, 2);
  let resto = n.slice(2);
  if (resto.length === 8 && /^[6-9]/.test(resto)) resto = `9${resto}`;
  if (!podeExistir(ddd, resto)) return null;
  return { texto: `(${ddd}) ${resto.slice(0, -4)}-${resto.slice(-4)}`, numero: ddd + resto, celular: resto.length === 9 };
}

/**
 * Telefones do cadastro, formatados, sem os que não podem existir. Celular ganha o link do WhatsApp: 9 dígitos começando com
 * 9, ou 8 dígitos começando de 6 a 9 (celular cadastrado antes do nono dígito, de 2016: o 9 entra na frente).
 * @param {Record<string, any>} d  resposta do cadastro
 * @returns {{ texto: string, numero: string, celular: boolean }[]}
 */
export function telefonesDe(d) {
  const out = [];
  for (const campo of CAMPOS_TELEFONE) {
    const t = lerTelefone(soDigitos(d?.[campo]));
    if (t && !out.some((x) => x.numero === t.numero)) out.push(t);
  }
  return out;
}

/** Os telefones do cadastro que não podem existir, como estão lá (a tela mostra o motivo de não ter botão) */
export const telefonesErrados = (d) => CAMPOS_TELEFONE.map((c) => soDigitos(d?.[c])).filter((n) => n && !lerTelefone(n));

/** A partir de quantas empresas diferentes o mesmo telefone deve ser do contador, e não do cliente */
const EMPRESAS_DO_CONTADOR = 3;

/**
 * O que dá para saber de um número antes de abrir o WhatsApp. O WhatsApp não tem consulta: o link abre igual para um número
 * que não existe, e robô que confere números em massa é contra os termos dele e pode bloquear a conta. Então vale o tipo do
 * número, o que a equipe já marcou (quem tentou e não achou) e em quantas empresas da lista ele se repete.
 * @param {{ numero: string, celular: boolean }} t
 * @param {{ sem?: Record<string, unknown>, empresas?: number }} [o]  sem: os números marcados sem WhatsApp
 * @returns {{ chance: 'sim' | 'talvez' | 'nao', texto: string }}
 */
export function checarWhatsApp(t, { sem = {}, empresas = 1 } = {}) {
  if (sem[t.numero]) return { chance: 'nao', texto: 'Não tem WhatsApp' };
  const base = t.celular ? 'Celular: deve ter WhatsApp' : 'Fixo: só se usar o WhatsApp Business';
  if (empresas >= EMPRESAS_DO_CONTADOR) return { chance: 'talvez', texto: `${base}. Está em ${empresas} empresas desta lista, então deve ser do contador` };
  return { chance: t.celular ? 'sim' : 'talvez', texto: base };
}

/**
 * O que interessa para o contato: telefones, e-mail e endereço.
 * @param {Record<string, any>} d
 */
export function contatoDe(d) {
  const email = String(d?.email || '')
    .trim()
    .toLowerCase();
  const endereco = [
    [d?.descricao_tipo_de_logradouro, d?.logradouro].filter(Boolean).join(' '),
    d?.numero,
    d?.bairro,
    [d?.municipio, d?.uf].filter(Boolean).join(' - '),
  ]
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .join(', ');
  return {
    telefones: telefonesDe(d),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    endereco,
  };
}

/** Link do WhatsApp para um celular brasileiro (com o 55 do país) */
export const linkWhatsApp = (numero, texto = '') => `https://wa.me/55${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;

/**
 * Consulta o cadastro do CNPJ agora e devolve só o contato.
 * @param {string} cnpj  só os 14 dígitos
 * @returns {Promise<ReturnType<typeof contatoDe>>}
 */
export async function buscarContato(cnpj, fetchImpl = fetch) {
  return contatoDe(await consultarReceita(cnpj, fetchImpl));
}

/**
 * O cadastro completo do CNPJ na Receita, como a BrasilAPI (ou o minhareceita.org) devolve.
 * @param {string} cnpj  só os 14 dígitos
 * @returns {Promise<Record<string, any>>}
 */
export async function consultarReceita(cnpj, fetchImpl = fetch) {
  let ultimoErro = 'O cadastro da Receita não respondeu agora. Tente de novo em alguns minutos.';
  for (const base of FONTES) {
    try {
      const r = await fetchImpl(`${base}${cnpj}`, { headers: { Accept: 'application/json' } });
      if (r.status === 404) {
        ultimoErro = 'CNPJ não encontrado no cadastro da Receita.';
        continue;
      }
      if (!r.ok) continue;
      return await r.json();
    } catch {
      /* tenta a outra fonte */
    }
  }
  throw new Error(ultimoErro);
}
