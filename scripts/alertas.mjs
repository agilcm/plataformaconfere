// Monitor de e-mail: os e-mails de AMM Licita, Licitar Digital, prefeituras, câmaras, SAAE e afins, de empenho e de
// nota viram alertas na central (aba "A resolver"), selados para a equipe (dados/privado/alertas--<data>.equipe). O
// GitHub Actions junta os lotes em public/prospeccao/alertas.bin, cifrado com a senha das listas (scripts/equipe.mjs).
//
//   node scripts/alertas.mjs visto <id-do-email> [...]
//       com um id, diz se o e-mail já virou alerta (sim/não); com vários, lista os que ainda não viraram
//   node scripts/alertas.mjs selar <alertas.json> [equipe.json|URL]
//       alertas.json: [{ "mensagem": "<id do e-mail>", "conversa": "<id da conversa>", "data": "2026-12-24T13:00:00Z",
//                        "tipo": "empenho|licitacao|nota|orgao", "origem": "AMM Licita", "orgao": "Prefeitura Municipal de X",
//                        "assunto": "...", "resumo": "uma frase, sem nome, e-mail ou telefone de ninguém",
//                        "link": "https://mail.google.com/...", "pedido": "<id do pedido, se o PDF virou pedido>" }]
//       sela os alertas novos e anota os e-mails em dados/privado/alertas-lidos.json
//       E-mail do portal (AMM Licita / Licitar Digital, remetente nao-responda@licitardigital.com.br): mande também
//       "corpo" (o texto do e-mail). O código tira dele o processo, o órgão, o evento, o prazo e os lotes
//       (src/lib/privado/portal.js) e escreve o resumo; o texto do e-mail não é guardado.
//   node scripts/alertas.mjs dia-util [AAAA-MM-DD]
//       "sim" de segunda a sexta fora dos feriados nacionais (hoje, no horário de Brasília); "não" nos outros dias
//
// Os e-mails ficam anotados só pelo SHA-256 do id (nada do conteúdo vai para o repositório aberto).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';
import { diaUtil } from '../src/lib/docpref.js';
import { EVENTOS_PORTAL, eventoDoPortal, processoNormal } from '../src/lib/privado/portal.js';

export const VISTOS = `${PASTA_SELOS}/alertas-lidos.json`;
export const TIPOS_ALERTA = ['empenho', 'licitacao', 'nota', 'orgao'];
export const marcaDoAlerta = (id) => createHash('sha256').update(`agilcm-alerta:${id}`).digest('hex').slice(0, 20);
export const curto = (s, n) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);
/** Tira do texto o que não precisa ir para a central: e-mail, telefone, CPF */
export const limpo = (s) =>
  String(s || '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\(?\d{2}\)?\s?\d{4,5}-?\d{4}/g, '[telefone]')
    .replace(/\d{3}\.\d{3}\.\d{3}-\d{2}/g, '[CPF]');

/**
 * Um alerta arrumado: id pelo e-mail, tipo conhecido, textos curtos e limpos; empenho vai para "a resolver".
 * @returns {object | null}  null se faltar o id do e-mail
 */
export function alertaDe(a) {
  if (!a?.mensagem) return null;
  // código de login do portal: nunca vira alerta
  if (/c[oó]digo de verifica/i.test(String(a.assunto || ''))) return null;
  // e-mail do portal: o processo, o evento e o prazo saem do texto pelo código (o texto não é guardado). Sem o texto,
  // o assunto e o resumo do monitor já dizem o processo e o evento ("Reabertura do Processo Nº 92/2026!")
  const doPortal = /amm ?licita|licitar/i.test(`${a.origem || ''} ${a.portal || ''}`);
  const ev = a.corpo
    ? eventoDoPortal({ assunto: a.assunto, corpo: a.corpo, origem: a.origem })
    : doPortal
      ? eventoDoPortal({ assunto: a.assunto, corpo: a.resumo, origem: a.origem })
      : null;
  const resumoDoCodigo = Boolean(a.corpo && ev);
  const tipo = ev ? 'licitacao' : TIPOS_ALERTA.includes(a.tipo) ? a.tipo : 'orgao';
  const data = (s) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/.test(String(s || '')) ? String(s) : '');
  // sem o texto (ou se o código não reconheceu), valem os campos que o monitor mandou, conferidos
  const portal = ev || {
    portal: /amm/i.test(String(a.portal || a.origem || '')) ? 'AMM Licita' : /licitar/i.test(String(a.portal || a.origem || '')) ? 'Licitar Digital' : '',
    idPortal: /^\d{3,9}$/.test(String(a.idPortal || '')) ? String(a.idPortal) : '',
    processo: processoNormal(a.processo),
    pregao: processoNormal(a.pregao),
    evento: a.evento in EVENTOS_PORTAL ? a.evento : '',
    prazo: data(a.prazo),
    sessao: data(a.sessao),
    lotes: Array.isArray(a.lotes)
      ? a.lotes
          .map(String)
          .filter((l) => /^\d{1,4}$/.test(l))
          .slice(0, 12)
      : [],
  };
  const ehDisputa = Boolean(portal.idPortal || (portal.processo && portal.evento));
  return {
    id: marcaDoAlerta(a.mensagem).slice(0, 16),
    data: curto(a.data, 25),
    tipo,
    acao: tipo === 'empenho' ? 'a-resolver' : 'a-verificar',
    origem: curto(limpo(a.origem || portal.portal), 60),
    orgao: curto(limpo(a.orgao || ev?.orgao), 90),
    assunto: curto(limpo(a.assunto), 140),
    resumo: curto(limpo(resumoDoCodigo || !a.resumo ? ev?.resumo || a.resumo : a.resumo), 240),
    conversa: /^[0-9a-f]{10,20}$/i.test(String(a.conversa || '')) ? a.conversa : '',
    ...(/^https:\/\/mail\.google\.com\//.test(String(a.link || '')) ? { link: String(a.link).slice(0, 300) } : {}),
    ...(/^[0-9a-f]{16}$/.test(String(a.pedido || '')) ? { pedido: a.pedido } : {}),
    ...(ehDisputa
      ? {
          portal: portal.portal || 'Licitar Digital',
          ...(portal.idPortal ? { idPortal: portal.idPortal } : {}),
          ...(portal.processo ? { processo: portal.processo } : {}),
          ...(portal.pregao ? { pregao: portal.pregao } : {}),
          evento: portal.evento || 'aviso',
          ...(portal.prazo ? { prazo: portal.prazo } : {}),
          ...(portal.sessao ? { sessao: portal.sessao } : {}),
          ...(portal.lotes?.length ? { lotes: portal.lotes } : {}),
        }
      : {}),
  };
}

export function vistos() {
  try {
    return JSON.parse(readFileSync(VISTOS, 'utf8'));
  } catch {
    return { versao: 1, sobre: 'E-mails que já viraram alerta (SHA-256 do id; nada do conteúdo).', vistosAte: '', emails: [] };
  }
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'visto') {
    // um id: "sim" ou "não"; vários: os que ainda não viraram alerta, um por linha
    const ja = new Set(vistos().emails);
    if (args.length === 1) console.log(ja.has(marcaDoAlerta(args[0])) ? 'sim' : 'não');
    else for (const id of args) if (!ja.has(marcaDoAlerta(id))) console.log(id);
    return;
  }
  if (cmd === 'dia-util') {
    // hoje no horário de Brasília (o monitor não lê o e-mail em fim de semana e feriado nacional)
    const dia = args[0] || new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    console.log(diaUtil(dia) ? 'sim' : 'não');
    return;
  }
  if (cmd !== 'selar') throw new Error('use "visto <id>", "dia-util [AAAA-MM-DD]" ou "selar <alertas.json> [equipe.json|URL]"');
  const [arquivo, origem] = args;
  const v = vistos();
  const ja = new Set(v.emails);
  const entrada = JSON.parse(readFileSync(arquivo, 'utf8'));
  const novos = (Array.isArray(entrada) ? entrada : entrada.alertas || []).filter((a) => a?.mensagem && !ja.has(marcaDoAlerta(a.mensagem)));
  const alertas = novos.map(alertaDe).filter(Boolean);
  mkdirSync(PASTA_SELOS, { recursive: true });
  const hoje = new Date().toISOString().slice(0, 10);
  if (alertas.length) {
    let nome = `alertas--${hoje}`;
    for (let k = 2; existsSync(`${PASTA_SELOS}/${nome}.equipe`); k++) nome = `alertas--${hoje}-${k}`;
    const dados = { versao: 1, atualizadoEm: new Date().toISOString(), alertas };
    const selo = selar(gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 }), await chavePublicaDe(origem));
    writeFileSync(`${PASTA_SELOS}/${nome}.equipe`, selo);
    console.log(`${PASTA_SELOS}/${nome}.equipe: ${alertas.length} alertas, ${selo.length} bytes.`);
  } else console.log('Nenhum alerta novo: nada selado.');
  v.emails = [...new Set([...v.emails, ...novos.map((a) => marcaDoAlerta(a.mensagem))])].sort();
  v.vistosAte = hoje;
  writeFileSync(VISTOS, `${JSON.stringify(v, null, 1)}\n`);
  console.log(`${VISTOS}: ${v.emails.length} e-mails vistos.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Alertas: ${e.message}`);
    process.exitCode = 1;
  });
