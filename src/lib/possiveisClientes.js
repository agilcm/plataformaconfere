// Abas "Possíveis clientes" e "Campeões": montam as listas a partir do que scripts/possiveis-clientes.mjs leu das atas.
//   Possíveis clientes  empresas das cidades escolhidas que disputaram e ficaram do 2º ao 5º lugar (ou ofertaram o
//                       melhor preço e não levaram);
//   Campeões            quem ganhou e levou cada item, de qualquer cidade.
// Puro: sem rede, para testar.

/** Até que colocação a empresa entra em Possíveis clientes */
export const MAX_COLOCACAO = 5;

export const normCidade = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Nome de MEI costuma trazer o CPF do titular ("FULANO DE TAL 12345678901"): os números saem */
export function nomeSemCpf(nome) {
  return String(nome || '')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '')
    .replace(/^\d{2}\.\d{3}\.\d{3}\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Licitação por maior desconto: os lances são percentuais e a vencedora tem o maior. Sai da ordem das colocações (a
 * 1ª com valor maior que a 2ª) e de todos os valores estarem entre 0 e 100. Com um só participante não dá para saber.
 */
export function ehDesconto(it) {
  const ord = (it.c || []).filter((x) => x[1] >= 1).sort((a, b) => a[1] - b[1]);
  if (ord.length < 2) return false;
  return ord[0][2] > ord[1][2] && it.c.every((x) => x[2] >= 0 && x[2] <= 100);
}

/** Célula da planilha: no maior desconto o valor é percentual (número comum, não moeda) */
const celulaValor = (v, desconto) => (desconto && v != null && v !== '' ? { v, tipo: 'numero' } : v);

export const cnpjFormatado = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/** CNPJ com os 14 dígitos e os dois dígitos verificadores certos */
export function cnpjValido(c) {
  const d = String(c || '').replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (((n - i - 1) % 8) + 2);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

/** Texto da colocação: 0 = ofertou melhor que a vencedora e não levou */
export const textoColocacao = (col) => (col === 0 ? 'Melhor preço, não levou' : `${col}º lugar`);

/**
 * @param {{ compras: Record<string, any>, cnpj: Record<string, any> }} cache
 * @param {{ nome: string, uf: string }[]} cidades
 * @param {Record<string, any>} [meta]
 * @param {{ naZonaDaMata?: (compra: any) => boolean }} [o]  marca as licitações da Zona da Mata (zm: 1), para o filtro por região
 */
export function montarClientes(cache, cidades, meta = {}, o = {}) {
  const alvo = new Map(cidades.map((c) => [`${normCidade(c.nome)}|${c.uf}`, c.nome]));
  const licitacoes = [];
  const empresas = new Map();
  let disputas = 0;
  for (const [id, c] of Object.entries(cache.compras || {}).sort((a, b) => String(b[1].data).localeCompare(String(a[1].data)))) {
    if (!c.itens?.length) continue;
    let iLic = -1;
    for (const it of c.itens) {
      for (const [cnpj, col, melhor, lances, nomeAta] of it.c) {
        const cad = cache.cnpj?.[cnpj];
        const cidade = cad && alvo.get(`${normCidade(cad.m)}|${cad.u}`);
        if (!cidade) continue;
        if (!empresas.has(cnpj))
          empresas.set(cnpj, {
            cnpj,
            razao: nomeSemCpf(cad.r || nomeAta),
            fantasia: nomeSemCpf(cad.f),
            cidade,
            uf: cad.u,
            porte: cad.p || '',
            atividade: cad.a || '',
            situacao: cad.s || '',
            vitorias: 0,
            disputas: [],
          });
        const e = empresas.get(cnpj);
        if (col === 1 && it.v != null) {
          e.vitorias++;
          continue;
        }
        // sem vencedora identificada, o menor lance não é "2º lugar": fica de fora
        if (col === 1 || col > MAX_COLOCACAO) continue;
        if (iLic < 0) {
          iLic = licitacoes.length;
          licitacoes.push({
            id,
            orgao: c.orgao,
            municipio: c.municipio,
            uf: c.uf,
            titulo: c.titulo,
            objeto: c.objeto,
            modalidade: c.modalidade,
            data: c.data,
            ...(o.naZonaDaMata?.(c) ? { zm: 1 } : {}),
          });
        }
        e.disputas.push({
          lic: iLic,
          item: it.n,
          desc: it.d,
          col,
          melhor,
          venc: it.v,
          lances,
          participantes: it.c.length,
          // valor total que a vencedora levou no item (segundo a ata)
          ...(it.t != null ? { vt: it.t } : {}),
          ...(it.l ? { lote: true } : {}),
          ...(ehDesconto(it) ? { desconto: true } : {}),
        });
        disputas++;
      }
    }
  }
  const perto = (e) => e.disputas.filter((d) => d.col >= 2 && d.col <= MAX_COLOCACAO).length;
  const lista = [...empresas.values()]
    .filter((e) => e.disputas.length)
    .sort((a, b) => perto(b) - perto(a) || b.disputas.length - a.disputas.length || a.razao.localeCompare(b.razao, 'pt-BR'));
  return {
    ...meta,
    cidades: cidades.map((c) => c.nome),
    resumo: { empresas: lista.length, disputas, licitacoes: licitacoes.length },
    licitacoes,
    empresas: lista,
  };
}

/** Quanto o melhor lance da empresa ficou do valor da vencedora, em % (positivo = mais caro) */
export function diferenca(d) {
  // no maior desconto os valores já são percentuais: a diferença em % de % confunde mais do que ajuda
  if (d.desconto || d.venc == null || !d.venc || d.melhor == null) return null;
  return ((d.melhor - d.venc) / d.venc) * 100;
}

/**
 * Filtra as empresas e as disputas de cada uma.
 * @param {any} dados  saída de montarClientes
 * @param {{ cidade?: string, colocacoes?: number[], q?: string, municipio?: string, regiao?: '' | 'zm' | 'fora' }} f
 *   colocacoes: [] = todas; regiao: onde foi a licitação ('' = Minas inteira, 'zm' = Zona da Mata, 'fora' = o resto de Minas)
 */
export function filtrarClientes(dados, f = {}) {
  const termos = normCidade(f.q || '')
    .split(' ')
    .filter(Boolean);
  const cols = new Set(f.colocacoes || []);
  const out = [];
  for (const e of dados.empresas || []) {
    if (f.cidade && e.cidade !== f.cidade) continue;
    const disputas = e.disputas.filter((d) => {
      if (cols.size && !cols.has(d.col)) return false;
      const lic = dados.licitacoes[d.lic];
      if (f.municipio && lic.municipio !== f.municipio) return false;
      if (f.regiao && (f.regiao === 'zm') !== !!lic.zm) return false;
      if (!termos.length) return true;
      const texto = normCidade(`${e.razao} ${e.fantasia} ${e.cnpj} ${e.atividade} ${d.desc} ${lic.orgao} ${lic.municipio} ${lic.objeto}`);
      return termos.every((t) => texto.includes(t));
    });
    if (disputas.length) out.push({ ...e, disputas });
  }
  return out;
}

/** Linhas da planilha (uma por item disputado) */
export function linhasPlanilha(dados, empresas) {
  const linhas = [];
  for (const e of empresas)
    for (const d of e.disputas) {
      const lic = dados.licitacoes[d.lic];
      const dif = diferenca(d);
      linhas.push({
        Empresa: e.razao,
        CNPJ: cnpjFormatado(e.cnpj),
        'Cidade da empresa': `${e.cidade} - ${e.uf}`,
        Porte: e.porte,
        'Atividade principal': e.atividade,
        Colocação: textoColocacao(d.col),
        Item: d.lote ? `Lote ${Number(d.item) || d.item}` : d.item,
        'Descrição do item': d.desc,
        Critério: d.desconto ? 'Maior desconto (%)' : 'Menor preço (R$)',
        'Melhor lance': celulaValor(d.melhor, d.desconto),
        'Valor da vencedora': celulaValor(d.venc ?? '', d.desconto),
        'Diferença (%)': dif == null ? '' : Math.round(dif * 10) / 10,
        'Empresas no item': d.participantes,
        Órgão: lic.orgao,
        'Cidade da licitação': `${lic.municipio} - ${lic.uf}`,
        'Região da licitação': lic.zm ? 'Zona da Mata' : 'Outras regiões de MG',
        Licitação: lic.titulo,
        Objeto: lic.objeto,
        Data: lic.data.split('-').reverse().join('/'),
        'Link no PNCP': `https://pncp.gov.br/app/editais/${lic.id}`,
      });
    }
  return linhas;
}

const tituloCidade = (m) =>
  String(m || '')
    .toLowerCase()
    .replace(/(^|\s)(\S)/g, (x) => x.toUpperCase())
    .replace(/ (De|Da|Do|Das|Dos|E) /g, (x) => x.toLowerCase());

/** Portal das licitações lidas pela ata (as do PNCP trazem o próprio portal) */
export const PORTAL_ATAS = 'Portal de Compras Públicas';
/** Texto encurtado no fim de uma palavra (a lista dos campeões abre no celular) */
const encurtar = (o, max) => {
  const t = String(o || '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t;
};
// o objeto só entra na busca e na planilha (o cartão mostra o órgão e o link do PNCP)
const objetoCurto = (o) => encurtar(o, 160);
/** Itens ganhos por uma empresa nos campeões: a vitória dos outros portais junta os itens de uma licitação */
export const itensGanhos = (e) => e.vitorias.reduce((s, v) => s + (v.itens || 1), 0);

/**
 * Campeões: quem ganhou e levou cada item, de qualquer cidade. Duas fontes:
 *   cache.compras  atas do Portal de Compras Públicas (todos os lances: sabe quantas empresas disputaram);
 *   cache.pncp     resultado de cada item registrado no PNCP pelos outros portais (só a vencedora e o valor homologado).
 *                  Para a lista caber no celular, esses entram por empresa e licitação: quantos itens ela ganhou, o total e
 *                  o nome de alguns itens ({ lic, desc, itens, total }); com um item só, { lic, item, desc, valor, total }.
 *                  Sem `participantes` (o PNCP não diz quantas disputaram) e sem `total` quando o órgão não informou.
 * @param {{ compras: Record<string, any>, pncp?: Record<string, any>, cnpj: Record<string, any> }} cache
 * @param {{ nome: string, uf: string }[]} cidades  as cidades escolhidas (marcadas em cada empresa)
 * @param {Record<string, any>} [meta]
 * @param {{ nomeCidade?: (municipio: string, uf: string) => string }} [o]  nome da cidade com acento
 */
export function montarCampeoes(cache, cidades, meta = {}, o = {}) {
  const alvo = new Map(cidades.map((c) => [`${normCidade(c.nome)}|${c.uf}`, c.nome]));
  const nomeCidade = o.nomeCidade || tituloCidade;
  const licitacoes = [];
  const iLic = new Map();
  const empresas = new Map();
  let itens = 0;
  const empresa = (cnpj, nomeFonte, porteFonte) => {
    if (!empresas.has(cnpj)) {
      const cad = cache.cnpj?.[cnpj] || {};
      const daLista = cad.m ? alvo.get(`${normCidade(cad.m)}|${cad.u}`) : undefined;
      empresas.set(cnpj, {
        cnpj,
        razao: nomeSemCpf(cad.r || nomeFonte),
        fantasia: nomeSemCpf(cad.f),
        cidade: daLista || (cad.m ? nomeCidade(cad.m, cad.u) : ''),
        uf: cad.u || '',
        alvo: !!daLista,
        porte: cad.p || porteFonte || '',
        atividade: cad.a || '',
        situacao: cad.s || '',
        total: 0,
        vitorias: [],
      });
    }
    return empresas.get(cnpj);
  };
  const licitacao = (id, c, portal) => {
    if (!iLic.has(id)) {
      iLic.set(id, licitacoes.length);
      licitacoes.push({
        id,
        orgao: c.orgao,
        municipio: c.municipio,
        uf: c.uf,
        titulo: c.titulo,
        objeto: objetoCurto(c.objeto),
        modalidade: c.modalidade,
        data: c.data,
        portal,
      });
    }
    return iLic.get(id);
  };
  const todas = [
    ...Object.entries(cache.compras || {}).map(([id, c]) => [id, c, false]),
    ...Object.entries(cache.pncp || {})
      .filter(([id]) => !cache.compras?.[id])
      .map(([id, c]) => [id, c, true]),
  ].sort((a, b) => String(b[1].data).localeCompare(String(a[1].data)));
  for (const [id, c, doPncp] of todas) {
    if (doPncp) {
      // w: [cnpj, valor unitário homologado, valor total homologado, nome, porte]; mais de uma quando o item foi dividido
      const porEmpresa = new Map();
      for (const it of c.itens || [])
        for (const [cnpj, valor, total, nome, porte] of it.w || []) {
          if (!porEmpresa.has(cnpj))
            porEmpresa.set(cnpj, { nome, porte, n: 0, total: 0, comTotal: false, primeiro: { item: it.n, desc: it.d, valor }, descs: [], maisNomes: false });
          const g = porEmpresa.get(cnpj);
          g.n++;
          if (total != null) {
            g.total += total;
            g.comTotal = true;
          }
          // até três nomes diferentes (no Compras.gov.br, muitos itens têm o mesmo nome do catálogo)
          const nomeItem = encurtar(it.d, 40).replace(/[\s…,;:.–-]+$/, '');
          if (!g.descs.includes(nomeItem)) {
            if (g.descs.length < 3) g.descs.push(nomeItem);
            else g.maisNomes = true;
          }
        }
      for (const [cnpj, g] of porEmpresa) {
        const e = empresa(cnpj, g.nome, g.porte);
        const lic = licitacao(id, c, c.portal || 'Não informado');
        const total = g.comTotal ? Math.round(g.total * 100) / 100 : null;
        const comTotal = total == null ? {} : { total };
        e.vitorias.push(
          g.n === 1
            ? { lic, item: g.primeiro.item, desc: g.primeiro.desc, valor: g.primeiro.valor, ...comTotal }
            : { lic, desc: `${g.descs.join('; ')}${g.maisNomes ? '…' : ''}`, itens: g.n, ...comTotal },
        );
        if (total != null) e.total += total;
        itens += g.n;
      }
      continue;
    }
    for (const it of c.itens || []) {
      if (it.v == null) continue; // sem vencedora identificada na ata
      const venc = it.c.find((x) => x[1] === 1);
      if (!venc) continue;
      const [cnpj, , melhor, , nomeAta] = venc;
      const e = empresa(cnpj, nomeAta);
      e.vitorias.push({
        lic: licitacao(id, c, c.portal || PORTAL_ATAS),
        item: it.n,
        desc: it.d,
        valor: melhor,
        total: it.t ?? null,
        participantes: it.c.length,
        ...(it.l ? { lote: true } : {}),
        ...(ehDesconto(it) ? { desconto: true } : {}),
      });
      if (it.t != null) e.total += it.t;
      itens++;
    }
  }
  const lista = [...empresas.values()]
    .map((e) => ({ ...e, total: Math.round(e.total * 100) / 100 }))
    .sort((a, b) => itensGanhos(b) - itensGanhos(a) || b.total - a.total || a.razao.localeCompare(b.razao, 'pt-BR'));
  const porPortal = {};
  for (const l of licitacoes) porPortal[l.portal] = (porPortal[l.portal] || 0) + 1;
  return {
    ...meta,
    cidades: cidades.map((c) => c.nome),
    resumo: { empresas: lista.length, itens, licitacoes: licitacoes.length },
    portais: Object.entries(porPortal)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
      .map(([nome, n]) => ({ nome, licitacoes: n })),
    licitacoes,
    empresas: lista,
  };
}

/** Texto de busca de cada vitória, normalizado uma vez só (a busca roda a cada letra digitada) */
const TEXTO_BUSCA = new WeakMap();

/**
 * @param {any} dados  saída de montarCampeoes
 * @param {{ cidade?: string, q?: string, portal?: string }} f  cidade: '' = todas; '*' = só as cidades escolhidas; ou o
 *   nome de uma delas. portal: '' = todos; ou o nome do portal onde a licitação aconteceu.
 */
export function filtrarCampeoes(dados, f = {}) {
  const termos = normCidade(f.q || '')
    .split(' ')
    .filter(Boolean);
  const out = [];
  for (const e of dados.empresas || []) {
    if (f.cidade === '*' ? !e.alvo : f.cidade && e.cidade !== f.cidade) continue;
    const vitorias = e.vitorias.filter((v) => {
      const lic = dados.licitacoes[v.lic];
      if (f.portal && (lic.portal || PORTAL_ATAS) !== f.portal) return false;
      if (!termos.length) return true;
      let texto = TEXTO_BUSCA.get(v);
      if (texto == null) {
        texto = normCidade(`${e.razao} ${e.fantasia} ${e.cnpj} ${e.cidade} ${e.atividade} ${v.desc} ${lic.orgao} ${lic.municipio} ${lic.objeto}`);
        TEXTO_BUSCA.set(v, texto);
      }
      return termos.every((t) => texto.includes(t));
    });
    if (vitorias.length) out.push({ ...e, vitorias, total: Math.round(vitorias.reduce((s, v) => s + (v.total || 0), 0) * 100) / 100 });
  }
  return out;
}

/** Linhas da planilha dos campeões (uma por item ganho) */
export function linhasPlanilhaCampeoes(dados, empresas) {
  const linhas = [];
  for (const e of empresas)
    for (const v of e.vitorias) {
      const lic = dados.licitacoes[v.lic];
      linhas.push({
        Empresa: e.razao,
        CNPJ: cnpjFormatado(e.cnpj),
        'Cidade da empresa': e.cidade ? `${e.cidade} - ${e.uf}` : '',
        Porte: e.porte,
        'Atividade principal': e.atividade,
        Item: v.itens ? `${v.itens} itens` : v.lote ? `Lote ${Number(v.item) || v.item}` : v.item,
        'Descrição do item': v.desc,
        Critério: v.desconto ? 'Maior desconto (%)' : 'Menor preço (R$)',
        'Valor vencedor': v.valor == null ? '' : celulaValor(v.valor, v.desconto),
        'Valor total ganho': v.total ?? '',
        'Empresas no item': v.participantes ?? '',
        Portal: lic.portal || PORTAL_ATAS,
        Órgão: lic.orgao,
        'Cidade da licitação': `${lic.municipio} - ${lic.uf}`,
        Licitação: lic.titulo,
        Objeto: lic.objeto,
        Data: lic.data.split('-').reverse().join('/'),
        'Link no PNCP': `https://pncp.gov.br/app/editais/${lic.id}`,
      });
    }
  return linhas;
}

/** Quantos dígitos do CNPJ separam as partes do diagnóstico por CNPJ (3: até mil arquivos pequenos) */
export const DIGITOS_PARTE = 3;

/**
 * Diagnóstico por CNPJ (página pública /diagnostico-licitacoes/): todas as empresas, de qualquer cidade, que ficaram do
 * 2º ao 5º lugar ou ofertaram o melhor preço e não levaram. Vai dividido em partes pelos primeiros dígitos do CNPJ (a
 * página baixa só a parte do CNPJ digitado) e em formato enxuto (listas no lugar de objetos); `expandirDiagnostico`
 * devolve o formato de montarClientes. Cada parte leva as suas licitações. Não vão a cidade, o porte nem a atividade da
 * empresa: a página pede o CNPJ, e sem a cidade não dá para remontar a lista Possíveis clientes (que é só da equipe).
 *   parte = { l: [[id, órgão, município, UF, data]],
 *             e: { cnpj: [razão, vitórias, [[lic, item, descrição, colocação,
 *                  melhor lance, valor da vencedora, lances, participantes, total da vencedora, marcas (1 lote, 2 desconto)]]] } }
 * @param {{ compras: Record<string, any>, cnpj: Record<string, any> }} cache
 * @returns {Map<string, { l: any[][], e: Record<string, any[]> }>}
 */
export function montarDiagnosticos(cache) {
  // a descrição do item vai encurtada (o PDF mostra até 64 letras): é a maior parte do tamanho dos arquivos
  const desc = (t) => {
    const x = String(t || '').replace(/…$/, '');
    return x.length > 72 ? `${x.slice(0, 72).replace(/\s+\S*$/, '')}…` : x;
  };
  const partes = new Map();
  const parte = (cnpj) => {
    const k = cnpj.slice(0, DIGITOS_PARTE);
    if (!partes.has(k)) partes.set(k, { l: [], iLic: new Map(), e: {} });
    return partes.get(k);
  };
  for (const [id, c] of Object.entries(cache.compras || {}).sort((a, b) => String(b[1].data).localeCompare(String(a[1].data)))) {
    for (const it of c.itens || []) {
      const marcas = (it.l ? 1 : 0) + (ehDesconto(it) ? 2 : 0);
      for (const [cnpj, col, melhor, lances, nomeAta] of it.c) {
        if (!/^\d{14}$/.test(cnpj) || col > MAX_COLOCACAO) continue;
        const p = parte(cnpj);
        if (!p.e[cnpj]) {
          p.e[cnpj] = [nomeSemCpf(cache.cnpj?.[cnpj]?.r || nomeAta), 0, []];
        }
        const e = p.e[cnpj];
        if (col === 1) {
          if (it.v != null) e[1]++;
          continue;
        }
        if (!p.iLic.has(id)) {
          p.iLic.set(id, p.l.length);
          // o diagnóstico só usa o órgão, a cidade e a data (e o id para o link do PNCP)
          p.l.push([id, c.orgao, c.municipio, c.uf, c.data]);
        }
        e[2].push([p.iLic.get(id), it.n, desc(it.d), col, melhor, it.v, lances, it.c.length, it.t ?? null, marcas]);
      }
    }
  }
  const out = new Map();
  for (const [k, p] of [...partes.entries()].sort()) {
    // só quem tem disputa sem vencer (quem só venceu não precisa de diagnóstico)
    const e = Object.fromEntries(Object.entries(p.e).filter(([, x]) => x[2].length));
    if (Object.keys(e).length) out.set(k, { l: p.l, e });
  }
  return out;
}

/**
 * Uma empresa de uma parte do diagnóstico por CNPJ, no formato de montarClientes (para diagnostico.js).
 * @returns {{ empresa: any, licitacoes: any[] } | null}
 */
export function expandirDiagnostico(parte, cnpj) {
  const x = parte?.e?.[cnpj];
  if (!x) return null;
  const usadas = [...new Set(x[2].map((d) => d[0]))];
  const novo = new Map(usadas.map((i, j) => [i, j]));
  const licitacoes = usadas.map((i) => {
    const [id, orgao, municipio, uf, data] = parte.l[i];
    return { id, orgao, municipio, uf, data };
  });
  const empresa = {
    cnpj,
    razao: x[0],
    fantasia: '',
    cidade: '',
    uf: '',
    porte: '',
    atividade: '',
    situacao: '',
    vitorias: x[1],
    disputas: x[2].map(([lic, item, desc, col, melhor, venc, lances, participantes, vt, marcas]) => ({
      lic: novo.get(lic),
      item,
      desc,
      col,
      melhor,
      venc,
      lances,
      participantes,
      ...(vt != null ? { vt } : {}),
      ...(marcas & 1 ? { lote: true } : {}),
      ...(marcas & 2 ? { desconto: true } : {}),
    })),
  };
  return { empresa, licitacoes };
}
