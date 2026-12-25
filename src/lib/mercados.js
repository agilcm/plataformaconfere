// Possíveis clientes · Mercados da Zona da Mata no Lucro Presumido ou Real (prospeccao/mercados.bin, tirado do cnpj.db
// por scripts/cadastro-cnpj.mjs): tipo, rede, filtros, ordem, mensagem de contato e planilha.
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
 * @param {{ busca?: string, micro?: string, cidade?: string, tipo?: string, porte?: string, soMatriz?: boolean, contatados?: Record<string, string>, situacao?: '' | 'novos' | 'contatados' }} f
 */
export function filtrarMercados(lista, f = {}) {
  const q = sem(f.busca);
  return lista.filter(
    (x) =>
      (!f.micro || microDe(x.cidade) === f.micro) &&
      (!f.cidade || x.cidade === f.cidade) &&
      (!f.tipo || x.cnae === f.tipo) &&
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

export function ordenarMercados(lista, ordem, lojas = lojasPorEmpresa(lista)) {
  const nome = (a, b) => nomeDoMercado(a).localeCompare(nomeDoMercado(b), 'pt-BR');
  const por = {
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
    `Olá! Tudo bem? Aqui é da Ágil CM, consultoria para empresas do Lucro Presumido e do Lucro Real.\n\n` +
    `Atendemos supermercados e mercados da Zona da Mata na revisão dos tributos que o varejo de alimentos costuma pagar a mais: ` +
    `PIS e COFINS de produtos monofásicos e da cesta básica, ICMS-ST e enquadramento dos produtos. Quando há pagamento a mais, ` +
    `dá para recuperar o que foi pago nos últimos 5 anos.\n\n` +
    `Fazemos uma análise inicial sem custo para ${nome ? `o ${nome}` : 'a sua empresa'}${x.cidade ? ` (${nomeDaCidade(x.cidade)})` : ''}. Podemos conversar?`
  );
}
export const assuntoMercado = (x) => `Revisão tributária para ${nomeDoMercado(x) ? `o ${nomeDoMercado(x)}` : 'a sua empresa'}`;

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
