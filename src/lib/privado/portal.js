// Avisos dos portais AMM Licita e Licitar Digital (a mesma plataforma; os e-mails vêm de nao-responda@licitardigital.com.br).
// O site dos portais bloqueia leitura automática ("Acesso Restrito"), então a central acompanha as disputas pelos
// e-mails que o portal manda: prazo de intenção de recurso, documentos complementares, fase de recurso, reabertura,
// lote fracassado, sessão remarcada... Daqui sai só o que a central usa (processo, órgão, evento, prazo, lotes) e um
// resumo escrito pelo código, sem nome de pessoa: o texto do e-mail não é guardado.

/** Eventos que o portal avisa, na ordem em que são reconhecidos */
export const EVENTOS_PORTAL = {
  'recurso-prazo': 'Prazo para intenção de recurso',
  documentos: 'Documentos complementares',
  recurso: 'Fase de recurso',
  impugnacao: 'Impugnação respondida',
  esclarecimento: 'Esclarecimento respondido',
  proposta: 'Proposta alterada pelo órgão',
  fracassado: 'Lote fracassado',
  deserto: 'Lote deserto',
  reabertura: 'Processo reaberto',
  sessao: 'Sessão marcada',
  suspenso: 'Processo suspenso',
  fase: 'Lote mudou de fase',
  convocacao: 'Convocação',
  resultado: 'Resultado',
  finalizado: 'Processo finalizado',
  aviso: 'Aviso no processo',
};

/** Eventos em que a Ágil tem de agir dentro de um prazo */
export const EVENTOS_COM_PRAZO = new Set(['recurso-prazo', 'documentos', 'convocacao']);

const MAIUSCULAS_MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
/** "PREFEITURA MUNICIPAL DE FERVEDOURO" → "Prefeitura Municipal de Fervedouro" (nomes já escritos normalmente ficam como estão) */
function nomeDoOrgao(s) {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || /[a-zà-ú]/.test(t)) return t;
  return t
    .toLowerCase()
    .split(' ')
    .map((p, i) => (i > 0 && MAIUSCULAS_MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

/** "21/12/2026" e "14:16" → "2026-12-21T14:16:00-03:00" (horário de Brasília) */
function iso(data, hora = '00:00') {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data || '');
  const h = /^(\d{1,2})[:h](\d{2})/.exec(hora || '');
  if (!m || !h) return '';
  return `${m[3]}-${m[2]}-${m[1]}T${h[1].padStart(2, '0')}:${h[2]}:00-03:00`;
}
/** Data sem hora marcada: meio-dia, como na agenda (agenda.js) */
const SEM_HORA = '12:00';
/** O aviso diz só o dia, sem a hora? */
export const semHora = (s) => new RegExp(`T${SEM_HORA}:00-03:00$`).test(String(s || ''));
/** "2026-12-21T14:16:00-03:00" → "21/12 14:16"; sem hora marcada, "21/12" */
const dataCurta = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}${semHora(s) ? '' : ` ${s.slice(11, 16)}`}` : '');
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** "9 de fevereiro de 2027" → "09/02/2027"; "09/02/2027" fica como está */
function dataPorExtenso(s) {
  const m = /^(\d{1,2})º? de ([a-zç]+) de (\d{4})$/i.exec(String(s || '').trim());
  if (!m) return String(s || '');
  const mes = MESES.indexOf(m[2].toLowerCase().replace('marco', 'março')) + 1;
  return mes ? `${m[1].padStart(2, '0')}/${String(mes).padStart(2, '0')}/${m[3]}` : '';
}
/** Os links do e-mail vêm codificados (https:%2F%2Fapp.ammlicita.org.br%2Flogin) */
function decodificar(s) {
  try {
    return decodeURIComponent(String(s).replace(/%(?![0-9a-f]{2})/gi, '%25'));
  } catch {
    return String(s).replace(/%2F/gi, '/');
  }
}
/** "061/2026" → "61/2026" (para comparar com os processos da central) */
export const processoNormal = (s) => {
  const m = /^0*(\d{1,6})\/(\d{4})$/.exec(String(s || '').trim());
  return m ? `${m[1]}/${m[2]}` : '';
};
const lista = (s) => [...new Set(String(s || '').match(/\d+/g) || [])].slice(0, 12);
const lotesTexto = (l) => (l.length ? ` ${l.length === 1 ? 'no lote' : 'nos lotes'} ${l.join(', ')}` : '');

/**
 * Lê um e-mail do portal.
 * @param {{ assunto?: string, corpo?: string, origem?: string }} e
 * @returns {null | { portal: string, idPortal: string, processo: string, pregao: string, orgao: string, evento: string,
 *   prazo: string, sessao: string, lotes: string[], resumo: string }}  null se não for aviso de um processo
 */
export function eventoDoPortal({ assunto = '', corpo = '', origem = '' } = {}) {
  // código de login não interessa (e não pode ser guardado)
  if (/c[oó]digo de verifica/i.test(assunto) || /verificar seu e-?mail/i.test(corpo)) return null;
  const links = decodificar(corpo);
  // texto corrido, sem a marcação do e-mail (*negrito*, tabelas, títulos, links) e com espaço onde o e-mail colou frases
  const texto = `${assunto}\n${corpo}`
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*|#]+/g, ' ')
    .replace(/→/g, ' → ')
    .replace(/([a-zà-ú])([A-ZÀ-Ú][a-zà-ú])/g, '$1. $2')
    .replace(/\s+/g, ' ');
  const achar = (...res) => {
    for (const re of res) {
      const m = re.exec(texto);
      if (m) return m;
    }
    return null;
  };

  const idPortal = achar(/Processo de id:? ?(\d{3,9})/i)?.[1] || '';
  const processo = processoNormal(
    achar(
      /no processo (\d{1,6}\/\d{4})/i,
      /processo n[º°o]?\.? ?\(?(\d{1,6}\/\d{4})/i,
      /recursos no processo (\d{1,6}\/\d{4})/i,
      /Processo (\d{1,6}\/\d{4})/i,
    )?.[1],
  );
  const pregao = processoNormal(achar(/Preg[aã]o n?[º°o]?\.? ?(\d{1,6}\/\d{4})/i)?.[1]);
  const orgao = nomeDoOrgao(
    achar(
      /da organiza[cç][aã]o (.+?)(?:\.|,| Mensagem| O\(s\)| Data| Por favor| →| Acesse|$)/i,
      /do ente p[uú]blico (.+?)(?:\.|,| Mensagens| Como| →| Acesse|$)/i,
      /realizado pelo ente p[uú]blico (.+?)(?:\.|,| Como|$)/i,
      /publicado por (.+?)(?:,| ao qual|\.|$)/i,
      /O ente p[uú]blico (.+?) respondeu/i,
    )?.[1],
  );
  if (!idPortal && !processo) return null;

  const tem = (re) => re.test(texto);
  const DIA = String.raw`\d{2}\/\d{2}\/\d{4}|\d{1,2}º? de [a-zç]+ de \d{4}`;
  // "fica o certame SUSPENSO até o dia 09 de fevereiro de 2027": o dia em que ele volta
  const volta = achar(new RegExp(String.raw`suspens[oa][^.]{0,60}? at[eé] (?:o dia )?(${DIA})`, 'i'))?.[1];
  const evento = volta
    ? 'suspenso'
    : tem(/inten[cç][aã]o de recurs/i)
      ? 'recurso-prazo'
      : tem(/documentos complementares/i)
        ? 'documentos'
        : tem(/fase recursal|intera[cç][aã]o sobre recursos|contrarraz/i)
          ? 'recurso'
          : tem(/respondeu o\(a\) impugna/i)
            ? 'impugnacao'
            : tem(/respondeu o\(a\) esclarecimento|resposta da sua solicita/i)
              ? 'esclarecimento'
              : tem(/altera[cç][oõ]es na sua proposta|sua proposta para um ou mais lotes sofreu/i)
                ? 'proposta'
                : tem(/fracassad/i)
                  ? 'fracassado'
                  : tem(/desert[oa]/i)
                    ? 'deserto'
                    : tem(/reabertura|processo reaberto/i)
                      ? 'reabertura'
                      : tem(/remarcad|data da disputa|sess[aã]o (?:marcada|agendada|designada)/i)
                        ? 'sessao'
                        : tem(/mudou de fase/i)
                          ? 'fase'
                          : tem(/convoca/i)
                            ? 'convocacao'
                            : tem(/processo finalizado/i)
                              ? 'finalizado'
                              : tem(/adjudica|homologa|vencedor|arrematante/i)
                                ? 'resultado'
                                : 'aviso';

  const p = achar(/Prazo final:? ?(\d{2}\/\d{2}\/\d{4}) (\d{1,2}:\d{2})/i, /Data\/Hora Limite:? ?(\d{2}\/\d{2}\/\d{4}) (\d{1,2}:\d{2})/i);
  const prazo = p ? iso(p[1], p[2]) : '';
  const s = achar(
    // "remarcada para o dia 11/02/2027 (quinta-feira), às 08h15min"
    /remarcad[ao] para (?:o dia )?(\d{2}\/\d{2}\/\d{4})(?: ?\([^)]{3,20}\))?,? (?:[àa]s )?(\d{1,2}[:h]\d{2})/i,
    /Data da disputa[^→]*→ ?(\d{2}\/\d{2}\/\d{4}) (\d{1,2}:\d{2})/i,
    /sess[aã]o (?:marcada|agendada|designada) para (?:o dia )?(\d{2}\/\d{2}\/\d{4})(?: ?\([^)]{3,20}\))?,? (?:[àa]s )?(\d{1,2}[:h]\d{2})/i,
  );
  const sessao = volta ? iso(dataPorExtenso(volta), SEM_HORA) : s ? iso(s[1], s[2]) : '';
  const lotes = lista(achar(/Lote\(s\) ?:? ?([\d ,e]+?)(?:\.| Foi| mudou| →|$)/i, /Lote (\d+) foi declarado/i, /Lotes? (\d+(?:, ?\d+)*)/i)?.[1]);
  const minutos = achar(/em at[eé] (\d+) minuto/i)?.[1];
  const motivo = achar(/Motivo do fracasso:? ?([^.]{2,40})/i)?.[1]?.trim();
  const fase = achar(/Fase:? ?([A-Za-zÀ-ú ]{3,30}?) → ?([A-Za-zÀ-ú]{3,30})/i);
  // cada recurso ou contrarrazão traz a sua "Resposta:"; enquanto o órgão não responde, vem escrito "Aguardando resposta"
  const esperando = [...texto.matchAll(/Resposta: ?(\S+)/gi)].map((m) => /^aguardando/i.test(m[1]));
  const doOrgao = !esperando.length
    ? ''
    : esperando.every(Boolean)
      ? ' (aguardando a resposta do órgão)'
      : esperando.some(Boolean)
        ? ' (parte com resposta do órgão, parte aguardando)'
        : ' (com resposta do órgão)';

  const resumo =
    evento === 'suspenso'
      ? `Processo suspenso${sessao ? ` até ${dataCurta(sessao)}, quando volta` : ''}`
      : evento === 'recurso-prazo'
        ? `Prazo${minutos ? ` de ${minutos} min` : ''} para manifestar intenção de recurso${lotesTexto(lotes)}${prazo ? ` (até ${dataCurta(prazo)})` : ''}`
        : evento === 'documentos'
          ? `O órgão pediu documentos complementares${prazo ? `; anexar até ${dataCurta(prazo)}` : ''}`
          : evento === 'recurso'
            ? `Nova interação na fase de recurso${doOrgao}`
            : evento === 'impugnacao'
              ? `O órgão respondeu a impugnação${pregao ? ` do pregão ${pregao}` : ''}`
              : evento === 'esclarecimento'
                ? `O órgão respondeu o esclarecimento${pregao ? ` do pregão ${pregao}` : ''}`
                : evento === 'proposta'
                  ? 'O órgão alterou a sua proposta em um ou mais lotes'
                  : evento === 'fracassado' || evento === 'deserto'
                    ? `${lotes.length > 1 ? `Lotes ${lotes.join(', ')}` : `Lote ${lotes[0] || ''}`.trim()} declarado ${evento}${motivo ? ` (${motivo})` : ''}`
                    : evento === 'reabertura'
                      ? `Processo reaberto${sessao ? `; nova disputa em ${dataCurta(sessao)}` : ''}`
                      : evento === 'sessao'
                        ? sessao
                          ? `Disputa marcada para ${dataCurta(sessao)}`
                          : 'Data da disputa mudou'
                        : evento === 'fase'
                          ? `${lotes.length ? `Lote ${lotes.join(', ')}` : 'Lote'} mudou de fase${fase ? ` (${fase[1].trim()} → ${fase[2].trim()})` : ''}`
                          : evento === 'convocacao'
                            ? `Convocação no processo${prazo ? `; prazo até ${dataCurta(prazo)}` : ''}`
                            : evento === 'finalizado'
                              ? 'Processo finalizado'
                              : evento === 'resultado'
                                ? 'Resultado publicado no processo'
                                : 'Novo aviso no processo';

  const portal = /app2?\.ammlicita\.org\.br\/login/i.test(links)
    ? 'AMM Licita'
    : /app2?\.licitardigital\.com\.br\/login/i.test(links)
      ? 'Licitar Digital'
      : /amm ?licita/i.test(`${origem} ${texto}`)
        ? 'AMM Licita'
        : 'Licitar Digital';
  return { portal, idPortal, processo, pregao, orgao, evento, prazo, sessao, lotes, resumo };
}

const semAcento = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
/** "Prefeitura Municipal de Astolfo Dutra" e "PREFEITURA MUNICIPAL DE ASTOLFO DUTRA" → "astolfo dutra|prefeitura" */
export function chaveDoOrgao(nome) {
  const t = semAcento(nome)
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tipo = /camara/.test(t) ? 'camara' : /saae|servico autonomo|agua e esgoto/.test(t) ? 'saae' : /fundo/.test(t) ? 'fundo' : 'prefeitura';
  const cidade = t.replace(/^(prefeitura|camara|servico autonomo de agua e esgoto|saae|fundo)( municipal)?( de| do| da)? /, '').replace(/^(de|do|da) /, '');
  return `${cidade}|${tipo}`;
}

/**
 * Junta os avisos dos portais por processo: o que está em disputa, com o último evento e o prazo aberto.
 * @param {object[]} alertas  alertas da central (os que têm idPortal ou processo)
 * @param {any[]} [processos]  licitações ganhas (pasta do Drive): { chave, orgao, amm, processo: { numero, ano }, edital }
 * @param {Date} [agora]
 */
export function montarDisputas(alertas, processos = [], agora = new Date()) {
  const eventos = (alertas || []).filter((a) => a.idPortal || a.processo);
  // o mesmo processo aparece com id em uns e-mails e sem id em outros
  const idDe = new Map();
  for (const a of eventos) if (a.idPortal && a.processo && a.orgao) idDe.set(`${chaveDoOrgao(a.orgao)}|${a.processo}`, a.idPortal);
  const orgaoDoId = new Map();
  for (const a of eventos) if (a.idPortal && a.orgao) orgaoDoId.set(a.idPortal, a.orgao);
  const grupos = new Map();
  for (const a of eventos) {
    const orgao = a.orgao || orgaoDoId.get(a.idPortal) || '';
    const id = a.idPortal || (a.processo && orgao ? idDe.get(`${chaveDoOrgao(orgao)}|${a.processo}`) : '') || '';
    const k = id ? `id:${id}` : `${chaveDoOrgao(orgao)}|${a.processo}`;
    const g = grupos.get(k) || { chave: k, idPortal: id, portal: a.portal || '', processo: '', pregao: '', orgao: '', eventos: [] };
    g.processo ||= a.processo || '';
    g.pregao ||= a.pregao || '';
    g.orgao ||= orgao;
    g.portal ||= a.portal || '';
    g.eventos.push(a);
    grupos.set(k, g);
  }
  const ganhos = (processos || []).map((p) => ({
    p,
    amm: String(p.amm || ''),
    org: chaveDoOrgao(p.orgao),
    // a pasta guarda "060"; o e-mail às vezes "60"
    nums: new Set(
      [processoNormal(`${p.processo?.numero}/${p.processo?.ano}`), p.edital ? processoNormal(`${p.edital.numero}/${p.edital.ano}`) : ''].filter(Boolean),
    ),
  }));
  const agoraIso = agora.toISOString();
  // "volta em 09/02", sem hora: vale o dia inteiro
  const aindaVem = (s) => (semHora(s) ? s.replace(`T${SEM_HORA}`, 'T23:59') : s);
  const lista = [...grupos.values()].map((g) => {
    g.eventos.sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const ultimo = g.eventos[0];
    const prazos = g.eventos.filter((e) => e.prazo && new Date(e.prazo).toISOString() > agoraIso);
    const sessoes = g.eventos
      .filter((e) => e.sessao && new Date(aindaVem(e.sessao)).toISOString() > agoraIso)
      .sort((a, b) => String(a.sessao).localeCompare(String(b.sessao)));
    const org = chaveDoOrgao(g.orgao);
    const ganho = ganhos.find((x) => (g.idPortal && x.amm === g.idPortal) || (x.org === org && (x.nums.has(g.processo) || (g.pregao && x.nums.has(g.pregao)))));
    const dias = Math.floor((agora - new Date(ultimo.data)) / 864e5);
    // prazo aberto vem antes de tudo, mesmo num processo já ganho (outro lote, por exemplo)
    const situacao = prazos.length
      ? 'prazo'
      : ganho
        ? 'ganhou'
        : sessoes.length
          ? 'sessao'
          : ultimo.evento === 'finalizado'
            ? 'encerrado'
            : dias > 90
              ? 'parado'
              : 'andamento';
    // o e-mail às vezes só tem o id: o processo ganho completa órgão e número
    if (ganho) {
      g.orgao ||= ganho.p.orgao;
      g.processo ||= processoNormal(`${ganho.p.processo?.numero}/${ganho.p.processo?.ano}`);
    }
    return {
      ...g,
      ultimo,
      prazo: prazos.map((e) => e.prazo).sort()[0] || '',
      sessao: sessoes[0]?.sessao || '',
      // estava suspenso, e a data é a da volta
      volta: sessoes[0]?.evento === 'suspenso',
      ganho: ganho?.p.chave || '',
      dias,
      situacao,
      link: g.idPortal && g.portal === 'AMM Licita' ? `https://app2.ammlicita.org.br/pesquisa/${g.idPortal}` : '',
    };
  });
  const ordem = { prazo: 0, sessao: 1, andamento: 2, ganhou: 3, encerrado: 4, parado: 5 };
  return lista.sort(
    (a, b) =>
      ordem[a.situacao] - ordem[b.situacao] ||
      (a.prazo || a.sessao || '').localeCompare(b.prazo || b.sessao || '') ||
      String(b.ultimo.data).localeCompare(String(a.ultimo.data)),
  );
}
