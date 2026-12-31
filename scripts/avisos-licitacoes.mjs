// Avisos da Licitações Ágil pelo Telegram (workflow "Avisos das licitações", dias úteis de manhã):
//   todo dia útil   a agenda: as disputas e os prazos de hoje e o que tem data de amanhã até o próximo dia útil (disputa,
//                   prazo do portal, entrega de pedido, ata que vence, pendência anotada), mais quantas entregas estão atrasadas
//   segunda-feira   o resumo da semana (as pendências anotadas, o que o órgão está cobrando, quem está devendo, pedidos para entregar, licitações a
//                   concorrer e disputas sem o resultado) e as atas que vencem em até 60 dias e ainda têm saldo, para ligar para o órgão antes de perder
// Lê do site o que a central usa: privado/leitura.json (público) e as listas cifradas (notas, pedidos, planilha de
// controle, alertas), que abre com a senha das listas (segredo PRIVADO_SENHA). As disputas das planilhas de custo criadas vêm
// da planilha da equipe (Meus editais, segredo MEUS_EDITAIS_SENHA). O log do Actions é público: só mostra quantidades, nunca o
// conteúdo.
//
//   node scripts/avisos-licitacoes.mjs [--semanal] [--teste] [--so-ver]
//     --semanal  manda também o resumo da semana e o aviso das atas (sem isso, só na segunda-feira)
//     --teste    monta tudo e manda só "teste" (confere a senha e o Telegram)
//     --so-ver   monta tudo e não manda nada (o log mostra as quantidades)
import { gunzipSync } from 'node:zlib';
import { chaveDaSenha, deBase64, decifrar } from '../src/lib/cofre.js';
import { diaUtil } from '../src/lib/docpref.js';
import { daVespera, deHoje, montarAgenda } from '../src/lib/privado/agenda.js';
import { montarCentral, pedidosCobrados, pedidosParaEntregar, recadosDosPedidos } from '../src/lib/privado/central.js';
import { montarConcorrer } from '../src/lib/privado/concorrer.js';
import { nomeDoPedido } from '../src/lib/privado/nomePedido.js';
import { cobrancasDoGrupo, cobrancasPorNota, comoCobrou, ligarCobrancas } from '../src/lib/privado/cobrancas.js';
import { abrirParciais, aReceber, montarPagamentos, notasDoExtrato } from '../src/lib/privado/pagamentos.js';
import { comOQueAEquipeDisse, pagamentosDaEquipe } from '../src/lib/privado/pagamentosDaEquipe.js';
import { completarRef } from '../src/lib/privado/notas.js';
import { participacoes } from '../src/lib/privado/participacoes.js';
import { juntarResolvidos, pedidosResolvidos } from '../src/lib/privado/pedidosResolvidos.js';
import { linhasDaSemana, pendenciasAbertas, pendenciasFeitas } from '../src/lib/privado/pendencias.js';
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

/**
 * Resumo da semana: o que está esperando alguém da equipe, ou '' se não houver nada. O mesmo recado do órgão para várias ordens é
 * uma linha só, como no Painel.
 * @param {{ cobrados?: any[], recados?: Map<string, any[]>, entregar?: ReturnType<typeof pedidosParaEntregar>, concorrer?: ReturnType<typeof montarConcorrer>, receber?: ReturnType<typeof aReceber>, cobradas?: ReturnType<typeof cobrancasPorNota>, pendencias?: ReturnType<typeof linhasDaSemana> }} d
 */
export function textoSemana({ cobrados = [], recados = new Map(), entregar, concorrer, receber, cobradas = new Map(), pendencias = [] } = {}) {
  const linhas = [];
  if (pendencias.length) {
    linhas.push('', '<b>Pendências da semana</b>');
    for (const p of pendencias.slice(0, 12)) linhas.push(`• ${p.quando ? `<b>${esc(p.quando)}</b>: ` : ''}${esc(p.texto)}`);
    if (pendencias.length > 12) linhas.push(`• e mais ${pendencias.length - 12} no Painel`);
  }
  const porRecado = new Map();
  for (const pd of cobrados) {
    const r = recados.get(pd.id)[0];
    const k = `${pd.orgao}|${r.texto}`;
    porRecado.set(k, { r, orgao: pd.orgao, docs: [...(porRecado.get(k)?.docs || []), nomeDoPedido(pd)] });
  }
  if (porRecado.size) {
    linhas.push('', '<b>O órgão está cobrando a entrega</b>');
    for (const { r, orgao, docs } of [...porRecado.values()].slice(0, 8))
      linhas.push(
        `• ${esc(docs.join(', '))} · ${esc(orgao)}, em ${dataBr(r.data.slice(0, 10))}: ${esc(r.texto.length > 220 ? `${r.texto.slice(0, 219)}…` : r.texto)}`,
      );
    if (porRecado.size > 8) linhas.push(`• e mais ${porRecado.size - 8} no Painel`);
  }
  if (receber?.cobrar.length) {
    linhas.push('', `<b>Para cobrar: ${moeda(receber.valorCobrar)}</b>`);
    for (const g of receber.cobrar.slice(0, 6)) {
      // a última cobrança: por e-mail ou marcada no site; se não foi de todas as notas, diz de quais
      const c = cobrancasDoGrupo(
        g.notas.map((l) => l.numero),
        cobradas,
      ).feitas[0];
      const de = c && c.notas.length < g.notas.length ? ` (só ${c.notas.length === 1 ? 'a nota' : 'as notas'} ${c.notas.join(', ')})` : '';
      linhas.push(
        `• ${esc(g.orgao)}: <b>${moeda(g.valor)}</b> em ${g.notas.length} ${g.notas.length === 1 ? 'nota' : 'notas'}, a mais antiga há ${g.dias} ${g.dias === 1 ? 'dia' : 'dias'}${c ? `; ${comoCobrou(c)} em ${dataBr(c.dia)}${de}` : ''}`,
      );
    }
    if (receber.cobrar.length > 6) linhas.push(`• e mais ${receber.cobrar.length - 6} no Painel`);
  }
  const conta = [];
  const n = entregar?.abertos.length || 0;
  if (n)
    conta.push(
      `• <b>${n}</b> ${n === 1 ? 'pedido' : 'pedidos'} para entregar e faturar (${moeda(entregar.valor)})${entregar.atrasados ? `, ${entregar.atrasados} com o prazo vencido` : ''}`,
    );
  const velhos = entregar?.antigos.length || 0;
  if (velhos) conta.push(`• ${velhos} ${velhos === 1 ? 'pedido antigo' : 'pedidos antigos'} sem nota, para dizer como ${velhos === 1 ? 'ficou' : 'ficaram'}`);
  const vir = concorrer?.concorrer.length || 0;
  const semData = (concorrer?.concorrer || []).filter((l) => l.passo.id === 'sem-data').length;
  if (vir) conta.push(`• <b>${vir}</b> ${vir === 1 ? 'licitação' : 'licitações'} a concorrer${semData ? `, ${semData} sem a data da disputa` : ''}`);
  const falta = concorrer?.resultado.length || 0;
  if (falta) conta.push(`• ${falta} ${falta === 1 ? 'disputa que já passou' : 'disputas que já passaram'}, sem o resultado`);
  if (conta.length) linhas.push('', '<b>O que está em aberto</b>', ...conta);
  return linhas.length ? ['📌 <b>Resumo da semana da Licitações Ágil</b>', ...linhas, '', `<a href="${CENTRAL}">Abrir a central</a>`].join('\n') : '';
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
  const [listaNotas, pedidos, controle, alertas, extrato, emailsDeCobranca, anotadas] = await Promise.all(
    ['notas', 'pedidos', 'controle', 'alertas', 'pagamentos', 'cobrancas', 'pendencias'].map((n) => lista(n, chave)),
  );
  // sem a planilha da equipe, o resto da agenda sai assim mesmo
  const editais = await meusEditais().catch((e) => console.log(`::warning::Avisos: ${e.message}`));
  // pago ou não pago: o extrato publicado, o que a equipe importou no site e as notas marcadas à mão
  const daEquipe = pagamentosDaEquipe(editais);
  const abrirCofre = async (cofre) => JSON.parse(gunzipSync(await decifrar(deBase64(cofre), chave)).toString('utf8'));
  const importado = daEquipe.extrato
    ? await abrirCofre(daEquipe.extrato.cofre).catch(() => console.log('::warning::Avisos: não abri o extrato importado no site.'))
    : null;
  const pagamentos = montarPagamentos([extrato, importado], await abrirParciais(daEquipe.notas, abrirCofre));
  const lidas = (listaNotas?.notas || []).map(completarRef);
  const notas = comOQueAEquipeDisse([...lidas, ...notasDoExtrato(pagamentos, lidas)], daEquipe);
  const central = montarCentral(
    processos,
    notas,
    pedidos?.pedidos || [],
    agora,
    controle,
    juntarResolvidos(pedidos?.resolvidos, pedidosResolvidos(editais)),
    pagamentos.em,
  );
  const disputas = montarDisputas(alertas?.alertas || [], processos, agora);
  const vaiEntrar = participacoes(editais);
  const entregar = pedidosParaEntregar(pedidos?.pedidos || [], central);
  const pendencias = pendenciasAbertas(anotadas?.pendencias, pendenciasFeitas(editais), new Set(entregar.abertos.map((pd) => pd.id)));
  const agenda = montarAgenda({ disputas, pedidos: pedidos?.pedidos || [], central, processos, participacoes: vaiEntrar, pendencias }, agora);
  const vespera = [...deHoje(agenda, hoje, agora), ...daVespera(agenda, hoje, (d) => !diaUtil(d) && new Date(`${d}T12:00:00Z`).getUTCDay() % 6 !== 0)];
  const atrasadas = agenda.filter((e) => e.tipo === 'entrega' && e.atrasado);
  const atas = atasVencendo(processos, central);
  const recados = recadosDosPedidos(pedidos?.pedidos || [], alertas?.alertas || [], central, notas);
  const emails = ligarCobrancas(emailsDeCobranca?.cobrancas, { notas, pedidos: pedidos?.pedidos || [], central, pagamentos, alertas: alertas?.alertas || [] });
  const cobradas = cobrancasPorNota(emails.ligadas, daEquipe);
  const semana = {
    recados,
    cobradas,
    cobrados: pedidosCobrados(pedidos?.pedidos || [], recados, central, agora),
    entregar,
    pendencias: linhasDaSemana(pendencias, hoje),
    concorrer: montarConcorrer(editais, disputas, agora),
    receber: aReceber({ notas, pedidos: pedidos?.pedidos || [], processos, central, pagamentos, recados }, hoje),
  };
  const semanal = args.includes('--semanal') || new Date(`${hoje}T12:00:00Z`).getUTCDay() === 1;
  console.log(
    `Avisos: ${processos.length} licitações, ${vaiEntrar.length} em que a Ágil vai entrar, ${agenda.length} compromissos na agenda, ` +
      `${vespera.length} para avisar (hoje e véspera), ` +
      `${pendencias.length} pendências anotadas (${semana.pendencias.length} da semana), ${atrasadas.length} entregas atrasadas, ${semana.entregar.abertos.length} pedidos para entregar, ${semana.cobrados.length} cobrados pelo órgão, ${semana.receber.notas} notas a receber (${notas.filter((n) => n.cancelado).length} canceladas fora), ${lidas.length} notas lidas (${lidas.filter((n) => n.ref?.empenho?.length).length} citam o empenho), ${cobradas.size} já cobradas (${emails.ligadas.length} e-mails ligados, ${emails.soltas.length} sem nota), ${atas.filter((a) => a.dentro).length} atas vencendo em ${DIAS_ATAS} dias${semanal ? ' (aviso da semana)' : ''}.`,
  );
  if (soVer) return;
  if (args.includes('--teste')) return enviar(`✅ Teste dos avisos da Licitações Ágil: ${agenda.length} compromissos na agenda.`);
  const v = textoVespera(vespera, atrasadas, hoje);
  if (v) await enviar(v);
  if (semanal) {
    const t = textoSemana(semana);
    if (t) await enviar(t);
    await enviar(textoAtas(atas));
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Avisos: ${e.message}`);
    process.exitCode = 1;
  });
