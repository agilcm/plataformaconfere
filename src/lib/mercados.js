// Possíveis clientes · Mercados da Zona da Mata no Lucro Presumido ou Real (prospeccao/mercados.bin) e Empresas com mais
// de 50 funcionários (prospeccao/grandes.bin, RAIS cruzada com o cadastro), tirados do cnpj.db por
// scripts/cadastro-cnpj.mjs: tipo, setor, rede, filtros, ordem, mensagem de contato e planilha.
import { DE_ONDE } from '../data/agilOnde.js';
import { chaveMunicipio, MICRORREGIOES, microrregiaoDe } from '../data/zonaDaMata.js';

export const TIPOS_MERCADO = { 4711301: 'Hipermercado', 4711302: 'Supermercado', 4712100: 'Minimercado / mercearia' };
export const PORTES = { '01': 'Microempresa', '03': 'Pequeno porte', '05': 'Demais', '00': 'Não informado' };

const NOMES = new Map(
  Object.values(MICRORREGIOES)
    .flat()
    .map((n) => [chaveMunicipio(n), n]),
);
const sem = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

/** A cidade como o IBGE escreve ("DONA EUSEBIA" → "Dona Euzébia") */
export const nomeDaCidade = (receita) => NOMES.get(chaveMunicipio(receita)) || String(receita || '');
export const microDe = (receita) => microrregiaoDe(receita) || '';

/** (32) 99999-0000 / (32) 3421-0000 */
export const telefoneFormatado = (t) => String(t || '').replace(/^(\d{2})(\d{4,5})(\d{4})$/, (_, d, a, b) => `(${d}) ${a}-${b}`) || '';
/** Celular (11 dígitos, 9 depois do DDD): dá para chamar no WhatsApp */
export const ehCelular = (t) => /^\d{2}9\d{8}$/.test(String(t || ''));

// setor pela divisão da CNAE (os dois primeiros dígitos)
const FAIXAS_SETOR = [
  [1, 3, 'Agropecuária'],
  [5, 9, 'Indústria extrativa'],
  [10, 33, 'Indústria'],
  [35, 39, 'Energia, água e resíduos'],
  [41, 43, 'Construção'],
  [45, 47, 'Comércio'],
  [49, 53, 'Transporte e logística'],
  [55, 56, 'Hotelaria e alimentação'],
  [58, 63, 'Informação e comunicação'],
  [64, 66, 'Finanças e seguros'],
  [68, 68, 'Imobiliárias'],
  [69, 75, 'Serviços profissionais'],
  [77, 82, 'Serviços administrativos e limpeza'],
  [84, 84, 'Administração pública'],
  [85, 85, 'Educação'],
  [86, 88, 'Saúde e assistência social'],
  [90, 93, 'Cultura, esporte e lazer'],
  [94, 96, 'Outros serviços'],
  [97, 99, 'Outros'],
];
/**
 * Setor da atividade (CNAE de 7 dígitos)
 * @returns {string}
 */
export function setorDe(cnae) {
  const d = Number(
    String(cnae || '')
      .padStart(7, '0')
      .slice(0, 2),
  );
  return String(FAIXAS_SETOR.find(([a, b]) => d >= Number(a) && d <= Number(b))?.[2] || 'Outros');
}
/** A partir de 100 empregados: cota de PcD (Lei 8.213/1991, art. 93) e Relatório de Transparência Salarial (Lei 14.611/2023) */
export const OBRIGADA_100 = 100;
export const obrigada100 = (x) => (x.vinculos || 0) >= OBRIGADA_100;
/** Sistema do Ministério do Trabalho que emite a Certidão de Cota PcD pelo CNPJ (tem captcha: só pela pessoa) */
export const SITE_CERTIDAO_PCD = 'https://certidoes.sit.trabalho.gov.br/pcdreab';
export const FAIXAS_FUNCIONARIOS = [
  ['100+', '100 ou mais (cota de PcD e igualdade salarial)', 100, Infinity],
  ['51-99', 'De 51 a 99', 51, 99],
  ['100-249', 'De 100 a 249', 100, 249],
  ['250-499', 'De 250 a 499', 250, 499],
  ['500+', '500 ou mais', 500, Infinity],
];

/** Quantas lojas cada empresa (raiz do CNPJ) tem na lista */
export function lojasPorEmpresa(lista) {
  const m = new Map();
  for (const x of lista) m.set(x.cnpj.slice(0, 8), (m.get(x.cnpj.slice(0, 8)) || 0) + 1);
  return m;
}

/** Nome para mostrar e para a mensagem: o fantasia ou, sem ele, a razão social */
export const nomeDoMercado = (x) => x.fantasia || x.razao || '';

/**
 * @param {any[]} lista
 * @param {{ busca?: string, micro?: string, cidade?: string, tipo?: string, setor?: string, funcionarios?: string, porte?: string, soMatriz?: boolean, contatados?: Record<string, string>, situacao?: '' | 'novos' | 'contatados' }} f
 */
export function filtrarMercados(lista, f = {}) {
  const q = sem(f.busca);
  return lista.filter(
    (x) =>
      (!f.micro || microDe(x.cidade) === f.micro) &&
      (!f.cidade || x.cidade === f.cidade) &&
      (!f.tipo || x.cnae === f.tipo) &&
      (!f.setor || setorDe(x.cnae) === f.setor) &&
      (!f.funcionarios || FAIXAS_FUNCIONARIOS.some(([id, , min, max]) => id === f.funcionarios && (x.vinculos || 0) >= min && (x.vinculos || 0) <= max)) &&
      (!f.porte || x.porte === f.porte) &&
      (!f.soMatriz || x.matriz) &&
      (!f.situacao || (f.situacao === 'contatados') === !!f.contatados?.[x.cnpj]) &&
      (!q || sem(`${x.fantasia} ${x.razao} ${x.cnpj} ${x.bairro} ${nomeDaCidade(x.cidade)} ${x.endereco}`).includes(q)),
  );
}

export const ORDENS_MERCADO = {
  capital: 'Maior capital social',
  rede: 'Maiores redes primeiro',
  cidade: 'Cidade',
  nome: 'Nome',
  antigos: 'Mais antigos primeiro',
};

export const ORDENS_GRANDES = {
  funcionarios: 'Mais funcionários',
  capital: 'Maior capital social',
  cidade: 'Cidade',
  nome: 'Nome',
  antigos: 'Mais antigos primeiro',
};

export function ordenarMercados(lista, ordem, lojas = lojasPorEmpresa(lista)) {
  const nome = (a, b) => nomeDoMercado(a).localeCompare(nomeDoMercado(b), 'pt-BR');
  const por = {
    funcionarios: (a, b) => (b.vinculos || 0) - (a.vinculos || 0) || nome(a, b),
    capital: (a, b) => (b.capital || 0) - (a.capital || 0) || nome(a, b),
    rede: (a, b) => (lojas.get(b.cnpj.slice(0, 8)) || 1) - (lojas.get(a.cnpj.slice(0, 8)) || 1) || (b.capital || 0) - (a.capital || 0) || nome(a, b),
    cidade: (a, b) => nomeDaCidade(a.cidade).localeCompare(nomeDaCidade(b.cidade), 'pt-BR') || nome(a, b),
    nome,
    antigos: (a, b) => String(a.abertura || '9').localeCompare(String(b.abertura || '9')) || nome(a, b),
  };
  return [...lista].sort(por[ordem] || por.capital);
}

/** A mensagem de contato para o mercado (WhatsApp ou e-mail) */
export function mensagemMercado(x) {
  const nome = nomeDoMercado(x);
  return (
    `Olá! Tudo bem? Aqui é da Ágil CM, ${DE_ONDE}, consultoria para empresas do Lucro Presumido e do Lucro Real.\n\n` +
    `Atendemos supermercados e mercados da Zona da Mata na revisão dos tributos que o varejo de alimentos costuma pagar a mais: ` +
    `PIS e COFINS de produtos monofásicos e da cesta básica, ICMS-ST e enquadramento dos produtos. Quando há pagamento a mais, ` +
    `dá para recuperar o que foi pago nos últimos 5 anos.\n\n` +
    `Fazemos uma análise inicial sem custo para ${nome ? `o ${nome}` : 'a sua empresa'}${x.cidade ? ` (${nomeDaCidade(x.cidade)})` : ''}. Podemos conversar?`
  );
}
export const assuntoMercado = (x) => `Revisão tributária para ${nomeDoMercado(x) ? `o ${nomeDoMercado(x)}` : 'a sua empresa'}`;

/** A mensagem de contato para a empresa com mais de 50 funcionários */
export function mensagemGrande(x) {
  const nome = nomeDoMercado(x);
  return (
    `Olá! Tudo bem? Aqui é da Ágil CM, ${DE_ONDE}, consultoria contábil e tributária.\n\n` +
    `Atendemos empresas da Zona da Mata com equipe grande: revisão dos encargos da folha e dos tributos pagos a mais, ` +
    `planejamento tributário (Lucro Presumido ou Real) e apoio na folha de pagamento e no eSocial. Quando há pagamento a mais, ` +
    `dá para recuperar o que foi pago nos últimos 5 anos.\n\n` +
    (obrigada100(x)
      ? `Com 100 funcionários ou mais, a empresa também precisa cumprir a cota de PcD e entregar o Relatório de Transparência Salarial ` +
        `duas vezes por ano. Ajudamos a deixar as informações do eSocial em ordem para isso.\n\n`
      : '') +
    `Fazemos um diagnóstico inicial sem custo para ${nome || 'a sua empresa'}${x.cidade ? ` (${nomeDaCidade(x.cidade)})` : ''}. Podemos conversar?`
  );
}
export const assuntoGrande = (x) => `Diagnóstico tributário e da folha para ${nomeDoMercado(x) || 'a sua empresa'}`;

/** Linhas da planilha (Excel) das empresas com mais de 50 funcionários */
export function linhasGrandes(lista, dados, contatados = {}) {
  const cnpjF = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return lista.map((x) => [
    nomeDoMercado(x),
    x.razao,
    cnpjF(x.cnpj),
    x.vinculos || 0,
    setorDe(x.cnae),
    dados?.cnae?.[x.cnae] || x.cnae,
    x.matriz ? 'Matriz' : 'Filial',
    PORTES[x.porte] || '',
    x.capital || 0,
    x.abertura || '',
    nomeDaCidade(x.cidade),
    microDe(x.cidade),
    x.bairro || '',
    x.endereco || '',
    x.cep || '',
    telefoneFormatado(x.tel1),
    telefoneFormatado(x.tel2),
    x.email || '',
    x.simples ? 'Simples Nacional' : 'Lucro Presumido ou Real',
    x.certeza === 'alta' ? 'Alta (mesma natureza jurídica)' : 'Média (só CEP e atividade)',
    obrigada100(x) ? 'Sim' : 'Não',
    dados?.natureza?.[x.natureza] || x.natureza || '',
    contatados[x.cnpj] ? contatados[x.cnpj].split('-').reverse().join('/') : '',
  ]);
}

/** Linhas da planilha (Excel) */
export function linhasMercados(lista, dados, contatados = {}) {
  const lojas = lojasPorEmpresa(dados?.mercados || lista);
  const cnpjF = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return lista.map((x) => [
    nomeDoMercado(x),
    x.razao,
    cnpjF(x.cnpj),
    x.matriz ? 'Matriz' : 'Filial',
    TIPOS_MERCADO[x.cnae] || dados?.cnae?.[x.cnae] || x.cnae,
    PORTES[x.porte] || '',
    x.capital || 0,
    x.abertura || '',
    nomeDaCidade(x.cidade),
    microDe(x.cidade),
    x.bairro || '',
    x.endereco || '',
    x.cep || '',
    telefoneFormatado(x.tel1),
    telefoneFormatado(x.tel2),
    x.email || '',
    lojas.get(x.cnpj.slice(0, 8)) || 1,
    dados?.natureza?.[x.natureza] || x.natureza || '',
    contatados[x.cnpj] ? contatados[x.cnpj].split('-').reverse().join('/') : '',
  ]);
}
