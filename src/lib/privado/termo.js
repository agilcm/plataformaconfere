// Leitura dos documentos de licitação (AMM Licita / Licitar Digital e similares):
// identifica termos de homologação e de adjudicação e extrai processo, datas e os itens ganhos pela AGIL.
// Recebe as linhas montadas por linhas.js; não depende do pdf.js.

export const AGIL_CNPJ_RAIZ = '51.328.978';
/** Raízes aceitas como AGIL: a certa e a que aparece com os dígitos trocados em alguns contratos (51.328.987). */
const RAIZES_AGIL = ['51328978', '51328987'];

const sem = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const DINHEIRO = /^\d{1,3}(?:\.\d{3})*,\d{2,4}$/;
const NUMERO = /^\d{1,3}(?:\.\d{3})*(?:,\d+)?$/;
const CNPJ = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/;
const CNPJS = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;

/**
 * A linha fala da AGIL? Vale o CNPJ (raiz 51.328.978) ou, numa linha sem CNPJ, a palavra "Ágil"/"AGIL"
 * (AGIL CM, AGIL SOLUCOES...), sem diferenciar maiúsculas e acentos. Linha com o CNPJ de outra empresa não conta,
 * nem a palavra dentro de e-mails e sites (agilcm.com.br).
 * @param {string} texto
 * @param {string} [seguinte]  linha de baixo: quando o nome quebra, o CNPJ vem nela
 */
export function ehAgil(texto, cnpjRaiz = AGIL_CNPJ_RAIZ, seguinte = '') {
  const raizes = new Set([String(cnpjRaiz).replace(/\D/g, ''), ...RAIZES_AGIL]);
  const cnpjs = String(texto || '').match(CNPJS) || [];
  if (cnpjs.some((c) => raizes.has(c.replace(/\D/g, '').slice(0, 8)))) return true;
  if (cnpjs.length) return false;
  const limpo = sem(texto).replace(/\S+@\S+|\b(?:https?:\/\/|www\.)\S+/g, ' ');
  if (!/(^|[^a-z0-9])agil([^a-z0-9]|$)/.test(limpo)) return false;
  // nome quebrado em duas linhas: o CNPJ da linha de baixo decide
  const abaixo = String(seguinte || '').match(CNPJS) || [];
  return !(abaixo.length && /^\s*\d{2}\.?\d{3}/.test(seguinte) && !abaixo.some((c) => raizes.has(c.replace(/\D/g, '').slice(0, 8))));
}

/** "1.234,56" -> 1234.56 */
export const numBR = (s) => {
  const v = Number(
    String(s || '')
      .replace(/\./g, '')
      .replace(',', '.'),
  );
  return Number.isFinite(v) ? v : null;
};

const PAGINA = /p[aá]gina\s+\d+\s+de\s+\d+/i;
const ehPaginacao = (l) => !!l && /^\s*p[aá]gina\s+\d+\s+de\s+\d+\s*$/i.test(l.texto);
/** Rodapé do sistema: "AMM Licita :: Órgão - Unidade   Página 1 de 6" (o "Página" pode cair na linha de baixo) */
const ehRodape = (l, seguinte) => /::/.test(l.texto) && (PAGINA.test(l.texto) || ehPaginacao(seguinte));
const ehVersao = (l) => /^\s*vers[ãa]o\s+\d+\s+-\s+gerada em/i.test(l.texto);

/** Cabeçalhos repetidos no topo das páginas (ex.: brasão da câmara) atrapalham a leitura das tabelas. */
function limpar(linhas) {
  const porPagina = new Map();
  for (const l of linhas) {
    if (!porPagina.has(l.pagina)) porPagina.set(l.pagina, []);
    porPagina.get(l.pagina).push(l);
  }
  // linhas do topo que se repetem nas páginas (nunca linhas de tabela, que também se repetem)
  const candidata = (l) => !/^(lote|marca|modelo|fabricante|descri[cç][aã]o|fornecedor)\b/i.test(l.texto);
  const topo = new Map();
  for (const ls of porPagina.values()) for (const l of ls.slice(0, 4).filter(candidata)) topo.set(l.texto, (topo.get(l.texto) || 0) + 1);
  const primeira = new Set((porPagina.get(0) || []).slice(0, 4).map((l) => l.texto));
  const repetidos = new Set([...topo].filter(([t, n]) => n >= 2 && (primeira.has(t) || n >= 3)).map(([t]) => t));
  return linhas.filter((l, i) => !ehRodape(l, linhas[i + 1]) && !ehPaginacao(l) && !ehVersao(l) && !(candidata(l) && repetidos.has(l.texto)));
}

/**
 * Tipo do documento pelo título da primeira página: 'homologacao', 'adjudicacao', 'ata' (sessão do pregão),
 * 'habilitados' (fornecedores habilitados), 'propostas' (ata de propostas enviadas) ou 'outro'.
 */
export function classificar(linhas) {
  // o título precisa abrir uma das primeiras linhas (um edital que só cita "o termo de homologação" não conta)
  const titulos = linhas
    .filter((l) => l.pagina === 0)
    .slice(0, 10)
    .map((l) => sem(l.texto).trim());
  const corpo = sem(
    linhas
      .slice(0, 40)
      .map((l) => l.texto)
      .join(' '),
  );
  const titulo = (t) => titulos.some((l) => l.startsWith(t));
  if (titulo('termo de homologacao') && /resolve\s*homologar|\bhomologo\b/.test(corpo)) return 'homologacao';
  if (titulo('termo de adjudicacao') && /resolve\s*adjudicar|\badjudico\b/.test(corpo)) return 'adjudicacao';
  if (titulos.some((l) => /^ata (da sessao (publica )?)?(de |do )?pregao/.test(l))) return 'ata';
  if (titulo('fornecedores habilitados')) return 'habilitados';
  if (titulo('ata de propostas')) return 'propostas';
  return 'outro';
}

/** Grafia que vem errada no próprio termo ("Prefeitura Municípal de Pedra Bonita") */
export const nomeOrgao = (s) =>
  String(s || '')
    .replace(/Munic[íÍ]pal(?![A-Za-zÀ-ú])/g, 'Municipal')
    .replace(/MUNICÍPAL(?![A-Za-zÀ-ú])/g, 'MUNICIPAL');

const tituloCaso = (s) => {
  const letras = s.replace(/[^A-Za-zÀ-ú]/g, '');
  if (letras && letras !== letras.toUpperCase()) return nomeOrgao(s.trim());
  return nomeOrgao(
    s
      .toLowerCase()
      .replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase())
      .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase())
      .replace(/\b(Saae|Saaed|Mg)\b/g, (m) => m.toUpperCase())
      .trim(),
  );
};

/**
 * Nome do órgão pelo rodapé do sistema ("AMM Licita :: Prefeitura Municipal de Guarani - MUNICÍPIO DE GUARANI") ou
 * pelo cabeçalho. O nome é o que vem antes do " - "; depois vem a unidade ("Unidade Única", "Núcleo de Licitações"...),
 * que não separa o órgão (senão o mesmo órgão vira duas pastas).
 */
export function orgaoDe(linhas) {
  for (const [i, l] of linhas.entries()) {
    const m = l.partes[0]?.t.match(/^(.{2,40}?)\s*::\s*(.+?)\s*$/);
    if (!m || !ehRodape(l, linhas[i + 1])) continue;
    const [nome, ...resto] = m[2].replace(PAGINA, '').split(/\s+-\s+/);
    let unidade = resto
      .join(' - ')
      .replace(/\s*-\s*$/, '')
      .replace(/\s*-?\s*unidade(\s+[uú]nica)?$/i, '')
      .trim();
    // unidade cortada pela quebra do rodapé ("Prefeitura Municipal de", "Secretaria de") não serve
    if (/\s(de|do|da|dos|das|e)$/i.test(unidade) || /^unidade [uú]nica$/i.test(unidade) || sem(nome).includes(sem(unidade))) unidade = '';
    return { nome: tituloCaso(nome.replace(/\s*-\s*$/, '')), unidade: unidade ? tituloCaso(unidade) : '', sistema: m[1].trim() };
  }
  for (const l of linhas.filter((x) => x.pagina === 0).slice(0, 8)) {
    if (/^(prefeitura|c[aâ]mara|saae|servi[cç]o aut|autarquia|cons[oó]rcio|fundo municipal|instituto)/i.test(l.texto)) {
      return { nome: tituloCaso(l.partes[0].t), sistema: '' };
    }
  }
  return null;
}

/** "25" -> "2025" */
const ano4 = (a) => (String(a).length === 2 ? `20${a}` : String(a));

function cabecalhoDoProcesso(linhas) {
  const ini = linhas.findIndex((l) => /no uso de suas atribui/i.test(l.texto));
  const fimObj = linhas.findIndex((l, i) => i > ini && /^(resumo|detalhes)$/i.test(l.texto.trim()));
  const bloco = linhas
    .slice(Math.max(0, ini), fimObj > 0 ? fimObj : ini + 25)
    .map((l) => l.texto)
    .join(' ')
    .replace(/\s+/g, ' ');
  const proc = bloco.match(/Processo\s+(?:Administrativo|Licitat[óo]rio)?\s*n[º°o.]*\s*([A-Z]{1,6}-?\d+|\d+)\s*\/\s*(\d{4}|\d{2})\b/i);
  const ed = bloco.match(/Edital\s+d[eo]\s+(.+?)\s+n[º°o.]*\s*(\d+)\s*\/\s*(\d{4})/i);
  const obj = bloco.match(/Objeto:\s*(.+)$/i);
  const modalidadeCompleta = ed ? ed[1].trim() : '';
  const m = sem(modalidadeCompleta);
  const modalidade = /preg/.test(m)
    ? 'Pregão'
    : /dispensa/.test(m)
      ? 'Dispensa'
      : /inexig/.test(m)
        ? 'Inexigibilidade'
        : /concorr/.test(m)
          ? 'Concorrência'
          : /credenc/.test(m)
            ? 'Credenciamento'
            : modalidadeCompleta;
  return {
    processo: proc ? { numero: proc[1].toUpperCase(), ano: ano4(proc[2]) } : null,
    edital: ed ? { numero: ed[2], ano: ed[3] } : null,
    modalidade,
    modalidadeCompleta,
    objeto: obj ? obj[1].trim() : '',
  };
}

/** "Ubá, 06 de Março de 2025." -> 2025-03-06 (a última ocorrência, perto da assinatura) */
function dataPorExtenso(linhas) {
  let achada = null;
  for (const l of linhas) {
    const m = l.texto.match(/,\s*(\d{1,2})\s+de\s+([A-Za-zçÇ]+)\s+de\s+(\d{4})\.?\s*$/);
    if (!m) continue;
    const mes = MESES.indexOf(sem(m[2]));
    if (mes >= 0) achada = `${m[3]}-${String(mes + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return achada;
}

const isoDeBR = (d, h = '') => {
  const m = d.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}${h ? `T${h}` : ''}`;
};

/** Valores da AGIL no quadro "Resumo" (estimado, homologado/adjudicado, diferença). */
function resumoAgil(linhas, cnpjRaiz) {
  const ini = linhas.findIndex((l) => /^resumo$/i.test(l.texto.trim()));
  if (ini < 0) return null;
  let fim = linhas.findIndex((l, i) => i > ini && /^detalhes$/i.test(l.texto.trim()));
  if (fim < 0) fim = Math.min(linhas.length, ini + 200);
  const reg = linhas.slice(ini + 1, fim);
  const iAgil = reg.findIndex((l, k) => ehAgil(l.texto, cnpjRaiz, reg[k + 1]?.texto));
  if (iAgil < 0) return null;
  // blocos de fornecedor terminam na linha do e-mail
  let a = iAgil;
  while (a > 0 && !/@/.test(reg[a - 1].texto) && !/^fornecedor/i.test(reg[a - 1].texto)) a--;
  let b = iAgil;
  while (b < reg.length - 1 && !/@/.test(reg[b].texto) && !/^totais/i.test(reg[b + 1].texto)) b++;
  let bloco = reg.slice(a, b + 1);
  let nums = bloco.flatMap((l) => l.partes.filter((p) => DINHEIRO.test(p.t)));
  if (nums.length > 3) {
    const y = reg[iAgil].y;
    bloco = bloco.filter((l) => Math.abs(l.y - y) <= 14);
    nums = bloco.flatMap((l) => l.partes.filter((p) => DINHEIRO.test(p.t)));
  }
  if (nums.length < 2) return null;
  nums.sort((p, q) => p.x - q.x);
  return { estimado: numBR(nums[0].t), valor: numBR(nums[1].t), diferenca: nums[2] ? numBR(nums[2].t) : null };
}

// termos: "Descrição Item | Quantidade | ..."; fornecedores habilitados: "Descrição do Fornecedor | Quant. | ..."
const ehCabecalhoItens = (l) => /descri[cç][aã]o\s+(item|do fornecedor)/i.test(l.partes[0]?.t || '') && /sub\s*total/i.test(l.texto);
// termos: "Lote 4   Data/Hora da Homologação - ..."; fornecedores habilitados: "Lote 4" sozinho
const ehLote = (l) => /^lote\s+\S+/i.test(l.partes[0]?.t || '') && (/data\/hora d[ae]/i.test(l.texto) || /^lote\s+[\w./-]+$/i.test(l.texto.trim()));
const ehFornecedor = (l) => /^fornecedor:/i.test(l.texto);

/** Separa, numa linha da tabela, a descrição (à esquerda) das colunas numéricas. */
function colunas(l, xQtd) {
  const desc = l.partes.filter((p) => p.xf < xQtd - 8);
  const resto = l.partes.filter((p) => p.xf >= xQtd - 8);
  if (resto.length < 3) return null;
  const nums = resto.filter((p) => NUMERO.test(p.t));
  if (nums.length < 3) return null;
  const [q, ...depois] = resto;
  if (!NUMERO.test(q.t)) return null;
  const sub = resto[resto.length - 1];
  const unit = resto[resto.length - 2];
  if (!DINHEIRO.test(sub.t) || !NUMERO.test(unit.t)) return null;
  const medida = depois
    .slice(0, -2)
    .map((p) => p.t)
    .join(' ');
  return { desc: desc.map((p) => p.t).join(' '), quantidade: numBR(q.t), medida, unitario: numBR(unit.t), subtotal: numBR(sub.t) };
}

/** Itens adjudicados/homologados em favor da AGIL (seção "Detalhes"). */
function itensAgil(linhas, cnpjRaiz) {
  const itens = [];
  let i = 0;
  while (i < linhas.length) {
    if (!(ehFornecedor(linhas[i]) && ehAgil(linhas[i].texto, cnpjRaiz, linhas[i + 1]?.texto))) {
      i++;
      continue;
    }
    i++;
    let lote = null;
    let dataLote = null;
    while (i < linhas.length && !ehFornecedor(linhas[i]) && !/,\s*\d{1,2}\s+de\s+[A-Za-zç]+\s+de\s+\d{4}/.test(linhas[i].texto)) {
      const l = linhas[i];
      if (ehLote(l)) {
        lote = l.partes[0].t.replace(/^lote\s+/i, '').trim();
        const d = l.texto.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)/);
        dataLote = d ? isoDeBR(d[1], d[2]) : null;
        i++;
        continue;
      }
      if (!ehCabecalhoItens(l)) {
        i++;
        continue;
      }
      // tabela: até a linha de marca/modelo, o próximo lote ou fornecedor
      const xQtd = (l.partes.find((p) => /^quant/i.test(p.t)) || l.partes[1] || { x: 300 }).x;
      i++;
      const regiao = [];
      while (
        i < linhas.length &&
        !ehLote(linhas[i]) &&
        !ehFornecedor(linhas[i]) &&
        !ehCabecalhoItens(linhas[i]) &&
        !/^(marca|modelo|fabricante):/i.test(linhas[i].partes[0]?.t || '') &&
        !/,\s*\d{1,2}\s+de\s+[A-Za-zç]+\s+de\s+\d{4}/.test(linhas[i].texto)
      ) {
        regiao.push(linhas[i]);
        i++;
      }
      const linhasNum = [];
      const descs = [];
      for (const r of regiao) {
        const c = colunas(r, xQtd);
        if (c) {
          linhasNum.push({ ...c, y: r.y, pagina: r.pagina, partes: c.desc ? [c.desc] : [] });
        } else descs.push(r);
      }
      for (const d of descs) {
        // a descrição fica centralizada na altura da linha de números do item
        let alvo = null;
        const mesmas = linhasNum.filter((n) => n.pagina === d.pagina);
        if (mesmas.length) alvo = mesmas.reduce((a, b) => (Math.abs(b.y - d.y) < Math.abs(a.y - d.y) ? b : a));
        else alvo = linhasNum.filter((n) => n.pagina < d.pagina).pop() || linhasNum[0];
        if (alvo) (alvo.extras ||= []).push(d);
      }
      for (const n of linhasNum) {
        const ps = [...(n.extras || []).map((d) => ({ y: d.y + d.pagina * 10000, t: d.texto })), ...(n.desc ? [{ y: n.y + n.pagina * 10000, t: n.desc }] : [])];
        ps.sort((a, b) => a.y - b.y);
        const descricao = ps
          .map((p) => p.t)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        const conta = n.quantidade != null && n.unitario != null ? Math.round(n.quantidade * n.unitario * 100) / 100 : null;
        itens.push({
          lote,
          data: dataLote,
          descricao,
          quantidade: n.quantidade,
          medida: n.medida,
          unitario: n.unitario,
          subtotal: n.subtotal,
          marca: '',
          fabricante: '',
          modelo: '',
          conferir: conta != null && n.subtotal != null && Math.abs(conta - n.subtotal) > Math.max(0.05, n.subtotal * 0.001),
        });
      }
      // marca / fabricante / modelo (o modelo pode quebrar em linhas acima e abaixo)
      const ini = i;
      let xModelo = null;
      const blocoMarca = [];
      while (i < linhas.length && i - ini < 8 && !ehLote(linhas[i]) && !ehFornecedor(linhas[i]) && !ehCabecalhoItens(linhas[i])) {
        if (/,\s*\d{1,2}\s+de\s+[A-Za-zç]+\s+de\s+\d{4}/.test(linhas[i].texto)) break;
        blocoMarca.push(linhas[i]);
        i++;
      }
      // "Modelo:" às vezes aparece numa linha logo antes de "Marca:" (já consumida na região da tabela)
      const anteriores = regiao.filter((r) => r.partes.some((p) => /^modelo:/i.test(p.t)));
      const todas = [...anteriores, ...blocoMarca];
      for (const r of todas) for (const p of r.partes) if (/^modelo:/i.test(p.t)) xModelo = p.x;
      const pegar = (rot) => {
        for (const r of todas)
          for (const p of r.partes) if (new RegExp(`^${rot}:`, 'i').test(p.t)) return p.t.replace(new RegExp(`^${rot}:\\s*`, 'i'), '').trim();
        return '';
      };
      const ultimo = itens[itens.length - 1];
      if (ultimo && todas.length) {
        ultimo.marca = pegar('marca');
        ultimo.fabricante = pegar('fabricante');
        if (xModelo != null) {
          ultimo.modelo = todas
            .flatMap((r) => r.partes.filter((p) => p.x >= xModelo - 6))
            .map((p) => p.t.replace(/^modelo:\s*/i, ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
        }
      }
    }
  }
  return itens;
}

/**
 * Lê um termo de homologação ou adjudicação.
 * @param {import('./linhas.js').Linha[]} linhasBrutas
 */
export function lerTermo(linhasBrutas, { cnpjRaiz = AGIL_CNPJ_RAIZ } = {}) {
  const tipo = classificar(linhasBrutas);
  const orgao = orgaoDe(linhasBrutas);
  const cnpjOrgao =
    linhasBrutas
      .filter((l) => l.pagina === 0)
      .slice(0, 6)
      .map((l) => l.texto.match(CNPJ)?.[0])
      .find(Boolean) || '';
  const linhas = limpar(linhasBrutas);
  const cab = cabecalhoDoProcesso(linhas);
  const datas = linhas
    .map((l) => l.texto.match(/Data\/Hora d[ae] (?:Homologa|Adjudica)[^-]*-\s*(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)/i))
    .filter(Boolean);
  const dataDocumento = dataPorExtenso(linhas);
  const itens = itensAgil(linhas, cnpjRaiz);
  const resumo = resumoAgil(linhas, cnpjRaiz);
  const somaItens = Math.round(itens.reduce((s, it) => s + (it.subtotal || 0), 0) * 100) / 100;
  const autoridade = linhas.map((l) => l.texto.match(/^(.+?)\s+na condi[cç][aã]o de Autoridade/i)?.[1]).find(Boolean) || '';
  const agilParticipou = linhas.some((l, k) => (ehFornecedor(l) || CNPJ.test(l.texto)) && ehAgil(l.texto, cnpjRaiz, linhas[k + 1]?.texto));
  return {
    tipo,
    orgao: orgao?.nome || '',
    unidade: orgao?.unidade || '',
    sistema: orgao?.sistema || '',
    cnpjOrgao,
    ...cab,
    dataDocumento,
    dataSessao: dataDaSessaoNoAnexo(linhasBrutas, cab.edital),
    // data do lote da AGIL; sem itens, a primeira do termo ou a da assinatura
    dataTermo: itens.find((it) => it.data)?.data || (datas[0] ? isoDeBR(datas[0][1], datas[0][2]) : dataDocumento),
    autoridade,
    agilParticipou,
    agilVenceu: itens.length > 0 || !!resumo,
    valorAgil: resumo?.valor ?? (itens.length ? somaItens : null),
    estimadoAgil: resumo?.estimado ?? null,
    somaItens,
    conferido: resumo ? Math.abs(resumo.valor - somaItens) < 0.05 : null,
    itens,
  };
}

/**
 * Data da sessão pelo nome do edital anexado ao processo, como o Licitar Digital/AMM Licita grava:
 * "...-PE-5_2025-LICITACAO-20251202_080000.pdf" -> 2025-12-02T08:00. Prefere o anexo do próprio edital.
 */
function dataDaSessaoNoAnexo(linhas, edital) {
  let qualquer = null;
  for (const l of linhas) {
    for (const m of l.texto.matchAll(/(?:-([A-Z]{2})-(\d+)_(\d{4}))?-LICITACAO-(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})\d{2}/gi)) {
      const iso = `${m[4]}-${m[5]}-${m[6]}T${m[7]}:${m[8]}`;
      if (edital && m[2] && Number(m[2]) === Number(edital.numero) && m[3] === edital.ano) return iso;
      qualquer ??= iso;
    }
  }
  return qualquer;
}

/** "PROCESSO LICITATÓRIO Nº. 52/2025" e "PREGÃO Nº. 5/2025" no topo dos documentos do pregão */
function processoDoTopo(texto) {
  const proc = texto.match(/PROCESSO\s+(?:LICITAT[ÓO]RIO|ADMINISTRATIVO)?\s*N[º°O.]*\s*([A-Z]{1,6}-?\d+|\d+)\s*\/\s*(\d{4}|\d{2})\b/i);
  const ed = texto.match(
    /\b(PREG[ÃA]O(?:\s+ELETR[ÔO]NICO|\s+PRESENCIAL)?|DISPENSA(?:\s+ELETR[ÔO]NICA)?|CONCORR[ÊE]NCIA|CREDENCIAMENTO|INEXIGIBILIDADE)\s*N[º°O.]*\s*(\d+)\s*\/\s*(\d{4})/i,
  );
  const m = sem(ed?.[1] || '');
  const modalidade = /preg/.test(m)
    ? 'Pregão'
    : /dispensa/.test(m)
      ? 'Dispensa'
      : /concorr/.test(m)
        ? 'Concorrência'
        : /credenc/.test(m)
          ? 'Credenciamento'
          : /inexig/.test(m)
            ? 'Inexigibilidade'
            : '';
  return { processo: proc ? { numero: proc[1].toUpperCase(), ano: ano4(proc[2]) } : null, edital: ed ? { numero: ed[2], ano: ed[3] } : null, modalidade };
}

/**
 * Fornecedores habilitados (AMM Licita / Licitar Digital): processo, data/hora da sessão
 * ("Final da Proposta/Início da Sessão: 02/12/2025 às 08:00") e os lotes da AGIL, se ela estiver habilitada.
 * @param {import('./linhas.js').Linha[]} linhasBrutas
 */
export function lerHabilitados(linhasBrutas, { cnpjRaiz = AGIL_CNPJ_RAIZ } = {}) {
  const orgao = orgaoDe(linhasBrutas);
  const topo = linhasBrutas
    .slice(0, 12)
    .map((l) => l.texto)
    .join(' ');
  const sessao = topo.match(/In[íi]cio da Sess[ãa]o:\s*(\d{2}\/\d{2}\/\d{4})(?:\s*[àa]s\s*(\d{1,2}:\d{2}))?/i);
  const linhas = limpar(linhasBrutas);
  const itens = itensAgil(linhas, cnpjRaiz);
  const agilHabilitada = linhas.some((l, k) => ehFornecedor(l) && ehAgil(l.texto, cnpjRaiz, linhas[k + 1]?.texto));
  return {
    orgao: orgao?.nome || '',
    unidade: orgao?.unidade || '',
    sistema: orgao?.sistema || '',
    ...processoDoTopo(topo),
    dataSessao: sessao ? isoDeBR(sessao[1], sessao[2] ? sessao[2].padStart(5, '0') : '') : null,
    agilHabilitada,
    valorAgil: itens.length ? Math.round(itens.reduce((s, it) => s + (it.subtotal || 0), 0) * 100) / 100 : null,
    itens,
  };
}

/** Ata da sessão do pregão: número do processo e data/hora da sessão ("Às 09:00 do dia 29/07/2024"). */
export function lerAta(linhas) {
  const texto = linhas
    .slice(0, 40)
    .map((l) => l.texto)
    .join(' ');
  const proc = texto.match(/PROCESSO\s+(?:LICITAT[ÓO]RIO|ADMINISTRATIVO)?\s*N[º°O.]*\s*(\d+)\s*\/\s*(\d{4})/i);
  const sessao = texto.match(/[ÀA]s\s+(\d{1,2}:\d{2})\s+do dia\s+(\d{2}\/\d{2}\/\d{4})/i);
  return {
    processo: proc ? { numero: proc[1], ano: proc[2] } : null,
    dataPregao: sessao ? isoDeBR(sessao[2], sessao[1].padStart(5, '0')) : null,
  };
}
