// Relatórios de desconto da AGIL: o preço inicial (o valor estimado pelo órgão) x o valor com que a AGIL ganhou.
// Por licitação, os dois valores vêm do quadro "Resumo" do termo de homologação (só os lotes da AGIL). Por item, o
// estimado vem do PNCP (scripts/privado-pncp.mjs grava it.estimado na leitura). Desconto = (estimado − ganho) ÷
// estimado: quanto menor o desconto, melhor a margem (a AGIL vendeu mais perto do preço que o órgão aceitava pagar).
// O lucro previsto sai do custo de cada item: o digitado ou o estimado pela compra pesquisada antes da licitação
// (ondeComprar.js, contaDaCompra). Só entram nele os itens com custo, e a tela diz quantos são.
import { rotuloProcesso } from './plano.js';

const sem = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
const centavos = (v) => Math.round(v * 100) / 100;
const somar = (lista, f) => centavos(lista.reduce((s, x) => s + (f(x) || 0), 0));

/** Desconto sobre o estimado (0,25 = 25% abaixo); negativo quando ganhou acima do estimado */
export const desconto = (estimado, ganho) =>
  estimado > 0 && ganho != null && Number.isFinite(ganho) ? Math.round(((estimado - ganho) / estimado) * 10000) / 10000 : null;

/** "25,3%" (desconto em fração) */
export const porcento = (d, casas = 1) =>
  d == null ? '—' : `${(d * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;

export const TIPOS_ORGAO = { prefeitura: 'Prefeituras', camara: 'Câmaras', saae: 'SAAE e autarquias', outro: 'Outros órgãos' };

/** "Prefeitura Municipal de Ubá" -> { tipo: 'prefeitura', cidade: 'Ubá' } */
export function tipoDoOrgao(orgao) {
  const m = String(orgao || '')
    .trim()
    .match(
      /^(prefeitura municipal|munic[ií]pio|c[aâ]mara municipal|saae|servi[cç]o aut[oô]nomo de [aá]gua e esgoto|departamento municipal de [aá]gua e esgoto)\s+(?:de |do |da |dos |das )?(.+)$/i,
    );
  if (!m) return { tipo: 'outro', cidade: '' };
  const t = sem(m[1]);
  const tipo = /^(PREFEITURA|MUNICIPIO)/.test(t) ? 'prefeitura' : /^CAMARA/.test(t) ? 'camara' : 'saae';
  return { tipo, cidade: m[2].replace(/\s*[-/]\s*[A-Z]{2}$/, '').trim() };
}

/** Chave do item ganho na lista de custos e no que foi pesquisado: processo e lote */
export const chaveDoItem = (p, it) => `${p.chave}|${it.lote ?? ''}`;

/**
 * Lucro previsto de um processo: (preço da ata − custo) × quantidade ganha, nos itens com custo.
 * @param {any} p
 * @param {Map<string, { custo: number, compra?: number }> | null | undefined} custos  chaveDoItem → custo (com `compra`, é estimado)
 */
export function lucroPrevisto(p, custos) {
  const t = { comCusto: 0, estimados: 0, itens: (p.itens || []).length, lucro: 0, ganho: 0 };
  for (const it of p.itens || []) {
    const c = custos?.get(chaveDoItem(p, it));
    if (!c || !it.unitario || !it.quantidade) continue;
    t.comCusto++;
    if (c.compra != null) t.estimados++;
    t.lucro += (it.unitario - c.custo) * it.quantidade;
    t.ganho += it.unitario * it.quantidade;
  }
  t.lucro = centavos(t.lucro);
  t.ganho = centavos(t.ganho);
  return t;
}
/** Lucro de um grupo (editais ou itens): venda é o que foi ganho nos itens com custo; margem = lucro ÷ venda */
function somaLucro(linhas) {
  const comCusto = linhas.reduce((s, l) => s + l.comCusto, 0);
  const lucro = somar(linhas, (l) => l.lucro);
  const venda = somar(linhas, (l) => l.venda);
  return { comCusto, lucro: comCusto ? lucro : null, venda, margem: comCusto && venda ? Math.round((lucro / venda) * 10000) / 10000 : null };
}

const anoDe = (p) => (p.dataHomologacao || p.dataAdjudicacao || p.dataTermo || p.dataPregao || '').slice(0, 4) || String(p.processo?.ano || '');
const editalDe = (p) => (p.edital ? `${p.modalidade || 'Edital'} ${rotuloProcesso(p.edital)}` : p.modalidade || '');

/**
 * Uma linha por licitação homologada que tem o estimado e o valor ganho no termo.
 * @param {any[]} processos
 * @param {Map<string, { custo: number, compra?: number }> | null} [custos]  ver lucroPrevisto
 */
export function linhasDeEditais(processos, custos = null) {
  return (processos || [])
    .filter((p) => p.situacao === 'homologado' && p.estimadoAgil > 0 && p.valorAgil != null)
    .map((p) => {
      const { tipo, cidade } = tipoDoOrgao(p.orgao);
      const l = lucroPrevisto(p, custos);
      return {
        ...somaLucro([{ comCusto: l.comCusto, lucro: l.lucro, venda: l.ganho }]),
        chave: p.chave,
        orgao: p.orgao,
        tipo,
        cidade,
        processo: rotuloProcesso(p.processo),
        edital: editalDe(p),
        data: p.dataHomologacao || p.dataAdjudicacao || p.dataTermo || null,
        ano: anoDe(p),
        objeto: p.objeto || '',
        itens: (p.itens || []).length,
        estimado: p.estimadoAgil,
        ganho: p.valorAgil,
        economia: centavos(p.estimadoAgil - p.valorAgil),
        desconto: desconto(p.estimadoAgil, p.valorAgil),
        link: p.linkAmm || p.pncp?.link || '',
      };
    });
}

/** Filtra por ano, tipo de órgão e texto (órgão, cidade, processo, objeto ou descrição do item) */
export function filtrar(linhas, { ano = '', tipo = '', busca = '' } = {}) {
  const q = sem(busca);
  return linhas.filter(
    (l) =>
      (!ano || l.ano === ano) &&
      (!tipo || l.tipo === tipo) &&
      (!q || sem(`${l.orgao} ${l.cidade} ${l.processo} ${l.edital || ''} ${l.objeto || ''} ${l.descricao || ''}`).includes(q)),
  );
}

function mediana(valores) {
  const v = valores.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round(((v[m - 1] + v[m]) / 2) * 10000) / 10000;
}

/** Somas e descontos de um grupo de licitações: médio pelo valor (soma ganha ÷ soma estimada), mediano, menor e maior */
export function totais(linhas) {
  const estimado = somar(linhas, (l) => l.estimado);
  const ganho = somar(linhas, (l) => l.ganho);
  const ds = linhas.map((l) => l.desconto).filter((d) => d != null);
  return {
    ...somaLucro(linhas),
    editais: linhas.length,
    itens: somar(linhas, (l) => l.itens),
    orgaos: new Set(linhas.map((l) => l.orgao)).size,
    estimado,
    ganho,
    economia: centavos(estimado - ganho),
    desconto: desconto(estimado, ganho),
    mediana: mediana(ds),
    menor: ds.length ? Math.min(...ds) : null,
    maior: ds.length ? Math.max(...ds) : null,
  };
}

/** Por órgão, da melhor margem (menor desconto médio) para a pior */
export function porOrgao(linhas) {
  const grupos = new Map();
  for (const l of linhas) {
    if (!grupos.has(l.orgao)) grupos.set(l.orgao, []);
    grupos.get(l.orgao).push(l);
  }
  return [...grupos]
    .map(([orgao, ls]) => ({
      orgao,
      tipo: ls[0].tipo,
      cidade: ls[0].cidade,
      ...totais(ls),
      linhas: [...ls].sort((a, b) => (a.desconto ?? 9) - (b.desconto ?? 9)),
    }))
    .sort((a, b) => (a.desconto ?? 9) - (b.desconto ?? 9) || b.ganho - a.ganho);
}

// tipo de produto pela descrição do item (a primeira regra que bate vale; a ordem resolve "bola de futebol" x "bola" e
// "escorredor de arroz" x "arroz")
const CATEGORIAS = [
  [
    'Limpeza, higiene e bebê',
    /\b(PAPEL (HIGIENICO|TOALHA)|DETERGENTE|SABAO|SABONETE|DESINFETANTE|AGUA SANITARIA|ALVEJANTE|VASSOURA|RODO|ESPONJA|PALHA DE ACO|SACO (DE |PARA )?LIXO|SACO PLASTICO PARA LIXO|ALCOOL|LUVAS? (DE )?(LATEX|NITRILICA|NITRILO|PROCEDIMENTO|BORRACHA|LIMPEZA|DESCARTAVEL|DESCARTAVEIS|PLASTICA|VINIL)|DESODORIZADOR|LIMPA|SHAMPOO|CREME DENTAL|FRALDA|ABSORVENTE|AROMATIZANTE|INSETICIDA|FLANELA|PANO DE CHAO|PANO DE PRATO|ESCOVA|PENTE|POMADA|MAMADEIRA|BANHEIRA|TOALHA DE BANHO|HIGIENE)\b/,
  ],
  [
    'Ferramentas e material elétrico',
    /\b(ABRACADEIRA|ELETRODUTO|CABO (PARALELO|FLEXIVEL|PP)|FIO FLEXIVEL|CAIXA DE PAREDE|CONTATORA|CAPACITOR|DISJUNTOR|TOMADA|INTERRUPTOR|REATOR|LAMPADA|LUMINARIA|REFLETOR|FITA ISOLANTE|EXTENSAO|FILTRO DE LINHA|FUSIVEL|ADAPTADOR DE TOMADA|BENJAMIN|SERRA|FURADEIRA|PARAFUSADEIRA|PARAFUSO|BUCHA|CHAVE DE (FENDA|BOCA)|MARTELO|TRENA|ESCADA|CADEADO)\b/,
  ],
  [
    'Informática e eletrônicos',
    /\b(HD|SSD|MONITOR|NOTEBOOK|COMPUTADOR|DESKTOP|IMPRESSORA|MULTIFUNCIONAL|MULTIFUNCONAL|SCANNER|TECLADO|MOUSE|SWITCH|ROTEADOR|MEMORIA|PEN ?DRIVE|CARTAO DE MEMORIA|CABO (USB|HDMI|VGA|DE REDE|DE FORCA)|CONECTOR RJ ?45|RJ ?45|ESTABILIZADOR|NOBREAK|FONTE DE ALIMENTACAO|FONTE ATX|HEADSET|FONE|WEBCAM|CARREGADOR|TELEVISOR|SMART TV|CAIXA (DE )?SOM|PROJETOR|RETROPROJETOR|TESTADOR DE CABOS|PELICULA|TONER|CARTUCHO|TINTA (PARA (RECARGA|IMPRESSORA)|COR|PRETA)|PARA IMPRESSORA|REFIL DE TINTA|PILHA|BATERIA|ADAPTADOR|TABLET|CELULAR|SMARTPHONE|MICROFONE|USB|AUDIO|AMPLIFICA[A-Z]*)\b/,
  ],
  [
    'Cozinha e utensílios',
    /\b(PANELA|CACAROLA|ESCORREDOR|TACA|XICARA|MULTIPROCESSADOR|FILTRO DE BARRO|PALITO DE CHURRASCO|ASSADEIRA|CANECA|COPO|PRATO|TALHER|GARFO|FACA|COLHER|POTE|GARRAFA|BANDEJA|TACHO|CAIXA TERMICA|LIXEIRA|CESTO|COLETOR|DISPENSER|JARRA|FORMA|CONCHA|ESCUMADEIRA|LEITEIRA|CHALEIRA|CUSCUZEIRA|CAIXA (ORGANIZADORA|PLASTICA|EM POLI[A-Z]*)|FREEZER|GELADEIRA|REFRIGERADOR|FOGAO|LIQUIDIFICADOR|BATEDEIRA|MICRO-?ONDAS|BEBEDOURO|VENTILADOR|FILTRO DE AGUA|ESPREMEDOR|RALADOR|PENEIRA|TABUA|VASILHA|BACIA|BALDE|TOALHA DE MESA|AVENTAL)\b/,
  ],
  [
    'Alimentos',
    /\b(ARROZ|FEIJAO|OLEO DE SOJA|ACUCAR|SAL REFINADO|CAFE|LEITE|FARINHA|MACARRAO|MASSA DE TOMATE|EXTRATO DE TOMATE|BISCOITO|BOLACHA|BOLO|DOCE|MANTEIGA|MARGARINA|GORDURA VEGETAL|SALSICHA|EMBUTIDO|LINGUICA|CARNE|FRANGO|PEIXE|OVOS?|ADOCANTE|BICARBONATO|MILHO|ACHOCOLATADO|SUCO|TEMPERO|FUBA|POLVILHO|CREME DE LEITE|GELATINA|AVEIA|CHA|PAO|QUEIJO|IOGURTE|REFRIGERANTE|AGUA MINERAL|VINAGRE|ALHO|CEBOLA|BATATA|TOMATE|BANANA|MACA|LARANJA|FRUTA|LEGUME|VERDURA|CARNE|PROTEINA|CEREAL|FERMENTO|COLORAU|CANJICA|PIPOCA|AMENDOIM|PACOCA)\b/,
  ],
  [
    'Esporte',
    /\b(CONES? DE TREINAMENTO|CONE|CHAPEU CHINES|PINGUE|PING PONG|PROTETOR BUCAL|CANELEIRA|TORNOZELEIRA|CORDA DE PULAR|REDE (DE )?(VOLEI|VOLEIBOL|MULTI|FUTSAL|FUTEBOL)|COLETES?|APITO|CRONOMETRO|FAIXA ELASTICA|RODA (DE )?EXERCICIOS?|HALTER|BAMBOLE|BOLA DE (FUTEBOL|FUTSAL|VOLEI|FUTEVOLEI|BASQUETE|HANDEBOL|TENIS)|BOXE|BOMBA DE ENCHER|MEDALHA|TROFEU|COLCHONETE|TATAME|RAQUETE|PETECA)\b/,
  ],
  [
    'Artesanato e costura',
    /\b(TESOURA PARA COSTURA|AGULHA|LINHA PARA|LINHA DE|FIO DE|FIO PARA|BARBANTE|ELASTICO|VELCRO|ZIPER|BOTAO|BOTOES|RENDA|FITILHO|TECIDO|TINTA PARA TECIDO|TINTA ACRILICA|LANTEJOULA|MICANGA|MIÇANGA|BOLA (LEITOSA|TRANSLUCIDA)|CORDAO|CARRETEL|ALFINETE|COLCHETE|LASTEX|TIARA|ENCHIMENTO|FELTRO|GLITTER|STRASS|CORTADOR|BASE DE CORTE|PISTOLA (DE )?COLA|BASTAO DE COLA QUENTE|COLA QUENTE|GUARDANAPO PARA DECOUPAGEM|CAIXA DE MDF|PINCEIS|PINCEL PINTURA|ILHOS|TUBETE|SACO DE PRESENTE|SACO TRANSPARENTE|FITA DE CETIM|E\.?V\.?A\.?|EVA)\b/,
  ],
  [
    'Papelaria e escritório',
    /\b(PAPEL|CRACHA|GUILHOTINA|CANETA|LAPIS|BORRACHA|APONTADOR|CLIPS?|GRAMPOS?|GRAMPEADOR|PASTA|ENVELOPE|COLA|FITA|TESOURA|CADERNO|AGENDA|ETIQUETA|CORRETIVO|MARCADOR|PINCEL|CARTOLINA|PERFURADOR|EXTRATOR|PRANCHETA|LIVRO|BLOCO (DE )?(NOTAS|ANOTACOES|RECADOS?|RASCUNHO|ADESIVO)|CALCULADORA|ESTILETE|LAMINA|CAIXA (PARA )?ARQUIVO|ARQUIVO MORTO|INDICE|CARIMBO|BOBINA|ALMOFADA PARA CARIMBO|REGUA|COMPASSO|GIZ|APAGADOR|QUADRO|MURAL|DISPLAY|PORTA|ORGANIZADOR|CAIXA DE CORRESPONDENCIA|BALAO|BOLA DE SOPRAR|PLASTICO P PASTA|DISPENSADOR FITA|LIMPADOR DE QUADRO|BORRIFADOR)\b/,
  ],
  [
    'Brinquedos e pedagógico',
    /\b(JOGO|QUEBRA[- ]?CABECAS?|BRINQUEDO|BLOCOS?|BOLA|BONECA|BONECO|TANGRAM|TETRIS|DOMINO|XADREZ|LUDO|BINGO|ALFABETO|ARCO DE ATIVIDADES|PISCINA DE BOLINHA|FANTOCHE|MASSINHA|MASSA DE MODELAR|INSTRUMENTOS MUSICAIS|TAPETE|ESQUEMA CORPORAL|CONSTRUINDO|MONTAR|PEDAGOGICO|EDUCATIVO|BANCO IMOBILIARIO|ALINHAVO|ENCAIXE|ARAMADO|BRINCAR|CAMA ELASTICA|DAMAS|TABULEIRO)\b/,
  ],
  [
    'Vestuário e calçados',
    /\b(TENIS|SANDALIA|CALCA|CAMISA|CAMISETA|UNIFORME|BOTA|CHINELO|MEIA|MEIAS|JALECO|BONE|AGASALHO|BERMUDA|SHORT|VESTIDO|BLUSA|JAQUETA)\b/,
  ],
];

/**
 * Tipo de produto pela descrição (classificação automática; o que não bate em nenhuma regra fica em "Outros"). Primeiro
 * vale o nome do produto (o começo da descrição); só sem resposta ali entra o resto do texto.
 */
export function categoria(descricao) {
  // o termo às vezes cola o título na descrição ("ARROZArroz beneficiado", "para ImpressoraTinta")
  const separado = String(descricao || '')
    .replace(/([a-zà-ÿ])([A-ZÀ-Ý])/g, '$1 $2')
    .replace(/([A-ZÀ-Ý])([A-ZÀ-Ý][a-zà-ÿ])/g, '$1 $2')
    .replace(/([A-Za-zÀ-ÿ])(\d)/g, '$1 $2');
  const s = sem(separado)
    .replace(/[^A-Z0-9.\- ]+/g, ' ')
    .slice(0, 160);
  for (const trecho of [s.slice(0, 40), s]) for (const [nome, re] of CATEGORIAS) if (re.test(trecho)) return nome;
  return 'Outros';
}

/**
 * Uma linha por item ganho que tem o preço unitário estimado (do PNCP).
 * @param {any[]} processos
 * @param {Map<string, { custo: number, compra?: number }> | null} [custos]  ver lucroPrevisto
 */
export function linhasDeItens(processos, custos = null) {
  const out = [];
  for (const p of processos || []) {
    if (p.situacao !== 'homologado') continue;
    const { tipo, cidade } = tipoDoOrgao(p.orgao);
    for (const it of p.itens || []) {
      if (!(it.estimado > 0) || it.unitario == null) continue;
      const q = Number(it.quantidade) || 0;
      const l = lucroPrevisto({ chave: p.chave, itens: [it] }, custos);
      out.push({
        ...somaLucro([{ comCusto: l.comCusto, lucro: l.lucro, venda: l.ganho }]),
        custo: l.comCusto ? (custos?.get(chaveDoItem(p, it))?.custo ?? null) : null,
        chave: p.chave,
        orgao: p.orgao,
        tipo,
        cidade,
        processo: rotuloProcesso(p.processo),
        ano: anoDe(p),
        lote: it.lote == null ? '' : String(it.lote),
        descricao: it.descricao,
        quantidade: it.quantidade,
        medida: it.medida || '',
        estimadoUnitario: it.estimado,
        unitario: it.unitario,
        estimado: centavos(it.estimado * q),
        ganho: centavos(it.unitario * q),
        desconto: desconto(it.estimado, it.unitario),
        categoria: categoria(it.descricao),
      });
    }
  }
  return out;
}

/** Por tipo de produto (itens com estimado), da melhor margem para a pior */
export function porCategoria(itens) {
  const grupos = new Map();
  for (const it of itens) {
    if (!grupos.has(it.categoria)) grupos.set(it.categoria, []);
    grupos.get(it.categoria).push(it);
  }
  return [...grupos]
    .map(([nome, ls]) => {
      const estimado = somar(ls, (l) => l.estimado);
      const ganho = somar(ls, (l) => l.ganho);
      return {
        ...somaLucro(ls),
        nome,
        itens: ls.length,
        estimado,
        ganho,
        desconto: desconto(estimado, ganho),
        mediana: mediana(ls.map((l) => l.desconto)),
      };
    })
    .sort((a, b) => (a.nome === 'Outros') - (b.nome === 'Outros') || (a.desconto ?? 9) - (b.desconto ?? 9));
}

/** Os anos das licitações (para o filtro), do mais novo para o mais velho */
export const anosDe = (linhas) => [...new Set(linhas.map((l) => l.ano).filter(Boolean))].sort().reverse();
