// Monitor de pregões (roda no GitHub Actions algumas vezes por dia) e avisa pelo Telegram.
// Lê do PNCP, que é público e sem captcha: situação da compra, nova data da disputa, situação e resultado de cada item e
// documentos novos (esclarecimento, impugnação, suspensão, ata, termos...). O chat do pregoeiro não está lá: só no portal.
//
// Acompanha as licitações em que a Ágil vai entrar, da planilha da equipe (Meus editais: as que têm planilha de custos criada e
// as marcadas à mão; src/lib/privado/participacoes.js), até 60 dias depois da disputa. Se a disputa muda de dia no PNCP, corrige
// a data lá, e com isso a agenda. Dá para acrescentar outras pela variável MONITOR_PREGOES.
//
// Configuração no GitHub (Settings → Secrets and variables → Actions):
//   variável MONITOR_PREGOES   (opcional) um pregão por linha: link do PNCP, número de controle ou CNPJ/ANO/SEQ,
//                              com um apelido opcional depois (ex.: "https://pncp.gov.br/app/editais/18338178000102/2026/15 Ubá merenda")
//   segredo  MEUS_EDITAIS_SENHA a senha da planilha da equipe
//   segredo  PRIVADO_SENHA      cifra o que fica guardado entre uma leitura e outra
//   segredo  TELEGRAM_BOT_TOKEN token do bot (@BotFather)
//   segredo  TELEGRAM_CHAT_ID   conversa ou grupo que recebe os avisos
// O estado (o que já foi visto) fica em monitor-estado.bin, guardado pelo cache do Actions. O repositório é público: o log só
// mostra quantidades, e o estado vai cifrado, para ninguém saber de quais licitações a Ágil vai participar.
import fs from 'node:fs';
import { chaveDaSenha, cifrar, decifrar } from '../src/lib/cofre.js';
import { fetchArquivosCompra, fetchItensCompra, fetchJson, fetchResultadosItem, fixText, parseCompraRef } from '../src/lib/pncp.js';
import { participacoes, quandoDisputa, refDoPncp } from '../src/lib/privado/participacoes.js';
import { meusEditais } from './meus-editais.mjs';
import { esc, telegram } from './telegram.mjs';

const AGIL_CNPJ = '51328978000118';
const ARQUIVO_ESTADO = process.env.MONITOR_ESTADO || 'monitor-estado.bin';
const COMPRAS = 'https://pncp.gov.br/api/consulta/v1/orgaos';
/** Resultado e homologação saem dias ou semanas depois da disputa */
const DIAS_DEPOIS = 60;
/** Mais linhas do mesmo tipo que isto viram uma só, com a quantidade: um pregão chega a ter centenas de itens */
const LINHAS_JUNTAS = 10;
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const IMPORTANTES = /\b(esclarec|impugna|suspens|revoga|anula|adiamento|adiad|reabert|retifica|errata|ata\b|adjudica|homologa|resultado|recurso|contrarraz|diligencia|convoca|habilita)/i;

const brl = (v) => (v == null ? '' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const curto = (s, n = 90) => {
  const t = fixText(s);
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** Uma linha da lista -> { ref, apelido } */
export function lerLinha(linha) {
  const t = linha.trim();
  if (!t || t.startsWith('#')) return null;
  const m = t.match(/(\d{14})\/(\d{4})\/(\d+)|(\d{14})-\d-(\d+)\/(\d{4})/);
  const ref = parseCompraRef(m ? m[0] : t);
  if (!ref) return { erro: t };
  const apelido = t.replace(/https?:\/\/\S+/g, '').replace(m ? m[0] : '', '').trim();
  return { ref, apelido };
}

const chave = (r) => `${r.cnpj}/${r.ano}/${r.seq}`;
const controle = (r) => `${r.cnpj}-1-${String(r.seq).padStart(6, '0')}/${r.ano}`;

/** As licitações em que a Ágil vai entrar e que estão no PNCP, até DIAS_DEPOIS da disputa (sem data, conta de quando foi guardada) */
export function daAgenda(editais, agora = new Date()) {
  return participacoes(editais)
    .map((m) => ({ ref: refDoPncp(m.id), apelido: [m.edital.titulo, m.edital.municipio].filter(Boolean).join(' · '), registro: m }))
    .filter(({ ref, registro: m }) => ref && agora - new Date(quandoDisputa(m.edital.propostasAte) || m.salvoEm) < DIAS_DEPOIS * 864e5);
}

async function situacaoCompra(r) {
  const d = await fetchJson(`${COMPRAS}/${r.cnpj}/compras/${r.ano}/${r.seq}`);
  if (!d) return null;
  return {
    situacao: d.situacaoCompraNome || '',
    titulo: [fixText(d.modalidadeNome), d.numeroCompra && `${d.numeroCompra}/${d.anoCompra}`].filter(Boolean).join(' '),
    orgao: fixText(d.orgaoEntidade?.razaoSocial),
    municipio: fixText(d.unidadeOrgao?.municipioNome),
    propostasAte: d.dataEncerramentoProposta || '',
  };
}

const quandoBr = (s) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` às ${m[4]}` : ''}` : '';
};
/** A disputa mudou de dia no PNCP desde a última leitura? */
export const mudouDeDia = (antes, agora) =>
  !!antes?.propostasAte && !!agora.propostasAte && antes.propostasAte.slice(0, 10) !== agora.propostasAte.slice(0, 10);
/** Muitas linhas do mesmo tipo: uma só, com a quantidade */
const juntar = (linhas, resumo) => (linhas.length > LINHAS_JUNTAS ? [resumo(linhas.length)] : linhas);

/** Compara o que o PNCP mostra agora com o que já tínhamos visto e devolve os avisos. */
export function compararCompra(antes, agora) {
  const avisos = [];
  if (!antes) {
    avisos.push(
      `👀 Começando a monitorar: ${agora.itens.length} ${agora.itens.length === 1 ? 'item' : 'itens'}, ${agora.arquivos.length} documento(s)` +
        `${agora.propostasAte ? `, propostas até ${quandoBr(agora.propostasAte)}` : ''}.`,
    );
    return avisos;
  }
  if (mudouDeDia(antes, agora)) avisos.push(`📅 <b>Nova data:</b> ${quandoBr(antes.propostasAte)} → <b>${quandoBr(agora.propostasAte)}</b>`);
  if (agora.situacao && antes.situacao && agora.situacao !== antes.situacao) avisos.push(`⚠️ <b>Situação do pregão:</b> ${esc(antes.situacao)} → <b>${esc(agora.situacao)}</b>`);
  const mudancas = new Map(); // "Em andamento → Homologado": as linhas dos itens
  const vitorias = [];
  const outros = [];
  for (const it of agora.itens) {
    const a = antes.itens?.[it.numero];
    if (a && a.situacao !== it.situacao) {
      const de = `${esc(a.situacao)} → <b>${esc(it.situacao)}</b>`;
      mudancas.set(de, [...(mudancas.get(de) || []), `🔄 Item ${it.numero} (${esc(curto(it.descricao, 60))}): ${de}`]);
    }
    const vistos = new Set(a?.resultados || []);
    for (const r of it.resultados || []) {
      const k = `${r.fornecedorDoc}|${r.valorTotal}`;
      if (vistos.has(k)) continue;
      const nosso = r.fornecedorDoc === AGIL_CNPJ;
      (nosso ? vitorias : outros).push(
        `${nosso ? '🏆 <b>AGIL venceu</b>' : '📊 Resultado'} item ${it.numero} (${esc(curto(it.descricao, 60))}): ${esc(r.fornecedor)}` +
          `${r.quantidade != null ? ` · ${r.quantidade.toLocaleString('pt-BR')} un.` : ''}${r.valorUnitario != null ? ` a ${brl(r.valorUnitario)}` : ''}${r.valorTotal != null ? ` = ${brl(r.valorTotal)}` : ''}`,
      );
    }
  }
  for (const [de, linhas] of mudancas) avisos.push(...juntar(linhas, (n) => `🔄 ${n} itens: ${de}`));
  avisos.push(...vitorias, ...juntar(outros, (n) => `📊 Resultado de ${n} itens com outros fornecedores`));
  const docs = new Set(antes.arquivos || []);
  for (const d of agora.arquivos) {
    if (docs.has(d.url)) continue;
    const texto = `${d.tipo}: ${d.titulo}`;
    avisos.push(`${IMPORTANTES.test(semAcento(texto).replace(/_/g, ' ')) ? '⚠️ <b>Documento novo</b>' : '📄 Documento novo'}: ${esc(curto(texto, 120))}\n${esc(d.url)}`);
  }
  return avisos;
}

async function lerCompra(ref, antes) {
  const [sit, itens, arquivos] = await Promise.all([situacaoCompra(ref).catch(() => null), fetchItensCompra(ref), fetchArquivosCompra(ref)]);
  const out = { ...(sit || {}), situacao: sit?.situacao || antes?.situacao || '', propostasAte: sit?.propostasAte || antes?.propostasAte || '', arquivos };
  out.itens = await emParalelo(itens, 5, async (it) => {
    const a = antes?.itens?.[it.numero];
    let resultados = [];
    // só consulta os resultados quando o item tem resultado novo ou mudou de situação
    if (it.temResultado && (!a || a.situacao !== it.situacao || !a.resultados?.length)) {
      resultados = await fetchResultadosItem(ref, it.numero).catch(() => []);
    }
    return { numero: it.numero, descricao: it.descricao, situacao: it.situacao, resultados, _cache: a?.resultados };
  });
  return out;
}

/** Faz `f` com cada um da lista, `n` por vez, e devolve na mesma ordem */
async function emParalelo(lista, n, f) {
  const saida = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < lista.length) {
        const k = i++;
        saida[k] = await f(lista[k]);
      }
    }),
  );
  return saida;
}

const resumo = (c) => ({
  situacao: c.situacao,
  titulo: c.titulo,
  propostasAte: c.propostasAte,
  itens: Object.fromEntries(c.itens.map((i) => [i.numero, { situacao: i.situacao, resultados: [...new Set([...(i._cache || []), ...i.resultados.map((r) => `${r.fornecedorDoc}|${r.valorTotal}`)])] }])),
  arquivos: c.arquivos.map((d) => d.url),
});

/** O que já foi visto, cifrado com a senha do Privado (sem ela, aberto: só fora do GitHub) */
async function lerEstado(chave) {
  try {
    const b = fs.readFileSync(ARQUIVO_ESTADO);
    return JSON.parse(new TextDecoder().decode(chave ? await decifrar(new Uint8Array(b), chave) : b));
  } catch {
    return {}; // primeira execução
  }
}
async function gravarEstado(estado, chave) {
  const b = new TextEncoder().encode(JSON.stringify(estado));
  fs.writeFileSync(ARQUIVO_ESTADO, chave ? await cifrar(b, chave) : b);
}

export async function main() {
  if (process.argv.includes('--teste')) {
    await telegram('✅ Monitor de pregões da AGIL conectado. Os avisos vão chegar aqui.');
    return;
  }
  const linhas = String(process.env.MONITOR_PREGOES || '')
    .split(/\r?\n|;/)
    .map(lerLinha)
    .filter(Boolean);
  const erradas = linhas.filter((x) => x.erro).length;
  if (erradas) console.log(`MONITOR_PREGOES: ${erradas} linha(s) que não reconheci.`);
  let editais = null;
  try {
    editais = await meusEditais();
  } catch (e) {
    if (/recusou a senha/.test(e.message)) throw e;
    // a planilha não respondeu: não mexe no que já foi visto e tenta de novo na próxima
    return console.log(`::warning::Monitor: ${e.message}.`);
  }
  const naAgenda = daAgenda(editais);
  const lista = [...new Map([...linhas.filter((x) => x.ref), ...naAgenda].map((x) => [chave(x.ref), x])).values()];
  if (!lista.length) {
    console.log('Nenhum pregão para acompanhar.');
    return;
  }
  const cofre = process.env.PRIVADO_SENHA ? await chaveDaSenha(process.env.PRIVADO_SENHA) : null;
  const estado = await lerEstado(cofre);
  const novo = {};
  const remarcadas = [];
  const conta = { avisos: 0, comNovidade: 0, semResposta: 0 };
  await emParalelo(lista, 3, async ({ ref, apelido, registro }) => {
    const k = chave(ref);
    try {
      const agora = await lerCompra(ref, estado[k]);
      const avisos = compararCompra(estado[k], agora);
      if (avisos.length) {
        const cab = `<b>${esc(apelido || agora.titulo || controle(ref))}</b>\n${esc(agora.orgao || '')}${agora.municipio ? ` · ${esc(agora.municipio)}` : ''}\nhttps://pncp.gov.br/app/editais/${k}`;
        await telegram(`${cab}\n\n${avisos.join('\n\n')}`);
        conta.avisos += avisos.length;
        conta.comNovidade++;
      }
      if (registro && mudouDeDia(estado[k], agora)) remarcadas.push(comNovaData(registro, agora.propostasAte));
      novo[k] = resumo(agora);
    } catch {
      // PNCP instável (ou Telegram fora): mantém o que já sabíamos e tenta de novo na próxima rodada
      if (estado[k]) novo[k] = estado[k];
      conta.semResposta++;
    }
  });
  await gravarEstado(novo, cofre);
  if (remarcadas.length) await meusEditais(remarcadas).catch((e) => console.log(`::warning::Monitor: a nova data não foi para a agenda (${e.message})`));
  console.log(
    `${lista.length} pregão(ões), ${naAgenda.length} da agenda: ${conta.avisos} aviso(s) em ${conta.comNovidade}, ` +
      `${remarcadas.length} com nova data, ${conta.semResposta} sem resposta.`,
  );
}

/** O registro de Meus editais com a data que o PNCP passou a mostrar */
export const comNovaData = (m, propostasAte, agora = new Date()) => ({
  ...m,
  edital: { ...m.edital, propostasAte: propostasAte.slice(0, 16) },
  atualizadoEm: agora.toISOString(),
});

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
