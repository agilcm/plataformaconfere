// Notas emitidas pela AGIL a partir do XML da NF-e (o arquivo que o Conta Azul manda junto com a DANFE quando a nota é
// enviada por e-mail) e as referências que a nota cita nas informações complementares (processo, empenho, ordem de
// compra, solicitação e pregão). A nota sai no mesmo formato das notas do relatório de NF-e (dados/privado/notas.equipe).

/** CNPJ da AGIL: só as notas emitidas por ela entram */
export const CNPJ_AGIL = '51328978000118';

/** Tira das informações complementares o processo, o empenho, a ordem de compra, a solicitação e o pregão. */
export function referencias(info) {
  const t = (info || '').replace(/br \//g, ' ').replace(/#/g, ' ').replace(/\s+/g, ' ');
  const pega = (re) => [...t.matchAll(re)].map((m) => m.slice(1).filter(Boolean).join('/'));
  const norm = (s) =>
    s
      .replace(/\/+/g, '/')
      .replace(/\s/g, '')
      .replace(/^0+(\d)/, '$1')
      .replace(/\/0+(\d)/, '/$1');
  const processo = pega(/PROCESSO(?:\s+LICITAT[ÓO]RIO)?\s*(?:N[º°o]?\.?|:)?\s*(?:N[º°o]?\.?\s*)?:?\s*(\d{1,6})\s*\/+\s*(\d{4})/gi).map(norm);
  const empenho = pega(/EMPENHOS?\s*(?:N[º°o]?\.?|:)?\s*(?:N[º°o]?\.?)?\s*:?\s*(\d{1,7})(?:\s*[/-]+\s*(\d{4}))?/gi).map(norm);
  // por extenso ("ORDEM DE COMPRA NUMERO: 123") ou pela sigla ("OF 040123")
  const ordem = [
    ...pega(/ORDEM DE (?:COMPRA|FORNECIMENTO)\s*(?:N[º°U]?[MÚU]?E?R?O?\.?)?\s*:?\s*(\d{1,7})(?:\s*\/\s*(\d{4}))?/gi),
    ...pega(/\b(?:OF|OC|SF|N?AF)\b\.?\s*(?:N[º°o.]*\s*)?:?\s*(\d{3,7})(?:\s*\/\s*(\d{4}))?/gi),
  ].map(norm);
  const solicitacao = pega(/SOLICITA[ÇC][ÃA]O(?:\s+DE\s+EMPENHO)?\s*(?:N[º°o]?\.?)?\s*:?\s*(\d{1,7})(?:\s*\/\s*(\d{4}))?/gi).map(norm);
  const pregao = pega(/PREG[ÃA]O\s*(?:ELETR[ÔO]NICO)?\s*N?\.?\s*(\d{1,4})\s*\/\s*(\d{4})/gi).map(norm);
  const parcial = /NOTA\s*(?:FISCAL\s*)?PARCIAL/i.test(t);
  const u = (a) => [...new Set(a)];
  return { processo: u(processo), empenho: u(empenho), ordem: u(ordem), solicitacao: u(solicitacao), pregao: u(pregao), parcial };
}

/** A nota lida antes de o leitor conhecer a sigla da ordem: completa o que ela cita ("OF 040123") pelo texto guardado */
export function completarRef(n) {
  if (!n?.obs || !n.ref || n.ref.ordem?.length) return n;
  const { ordem } = referencias(n.obs);
  return ordem.length ? { ...n, ref: { ...n.ref, ordem } } : n;
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const texto = (s) =>
  String(s ?? '')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTIDADES[e.toLowerCase()],
    )
    .replace(/\s+/g, ' ')
    .trim();
/** Conteúdo da primeira tag com esse nome (com ou sem prefixo de namespace) */
const tag = (xml, nome) => String(xml || '').match(new RegExp(`<(?:[\\w-]+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nome}>`))?.[1] ?? null;
const numero = (s) => (s == null || s === '' ? null : Number(s));
const formatarCnpj = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

// pedaços das informações complementares que não servem à central (e os dados bancários, que não devem ser guardados)
const FORA_DA_OBS =
  /ados para pagamento|banco|ag[eê]ncia|cooperativa|conta|favorecido|pix|trib(?:utos)?\.? aprox|aproximado dos tributos|ibpt|documento emitido por me|simples nacional|gera direito a cr[eé]dito/i;

/** As informações complementares sem os dados de pagamento e os avisos fixos ("Empenho: No:1618/2026") */
export function obsDaNfe(infCpl) {
  return (
    texto(infCpl)
      // "Fonte IBPT.EMPENHO 123/2026": o que a nota cita vem colado no aviso dos tributos
      .replace(/\bIBPT\.\s*(?=\S)/gi, 'IBPT#')
      // o "<br />" que sobrou do texto padrão ("Empenho: 123/2026br /Dados para pagamento:br /Banco")
      .replace(/br\s*\/\s*/g, '#')
      // e o processo colado no fim dos dados de pagamento ("PIX para recebimentosPROCESSO LICITATORIO No. 12/2026")
      .replace(/([a-zç])(?=(?:PROCESSO|EMPENHO|Empenho|ORDEM DE|PREG[ÃA]O|SOLICITA[ÇC][ÃA]O)\b)/g, '$1#')
      .split(/\s*[#;|]\s*/)
      .map((s) => s.trim())
      .filter((s) => s && !FORA_DA_OBS.test(s))
      .join(' · ')
  );
}

/**
 * Uma NF-e da AGIL (XML autorizado, nfeProc) no formato das notas emitidas da central. O evento de cancelamento
 * (procEventoNFe, tipo 110111) volta como { cancelamento: chave }. Nota de outro emitente, de entrada, de devolução ou
 * sem autorização: { fora: motivo }.
 * @param {string} xml
 */
export function lerNfeXml(xml) {
  const s = String(xml || '');
  if (!/<(?:[\w-]+:)?infNFe\b/.test(s)) {
    const evento = tag(s, 'infEvento');
    if (!evento) return { fora: 'não é XML de NF-e' };
    const cnpj = tag(evento, 'CNPJ');
    const chave = tag(evento, 'chNFe');
    if (cnpj && cnpj !== CNPJ_AGIL) return { fora: 'evento de nota de outro emitente' };
    if (tag(evento, 'tpEvento') === '110111' && /^\d{44}$/.test(chave || '')) return { cancelamento: chave };
    return { fora: 'evento que não é cancelamento' };
  }
  const inf = s.match(/<(?:[\w-]+:)?infNFe\b[^>]*\bId="NFe(\d{44})"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?infNFe>/);
  if (!inf) return { fora: 'NF-e sem chave' };
  const [, chave, corpo] = inf;
  if (tag(tag(corpo, 'emit'), 'CNPJ') !== CNPJ_AGIL) return { fora: 'nota de outro emitente' };
  const ide = tag(corpo, 'ide') || '';
  if (tag(ide, 'tpNF') === '0') return { fora: 'nota de entrada' };
  if (tag(ide, 'finNFe') === '4') return { fora: 'nota de devolução' };
  const cStat = tag(tag(s, 'protNFe'), 'cStat');
  if (cStat && cStat !== '100' && cStat !== '150') return { fora: 'nota não autorizada' };
  const dest = tag(corpo, 'dest') || '';
  const ender = tag(dest, 'enderDest') || '';
  const cnpj = tag(dest, 'CNPJ');
  const itens = [...corpo.matchAll(/<(?:[\w-]+:)?det\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?det>/g)].map(([, d]) => {
    const p = tag(d, 'prod') || '';
    return {
      codigo: texto(tag(p, 'cProd')),
      descricao: texto(tag(p, 'xProd')),
      un: texto(tag(p, 'uCom')),
      quantidade: numero(tag(p, 'qCom')),
      unitario: numero(tag(p, 'vUnCom')),
      total: numero(tag(p, 'vProd')),
    };
  });
  const uf = texto(tag(ender, 'UF'));
  const obs = obsDaNfe(tag(tag(corpo, 'infAdic'), 'infCpl'));
  return {
    numero: Number(tag(ide, 'nNF')),
    serie: Number(tag(ide, 'serie')),
    chave,
    emissao: String(tag(ide, 'dhEmi') || tag(ide, 'dEmi') || '').slice(0, 10),
    // destinatário pessoa física: sem CPF (a central só liga notas de órgãos)
    cnpj: cnpj ? formatarCnpj(cnpj) : '',
    orgao: texto(tag(dest, 'xNome')),
    municipio: `${texto(tag(ender, 'xMun'))}${uf ? `-${uf}` : ''}`,
    natureza: texto(tag(ide, 'natOp')),
    total: numero(tag(tag(corpo, 'ICMSTot'), 'vNF')),
    itens,
    ref: referencias(obs),
    obs,
    origem: 'e-mail',
  };
}

/** O que vem depois dos itens na folha: o título do quadro seguinte ou a linha do programa que imprimiu */
const RODAPE_DA_DANFE = /^\s*(?:DADOS ADICIONAIS|\d*\s*Impresso em )/;
/** Na DANFE, a descrição do item começa depois desta posição da linha */
const COLUNA_DA_DESCRICAO = 13;

/** "1.234,56" → 1234.56 */
const valorBr = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));

/**
 * O começo da linha de um item: [código, descrição]. O código fica centralizado na primeira coluna, pode ter espaços
 * ("40 - CUBO") e, quando é comprido, encosta na descrição com um espaço só.
 * @param {string} l @param {boolean} [resto] a linha de baixo, que pode ter só a continuação do código
 */
function codigoEDescricao(l, resto) {
  const limpo = l.trim();
  // nada na coluna do código
  if (l.search(/\S/) >= COLUNA_DA_DESCRICAO) return ['', limpo];
  const m = limpo.match(/^(\S.*?)\s{2,}(\S.*)$/);
  if (m) return [m[1], m[2]];
  return resto ? [limpo, ''] : [limpo.split(' ', 1)[0], limpo.slice(limpo.indexOf(' ') + 1)];
}

/**
 * A DANFE do Conta Azul, para quando só há o PDF da nota: o texto de uma folha (pdftotext -layout), no formato de lerNfeXml.
 * A nota de várias folhas repete a chave de acesso; quem lê o arquivo junta os itens. Outro documento: { fora: motivo }.
 * @param {string} folha
 */
export function lerDanfe(folha) {
  const linhas = String(folha || '').split('\n');
  const chave = (folha.match(/(?:\d{4} ){10}\d{4}/)?.[0] || '').replace(/\D/g, '');
  if (!/\bDANFE\b/.test(folha) || !chave) return { fora: 'não é a DANFE de uma NF-e' };
  if (chave.slice(6, 20) !== CNPJ_AGIL) return { fora: 'nota de outro emitente' };
  const onde = (re, de = 0) => linhas.findIndex((l, i) => i >= de && re.test(l));
  /** a linha de valores embaixo de um título do quadro */
  const embaixo = (re, de = 0) => {
    const i = onde(re, de);
    return i < 0 ? '' : linhas.slice(i + 1, i + 4).find((l) => l.trim()) || '';
  };
  const iDest = onde(/DESTINAT[ÁA]RIO \/ REMETENTE/);
  const dest = embaixo(/NOME \/ RAZ[ÃA]O SOCIAL/, iDest).match(
    /^\s*(\S.*?)\s{2,}(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})(?:\s+(\d{2}\/\d{2}\/\d{4}))?/,
  );
  const cidade = embaixo(/^\s*MUNIC[ÍI]PIO\s.*\bUF\b/, iDest);
  const operacao = embaixo(/NATUREZA DA OPERA[ÇC][ÃA]O/).match(/^\s*(\S.*?)\s{2,}\d{15}(?:\s+-)?\s+(\d{2}\/\d{2}\/\d{4})/);
  const emissao = dest?.[3] || operacao?.[2] || '';
  const de = onde(/DADOS DOS PRODUTOS/);
  const ate = onde(/CALCULO DO ISSQN|INFORMA[ÇC][ÕO]ES COMPLEMENTARES/, de);
  const itens = [];
  for (const l of de < 0 ? [] : linhas.slice(de + 1, ate < 0 ? undefined : ate)) {
    const m = l.match(/^(.*?\S)\s{2,}\d{8}\s+\d{3,4}\s+\d{4}\s+(\S+(?: \S+)?)\s+([\d.]+(?:,\d+)?)\s+([\d.]+,\d{2,})\s+([\d.]+,\d{2})\b/);
    if (m) {
      const [codigo, descricao] = codigoEDescricao(m[1]);
      itens.push({ codigo, descricao, un: m[2], quantidade: valorBr(m[3]), unitario: valorBr(m[4]), total: valorBr(m[5]) });
    } else if (itens.length && l.trim() && !RODAPE_DA_DANFE.test(l)) {
      // o código e a descrição compridos continuam na linha de baixo
      const [codigo, descricao] = codigoEDescricao(l, true);
      const i = itens.at(-1);
      i.codigo += codigo;
      if (descricao) i.descricao += ` ${descricao}`;
    }
  }
  const iTotal = onde(/VALOR TOTAL DA NOTA/);
  const total = iTotal < 0 ? null : (embaixo(/VALOR TOTAL DA NOTA/).match(/[\d.]+,\d{2}(?=\s*$)/)?.[0] ?? null);
  const iInfo = onde(/INFORMA[ÇC][ÕO]ES COMPLEMENTARES/);
  // a coluna do lado é a "reservado ao fisco"
  const info = iInfo < 0 ? [] : linhas.slice(iInfo + 1).map((l) => l.trim().split(/\s{4,}/)[0]);
  const obs = obsDaNfe(info.filter(Boolean).join('#'));
  return {
    numero: Number(chave.slice(25, 34)),
    serie: Number(chave.slice(22, 25)),
    chave,
    emissao: emissao.split('/').reverse().join('-'),
    // destinatário pessoa física: sem CPF
    cnpj: dest?.[2].length === 18 ? dest[2] : '',
    orgao: dest?.[1] || '',
    municipio: [cidade.match(/^\s*(\S.*?)\s{2,}/)?.[1], cidade.match(/\s([A-Z]{2})(?=\s|$)/)?.[1]].filter(Boolean).join('-'),
    natureza: operacao?.[1] || '',
    total: total == null ? null : valorBr(total),
    itens,
    ref: referencias(obs),
    obs,
    origem: 'pdf',
  };
}
