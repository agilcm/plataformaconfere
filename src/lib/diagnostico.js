// Diagnóstico de licitações de uma empresa (aba Possíveis clientes): onde ela perdeu nos últimos 12 meses, por quanto,
// o que os números sugerem e como a assessoria da Ágil CM resolve. Vira um PDF no papel da Ágil e uma mensagem curta
// para o primeiro contato. Puro: recebe a empresa e as licitações da lista, devolve os blocos do PDF.
import { DE_ONDE } from '../data/agilOnde.js';
import { cnpjFormatado, diferenca, textoColocacao } from './possiveisClientes.js';

const moeda = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: v < 10 ? 4 : 2 }));
const moedaInteira = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const pct = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const lance = (v, desconto) => (v == null ? '—' : desconto ? `${pct(v)} de desconto` : moeda(v));
const inteiro = (n) => Number(n).toLocaleString('pt-BR');
const plural = (n, um, varios) => `${inteiro(n)} ${n === 1 ? um : varios}`;
// descrição do item na tabela: o começo basta para reconhecer o produto
const curta = (t, max = 64) => {
  const s = String(t || '').replace(/…$/, '');
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s;
};
const semAcento = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

/**
 * Quão perto a empresa ficou da vencedora: em % do preço (menor preço) ou em pontos percentuais (maior desconto).
 * Quando a porcentagem arredondaria para zero, a diferença vai em reais ("R$ 0,01 acima"): só é empate o lance igual.
 * @returns {{ valor: number, texto: string, empate?: boolean } | null}
 */
export function distancia(d) {
  if (d.venc == null || d.melhor == null) return null;
  if (d.desconto) {
    const pp = d.venc - d.melhor;
    if (Math.abs(pp) < 0.005) return { valor: 0, texto: 'mesmo desconto', empate: true };
    return { valor: pp, texto: `${pp.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} p.p. de desconto a menos` };
  }
  const dif = diferenca(d);
  if (dif == null) return null;
  const emReais = Math.abs(d.melhor - d.venc);
  // mesmo lance da vencedora: perdeu no desempate (costuma levar quem registrou o lance primeiro)
  if (emReais < 0.00005) return { valor: 0, texto: 'mesmo preço', empate: true };
  if (Math.abs(dif) < 0.05) return { valor: dif, texto: `${moeda(emReais)} ${dif > 0 ? 'acima' : 'abaixo'}` };
  return { valor: dif, texto: `${dif >= 0 ? '+' : ''}${pct(dif)}` };
}

/** Ficou perto: até 5% acima do preço vencedor, ou até 2 pontos de desconto abaixo */
export const ficouPerto = (d) => {
  const x = distancia(d);
  return !!x && x.valor >= 0 && x.valor <= (d.desconto ? 2 : 5);
};

/** Os números do diagnóstico */
export function analisar(empresa, licitacoes) {
  const ds = empresa.disputas || [];
  const conta = (f) => ds.filter(f).length;
  const orgaos = new Map();
  for (const d of ds) {
    const lic = licitacoes[d.lic];
    const k = `${lic.orgao}|${lic.municipio}`;
    orgaos.set(k, { orgao: lic.orgao, municipio: lic.municipio, uf: lic.uf, itens: (orgaos.get(k)?.itens || 0) + 1 });
  }
  const difs = ds
    .filter((d) => !d.desconto)
    .map((d) => diferenca(d))
    .filter((x) => x != null && x >= 0);
  const mediana = difs.length ? [...difs].sort((a, b) => a - b)[Math.floor(difs.length / 2)] : null;
  return {
    itens: ds.length,
    licitacoes: new Set(ds.map((d) => d.lic)).size,
    orgaos: [...orgaos.values()].sort((a, b) => b.itens - a.itens),
    segundo: conta((d) => d.col === 2),
    terceiroAoQuinto: conta((d) => d.col >= 3 && d.col <= 5),
    naoLevou: conta((d) => d.col === 0),
    perto: conta(ficouPerto),
    longe: difs.filter((x) => x > 20).length,
    comDiferenca: difs.length,
    medianaDiferenca: mediana,
    // lances por item contam a proposta: 1 = só mandou a proposta e não disputou
    soProposta: conta((d) => d.lances <= 1),
    empates: conta((d) => d.col >= 2 && !!distancia(d)?.empate),
    vitorias: empresa.vitorias || 0,
    valorNaMesa: ds.reduce((s, d) => s + (d.vt || 0), 0),
  };
}

/** Em ordem de "dá para virar": melhor preço sem levar, depois os mais perto da vencedora */
export function maisPerto(ds) {
  const chave = (d) => {
    if (d.col === 0) return -1;
    const x = distancia(d);
    return x ? Math.max(0, x.valor) : 999;
  };
  return [...ds].sort((a, b) => chave(a) - chave(b) || a.col - b.col);
}

/** O que os números sugerem (hipóteses, para conversar com a empresa) */
export function leituras(a) {
  const out = [];
  if (a.naoLevou)
    out.push(
      `Em ${plural(a.naoLevou, 'item', 'itens')} a empresa ofereceu o melhor preço e mesmo assim não levou. Isso costuma vir de documento de habilitação faltando ou vencido, proposta fora do modelo do edital ou desclassificação técnica: é perda que se evita conferindo tudo antes do envio.`,
    );
  if (a.empates)
    out.push(
      `Em ${plural(a.empates, 'item', 'itens')} a empresa deu o mesmo lance da vencedora e perdeu no desempate, que costuma ficar com quem registrou o lance primeiro. Lançar no momento certo evita esse tipo de perda.`,
    );
  if (a.perto)
    out.push(
      `Em ${plural(a.perto, 'item', 'itens')} a diferença para a vencedora foi pequena (até 5% no preço ou 2 pontos no desconto). Com estratégia de lance e acompanhamento da sessão, boa parte desses itens poderia ter outro resultado.`,
    );
  if (a.itens >= 4 && a.soProposta / a.itens >= 0.5)
    out.push(
      `Em ${plural(a.soProposta, 'item', 'itens')} a empresa mandou só a proposta e não deu lances na disputa. Acompanhar a sessão ao vivo e lançar no tempo certo costuma mudar a colocação.`,
    );
  if (a.comDiferenca >= 3 && a.longe / a.comDiferenca >= 0.5)
    out.push(
      `Na maior parte dos itens a diferença passou de 20%${a.medianaDiferenca != null ? ` (diferença típica: ${pct(a.medianaDiferenca)})` : ''}. Vale rever fornecedores e a composição do preço, e escolher melhor em quais itens entrar.`,
    );
  if (a.orgaos.length) {
    const top = a.orgaos.slice(0, 3).map((o) => `${o.orgao} (${plural(o.itens, 'item', 'itens')})`);
    out.push(`Onde a empresa mais disputa: ${top.join('; ')}. São compradores que já conhecem a empresa e voltam a licitar os mesmos itens.`);
  }
  if (a.vitorias) out.push(`A empresa também venceu ${plural(a.vitorias, 'item', 'itens')} no período: já tem estrutura para vender ao poder público.`);
  return out;
}

/** "da Zona da Mata (mineira)" ou "de Minas Gerais" */
const deOnde = (abrangencia, mineira = false) => (abrangencia === 'Zona da Mata' ? `da Zona da Mata${mineira ? ' mineira' : ''}` : 'de Minas Gerais');

/**
 * Blocos do PDF do diagnóstico.
 * @param {any} empresa  empresa da lista Possíveis clientes (todas as disputas, sem filtro)
 * @param {{ licitacoes: any[], desde?: string, ate?: string, atualizadoEm?: string, portal?: string }} dados
 * @param {{ data: string, contato: { whatsapp: string, email: string, site: string }, abrangencia?: string }} o
 *   abrangencia: de onde são as licitações analisadas ("Zona da Mata" ou, sem nada, Minas Gerais)
 */
export function blocosDiagnostico(empresa, dados, o) {
  const a = analisar(empresa, dados.licitacoes);
  const periodo = dados.desde ? `de ${dataBR(dados.desde)} a ${dataBR(dados.ate || dados.atualizadoEm)}` : 'dos últimos 12 meses';
  const lista = maisPerto(empresa.disputas || []).slice(0, 10);
  const resto = a.itens - lista.length;
  return [
    { type: 'date', text: o.data },
    { type: 'title', text: 'Diagnóstico de licitações' },
    { type: 'para', text: empresa.razao, bold: true, size: 12 },
    {
      type: 'para',
      text: [
        `CNPJ ${cnpjFormatado(empresa.cnpj)}`,
        empresa.cidade && `${empresa.cidade} - ${empresa.uf}`,
        empresa.fantasia && empresa.fantasia !== empresa.razao && empresa.fantasia,
      ]
        .filter(Boolean)
        .join(' · '),
      color: 'muted',
      gapAfter: 8,
    },
    {
      type: 'para',
      text: `Analisamos as licitações ${deOnde(o.abrangencia, true)} ${periodo} em que a empresa participou e não venceu. Os números abaixo saem das atas das sessões, publicadas pelos próprios órgãos no Portal Nacional de Contratações Públicas (PNCP).`,
    },
    { type: 'heading', text: 'Resumo' },
    {
      type: 'table',
      size: 9,
      widths: [1, 1, 1, 1, 1],
      header: ['Itens sem vencer', 'Licitações', '2º lugar', 'Perto da vencedora', 'Melhor preço sem levar'],
      headerAlign: ['center', 'center', 'center', 'center', 'center'],
      rows: [[a.itens, a.licitacoes, a.segundo, a.perto, a.naoLevou].map((v) => ({ text: inteiro(v), align: 'center', bold: true }))],
    },
    ...(a.valorNaMesa > 0
      ? [
          {
            type: 'rich',
            parts: [
              { text: 'Os itens que a empresa disputou e não levou somaram ' },
              { text: moedaInteira(a.valorNaMesa), bold: true },
              { text: ' nas propostas vencedoras.' },
            ],
            gapAfter: 6,
          },
        ]
      : []),
    { type: 'heading', text: 'Onde a empresa chegou mais perto' },
    {
      type: 'table',
      size: 8.2,
      widths: [2.1, 2.3, 0.9, 1.2, 1.2, 1],
      header: ['Órgão e data', 'Item', 'Colocação', 'Lance da empresa', 'Vencedora', 'Diferença'],
      headerAlign: ['left', 'left', 'center', 'right', 'right', 'right'],
      rows: lista.map((d) => {
        const lic = dados.licitacoes[d.lic];
        const dist = distancia(d);
        return [
          // o nome do órgão quase sempre já traz a cidade; o número do processo fica no link da aba
          `${lic.orgao}${semAcento(lic.orgao).includes(semAcento(lic.municipio)) ? '' : ` (${lic.municipio})`} · ${dataBR(lic.data)}`,
          `${d.lote ? 'Lote' : 'Item'} ${Number(d.item) || d.item}: ${curta(d.desc)}`,
          { text: textoColocacao(d.col).replace(', não levou', ''), align: 'center' },
          { text: lance(d.melhor, d.desconto), align: 'right' },
          { text: lance(d.venc, d.desconto), align: 'right' },
          { text: d.col === 0 ? 'não levou' : dist ? dist.texto : '—', align: 'right' },
        ];
      }),
    },
    ...(resto > 0 ? [{ type: 'para', text: `E mais ${plural(resto, 'item', 'itens')} com diferença maior.`, color: 'muted', size: 9 }] : []),
    { type: 'heading', text: 'O que os números mostram' },
    { type: 'bullets', items: leituras(a) },
    { type: 'heading', text: 'Como a Ágil CM ajuda' },
    {
      type: 'bullets',
      items: [
        'Monitoramento dos editais do seu ramo na região, com aviso diário.',
        'Conferência da habilitação e da proposta antes do envio, para não perder item por documento.',
        'Acompanhamento da sessão e estratégia de lances, item a item.',
        'Pedidos de esclarecimento, impugnações e recursos quando o resultado merece ser contestado.',
        'Certidões, cadastros e atestados sempre em dia.',
      ],
    },
    { type: 'para', text: 'Fale com a gente', bold: true },
    { type: 'para', text: `WhatsApp ${o.contato.whatsapp} · ${o.contato.email} · ${o.contato.site}`, gapAfter: 8 },
    {
      type: 'note',
      text: `Fonte: atas das sessões publicadas no PNCP pelo ${dados.portal || 'Portal de Compras Públicas'}, com todos os lances. Licitações feitas em outros portais não entram, porque eles não publicam a ata com os lances. Os motivos apontados são leituras dos números, para conversarmos; a causa de cada perda está na ata e no julgamento de cada licitação.`,
    },
  ];
}

/**
 * Mensagem curta para o primeiro contato (WhatsApp ou e-mail)
 * @param {{ abrangencia?: string, link?: string }} [o]  link: endereço do diagnóstico da empresa no site
 */
export function mensagemContato(empresa, dados, o = {}) {
  const a = analisar(empresa, dados.licitacoes);
  const fatos = [];
  if (a.naoLevou) fatos.push(`em ${plural(a.naoLevou, 'item', 'itens')} ofereceu o melhor preço e não levou`);
  if (a.segundo) fatos.push(`ficou em 2º lugar em ${plural(a.segundo, 'item', 'itens')}`);
  if (a.perto) fatos.push(`em ${plural(a.perto, 'item', 'itens')} perdeu por muito pouco`);
  if (!fatos.length) fatos.push(`disputou ${plural(a.itens, 'item', 'itens')} sem vencer`);
  const lista = fatos.length > 1 ? `${fatos.slice(0, -1).join(', ')} e ${fatos.at(-1)}` : fatos[0];
  return (
    `Olá! Sou da Ágil CM, ${DE_ONDE}. Analisamos as licitações públicas ${deOnde(o.abrangencia)} nos últimos 12 meses e vimos que a ${empresa.razao} ${lista}. ` +
    (o.link
      ? `Preparamos um diagnóstico gratuito mostrando onde dá para virar esse resultado, que você pode ver aqui: ${o.link} . Podemos conversar?`
      : `Preparamos um diagnóstico gratuito mostrando onde dá para virar esse resultado. Posso te enviar?`)
  );
}

// ---------------------------------------------------------------- nota de oportunidade (quem ligar primeiro)

const diasEntre = (de, ate) => Math.round((Date.parse(String(ate).slice(0, 10)) - Date.parse(String(de).slice(0, 10))) / 86400e3);
const valorCurto = (v) => {
  if (v >= 1e6) {
    const m = v / 1e6;
    return `R$ ${m.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${m >= 2 ? 'milhões' : 'milhão'}`;
  }
  return v >= 1e3 ? `R$ ${Math.round(v / 1e3).toLocaleString('pt-BR')} mil` : moedaInteira(v);
};

/**
 * Nota de 0 a 100: quanto vale ligar para a empresa agora. Soma quatro coisas:
 *   - perdas que dava para virar: itens em que ofertou o melhor preço e não levou, empatou ou ficou até 5% (2 p.p.)
 *     da vencedora (até 40 pontos);
 *   - quando foi a última disputa (até 25: quem disputou no último mês está com a dor fresca);
 *   - dinheiro na mesa: o valor que as vencedoras levaram nesses itens (até 20);
 *   - quantas licitações diferentes disputou (até 15: participa sempre, não foi um caso isolado).
 * @param {{ disputas: any[] }} empresa
 * @param {any[]} licitacoes
 * @param {string} hoje  AAAA-MM-DD
 * @returns {{ nota: number, faixa: 'quente' | 'morna' | 'fria', motivos: string[], perto: number, valorPerto: number, ultima: string, dias: number | null }}
 */
export function notaOportunidade(empresa, licitacoes, hoje) {
  const ds = empresa.disputas || [];
  const viravel = ds.filter((d) => d.col === 0 || ficouPerto(d) || (d.col >= 2 && !!distancia(d)?.empate));
  const valorPerto = viravel.reduce((s, d) => s + (d.vt || 0), 0);
  const ultima = ds.reduce((m, d) => {
    const data = String(licitacoes[d.lic]?.data || '');
    return data > m ? data : m;
  }, '');
  const dias = ultima ? Math.max(0, diasEntre(ultima, hoje)) : null;
  const nLic = new Set(ds.map((d) => d.lic)).size;
  const pPerto = Math.min(40, viravel.length * 8);
  const pRecente = dias == null ? 0 : dias <= 30 ? 25 : dias <= 90 ? 15 : dias <= 180 ? 5 : 0;
  const pValor = valorPerto >= 500e3 ? 20 : valorPerto >= 100e3 ? 15 : valorPerto >= 20e3 ? 10 : valorPerto > 0 ? 5 : 0;
  const pFreq = Math.min(15, nLic * 3);
  const nota = Math.min(100, pPerto + pRecente + pValor + pFreq);
  const motivos = [];
  if (viravel.length) motivos.push(`perdeu ${plural(viravel.length, 'item', 'itens')} por pouco ou com o melhor preço`);
  if (dias != null) motivos.push(dias === 0 ? 'disputou hoje' : `última disputa há ${plural(dias, 'dia', 'dias')}`);
  if (valorPerto > 0) motivos.push(`${valorCurto(valorPerto)} levados pelas vencedoras nesses itens`);
  if (nLic > 1) motivos.push(`${inteiro(nLic)} licitações disputadas`);
  return { nota, faixa: nota >= 60 ? 'quente' : nota >= 35 ? 'morna' : 'fria', motivos, perto: viravel.length, valorPerto, ultima, dias };
}

/**
 * Objeto do edital legível: sem o "[Portal…] - " do começo, sem o "registro de preços para futura e eventual" e, se
 * vier todo em maiúsculas, só com a primeira letra maiúscula.
 */
export function objetoLegivel(t) {
  let s = String(t || '')
    .replace(/^\s*\[[^\]]*\]\s*[-–:]?\s*/, '')
    .replace(/^(objeto\s*:\s*)/i, '')
    .replace(/^(o\s+)?registro\s+de\s+pre[cç]os?\s+(para|visando|objetivando)\s+(a\s+|à\s+)?((futura|eventual)\s+e\s+(futura|eventual)\s+)?/i, '')
    .trim();
  const letras = s.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letras && letras === letras.toUpperCase()) s = s.toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Mensagem de contato a partir de um edital aberto que combina com o que a empresa vende (motivo para ligar hoje).
 * @param {{ razao: string }} empresa
 * @param {{ orgao: string, municipio?: string, objeto?: string, titulo?: string, propostasAte?: string | null }} edital
 */
export function mensagemEdital(empresa, edital) {
  const prazo = edital.propostasAte ? ` (propostas até ${dataBR(edital.propostasAte)})` : '';
  const onde = edital.municipio && !semAcento(edital.orgao).includes(semAcento(edital.municipio)) ? ` de ${edital.municipio}` : '';
  const objeto = curta(objetoLegivel(edital.objeto || edital.titulo || 'fornecimento'), 110).replace(/\.$/, '');
  return (
    `Olá! Sou da Ágil CM, ${DE_ONDE}. Está aberta uma licitação de ${edital.orgao}${onde}${prazo}: ${objeto.charAt(0).toLowerCase()}${objeto.slice(1)}. ` +
    `É parecida com as que a ${empresa.razao} já disputou e perdeu por pouco. Podemos ajudar a preparar a proposta e acompanhar a sessão para virar esse resultado. Quer conversar?`
  );
}
