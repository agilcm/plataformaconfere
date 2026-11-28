// Consulta CNPJ → "CNPJ problemático": empresas das cidades escolhidas (src/data/problematicosConfig.js) com o CNPJ
// inapto ou excluídas do Simples ou do MEI no ano da base da Receita ou no anterior, com sócios, contato e o motivo
// provável. A Receita não publica o motivo da exclusão na base aberta (só a Consulta Optantes do Portal do Simples, por
// CNPJ e com captcha), então ele é deduzido pelo que aconteceu com a empresa. Regras puras: o script
// scripts/cnpj-problematico.mjs monta a lista com elas. O que só a página usa (ordem, filtros, mensagem do WhatsApp e
// planilha) fica em src/lib/cnpjProblematicoPagina.js: mudar ESTE arquivo dispara o workflow "CNPJ problemático", que
// relê o cnpj.db inteiro do Drive (28 GB), e o Drive bloqueia o arquivo por até 24 horas se ele for baixado muitas vezes.

export const CLASSES = {
  problema: 'Problema (ato administrativo)',
  crescimento: 'Crescimento (faturamento)',
  verificar: 'Verificar',
};
export const PRIORIDADES = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
export const ORDEM_CLASSE = { problema: 0, verificar: 1, crescimento: 2 };
export const ORDEM_PRIORIDADE = { alta: 0, media: 1, baixa: 2 };

export const SITUACOES = { '01': 'Nula', '02': 'Ativa', '03': 'Suspensa', '04': 'Inapta', '08': 'Baixada' };
export const PORTES = { '00': 'Não informado', '01': 'Microempresa', '03': 'Empresa de pequeno porte', '05': 'Demais' };
export const FAIXAS = {
  0: 'Não se aplica',
  1: 'Até 12 anos',
  2: '13 a 20 anos',
  3: '21 a 30 anos',
  4: '31 a 40 anos',
  5: '41 a 50 anos',
  6: '51 a 60 anos',
  7: '61 a 70 anos',
  8: '71 a 80 anos',
  9: 'Mais de 80 anos',
};

// ---------------------------------------------------------------- formatos

/** "20261231" → "2026-12-31"; vazio para data nula ("00000000", "0", "") */
export const dataIso = (s) => {
  const v = String(s || '').trim();
  return /^\d{8}$/.test(v) && !v.startsWith('0000') ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : '';
};
/** "2026-12-31" → "31/12/2026" */
export const dataBr = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400e3;
export const hoje = () => new Date().toISOString().slice(0, 10);

/**
 * Data em que a saída do Simples ou do MEI vale. A base da Receita grava a saída de 1º de janeiro como 31/12 (o último
 * dia no regime): "2025-12-31" → "2026-01-01". Na inapta, a data da inaptidão.
 */
export const efeitoCaso = (c) => (c && c.tipo !== 'inapta' && /-12-31$/.test(c.data || '') ? `${Number(c.data.slice(0, 4)) + 1}-01-01` : c?.data || '');
/** Ano em que o caso vale (o da saída, nas exclusões) */
export const anoCaso = (c) => efeitoCaso(c).slice(0, 4);
const efeito = (d) => efeitoCaso({ tipo: 'saida', data: d });

/** CPF mascarado como a Receita publica ("***654321**") → "***.654.321-**"; CNPJ de sócio PJ formatado */
export function docMascarado(d) {
  const v = String(d || '').trim();
  if (/^\*{3}\d{6}\*{2}$/.test(v)) return `***.${v.slice(3, 6)}.${v.slice(6, 9)}-**`;
  if (/^\d{14}$/.test(v)) return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12)}`;
  return v;
}

/** Empresário individual/MEI antigo: a Receita grava o CPF no fim do nome. Fica só a parte do meio, mascarada. */
export function titularCpf(nome) {
  const m = /(\d{11})\s*$/.exec(String(nome || ''));
  return m ? `***.${m[1].slice(3, 6)}.${m[1].slice(6, 9)}-**` : '';
}
/** Nome empresarial sem o CPF do fim (empresário individual) */
export const semCpf = (nome) =>
  String(nome || '')
    .replace(/\s*\d{11}\s*$/, '')
    .trim();
/** Nome do titular do MEI: sem o CNPJ do começo ("11.222.333 FULANA DE TAL ...") e sem o CPF do fim */
export const nomeTitular = (nome) => semCpf(nome).replace(/^\d{2}\.\d{3}\.\d{3}\s+/, '');

/** Telefone "ddd + número" só com dígitos; vazio se não houver número */
export function telefone(ddd, numero) {
  const n = String(numero || '').replace(/\D/g, '');
  if (!n) return '';
  return String(ddd || '').replace(/\D/g, '') + n;
}

/** E-mail que parece ser do contador da empresa (sinal de que ela já tem contabilidade) */
export const emailDeContador = (email) => /contab|contador|cont[aá]bil|escritorio|escritório|assessoria|fiscal|consultoria/i.test(String(email || ''));

export const individual = (natureza) => /Empres[aá]rio|Individual/i.test(String(natureza || ''));

// ---------------------------------------------------------------- motivo provável

/**
 * Motivo provável da saída do MEI.
 * @param {{ situacao: string, dataSituacao: string, motivoSituacao: string }} est
 * @param {{ opcao: string, dataExclusao: string, dataExclusaoMei: string }} s
 * @param {string} naturezaNome
 * @returns {{ classe: 'problema' | 'crescimento' | 'verificar', motivo: string }}
 */
export function motivoMei(est, s, naturezaNome) {
  const dm = s.dataExclusaoMei;
  const ds = s.dataExclusao;
  if (est.situacao === '04' && est.dataSituacao && dias(est.dataSituacao, dm) <= 45)
    return { classe: 'problema', motivo: `Saiu do MEI quando o CNPJ foi declarado inapto (${(est.motivoSituacao || 'motivo não informado').toLowerCase()})` };
  if (s.mei === 'S' && s.dataOpcaoMei && s.dataOpcaoMei > dm)
    return { classe: 'verificar', motivo: `Saiu do MEI em ${dataBr(efeito(dm))} e já voltou ao MEI em ${dataBr(s.dataOpcaoMei)}: o problema parece resolvido` };
  if (ds && ds === dm) return { classe: 'problema', motivo: 'Excluído do MEI e do Simples na mesma data, de ofício (em geral por débitos ou irregularidade)' };
  if (s.opcao === 'S') {
    let motivo = 'Saiu do MEI e continua no Simples como ME: faturamento acima do limite, entrada de sócio, filial ou atividade não permitida ao MEI';
    if (naturezaNome && !individual(naturezaNome)) motivo += `. Hoje é ${naturezaNome}`;
    return { classe: 'crescimento', motivo };
  }
  if (ds && ds > dm) return { classe: 'problema', motivo: `Saiu do MEI e depois foi excluído também do Simples, a partir de ${dataBr(efeito(ds))}` };
  return { classe: 'verificar', motivo: 'Saiu do MEI e não está no Simples; confirmar na Consulta Optantes' };
}

/**
 * Motivo provável da exclusão do Simples.
 * @returns {{ classe: 'problema' | 'verificar', motivo: string }}
 */
export function motivoSimples(est, s) {
  const ds = s.dataExclusao;
  const voltou = s.dataOpcao && s.dataOpcao > ds && s.opcao === 'S' ? ` Já voltou ao Simples em ${dataBr(s.dataOpcao)}.` : '';
  if (est.situacao === '04' && est.dataSituacao && dias(est.dataSituacao, ds) <= 45)
    return {
      classe: 'problema',
      motivo: `Excluído do Simples quando o CNPJ foi declarado inapto (${(est.motivoSituacao || 'motivo não informado').toLowerCase()}).${voltou}`,
    };
  // já voltou ao Simples depois da exclusão: o problema parece resolvido (sai da prioridade)
  if (voltou)
    return {
      classe: 'verificar',
      motivo: `${ds.endsWith('-12-31') ? 'Exclusão com efeito em 1º de janeiro (em geral por débitos)' : 'Exclusão no meio do ano'}.${voltou} O problema parece resolvido: ofereça acompanhamento.`,
    };
  if (s.dataExclusaoMei && s.dataExclusaoMei === ds)
    return { classe: 'problema', motivo: 'Excluído do Simples e do MEI na mesma data, de ofício (em geral por débitos).' };
  if (ds.endsWith('-12-31'))
    return {
      classe: 'problema',
      motivo: 'Exclusão com efeito em 1º de janeiro: em geral a exclusão anual de ofício por débitos; pode também ter sido pedido da empresa.',
    };
  return { classe: 'verificar', motivo: 'Exclusão no meio do ano: pedido da empresa, mudança de atividade, excesso de receita ou ato de ofício.' };
}

/**
 * Os casos de um estabelecimento: inapto, excluído do Simples e/ou do MEI nos anos pedidos (só empresas ainda abertas
 * entram pelas exclusões). Vazio se não houver nenhum.
 * @param {{ situacao: string, dataSituacao: string, motivoSituacao: string }} est
 * @param {{ opcao: string, dataOpcao: string, dataExclusao: string, mei: string, dataOpcaoMei: string, dataExclusaoMei: string } | null} s
 * @param {string} naturezaNome
 * @param {string[]} anos  ex.: ['2025', '2026']
 */
export function casosDe(est, s, naturezaNome, anos) {
  const casos = [];
  if (est.situacao === '04')
    casos.push({
      tipo: 'inapta',
      data: est.dataSituacao,
      classe: 'problema',
      motivo: `CNPJ inapto desde ${dataBr(est.dataSituacao)}: ${(est.motivoSituacao || 'motivo não informado').toLowerCase()}`,
    });
  const aberta = ['02', '03', '04'].includes(est.situacao);
  // o ano vale pela data gravada ou pela de efeito: a saída de 01/01/2025 vem gravada como 31/12/2024
  const noPeriodo = (d) => anos.includes(d.slice(0, 4)) || anos.includes(efeito(d).slice(0, 4));
  if (s && aberta) {
    if (s.dataExclusao && noPeriodo(s.dataExclusao)) casos.push({ tipo: 'simples', data: s.dataExclusao, ...motivoSimples(est, s) });
    if (s.dataExclusaoMei && noPeriodo(s.dataExclusaoMei)) casos.push({ tipo: 'mei', data: s.dataExclusaoMei, ...motivoMei(est, s, naturezaNome) });
  }
  return casos;
}

/** A classe mais grave entre os casos */
export const classeDe = (casos) => casos.map((c) => c.classe).sort((a, b) => ORDEM_CLASSE[a] - ORDEM_CLASSE[b])[0] || 'verificar';

/**
 * Alta: problema e com telefone ou e-mail que não é de contador. Média: problema com e-mail de contador, ou crescimento
 * sem contador. Baixa: o resto.
 */
export function prioridadeDe(r) {
  const contato = Boolean(r.tel1 || r.tel2 || r.email);
  const contador = emailDeContador(r.email);
  if (r.classe === 'problema' && contato) return contador ? 'media' : 'alta';
  if (r.classe === 'crescimento' && contato && !contador) return 'media';
  return 'baixa';
}

export const rotuloCaso = (c) =>
  c.tipo === 'inapta' ? 'CNPJ inapto' : `${efeitoCaso(c) > hoje() ? 'Sai' : 'Saiu'} do ${c.tipo === 'simples' ? 'Simples' : 'MEI'} em ${dataBr(efeitoCaso(c))}`;

/** Anos das saídas do Simples e do MEI (pela data de efeito), para os filtros e as abas da planilha */
export function anosDosCasos(anos, lista) {
  const todos = new Set(anos || []);
  for (const r of lista || []) for (const c of r.casos || []) if (c.tipo !== 'inapta' && c.data) todos.add(anoCaso(c));
  return [...todos].sort();
}
