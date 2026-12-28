// Licitações a concorrer (aba A concorrer da Licitações Ágil): as licitações em que a Ágil vai entrar, com ou sem data marcada, e
// o que fazer em cada uma. Elas moram em Meus editais (src/lib/meusEditais.ts): entram quando a planilha de custos é criada, pela
// estrela na busca de editais ou à mão. As que têm data aparecem também na Agenda (agenda.js) e no aviso do Telegram.
// Puro, para rodar igual no navegador e nos testes.
import { mesmaDisputa } from './agenda.js';
import { semDisputa } from './dadosPregao.js';
import { cidadeDe } from './ondeComprar.js';
import { editalDaPlanilha, quandoDisputa, tipoDoOrgao, VAI_DISPUTAR } from './participacoes.js';

const FECHADAS = ['ganhamos', 'perdemos', 'desistimos'];
const EM_ESTUDO = ['interesse', 'analisando'];
const diaBrasilia = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** O que fazer agora numa licitação, pela etapa e pela data */
function proximoPasso({ etapa, dia, dias, hora, passou, modalidade }) {
  if (FECHADAS.includes(etapa)) return { id: 'fechada', texto: '' };
  if (!dia && semDisputa(modalidade)) return { id: 'documentos', texto: 'Não tem dia de disputa: enviar os documentos dentro do prazo do edital.' };
  if (!dia) return { id: 'sem-data', texto: 'Falta a data da disputa: com ela, a licitação entra na agenda e no aviso do Telegram.' };
  if (passou) return { id: 'resultado', texto: 'A disputa já passou. Como foi?' };
  const quando = `${dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : `em ${dias} dias`}${hora ? `, às ${hora}` : ''}`;
  if (EM_ESTUDO.includes(etapa)) return { id: 'decidir', texto: `Decidir se vai entrar: a disputa é ${quando}.` };
  if (etapa === 'enviada') return { id: 'disputar', texto: `Proposta enviada. Entrar na sala de disputa ${quando}.` };
  return { id: 'proposta', texto: `Terminar a planilha e enviar a proposta no portal antes da disputa, ${quando}.` };
}

/**
 * Separa as licitações da lista em grupos, cada uma com a data, o próximo passo e o último aviso do portal.
 * @param {Record<string, any>} editais  Meus editais (os registros "funil:" ficam de fora)
 * @param {any[]} [disputas]  o que os portais avisaram por e-mail (portal.js, montarDisputas)
 * @param {Date} [agora]
 * @returns {{ concorrer: any[], resultado: any[], estudo: any[], fechadas: any[] }}
 *   concorrer: vai entrar (primeiro as com data, da mais próxima para a mais distante; depois as sem data)
 *   resultado: a disputa já passou e falta dizer como foi
 *   estudo:    marcadas com a estrela, ainda sem decisão; as que já passaram ficam de fora
 *   fechadas:  ganhou, não ganhou ou desistiu, da mais nova para a mais velha
 */
export function montarConcorrer(editais, disputas = [], agora = new Date()) {
  const hoje = diaBrasilia(agora);
  const out = { concorrer: [], resultado: [], estudo: [], fechadas: [] };
  for (const [id, m] of Object.entries(editais || {})) {
    if (!m?.edital || m.removido || id.startsWith('funil:')) continue;
    const e = m.edital;
    const data = quandoDisputa(e.propostasAte);
    const dia = data.slice(0, 10);
    const hora = data.length > 10 ? data.slice(11, 16) : '';
    // no dia, com hora marcada, vale até duas horas depois do começo
    const passou = !!dia && (hora ? new Date(data).getTime() + 2 * 3600e3 < agora.getTime() : dia < hoje);
    const dias = dia ? diasEntre(hoje, dia) : null;
    const portal = disputas.find((d) => mesmaDisputa(d, e)) || null;
    const l = { id, ...m, data, dia, hora, dias, passou, portal, passo: proximoPasso({ etapa: m.etapa, dia, dias, hora, passou, modalidade: e.modalidade }) };
    if (FECHADAS.includes(m.etapa)) out.fechadas.push(l);
    else if (EM_ESTUDO.includes(m.etapa)) {
      if (!passou) out.estudo.push(l);
    } else if (VAI_DISPUTAR.includes(m.etapa)) (passou ? out.resultado : out.concorrer).push(l);
  }
  const porData = (a, b) => (a.data || '9999').localeCompare(b.data || '9999') || String(a.edital.titulo).localeCompare(String(b.edital.titulo));
  out.concorrer.sort(porData);
  out.estudo.sort(porData);
  out.resultado.sort((a, b) => porData(b, a));
  out.fechadas.sort((a, b) => String(b.data || b.atualizadoEm).localeCompare(String(a.data || a.atualizadoEm)));
  return out;
}

const semAcento = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const idDaPlanilha = (link) => String(link || '').match(/\/d\/([\w-]{20,})/)?.[1] || '';

/**
 * As planilhas de cotação que estão no Drive e ainda não viraram uma licitação da lista: disputa de hoje em diante ou, sem data
 * na aba, mexidas nos últimos dias. A que já diz a data de uma disputa que passou fica de fora. `disputa`: órgão, pregão, processo,
 * ID, data e hora, quando a planilha foi criada no site (entra na lista sem digitar nada).
 * @param {any[]} abas  as abas lidas das planilhas (cotacao.ts, AbaPesquisada)
 * @param {Record<string, any>} editais
 */
export function planilhasForaDaLista(abas, editais, agora = new Date(), diasRecentes = 21) {
  const hoje = diaBrasilia(agora);
  const limite = diaBrasilia(new Date(agora.getTime() - diasRecentes * 864e5));
  const jaTem = new Set(Object.values(editais || {}).map((m) => idDaPlanilha(m?.edital?.planilha)));
  const naLista = Object.values(editais || {}).flatMap((m) =>
    (String(m?.edital?.titulo || '').match(/\d+\/\d{4}/g) || []).map((pregao) => ({
      pregao,
      cidade: semAcento(m.edital.municipio || cidadeDe(m.edital.orgao || '')),
      tipo: tipoDoOrgao(m.edital.orgao),
    })),
  );
  const porArquivo = new Map();
  for (const a of abas || []) {
    const id = a.arquivoId || idDaPlanilha(a.link);
    if (!id || jaTem.has(id)) continue;
    const comData = /^20\d{2}-\d{2}-\d{2}/.test(a.data || '') && a.data.slice(0, 10) >= hoje;
    if (!comData && a.ident?.datas?.length) continue;
    if (!comData && String(a.modificado || '').slice(0, 10) < limite) continue;
    // o pregão desta planilha ("Pregão 20-2026 - Cidade") já está na lista, guardado sem o link dela; o mesmo número em outra
    // cidade é outra licitação
    const cidade = semAcento(
      String(a.arquivo || '')
        .split(/\s[-–]\s/)
        .slice(1)
        .join(' '),
    );
    const pregao =
      a.disputa?.pregao ||
      String(a.arquivo || '')
        .match(/\d+[/_-]\d{4}/)?.[0]
        ?.replace(/[_-]/, '/') ||
      '';
    const mesma = (x) =>
      x.pregao === pregao &&
      (!a.disputa || x.tipo === tipoDoOrgao(a.disputa.orgao)) &&
      (!cidade || !x.cidade || cidade.includes(x.cidade) || x.cidade.includes(cidade));
    if (pregao && naLista.some(mesma)) continue;
    const antes = porArquivo.get(id);
    if (antes && !(comData && !antes.data)) continue;
    porArquivo.set(id, {
      id,
      nome: a.arquivo,
      link: a.link || `https://docs.google.com/spreadsheets/d/${id}/edit`,
      data: comData ? (a.disputa?.data === a.data.slice(0, 10) && a.disputa.hora ? `${a.disputa.data}T${a.disputa.hora}` : a.data) : '',
      disputa: a.disputa || null,
      modificado: a.modificado || '',
      pregao,
    });
  }
  return [...porArquivo.values()].sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999') || b.modificado.localeCompare(a.modificado));
}

/**
 * Uma licitação digitada à mão, no formato de Meus editais (a mesma chave da planilha de custos: criar a planilha do mesmo
 * pregão depois completa esta linha, não abre outra).
 * @param {{ orgao: string, modalidade?: string, pregao: string, processo?: string, data?: string, hora?: string, portal?: string, idPortal?: string, planilha?: string }} d
 */
export function editalDigitado(d) {
  const e = editalDaPlanilha(
    {
      dados: {
        orgao: d.orgao.trim(),
        modalidade: d.modalidade || 'Pregão',
        pregao: d.pregao.trim(),
        processo: (d.processo || '').trim(),
        data: d.data || '',
        hora: d.hora || '',
        portal: d.portal || '',
        idPortal: (d.idPortal || '').trim(),
      },
      itens: [],
    },
    (d.planilha || '').trim(),
  );
  // órgão sem "Prefeitura de" na frente: a cidade é ele mesmo
  return { ...e, municipio: e.municipio || cidadeDe(d.orgao), itens: undefined };
}
