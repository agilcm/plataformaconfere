// Decide como organizar a pasta de licitações a partir da árvore do Drive e da leitura de cada arquivo.
// Puro: devolve os processos da AGIL, os que ficaram sem a AGIL, as pendências, os avisos e a lista de operações
// (criar pasta / mover e renomear). Quem executa no Drive é organizar.ts, no navegador, com o login do Google;
// o GitHub Actions (scripts/privado-dados.mjs) usa só o resultado.
//
// Estrutura final:
//   Licitacoes - Agil/
//     VER/                                              caixa de entrada: o que chega aqui é conferido e sai daqui
//     Prefeitura Municipal de Rodeiro/                  (appProperties agil=orgao)
//       Processo 028-2025 - Pregão 018-2025/            (agil=processo)
//         Processo 028-2025 - Termo de Homologação.pdf  (agil=termo)
//         Outros/                                       (agil=outros: atas, fornecedores habilitados, pasta original)
//     Sem Ágil/                                         (agil=sem-agil: licitações em que a AGIL não ganhou nada)
//       Prefeitura Municipal de Ubá/                    (agil=sem-agil-orgao)
//     Outros/                                           (agil=outros-raiz: arquivos soltos que não são termos)
//
// Entram na central só os processos em que a AGIL ganhou alguma coisa:
//   HOMOLOGADO   termo de homologação com itens (ou valor) da AGIL;
//   EM PROCESSO  adjudicado para a AGIL ainda sem homologação dela, ou AGIL habilitada num processo ainda sem termos.
// A AGIL é achada pelo CNPJ (raiz 51.328.978) ou pela palavra "Ágil" no nome do fornecedor (termo.js, ehAgil).
//
// Na VER, cada grupo (os arquivos com o mesmo ID do portal, uma subpasta ou um arquivo sozinho) vai para a pasta
// do seu processo, se tiver a AGIL, ou para "Sem Ágil/<órgão>", se não tiver. O que não dá para identificar fica
// na VER e vira pendência. Fora da VER, pastas sem termo ficam onde estão e viram pendência (vermelho).

import { nomeOrgao } from './termo.js';

export const PASTA = 'application/vnd.google-apps.folder';
export const TERMOS = new Set(['homologacao', 'adjudicacao']);
export const NOME_DADOS = '_agil-dados.json';
export const NOME_SEM_AGIL = 'Sem Ágil';

const ehPasta = (n) => n.mimeType === PASTA;
const marca = (n) => n.appProperties?.agil || '';

export const slug = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// números só com dígitos ganham zeros à esquerda; os com letras (GASMIG: "AMP-0037") ficam como estão
const pad = (n) => (/^\d+$/.test(String(n)) ? String(Number(n)).padStart(3, '0') : String(n));
const numeroChave = (n) => (/^\d+$/.test(String(n)) ? String(Number(n)) : slug(n));
export const chaveProcesso = (orgao, p) => `${slug(orgao)}|${numeroChave(p.numero)}|${p.ano}`;
export const rotuloProcesso = (p) => `${pad(p.numero)}/${p.ano}`;

export function nomePastaProcesso(t) {
  const base = `Processo ${pad(t.processo.numero)}-${t.processo.ano}`;
  return t.edital ? `${base} - ${t.modalidade || 'Edital'} ${pad(t.edital.numero)}-${t.edital.ano}` : base;
}

export const nomeTermo = (t) =>
  `Processo ${pad(t.processo.numero)}-${t.processo.ano} - Termo de ${t.tipo === 'homologacao' ? 'Homologação' : 'Adjudicação'}.pdf`;

/**
 * Documentos baixados em lote do AMM Licita / Licitar Digital: "57925 - Termo de Homologacao.pdf".
 * O número é o ID do processo no portal (app2.ammlicita.org.br/pesquisa/57925).
 * @returns {{ id: string, tipo: 'homologacao' | 'adjudicacao' | 'habilitados' | 'propostas' | null } | null}
 */
export function pelaNome(nome) {
  const m = String(nome || '').match(/^(\d{4,7})\s*-\s*(.+?)\.(pdf|html?)$/i);
  if (!m) return null;
  const doc = slug(m[2]);
  const tipo = doc.startsWith('termo-de-homologacao')
    ? 'homologacao'
    : doc.startsWith('termo-de-adjudicacao')
      ? 'adjudicacao'
      : doc.startsWith('fornecedores-habilitados')
        ? 'habilitados'
        : doc.startsWith('ata-de-propostas')
          ? 'propostas'
          : null;
  return { id: m[1], tipo };
}

/** Link do processo no portal pelo ID */
export const linkAmm = (id) => (id ? `https://app2.ammlicita.org.br/pesquisa/${id}` : '');

/**
 * Situação da AGIL no processo, pelos termos e pelos fornecedores habilitados.
 * @returns {'homologado' | 'em-processo' | null}  null: a AGIL não ganhou nada (o processo fica de fora)
 */
export function situacaoDe(termos, habilitados = []) {
  const homologacoes = termos.filter((t) => t.tipo === 'homologacao');
  if (homologacoes.some((t) => t.agilVenceu)) return 'homologado';
  if (termos.some((t) => t.tipo === 'adjudicacao' && t.agilVenceu)) return 'em-processo';
  if (!termos.length && habilitados.some((h) => h.agilHabilitada || h.itens?.length)) return 'em-processo';
  return null;
}

/** O mesmo termo baixado duas vezes tem bytes (md5) diferentes, mas o mesmo conteúdo. */
const impressao = (t) => [t.tipo, t.dataTermo || '', t.valorAgil ?? '', t.itens?.length ?? 0].join('|');

/** Pasta especial da raiz pelo marcador (navegador) ou pelo nome (o GitHub Actions não vê os marcadores) */
function especial(f) {
  const m = marca(f);
  if (m) return m;
  if (!ehPasta(f)) return f.name === NOME_DADOS ? 'dados' : '';
  const n = slug(f.name);
  return n === 'ver' ? 'ver' : n === 'sem-agil' ? 'sem-agil' : n === 'outros' ? 'outros-raiz' : '';
}

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Marcadores que faltam, deduzidos pelo formato. O link público lido pelo GitHub não traz os marcadores
 * (appProperties), e pastas arrumadas à mão também não têm: uma pasta da raiz com subpastas "Processo NNN-AAAA ..."
 * que guardam o termo do próprio processo é pasta de órgão já organizada. Trabalha numa cópia da árvore.
 */
function comMarcasDeduzidas(raiz, analises) {
  const copia = structuredClone(raiz);
  const marcar = (n, props) => (n.appProperties = { ...(n.appProperties || {}), ...props, deduzida: '1' });
  for (const f of copia.filhos || []) {
    if (!ehPasta(f) || especial(f)) continue;
    let achados = 0;
    for (const p of f.filhos || []) {
      if (!ehPasta(p) || marca(p) || !/^processo\s+\S+?-\d{4}\b/i.test(p.name)) continue;
      const termos = (p.filhos || [])
        .map((n) => ({ n, a: analises.get(n.id) }))
        .filter(({ a }) => a && TERMOS.has(a.tipo) && a.termo?.orgao && a.termo?.processo);
      if (!termos.length) continue;
      const conta = new Map();
      for (const { a } of termos) {
        const k = chaveProcesso(a.termo.orgao, a.termo.processo);
        conta.set(k, (conta.get(k) || 0) + 1);
      }
      const chave = [...conta].sort((x, y) => y[1] - x[1])[0][0];
      marcar(p, { agil: 'processo', chave });
      achados++;
      for (const { n, a } of termos) {
        if (marca(n) || chaveProcesso(a.termo.orgao, a.termo.processo) !== chave) continue;
        const padrao = escapar(nomeTermo({ ...a.termo, tipo: a.tipo }).replace(/\.pdf$/i, ''));
        if (new RegExp(`^${padrao}( \\(\\d+\\))?\\.pdf$`, 'i').test(n.name)) marcar(n, { agil: 'termo', chave, tipo: a.tipo });
      }
      for (const o of p.filhos || []) if (ehPasta(o) && !marca(o) && slug(o.name) === 'outros') marcar(o, { agil: 'outros' });
    }
    if (achados) marcar(f, { agil: 'orgao', chave: slug(f.name) });
  }
  return copia;
}

function* descendentes(no, pular) {
  for (const f of no.filhos || []) {
    if (pular && pular(f)) continue;
    yield { no: f, pai: no.id, caminho: no };
    if (ehPasta(f)) yield* descendentes(f, pular);
  }
}

/**
 * @param {any} raiz  nó da pasta raiz, com `filhos` recursivos (campos da API do Drive)
 * @param {Map<string, any>} analises  id do arquivo -> { tipo, termo?, habilitados?, ata? }
 */
export function planejar(raizLida, analises) {
  const raiz = comMarcasDeduzidas(raizLida, analises);
  const ops = [];
  const pendencias = [];
  const avisos = [];
  const processos = new Map();
  const orgaos = new Map();
  const pastas = new Map(); // chave -> { id, nome, link, nomes, outros, md5s, impressoes }
  const semAgilOrgaos = new Map(); // slug do órgão -> id da pasta dentro de "Sem Ágil"
  const novoNome = new Map(); // id do termo -> nome padronizado (para a tela mostrar o nome que ele vai ter)
  const origemDe = new Map(); // id do termo -> pasta ou lugar de onde veio
  const ver = { arquivos: 0, grupos: 0, agil: 0, semAgil: 0, conferir: 0 };
  let outrosRaiz = null;
  let semAgilRaiz = null;
  let seq = 0;
  const novoRef = (tipo) => `novo:${++seq}:${tipo}`;

  const termoDe = (no) => {
    const a = analises.get(no.id);
    if (!a || !TERMOS.has(a.tipo) || !a.termo) return null;
    if (!a.termo.processo || !a.termo.orgao) return { invalido: true, no, a };
    // leituras guardadas antes da correção de grafia também saem com o nome certo
    return { no, t: { ...a.termo, orgao: nomeOrgao(a.termo.orgao), tipo: a.tipo }, chave: chaveProcesso(a.termo.orgao, a.termo.processo) };
  };
  const habilitadosDe = (no) => {
    const a = analises.get(no.id);
    const h = a?.tipo === 'habilitados' ? a.habilitados : null;
    if (!h?.orgao || !h?.processo) return null;
    return { no, h: { ...h, orgao: nomeOrgao(h.orgao) }, chave: chaveProcesso(h.orgao, h.processo) };
  };
  const processo = (chave) => {
    if (!processos.has(chave)) processos.set(chave, { chave, termos: [], habilitados: [], atas: [] });
    return processos.get(chave);
  };

  // ---------------------------------------------------------- o que já foi organizado antes
  const candidatas = [];
  for (const f of raiz.filhos || []) {
    const e = especial(f);
    if (ehPasta(f) && e === 'orgao') {
      orgaos.set(f.appProperties.chave || slug(f.name), { id: f.id, nome: f.name });
      for (const p of f.filhos || []) {
        if (!(ehPasta(p) && marca(p) === 'processo' && p.appProperties.chave)) continue;
        const md5s = new Set();
        const impressoes = new Set();
        let real = null;
        for (const { no } of descendentes(p)) {
          if (marca(no) !== 'termo') continue;
          if (no.md5Checksum) md5s.add(no.md5Checksum);
          const x = termoDe(no);
          if (x && !x.invalido) {
            impressoes.add(impressao(x.t));
            real ??= x;
          }
        }
        candidatas.push({ p, f, md5s, impressoes, real, chave: real?.chave || p.appProperties.chave });
      }
    }
    if (ehPasta(f) && e === 'outros-raiz') outrosRaiz = f.id;
    if (ehPasta(f) && e === 'sem-agil') {
      semAgilRaiz = f.id;
      for (const o of f.filhos || []) if (ehPasta(o)) semAgilOrgaos.set(o.appProperties?.chave || slug(o.name), o.id);
    }
  }
  // o mesmo processo em duas pastas (ex.: o órgão organizado com e sem a unidade no nome): fica a que está na pasta
  // do órgão certo; a outra é tratada como pasta comum (os termos vão para a principal e o resto para Outros dela)
  const fundir = new Set();
  const chaveDaPasta = new Map();
  const realocar = [];
  const naPastaCerta = (c) => !c.real || slug(c.real.t.orgao) === (c.f.appProperties.chave || slug(c.f.name));
  const porChave = new Map();
  for (const c of candidatas) porChave.set(c.chave, [...(porChave.get(c.chave) || []), c]);
  for (const [chave, lista] of porChave) {
    lista.sort((a, b) => Number(naPastaCerta(b)) - Number(naPastaCerta(a)));
    const [c, ...repetidas] = lista;
    for (const r of repetidas) fundir.add(r.p.id);
    chaveDaPasta.set(c.p.id, chave);
    pastas.set(chave, {
      id: c.p.id,
      nome: c.p.name,
      link: c.p.webViewLink,
      nomes: new Set((c.p.filhos || []).map((x) => x.name)),
      outros: (c.p.filhos || []).find((x) => ehPasta(x) && marca(x) === 'outros')?.id || null,
      md5s: c.md5s,
      impressoes: c.impressoes,
    });
    if (c.real && (!naPastaCerta(c) || c.p.appProperties.chave !== chave))
      realocar.push({ p: c.p, orgaoPasta: c.f, chave, orgao: c.real.t.orgao, mudaOrgao: !naPastaCerta(c) });
  }

  // ---------------------------------------------------------- tudo o que a pasta diz de cada processo
  // (vale em qualquer lugar da árvore: a central mostra os processos mesmo antes de o Drive ser organizado)
  const ammDe = new Map(); // ID do portal -> chave do processo
  for (const d of descendentes(raiz)) {
    if (ehPasta(d.no)) continue;
    const x = termoDe(d.no);
    const h = habilitadosDe(d.no);
    if (x && !x.invalido) processo(x.chave).termos.push({ id: d.no.id, nome: d.no.name, tipo: x.t.tipo, link: d.no.webViewLink, dados: x.t });
    if (h) processo(h.chave).habilitados.push({ id: d.no.id, nome: d.no.name, link: d.no.webViewLink, ...h.h });
    const n = pelaNome(d.no.name);
    const chave = (x && !x.invalido && x.chave) || h?.chave;
    if (n && chave && !ammDe.has(n.id)) ammDe.set(n.id, chave);
  }

  const garantirOrgao = (nome) => {
    const k = slug(nome);
    if (!orgaos.has(k)) {
      const ref = novoRef('orgao');
      ops.push({ op: 'criar', ref, nome, pai: raiz.id, props: { agil: 'orgao', chave: k } });
      orgaos.set(k, { id: ref, nome });
    }
    return orgaos.get(k).id;
  };
  const garantirProcesso = (chave, t) => {
    if (!pastas.has(chave)) {
      const ref = novoRef('processo');
      const nome = nomePastaProcesso(t);
      ops.push({ op: 'criar', ref, nome, pai: garantirOrgao(t.orgao), props: { agil: 'processo', chave } });
      pastas.set(chave, { id: ref, nome, nomes: new Set(), outros: null, md5s: new Set(), impressoes: new Set() });
    }
    return pastas.get(chave);
  };
  const garantirOutros = (p) => {
    if (!p.outros) {
      p.outros = novoRef('outros');
      ops.push({ op: 'criar', ref: p.outros, nome: 'Outros', pai: p.id, props: { agil: 'outros' } });
    }
    return p.outros;
  };
  const garantirOutrosRaiz = () => {
    if (!outrosRaiz) {
      outrosRaiz = novoRef('outros-raiz');
      ops.push({ op: 'criar', ref: outrosRaiz, nome: 'Outros', pai: raiz.id, props: { agil: 'outros-raiz' } });
    }
    return outrosRaiz;
  };
  const garantirSemAgil = (orgao) => {
    if (!semAgilRaiz) {
      semAgilRaiz = novoRef('sem-agil');
      ops.push({ op: 'criar', ref: semAgilRaiz, nome: NOME_SEM_AGIL, pai: raiz.id, props: { agil: 'sem-agil' } });
    }
    const k = slug(orgao) || 'orgao-nao-identificado';
    if (!semAgilOrgaos.has(k)) {
      const ref = novoRef('sem-agil-orgao');
      ops.push({ op: 'criar', ref, nome: orgao || 'Órgão não identificado', pai: semAgilRaiz, props: { agil: 'sem-agil-orgao', chave: k } });
      semAgilOrgaos.set(k, ref);
    }
    return semAgilOrgaos.get(k);
  };
  const nomeLivre = (p, base) => {
    let nome = base;
    for (let i = 2; p.nomes.has(nome); i++) nome = base.replace(/\.pdf$/i, ` (${i}).pdf`);
    p.nomes.add(nome);
    return nome;
  };

  // órgão organizado com a unidade no nome: renomeia a pasta do órgão quando todos os processos dela são do mesmo
  // órgão e ele ainda não tem pasta; senão leva cada processo para a pasta do órgão certo
  for (const x of realocar.filter((r) => !r.mudaOrgao)) {
    ops.push({ op: 'mover', id: x.p.id, de: x.orgaoPasta.id, para: x.orgaoPasta.id, nomeAntes: x.p.name, props: { agil: 'processo', chave: x.chave } });
  }
  const porOrgao = new Map();
  for (const x of realocar.filter((r) => r.mudaOrgao)) porOrgao.set(x.orgaoPasta.id, [...(porOrgao.get(x.orgaoPasta.id) || []), x]);
  for (const lista of porOrgao.values()) {
    const f = lista[0].orgaoPasta;
    const destinos = new Set(lista.map((x) => slug(x.orgao)));
    const k = [...destinos][0];
    const processosDaPasta = (f.filhos || []).filter((p) => ehPasta(p) && marca(p) === 'processo' && !fundir.has(p.id)).length;
    if (destinos.size === 1 && lista.length === processosDaPasta && !orgaos.has(k)) {
      ops.push({ op: 'mover', id: f.id, de: raiz.id, para: raiz.id, nome: lista[0].orgao, nomeAntes: f.name, props: { agil: 'orgao', chave: k } });
      orgaos.set(k, { id: f.id, nome: lista[0].orgao });
      for (const x of lista) ops.push({ op: 'mover', id: x.p.id, de: f.id, para: f.id, nomeAntes: x.p.name, props: { agil: 'processo', chave: x.chave } });
    } else {
      for (const x of lista)
        ops.push({ op: 'mover', id: x.p.id, de: f.id, para: garantirOrgao(x.orgao), nomeAntes: x.p.name, props: { agil: 'processo', chave: x.chave } });
    }
  }

  const registrarAta = (chave, no) => {
    const a = analises.get(no.id);
    if (!a?.ata?.dataPregao) return;
    processo(chave).atas.push({ id: no.id, nome: no.name, link: no.webViewLink, ...a.ata });
  };

  /** Move (e renomeia) um termo para a pasta do seu processo. Devolve false se for cópia repetida (não mexe). */
  const levarTermo = (x, pai, origem) => {
    const p = garantirProcesso(x.chave, x.t);
    const imp = impressao(x.t);
    if ((x.no.md5Checksum && p.md5s.has(x.no.md5Checksum)) || p.impressoes.has(imp)) return false;
    if (x.no.md5Checksum) p.md5s.add(x.no.md5Checksum);
    p.impressoes.add(imp);
    const nome = nomeLivre(p, nomeTermo(x.t));
    ops.push({ op: 'mover', id: x.no.id, de: pai, para: p.id, nome, nomeAntes: x.no.name, props: { agil: 'termo', chave: x.chave, tipo: x.t.tipo } });
    novoNome.set(x.no.id, nome);
    if (origem) origemDe.set(x.no.id, origem);
    return true;
  };

  // ---------------------------------------------------------- unidades a examinar (a VER por último)
  const unidades = [];
  let pastaVer = null;
  for (const f of raiz.filhos || []) {
    const e = especial(f);
    if (e === 'dados' || (ehPasta(f) && (e === 'outros-raiz' || e === 'sem-agil'))) continue;
    if (ehPasta(f) && e === 'ver') {
      pastaVer = f;
      continue;
    }
    if (ehPasta(f) && e === 'orgao') {
      for (const p of f.filhos || []) {
        if (ehPasta(p) && marca(p) === 'processo' && !fundir.has(p.id)) unidades.push({ tipo: 'processo', no: p, pai: f.id });
        else if (ehPasta(p) && (!marca(p) || fundir.has(p.id))) unidades.push({ tipo: 'pasta', no: p, pai: f.id });
        else if (!ehPasta(p) && !marca(p)) unidades.push({ tipo: 'solto', no: p, pai: f.id, naRaiz: false });
      }
      continue;
    }
    if (ehPasta(f)) unidades.push({ tipo: 'pasta', no: f, pai: raiz.id });
    else unidades.push({ tipo: 'solto', no: f, pai: raiz.id, naRaiz: true });
  }

  for (const u of unidades) {
    if (u.tipo === 'pasta') {
      const termos = [];
      const atas = [];
      let ilegiveis = 0;
      let arquivos = 0;
      for (const d of descendentes(u.no)) {
        if (ehPasta(d.no)) continue;
        arquivos++;
        const a = analises.get(d.no.id);
        if (a?.tipo === 'ilegivel') ilegiveis++;
        if (a?.tipo === 'ata') atas.push(d.no);
        const x = termoDe(d.no);
        if (x?.invalido)
          avisos.push({ id: d.no.id, nome: d.no.name, link: d.no.webViewLink, motivo: `Termo em "${u.no.name}" sem órgão ou número de processo legível` });
        else if (x) termos.push({ ...x, pai: d.pai });
      }
      if (!termos.length) {
        pendencias.push({
          id: u.no.id,
          nome: u.no.name,
          link: u.no.webViewLink,
          motivo: 'Nenhum termo de homologação ou de adjudicação nesta pasta',
          arquivos,
          ilegiveis,
        });
        continue;
      }
      const contagem = new Map();
      for (const x of termos) contagem.set(x.chave, (contagem.get(x.chave) || 0) + 1);
      const principal = [...contagem].sort((a, b) => b[1] - a[1])[0][0];
      for (const x of termos) {
        if (!levarTermo(x, x.pai, u.no.name))
          avisos.push({
            id: x.no.id,
            nome: x.no.name,
            link: x.no.webViewLink,
            motivo: `Cópia repetida de um termo do processo; fica em Outros (${u.no.name})`,
          });
      }
      for (const ata of atas) {
        const ap = analises.get(ata.id)?.ata?.processo;
        const alvo = ap ? [...contagem.keys()].find((k) => k.endsWith(`|${numeroChave(ap.numero)}|${ap.ano}`)) : null;
        registrarAta(alvo || principal, ata);
      }
      const p = pastas.get(principal);
      if (p.outros) ops.push({ op: 'mover', id: u.no.id, de: u.pai, para: p.outros, nomeAntes: u.no.name });
      else {
        ops.push({
          op: 'mover',
          id: u.no.id,
          de: u.pai,
          para: p.id,
          nome: 'Outros',
          nomeAntes: u.no.name,
          props: { agil: 'outros', origem: u.no.name.slice(0, 100) },
        });
        p.outros = u.no.id;
      }
      continue;
    }

    if (u.tipo === 'solto') {
      const x = termoDe(u.no);
      if (x && !x.invalido) {
        if (levarTermo(x, u.pai, 'arquivo solto')) continue;
        avisos.push({
          id: u.no.id,
          nome: u.no.name,
          link: u.no.webViewLink,
          motivo: 'Cópia repetida de um termo já organizado' + (u.naRaiz ? '; vai para Outros' : ''),
        });
      }
      if (x?.invalido) avisos.push({ id: u.no.id, nome: u.no.name, link: u.no.webViewLink, motivo: 'Termo sem órgão ou número de processo legível' });
      if (u.naRaiz) ops.push({ op: 'mover', id: u.no.id, de: u.pai, para: garantirOutrosRaiz(), nomeAntes: u.no.name });
      continue;
    }

    // processo já organizado: arruma o que foi acrescentado depois
    const chave = chaveDaPasta.get(u.no.id) || u.no.appProperties.chave;
    const p = pastas.get(chave);
    const ehOutros = (n) => ehPasta(n) && marca(n) === 'outros';
    for (const d of descendentes(u.no, ehOutros)) {
      if (marca(d.no) === 'termo' || ehPasta(d.no)) continue;
      const x = termoDe(d.no);
      if (x && !x.invalido && levarTermo(x, d.pai, u.no.name)) continue;
      if (analises.get(d.no.id)?.tipo === 'ata') registrarAta(chave, d.no);
      if (d.pai === u.no.id) ops.push({ op: 'mover', id: d.no.id, de: d.pai, para: garantirOutros(p), nomeAntes: d.no.name });
    }
    // subpastas novas (sem marca) dentro do processo vão para Outros, depois de tirar os termos
    for (const f of u.no.filhos || [])
      if (ehPasta(f) && !marca(f)) ops.push({ op: 'mover', id: f.id, de: u.no.id, para: garantirOutros(p), nomeAntes: f.name });
    const outros = (u.no.filhos || []).find(ehOutros);
    if (outros) for (const { no } of descendentes(outros)) if (analises.get(no.id)?.tipo === 'ata') registrarAta(chave, no);
  }

  // ---------------------------------------------------------- VER: conferir e mandar cada grupo para o seu lugar
  if (pastaVer) {
    const grupos = new Map();
    for (const f of pastaVer.filhos || []) {
      if (ehPasta(f)) {
        const arquivos = [...descendentes(f)].filter((d) => !ehPasta(d.no));
        grupos.set(`pasta:${f.id}`, { pasta: f, arquivos, amm: null });
        ver.arquivos += arquivos.length;
        continue;
      }
      ver.arquivos++;
      const n = pelaNome(f.name);
      const k = n ? `amm:${n.id}` : `arquivo:${f.id}`;
      if (!grupos.has(k)) grupos.set(k, { pasta: null, arquivos: [], amm: n?.id || null });
      grupos.get(k).arquivos.push({ no: f, pai: pastaVer.id });
    }
    ver.grupos = grupos.size;

    for (const g of grupos.values()) {
      const termos = [];
      const habs = [];
      const atas = [];
      let invalidos = 0;
      let ilegiveis = 0;
      for (const d of g.arquivos) {
        const a = analises.get(d.no.id);
        if (a?.tipo === 'ilegivel') ilegiveis++;
        if (a?.tipo === 'ata') atas.push(d.no);
        const x = termoDe(d.no);
        if (x?.invalido) invalidos++;
        else if (x) termos.push({ ...x, pai: d.pai });
        const h = habilitadosDe(d.no);
        if (h) habs.push({ ...h, pai: d.pai });
      }
      const cabeca = g.pasta || g.arquivos[0]?.no;
      if (!cabeca) continue;
      if (!termos.length && !habs.length) {
        ver.conferir += g.arquivos.length;
        pendencias.push({
          id: cabeca.id,
          nome: cabeca.name,
          link: cabeca.webViewLink,
          motivo: invalidos
            ? 'Na VER: termo sem órgão ou número de processo legível. Confira o arquivo.'
            : 'Na VER: não achei termo de homologação/adjudicação nem fornecedores habilitados legíveis. Confira o arquivo.',
          arquivos: g.arquivos.length,
          ilegiveis,
          ver: true,
        });
        continue;
      }
      // o processo do grupo é o mais citado (termo vale mais que a lista de habilitados)
      const contagem = new Map();
      for (const x of termos) contagem.set(x.chave, (contagem.get(x.chave) || 0) + 2);
      for (const h of habs) contagem.set(h.chave, (contagem.get(h.chave) || 0) + 1);
      const chave = [...contagem].sort((a, b) => b[1] - a[1])[0][0];
      const doProcesso = termos.filter((x) => x.chave === chave);
      const habsDoProcesso = habs.filter((h) => h.chave === chave);
      const base = doProcesso[0]?.t || habsDoProcesso[0].h;
      for (const ata of atas) registrarAta(chave, ata);
      if (g.amm && !ammDe.has(g.amm)) ammDe.set(g.amm, chave);
      const situacao = situacaoDe(
        doProcesso.map((x) => x.t),
        habsDoProcesso.map((h) => h.h),
      );

      if (!situacao) {
        ver.semAgil++;
        const destino = garantirSemAgil(base.orgao);
        if (g.pasta) ops.push({ op: 'mover', id: g.pasta.id, de: pastaVer.id, para: destino, nomeAntes: g.pasta.name });
        else for (const d of g.arquivos) ops.push({ op: 'mover', id: d.no.id, de: d.pai, para: destino, nomeAntes: d.no.name });
        continue;
      }

      ver.agil++;
      const p = garantirProcesso(chave, base);
      const levados = new Set();
      for (const x of doProcesso) {
        if (levarTermo(x, x.pai, 'VER')) levados.add(x.no.id);
        else
          avisos.push({ id: x.no.id, nome: x.no.name, link: x.no.webViewLink, motivo: 'Cópia de um termo que o processo já tem; vai para Outros do processo' });
      }
      // o resto (atas, fornecedores habilitados, cópias) vai para Outros do processo com o nome original, que guarda o ID do portal
      if (g.pasta) {
        if (p.outros) ops.push({ op: 'mover', id: g.pasta.id, de: pastaVer.id, para: p.outros, nomeAntes: g.pasta.name });
        else {
          ops.push({
            op: 'mover',
            id: g.pasta.id,
            de: pastaVer.id,
            para: p.id,
            nome: 'Outros',
            nomeAntes: g.pasta.name,
            props: { agil: 'outros', origem: g.pasta.name.slice(0, 100) },
          });
          p.outros = g.pasta.id;
        }
      } else {
        for (const d of g.arquivos) if (!levados.has(d.no.id)) ops.push({ op: 'mover', id: d.no.id, de: d.pai, para: garantirOutros(p), nomeAntes: d.no.name });
      }
    }
  }

  const { lista, semAgil } = consolidar(processos, pastas, { novoNome, origemDe, ammDe });
  return { processos: lista, semAgil, pendencias, avisos, ops, ver: pastaVer ? { ...ver, id: pastaVer.id, link: pastaVer.webViewLink || null } : null };
}

const PRIORIDADE = (t) => (t.dados.itens?.length ? 0 : 2) + (t.tipo === 'homologacao' ? 0 : 1);

/** Junta os termos de cada processo, decide a situação da AGIL e escolhe de onde vêm os dados. */
function consolidar(processos, pastas, { novoNome, origemDe, ammDe }) {
  const ammPorChave = new Map();
  for (const [id, chave] of ammDe) if (!ammPorChave.has(chave)) ammPorChave.set(chave, id);
  const lista = [];
  const semAgil = [];
  for (const p of processos.values()) {
    // o mesmo termo em dois lugares (VER e pasta do processo, cópias em Outros) conta uma vez; fica o já organizado
    const vistos = new Map();
    for (const t of p.termos) {
      const k = impressao({ ...t.dados, tipo: t.tipo });
      if (!vistos.has(k) || novoNome.has(t.id)) vistos.set(k, t);
    }
    const termos = [...vistos.values()];
    const habilitados = p.habilitados;
    const ref = termos[0]?.dados || habilitados[0];
    if (!ref) continue;
    const amm = ammPorChave.get(p.chave) || null;
    const situacao = situacaoDe(
      termos.map((t) => ({ ...t.dados, tipo: t.tipo })),
      habilitados,
    );
    if (!situacao) {
      semAgil.push({ chave: p.chave, orgao: ref.orgao, processo: ref.processo, amm });
      continue;
    }
    const ordem = [...termos].sort((a, b) => PRIORIDADE(a) - PRIORIDADE(b));
    const base = ordem[0]?.dados || null;
    const hab = habilitados.find((h) => h.itens?.length) || habilitados[0] || null;
    const comValor = ordem.find((t) => t.dados.valorAgil != null)?.dados;
    const itens = base?.itens?.length ? base.itens : hab?.itens || [];
    const somaItens = Math.round(itens.reduce((s, it) => s + (it.subtotal || 0), 0) * 100) / 100;
    const valorAgil = comValor?.valorAgil ?? hab?.valorAgil ?? (itens.length ? somaItens : null);
    const pasta = pastas.get(p.chave);
    const homologacao = termos.find((t) => t.tipo === 'homologacao' && t.dados.agilVenceu) || termos.find((t) => t.tipo === 'homologacao');
    const adjudicacao = termos.find((t) => t.tipo === 'adjudicacao' && t.dados.agilVenceu) || termos.find((t) => t.tipo === 'adjudicacao');
    lista.push({
      chave: p.chave,
      situacao,
      orgao: (base || hab).orgao,
      cnpjOrgao: termos.map((t) => t.dados.cnpjOrgao).find(Boolean) || '',
      processo: (base || hab).processo,
      edital: (base || hab).edital,
      modalidade: (base || hab).modalidade,
      objeto: base?.objeto || '',
      amm,
      linkAmm: linkAmm(amm),
      // data da sessão: fornecedores habilitados, ata da sessão ou o nome do edital anexado ao termo
      dataPregao:
        habilitados.map((h) => h.dataSessao).find(Boolean) ||
        p.atas.map((a) => a.dataPregao).find(Boolean) ||
        termos.map((t) => t.dados.dataSessao).find(Boolean) ||
        null,
      dataTermo: base?.dataTermo || null,
      dataDocumento: base?.dataDocumento || null,
      dataHomologacao: homologacao?.dados.dataTermo || null,
      dataAdjudicacao: adjudicacao?.dados.dataTermo || null,
      valorAgil,
      estimadoAgil: comValor?.estimadoAgil ?? null,
      somaItens,
      conferido: itens.length && valorAgil != null ? Math.abs(valorAgil - somaItens) < 0.05 : null,
      agilVenceu: true,
      termoUsado: ordem[0]?.tipo || 'habilitados',
      itens,
      termos: termos.map(({ id, nome, tipo, link }) => ({ id, nome: novoNome.get(id) || nome, tipo, link })),
      habilitados: habilitados.map(({ id, nome, link }) => ({ id, nome, link })),
      pasta: pasta && !String(pasta.id).startsWith('novo:') ? { id: pasta.id, nome: pasta.nome, link: pasta.link } : null,
      origens: [...new Set(termos.map((t) => origemDe.get(t.id)).filter(Boolean))],
    });
  }
  const ordem = (a, b) =>
    a.orgao.localeCompare(b.orgao, 'pt-BR') || Number(b.processo.ano) - Number(a.processo.ano) || Number(b.processo.numero) - Number(a.processo.numero);
  return { lista: lista.sort(ordem), semAgil: semAgil.sort(ordem) };
}
