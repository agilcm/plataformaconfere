// Avisos da Licitações Ágil pelo Telegram (workflow "Avisos das licitações", dias úteis de manhã):
//   todo dia útil   a agenda: as disputas e os prazos de hoje e o que tem data de amanhã até o próximo dia útil (disputa,
//                   prazo do portal, entrega de pedido, ata que vence), mais quantas entregas estão atrasadas
//   segunda-feira   as atas que vencem em até 60 dias e ainda têm saldo, para ligar para o órgão antes de perder
// Lê do site o que a central usa: privado/leitura.json (público) e as listas cifradas (notas, pedidos, planilha de
// controle, alertas), que abre com a senha das listas (segredo PRIVADO_SENHA). As disputas das planilhas de custo criadas vêm
// da planilha da equipe (Meus editais, segredo MEUS_EDITAIS_SENHA). O log do Actions é público: só mostra quantidades, nunca o
// conteúdo.
//
//   node scripts/avisos-licitacoes.mjs [--semanal] [--teste] [--so-ver]
//     --semanal  manda também o aviso das atas (sem isso, só na segunda-feira)
//     --teste    monta tudo e manda só "teste" (confere a senha e o Telegram)
//     --so-ver   monta tudo e não manda nada (o log mostra as quantidades)
import { gunzipSync } from 'node:zlib';
import { chaveDaSenha, decifrar } from '../src/lib/cofre.js';
import { diaUtil } from '../src/lib/docpref.js';
import { daVespera, deHoje, montarAgenda } from '../src/lib/privado/agenda.js';
import { montarCentral } from '../src/lib/privado/central.js';
import { participacoes } from '../src/lib/privado/participacoes.js';
import { pedidosResolvidos } from '../src/lib/privado/pedidosResolvidos.js';
import { montarDisputas } from '../src/lib/privado/portal.js';
import { meusEditais } from './meus-editais.mjs';
import { esc, telegram } from './telegram.mjs';

const SITE = process.env.SITE_URL || 'https://www.agilcm.com.br';
const CENTRAL = `${SITE}/privado/#licitacoes-agil`;
/** Atas que vencem em até tantos dias entram no aviso da semana */
export const DIAS_ATAS = 60;

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const hora = (iso) =>
  /T\d{2}:\d{2}/.test(iso) && !/T12:00:00-03:00$/.test(iso)
    ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
    : '';
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaDaSemana = (iso) => SEMANA[new Date(`${iso}T12:00:00Z`).getUTCDay()];

async function baixar(caminho) {
  const r = await fetch(`${SITE}/${caminho}?t=${Date.now()}`, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${caminho}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
async function lista(nome, chave) {
  const b = await baixar(`prospeccao/${nome}.bin`);
  return b ? JSON.parse(gunzipSync(await decifrar(b, chave)).toString('utf8')) : null;
}

/** Atas valendo com saldo que vencem em até `dias` dias, da que vence antes para a que vence depois */
export function atasVencendo(processos, central, dias = DIAS_ATAS) {
  return processos
    .map((p) => ({ p, c: central.processos.get(p.chave) }))
    .filter(({ p, c }) => p.situacao === 'homologado' && c && c.saldo > 0.009 && c.v?.dias != null && c.v.dias >= 0)
    .sort((a, b) => a.c.v.dias - b.c.v.dias)
    .map(({ p, c }) => ({
      orgao: p.orgao,
      processo: `${Number(p.processo.numero) || p.processo.numero}/${p.processo.ano}`,
      validoAte: c.v.validoAte,
      dias: c.v.dias,
      saldo: c.saldo,
      dentro: c.v.dias <= dias,
    }));
}

/** Texto do aviso de hoje e da véspera (HTML do Telegram) ou '' se não houver nada */
export function textoVespera(eventos, atrasadas, hoje) {
  if (!eventos.length) return '';
  const porDia = new Map();
  for (const e of eventos) porDia.set(e.dia, [...(porDia.get(e.dia) || []), e]);
  const linhas = [`📅 <b>Agenda da Licitações Ágil</b>`];
  for (const [d, lista] of porDia) {
    linhas.push('', `<b>${diaDaSemana(d)} ${dataBr(d)}</b>${d === hoje ? ' (hoje)' : ''}`);
    for (const e of lista)
      linhas.push(
        `• ${hora(e.data) ? `${hora(e.data)} · ` : ''}${esc(e.titulo)} · ${esc(e.orgao)}${e.processo ? ` ${esc(e.processo)}` : ''}${e.detalhe ? ` — ${esc(e.detalhe)}` : ''}`,
      );
  }
  if (atrasadas.length) linhas.push('', `⚠️ ${atrasadas.length} ${atrasadas.length === 1 ? 'entrega atrasada' : 'entregas atrasadas'}: veja o Painel.`);
  linhas.push('', `<a href="${CENTRAL}">Abrir a central</a>`);
  return linhas.join('\n');
}

/** Texto do aviso da semana: atas que vencem em até 60 dias com saldo */
export function textoAtas(atas) {
  const dentro = atas.filter((a) => a.dentro);
  const linhas = [`📋 <b>Atas que vencem em até ${DIAS_ATAS} dias com saldo</b>`];
  if (!dentro.length) {
    const prox = atas[0];
    linhas.push('', 'Nenhuma ata vence nos próximos 60 dias com saldo a pedir.');
    if (prox)
      linhas.push(
        `A próxima: ${esc(prox.orgao)} ${esc(prox.processo)}, vence em ${dataBr(prox.validoAte)} (${prox.dias} dias), falta pedir ${moeda(prox.saldo)}.`,
      );
  } else {
    for (const a of dentro)
      linhas.push(
        `• ${esc(a.orgao)} ${esc(a.processo)}: vence em ${dataBr(a.validoAte)} (${a.dias} ${a.dias === 1 ? 'dia' : 'dias'}), falta pedir <b>${moeda(a.saldo)}</b>`,
      );
    linhas.push('', `Total que ainda dá para pedir: <b>${moeda(dentro.reduce((s, a) => s + a.saldo, 0))}</b>. Vale ligar para o órgão antes de vencer.`);
  }
  linhas.push('', `<a href="${CENTRAL}">Abrir a central</a>`);
  return linhas.join('\n');
}

async function enviar(texto) {
  // sem Telegram, não mostra o texto: o log do Actions é público
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID)
    return console.log('::warning::Avisos: falta TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID no GitHub (nada enviado).');
  await telegram(texto);
}

async function main() {
  const args = process.argv.slice(2);
  const agora = new Date();
  const hoje = new Date(agora.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
  const soVer = args.includes('--so-ver');
  if (!diaUtil(hoje) && !args.includes('--teste') && !args.includes('--semanal') && !soVer) return console.log('Avisos: hoje não é dia útil.');
  if (!process.env.PRIVADO_SENHA) throw new Error('falta o segredo PRIVADO_SENHA');
  const chave = await chaveDaSenha(process.env.PRIVADO_SENHA);
  const leitura = JSON.parse(new TextDecoder().decode(await baixar('privado/leitura.json')));
  const processos = leitura.resultado?.processos || [];
  const [notas, pedidos, controle, alertas] = await Promise.all(['notas', 'pedidos', 'controle', 'alertas'].map((n) => lista(n, chave)));
  // sem a planilha da equipe, o resto da agenda sai assim mesmo
  const editais = await meusEditais().catch((e) => console.log(`::warning::Avisos: ${e.message}`));
  const central = montarCentral(processos, notas?.notas || [], pedidos?.pedidos || [], agora, controle, pedidosResolvidos(editais));
  const disputas = montarDisputas(alertas?.alertas || [], processos, agora);
  const vaiEntrar = participacoes(editais);
  const agenda = montarAgenda({ disputas, pedidos: pedidos?.pedidos || [], central, processos, participacoes: vaiEntrar }, agora);
  const vespera = [...deHoje(agenda, hoje, agora), ...daVespera(agenda, hoje, (d) => !diaUtil(d) && new Date(`${d}T12:00:00Z`).getUTCDay() % 6 !== 0)];
  const atrasadas = agenda.filter((e) => e.tipo === 'entrega' && e.atrasado);
  const atas = atasVencendo(processos, central);
  const semanal = args.includes('--semanal') || new Date(`${hoje}T12:00:00Z`).getUTCDay() === 1;
  console.log(
    `Avisos: ${processos.length} licitações, ${vaiEntrar.length} em que a Ágil vai entrar, ${agenda.length} compromissos na agenda, ` +
      `${vespera.length} para avisar (hoje e véspera), ` +
      `${atrasadas.length} entregas atrasadas, ${atas.filter((a) => a.dentro).length} atas vencendo em ${DIAS_ATAS} dias${semanal ? ' (aviso da semana)' : ''}.`,
  );
  if (soVer) return;
  if (args.includes('--teste')) return enviar(`✅ Teste dos avisos da Licitações Ágil: ${agenda.length} compromissos na agenda.`);
  const v = textoVespera(vespera, atrasadas, hoje);
  if (v) await enviar(v);
  if (semanal) await enviar(textoAtas(atas));
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Avisos: ${e.message}`);
    process.exitCode = 1;
  });
