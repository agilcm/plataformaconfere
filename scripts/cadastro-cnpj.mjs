// Consulta CNPJ (aba das Licitações, só da equipe): o cadastro das empresas ativas das cidades escolhidas
// (src/data/clientesConfig.js), tirado do cnpj.db (cadastro de CNPJ da Receita em SQLite, ~43 GB) que está no Google
// Drive. Na mesma passada saem os mercados ativos de toda a Zona da Mata (hipermercado, supermercado, minimercado e
// mercearia como atividade principal), para Possíveis clientes: os que não são do Simples nem MEI (Lucro Presumido ou
// Real) vão para public/prospeccao/mercados.bin, também cifrado. E, se houver o filtro da RAIS (rais-zm.json, workflow
// RAIS), as empresas da Zona da Mata com mais de 50 funcionários: a RAIS pública não tem CNPJ, então cada estabelecimento
// dela é casado com o do cadastro de mesmo município, CEP e atividade (desempate pela natureza jurídica e pelo Simples);
// vão para public/prospeccao/grandes.bin. O arquivo não é baixado inteiro: é lido em sequência pelo link do Drive, página por página
// (src/lib/sqliteFolhas.js), e só fica o que interessa.
//
//   node scripts/cadastro-cnpj.mjs              extrai e grava cadastro-cnpj.json.gz (guardado no cache do Actions)
//   node scripts/cadastro-cnpj.mjs --publicar   junta o histórico em licitações (clientes-cache.json) e grava
//                                               public/prospeccao/cadastro.bin, cifrado com a senha do Privado
//
// As tabelas podem vir intercaladas e em qualquer ordem: a extração acha onde cada uma fica pela própria árvore (primeira
// e última folha), lê tudo numa passada só (empresas e Simples de todo o Brasil vão para arquivos temporários e
// são filtrados no fim), porque o Drive bloqueia o arquivo por 24 h se ele for baixado demais. Sócios (pessoas físicas) não são lidos.
// Variáveis: CNPJ_DB_ID (id do arquivo no Drive; padrão abaixo), CADASTRO_SAIDA, PRIVADO_SENHA (para --publicar),
// CADASTRO_SO_SONDAR=1 (só acha onde fica cada tabela e os códigos das cidades, sem varrer).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { CIDADES_CLIENTES } from '../src/data/clientesConfig.js';
import { chaveMunicipio, microrregiaoDe, TOTAL_MUNICIPIOS_ZM } from '../src/data/zonaDaMata.js';
import { soDigitos, ZM_IBGE6 } from './rais.mjs';
import { chaveDaSenha, cifrar } from '../src/lib/cofre.js';
import { faixaDaTabela, lerTabela, linhasDaPagina, tamanhoDaPagina } from '../src/lib/sqliteFolhas.js';
import { nomeSemCpf } from '../src/lib/possiveisClientes.js';

/** cnpj.db no Drive de Allan, compartilhado por link (dados abertos da Receita Federal) */
export const ARQUIVO_PADRAO = '1IjuhtRzY1Y6Pc1vu26Abn9Jd1D7uI1LD';
const ID = process.env.CNPJ_DB_ID || ARQUIVO_PADRAO;
/** Endereço de download de um arquivo do Drive compartilhado por link */
export const urlDoArquivo = (id) => `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
const URL_ARQ = process.env.CNPJ_DB_URL || urlDoArquivo(ID);
const SAIDA = process.env.CADASTRO_SAIDA || 'cadastro-cnpj.json.gz';
/** Atividade principal dos mercados: hipermercado, supermercado, minimercado / mercearia / armazém (CNAE) */
export const CNAES_MERCADO = ['4711301', '4711302', '4712100'];

/** Chave do cruzamento com a RAIS: município, CEP e atividade (CNAE subclasse) */
export const chaveRais = (cidade, cep, cnae) => `${chaveMunicipio(cidade || '')}|${soDigitos(cep, 8)}|${soDigitos(cnae, 7)}`;

/**
 * Cruza a RAIS (sem CNPJ) com os estabelecimentos do cadastro de mesmo município, CEP e atividade. Com mais de um, fica
 * o de mesma natureza jurídica e, ainda empatado, o de mesma opção pelo Simples; só entra quem casa com um só.
 * Administração pública (natureza 1xxx) fica de fora.
 * @param {any[][]} rais  [município IBGE de 6 dígitos, CEP, CNAE, natureza jurídica, Simples (1/0), vínculos ativos]
 * @param {Map<string, any[]>} porChave  chaveRais → estabelecimentos do cadastro (com natureza e simples)
 * @returns {{ empresas: any[], conta: Record<string, number> }}  certeza "alta" (natureza igual) ou "media"
 */
export function cruzarRais(rais, porChave) {
  const achados = new Map();
  const conta = { rais: 0, publicos: 0, casados: 0, desempatados: 0, ambiguos: 0, semEmpresa: 0, repetidos: 0 };
  for (const [mun, cep, cnae, natureza, simples, vinculos] of rais || []) {
    if (/^1/.test(natureza)) {
      conta.publicos++;
      continue;
    }
    conta.rais++;
    let cands = porChave.get(chaveRais(ZM_IBGE6.get(mun), cep, cnae)) || [];
    const naturezaIgual = (c) => soDigitos(c.natureza, 4) === natureza;
    if (cands.length > 1) {
      const n = cands.filter(naturezaIgual);
      if (n.length) cands = n;
      if (cands.length > 1) {
        const s = cands.filter((c) => !!c.simples === !!simples);
        if (s.length) cands = s;
      }
      if (cands.length === 1) conta.desempatados++;
    }
    if (!cands.length) conta.semEmpresa++;
    else if (cands.length > 1) conta.ambiguos++;
    else if (achados.has(cands[0].cnpj)) conta.repetidos++;
    else {
      conta.casados++;
      achados.set(cands[0].cnpj, { ...cands[0], vinculos, certeza: naturezaIgual(cands[0]) ? 'alta' : 'media' });
    }
  }
  return { empresas: [...achados.values()], conta };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const semAcento = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace('EUZEBIA', 'EUSEBIA');

// ---------------------------------------------------------------- leitura pelo Drive

/** Um trecho do arquivo (bytes de..até, inclusive) */
export async function trecho(de, ate, url = URL_ARQ) {
  for (let t = 0; ; t++) {
    try {
      const r = await fetch(url, { headers: { Range: `bytes=${de}-${ate}` }, signal: AbortSignal.timeout(120e3) });
      if (r.status !== 206 && r.status !== 200) throw new Error(`Drive respondeu ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      if (t >= 5) throw e;
      await sleep(3000 * (t + 1));
    }
  }
}

/**
 * Lê as páginas [de, ate) em sequência e entrega cada uma a `cada(numero, bytes)`. Se a conexão cair, continua de onde
 * parou (pedido com Range a partir da página seguinte).
 */
export async function varrer(T, de, ate, cada, rotulo, url = URL_ARQ) {
  let proxima = de;
  let tentativas = 0;
  const t0 = Date.now();
  let avisoEm = Date.now();
  while (proxima < ate) {
    try {
      const r = await fetch(url, { headers: { Range: `bytes=${(proxima - 1) * T}-${(ate - 1) * T - 1}` } });
      if (r.status !== 206) {
        if (/text\/html/.test(r.headers.get('content-type') || '') && /Quota exceeded|Too many users/i.test(await r.text()))
          throw Object.assign(new Error('O Google Drive bloqueou o arquivo por cota (baixado demais nas últimas 24 h); rode de novo amanhã'), { cota: true });
        throw new Error(`Drive respondeu ${r.status}`);
      }
      const leitor = r.body.getReader();
      let resto = new Uint8Array(0);
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        let buf = value;
        if (resto.length) {
          buf = new Uint8Array(resto.length + value.length);
          buf.set(resto);
          buf.set(value, resto.length);
        }
        let p = 0;
        while (buf.length - p >= T) {
          cada(proxima, buf.subarray(p, p + T));
          proxima++;
          p += T;
        }
        resto = buf.slice(p);
        if (Date.now() - avisoEm > 60e3) {
          avisoEm = Date.now();
          const gb = ((proxima - de) * T) / 1e9;
          console.log(
            `  ${rotulo}: ${gb.toFixed(1)} de ${(((ate - de) * T) / 1e9).toFixed(1)} GB (${Math.round((gb * 1e3) / ((Date.now() - t0) / 1e3))} MB/s)`,
          );
        }
      }
      tentativas = 0;
    } catch (e) {
      if (e.cota || ++tentativas > 8) throw e;
      console.log(`  ${rotulo}: a conexão caiu na página ${proxima} (${e.message}); continuando`);
      await sleep(5000 * tentativas);
    }
  }
  console.log(`  ${rotulo}: ${(((ate - de) * T) / 1e9).toFixed(1)} GB em ${Math.round((Date.now() - t0) / 1e3)} s`);
}

/**
 * Linhas guardadas num arquivo temporário durante a leitura (empresas e Simples de todo o Brasil), para filtrar depois
 * pelas empresas das cidades: assim o cnpj.db é lido uma vez só (o Drive bloqueia o arquivo se for baixado demais).
 */
export function linhasGuardadas(nome) {
  const caminho = path.join(process.env.RUNNER_TEMP || os.tmpdir(), `${nome}-${process.pid}.txt`);
  const fd = fs.openSync(caminho, 'w');
  let partes = [];
  let tam = 0;
  const descarregar = () => {
    if (partes.length) fs.writeSync(fd, partes.join(''));
    partes = [];
    tam = 0;
  };
  return {
    guardar(chave, valores) {
      const l = `${chave}\x1f${valores.map((x) => (x == null ? '' : String(x).replace(/[\n\r\x1f]/g, ' '))).join('\x1f')}\n`;
      partes.push(l);
      tam += l.length;
      if (tam > 8e6) descarregar();
    },
    /** As linhas das chaves pedidas (a última de cada chave), já como listas de texto; apaga o arquivo */
    async filtrar(chaves) {
      descarregar();
      fs.closeSync(fd);
      // leitura em blocos de 16 MB, com memória fixa
      const out = new Map();
      const lfd = fs.openSync(caminho, 'r');
      const bloco = Buffer.alloc(16 * 1024 * 1024);
      let guardado = 0; // bytes de uma linha incompleta no começo do bloco (cortada no fim da leitura anterior)
      for (;;) {
        const n = fs.readSync(lfd, bloco, guardado, bloco.length - guardado, null);
        const fim = guardado + n;
        // só até a última quebra de linha, para não cortar uma letra acentuada (UTF-8) no meio
        const corte = n ? bloco.lastIndexOf(10, fim - 1) + 1 : fim;
        if (n && corte === 0) throw new Error('Linha maior que o bloco de leitura');
        // cada linha é lida direto dos bytes: um pedaço de um texto grande prende o texto inteiro na memória
        for (let p = 0; p < corte; ) {
          let q = bloco.indexOf(10, p);
          if (q < 0 || q > corte) q = corte;
          const sep = bloco.indexOf(0x1f, p);
          if (sep > p && sep < q) {
            const k = bloco.toString('latin1', p, sep);
            if (chaves.has(k)) out.set(k, bloco.toString('utf8', sep + 1, q).split('\x1f'));
          }
          p = q + 1;
        }
        if (!n) break;
        bloco.copy(bloco, 0, corte, fim);
        guardado = fim - corte;
      }
      fs.closeSync(lfd);
      fs.unlinkSync(caminho);
      return out;
    },
  };
}

// ---------------------------------------------------------------- reconhecimento das tabelas

/** De qual tabela é a linha (pelo número de colunas e pelo conteúdo) */
export function tabelaDaLinha(v) {
  const n = v.length;
  if (n >= 25) return 'estabelecimento';
  if (n === 11 || (n === 12 && /^\d{14}$/.test(String(v[0])) && /^\d{8}$/.test(String(v[1])))) return 'socios';
  if (n === 7 || n === 8) return typeof v[1] === 'string' && v[1].length <= 1 ? 'simples' : 'empresas';
  if (n === 2) return 'dicionario';
  return '';
}
/** Linha de sócio no formato do CSV da Receita (algumas bases trazem o CNPJ completo como primeira coluna) */
export const socioSemCnpj = (v) => (v.length === 12 && /^\d{14}$/.test(String(v[0])) ? v.slice(1) : v);

/** Colunas de uma tabela, pelo CREATE TABLE */
export function colunas(sql) {
  const dentro = String(sql).slice(String(sql).indexOf('(') + 1, String(sql).lastIndexOf(')'));
  return dentro
    .split(',')
    .map((c) =>
      c
        .trim()
        .split(/\s+/)[0]
        .replace(/["`[\]]/g, ''),
    )
    .filter(Boolean);
}

/**
 * Uma linha de estabelecimento da cidade escolhida, no formato que vai para o site.
 * @param {Record<string, number>} col  nome da coluna → posição
 */
export function estabelecimento(v, col) {
  const g = (nome) => {
    const x = v[col[nome]];
    return x == null ? '' : String(x).trim();
  };
  const tel = (ddd, n) => {
    const d = `${g(ddd)}${g(n)}`.replace(/\D/g, '');
    return d.length >= 10 ? d : '';
  };
  return {
    cnpj: `${g('cnpj_basico')}${g('cnpj_ordem')}${g('cnpj_dv')}`,
    matriz: g('matriz_filial') === '1',
    fantasia: nomeSemCpf(g('nome_fantasia')),
    abertura: g('data_inicio_atividades'),
    cnae: g('cnae_fiscal'),
    cnaes: g('cnae_fiscal_secundaria')
      .split(/[,;\s]+/)
      .filter((x) => /^\d{7}$/.test(x)),
    endereco: [[g('tipo_logradouro'), g('logradouro')].filter(Boolean).join(' '), g('numero'), g('complemento')].filter(Boolean).join(', '),
    bairro: g('bairro'),
    cep: g('cep'),
    municipio: g('municipio'),
    uf: g('uf'),
    tel1: tel('ddd1', 'telefone1'),
    tel2: tel('ddd2', 'telefone2'),
    email: g('correio_eletronico').toLowerCase(),
  };
}

/** Data AAAAMMDD → AAAA-MM-DD */
const data = (s) => (/^\d{8}$/.test(s) && !s.startsWith('0000') ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : '');

// ---------------------------------------------------------------- extração

async function extrair() {
  const t0 = Date.now();
  const inicio = await trecho(0, 1024 * 1024 - 1);
  const T = tamanhoDaPagina(inicio);
  const cacheP = new Map();
  const pagina = async (n) => {
    if (n * T <= inicio.length) return inicio.subarray((n - 1) * T, n * T);
    if (!cacheP.has(n)) cacheP.set(n, await trecho((n - 1) * T, n * T - 1));
    return cacheP.get(n);
  };
  const mestre = (await lerTabela(pagina, 1)).map((l) => ({ tipo: l.valores[0], nome: l.valores[1], raiz: l.valores[3], sql: l.valores[4] }));
  const tabela = (nome) => mestre.find((m) => m.tipo === 'table' && m.nome === nome);
  for (const t of ['estabelecimento', 'empresas', 'simples', 'municipio', 'cnae']) if (!tabela(t)) throw new Error(`O arquivo não tem a tabela ${t}`);
  const posicao = (nome) => Object.fromEntries(colunas(tabela(nome).sql).map((c, i) => [c, i]));
  const colEst = posicao('estabelecimento');
  const colEmp = posicao('empresas');
  const colSim = posicao('simples');

  // dicionários pequenos (no começo do arquivo)
  const dic = async (nome) =>
    new Map((await lerTabela(pagina, tabela(nome).raiz)).map((l) => [String(l.valores[0]).trim(), String(l.valores[1] || '').trim()]));
  const municipios = await dic('municipio');
  const cnaes = await dic('cnae');
  const naturezas = tabela('natureza_juridica') ? await dic('natureza_juridica') : new Map();
  const alvo = new Map(); // código da Receita → nome da cidade escolhida
  for (const c of CIDADES_CLIENTES)
    for (const [cod, nome] of municipios) if (semAcento(nome) === semAcento(c.nome)) alvo.set(cod.replace(/^0+/, ''), { nome: c.nome, uf: c.uf });
  const faltando = CIDADES_CLIENTES.filter((c) => ![...alvo.values()].some((a) => a.nome === c.nome));
  console.log(`Arquivo: páginas de ${T} bytes; ${municipios.size} municípios, ${cnaes.size} atividades. Cidades: ${alvo.size} códigos.`);
  if (faltando.length) console.log(`::warning::Cidades sem código na Receita: ${faltando.map((c) => c.nome).join(', ')}`);
  // municípios da Zona da Mata (o nome da Receita, de qualquer UF; a linha confere a UF MG): código → nome da Receita
  const zonaDaMata = new Map();
  for (const [cod, nome] of municipios) if (microrregiaoDe(nome)) zonaDaMata.set(cod.replace(/^0+/, ''), nome);
  const mercadoCnae = new Set(CNAES_MERCADO);
  console.log(`Zona da Mata: ${zonaDaMata.size} códigos com nome de município da Zona da Mata (${TOTAL_MUNICIPIOS_ZM} municípios).`);
  // RAIS: os estabelecimentos com mais de 50 vínculos (workflow RAIS); a passada guarda os do cadastro com a mesma chave
  const arqRais = process.env.RAIS_ZM || 'rais-zm.json';
  const rais = fs.existsSync(arqRais) ? JSON.parse(fs.readFileSync(arqRais, 'utf8')) : null;
  const chavesRais = new Set((rais?.estabelecimentos || []).map(([mun, cep, cnae]) => chaveRais(ZM_IBGE6.get(mun), cep, cnae)));
  console.log(
    rais
      ? `RAIS ${rais.ano}: ${rais.estabelecimentos.length} estabelecimentos da Zona da Mata com mais de 50 vínculos.`
      : 'RAIS: sem o filtro (workflow RAIS); a lista de empresas com mais de 50 funcionários fica de fora.',
  );

  // onde fica cada tabela: primeira e última folha da árvore de cada uma (podem vir intercaladas e em qualquer ordem)
  const tamArq = Number((await fetch(URL_ARQ, { headers: { Range: 'bytes=0-0' } })).headers.get('content-range')?.split('/')[1]);
  const fEst = await faixaDaTabela(pagina, tabela('estabelecimento').raiz);
  const fEmp = await faixaDaTabela(pagina, tabela('empresas').raiz);
  const fSim = await faixaDaTabela(pagina, tabela('simples').raiz);
  console.log(`Códigos das cidades: ${JSON.stringify(Object.fromEntries([...alvo].map(([k, v]) => [k, v.nome])))}`);
  const gb = (f) => `${(((f.de - 1) * T) / 1e9).toFixed(1)}–${((f.ate * T) / 1e9).toFixed(1)} GB`;
  console.log(`Tabelas: estabelecimentos ${gb(fEst)}, empresas ${gb(fEmp)}, Simples ${gb(fSim)} (arquivo de ${(tamArq / 1e9).toFixed(1)} GB).`);

  if (process.env.CADASTRO_SO_SONDAR === '1') return;

  // uma passada só, do começo da primeira tabela ao fim da última: os estabelecimentos ativos das cidades escolhidas
  // ficam na memória; empresas e Simples de todo o Brasil vão para arquivos temporários e são filtrados no fim
  const est = new Map();
  const mercados = new Map();
  const candRais = new Map();
  const basicos = new Set();
  const guardaEmp = linhasGuardadas('empresas');
  const guardaSim = linhasGuardadas('simples');
  let grandes = 0;
  await varrer(
    T,
    Math.min(fEst.de, fEmp.de, fSim.de),
    Math.max(fEst.ate, fEmp.ate, fSim.ate) + 1,
    (n, b) => {
      const r = linhasDaPagina(b);
      grandes += r.grandes;
      for (const { valores: v } of r.linhas) {
        const t = tabelaDaLinha(v);
        if (t === 'estabelecimento') {
          if (Number(v[colEst.situacao_cadastral]) !== 2) continue;
          const mun = String(v[colEst.municipio] ?? '').replace(/^0+/, '');
          const uf = String(v[colEst.uf] ?? '').trim();
          const a = alvo.get(mun);
          const naCidade = !!a && uf === a.uf;
          const zm = uf === 'MG' && zonaDaMata.has(mun);
          const cnae = String(v[colEst.cnae_fiscal] ?? '').trim();
          const mercado = zm && mercadoCnae.has(cnae);
          const chave = zm && chavesRais.size ? chaveRais(zonaDaMata.get(mun), v[colEst.cep], cnae) : '';
          const daRais = !!chave && chavesRais.has(chave);
          if (!naCidade && !mercado && !daRais) continue;
          const e = estabelecimento(v, colEst);
          if (naCidade) est.set(e.cnpj, { ...e, cidade: a.nome });
          if (mercado) mercados.set(e.cnpj, { ...e, cidade: zonaDaMata.get(mun) });
          if (daRais) candRais.set(e.cnpj, { ...e, cidade: zonaDaMata.get(mun), chave });
          basicos.add(e.cnpj.slice(0, 8));
        } else if (t === 'simples') {
          guardaSim.guardar(String(v[colSim.cnpj_basico] ?? ''), [v[colSim.opcao_simples], v[colSim.opcao_mei], v[colSim.data_opcao_mei]]);
        } else if (t === 'empresas') {
          const capital = v[colEmp.capital_social] ?? String(v[colEmp.capital_social_str] ?? '').replace(',', '.');
          guardaEmp.guardar(String(v[colEmp.cnpj_basico] ?? ''), [v[colEmp.razao_social], v[colEmp.natureza_juridica], v[colEmp.porte_empresa], capital]);
        }
      }
    },
    'estabelecimentos, empresas e Simples',
  );
  console.log(
    `Estabelecimentos ativos nas cidades: ${est.size}; mercados na Zona da Mata: ${mercados.size}; mesma chave da RAIS: ${candRais.size} (${basicos.size} empresas); linhas grandes puladas: ${grandes}.`,
  );
  const empresas = new Map(
    [...(await guardaEmp.filtrar(basicos))].map(([b8, [razao, natureza, porte, capital]]) => [
      b8,
      { razao: nomeSemCpf(razao), natureza, porte, capital: Number(capital) || 0 },
    ]),
  );
  const simples = new Map(
    [...(await guardaSim.filtrar(basicos))].map(([b8, [s, m, desde]]) => [b8, { simples: s === 'S', mei: m === 'S', meiDesde: data(desde) }]),
  );
  console.log(`Empresas: ${empresas.size}; Simples/MEI: ${simples.size}.`);

  const completo = (e) => {
    const emp = empresas.get(e.cnpj.slice(0, 8)) || {};
    const s = simples.get(e.cnpj.slice(0, 8)) || {};
    return {
      ...e,
      abertura: data(e.abertura),
      razao: emp.razao || e.fantasia,
      natureza: emp.natureza || '',
      porte: emp.porte || '',
      capital: emp.capital || 0,
      ...s,
    };
  };
  const lista = [...est.values()].map(completo);
  // mercados: a cidade com a grafia da Zona da Mata ("DONA EUSEBIA" → a do IBGE fica para a tela) e o regime pelo Simples
  const listaMercados = [...mercados.values()].map(completo);
  // empresas com mais de 50 funcionários: cada estabelecimento da RAIS casado com um do cadastro
  const porChave = new Map();
  for (const e of candRais.values()) porChave.set(e.chave, [...(porChave.get(e.chave) || []), completo(e)]);
  const cruzado = rais ? cruzarRais(rais.estabelecimentos, porChave) : null;
  const listaGrandes = (cruzado?.empresas || []).map(({ chave: _c, ...e }) => e);
  const usados = new Set([...lista.flatMap((e) => [e.cnae, ...e.cnaes]), ...CNAES_MERCADO, ...listaGrandes.map((e) => e.cnae)]);
  const saida = {
    geradoEm: new Date().toISOString(),
    fonte: { arquivo: ID, bytes: tamArq },
    cidades: CIDADES_CLIENTES.map((c) => c.nome),
    cnae: Object.fromEntries([...usados].filter((c) => cnaes.has(c)).map((c) => [c, cnaes.get(c)])),
    natureza: Object.fromEntries(
      [...new Set([...lista, ...listaMercados, ...listaGrandes].map((e) => e.natureza))].filter((c) => naturezas.has(c)).map((c) => [c, naturezas.get(c)]),
    ),
    empresas: lista,
    mercados: listaMercados,
    ...(cruzado ? { grandes: listaGrandes, rais: { ano: rais.ano, fonte: rais.fonte, contagem: cruzado.conta } } : {}),
  };
  fs.writeFileSync(SAIDA, zlib.gzipSync(JSON.stringify(saida)));
  const porCidade = {};
  for (const e of lista) porCidade[e.cidade] = (porCidade[e.cidade] || 0) + 1;
  console.log(
    `Cadastro: ${lista.length} empresas ativas (${lista.filter((e) => e.tel1 || e.tel2).length} com telefone, ${lista.filter((e) => e.email).length} com e-mail) em ${Math.round((Date.now() - t0) / 60e3)} min. ${JSON.stringify(porCidade)}`,
  );
  const lucro = listaMercados.filter((e) => !e.simples && !e.mei).length;
  console.log(`Mercados da Zona da Mata: ${listaMercados.length} ativos, ${lucro} fora do Simples e do MEI (Lucro Presumido ou Real).`);
  if (cruzado) console.log(`Empresas com mais de 50 funcionários (RAIS ${rais.ano}): ${JSON.stringify(cruzado.conta)}.`);
}

// ---------------------------------------------------------------- publicação (cifrada)

/** Histórico em licitações de cada CNPJ, pelas atas lidas na Prospecção (clientes-cache.json) */
export function historicoLicitacoes(cache) {
  const h = new Map();
  for (const c of Object.values(cache?.compras || {}))
    for (const it of c.itens || [])
      for (const [cnpj, col] of it.c) {
        const x = h.get(cnpj) || { itens: 0, vitorias: 0, perto: 0, ultima: '' };
        x.itens++;
        if (col === 1 && it.v != null) x.vitorias++;
        if (col === 0 || (col >= 2 && col <= 5)) x.perto++;
        if (String(c.data) > x.ultima) x.ultima = String(c.data);
        h.set(cnpj, x);
      }
  return h;
}

/**
 * A lista de Possíveis clientes "Mercados da Zona da Mata": os mercados ativos que não são do Simples nem MEI (quem não é,
 * está no Lucro Presumido ou no Real; a base da Receita não separa os dois), com os totais para a tela.
 */
export function listaDeMercados(dados) {
  const todos = dados.mercados || [];
  const lucro = todos.filter((e) => !e.simples && !e.mei);
  return {
    geradoEm: dados.geradoEm,
    fonte: dados.fonte,
    criterio: 'Atividade principal: hipermercado, supermercado, minimercado ou mercearia; ativo; Zona da Mata; fora do Simples Nacional e do MEI',
    cnae: Object.fromEntries(CNAES_MERCADO.map((c) => [c, dados.cnae?.[c] || c])),
    natureza: dados.natureza || {},
    totais: { ativos: todos.length, simples: todos.filter((e) => e.simples).length, mei: todos.filter((e) => e.mei && !e.simples).length, lucro: lucro.length },
    mercados: lucro.map(({ simples: _s, mei: _m, meiDesde: _d, ...e }) => e),
  };
}

/** A lista de Possíveis clientes "Empresas com mais de 50 funcionários" (RAIS cruzada com o cadastro) */
export function listaDeGrandes(dados) {
  const todas = dados.grandes || [];
  return {
    geradoEm: dados.geradoEm,
    rais: dados.rais,
    criterio:
      'Estabelecimentos da Zona da Mata com mais de 50 vínculos ativos na RAIS, casados com o cadastro da Receita pelo município, CEP e atividade (desempate pela natureza jurídica e pelo Simples); sem administração pública',
    cnae: Object.fromEntries([...new Set(todas.map((e) => e.cnae))].map((c) => [c, dados.cnae?.[c] || c])),
    natureza: dados.natureza || {},
    totais: { empresas: todas.length, vinculos: todas.reduce((s, e) => s + (e.vinculos || 0), 0) },
    empresas: todas.map(({ mei: _m, meiDesde: _d, ...e }) => ({ ...e, simples: !!e.simples })),
  };
}

async function publicar() {
  const destino = 'public/prospeccao/cadastro.bin';
  const destinoMercados = 'public/prospeccao/mercados.bin';
  const destinoGrandes = 'public/prospeccao/grandes.bin';
  fs.rmSync(destino, { force: true });
  fs.rmSync(destinoMercados, { force: true });
  fs.rmSync(destinoGrandes, { force: true });
  if (!fs.existsSync(SAIDA)) return console.log('Consulta CNPJ: ainda não há cadastro extraído (workflow "Cadastro CNPJ").');
  if (!process.env.PRIVADO_SENHA) return console.log('::warning::Consulta CNPJ não publicada: falta o segredo PRIVADO_SENHA no GitHub.');
  const { mercados, grandes, rais, ...dados } = JSON.parse(zlib.gunzipSync(fs.readFileSync(SAIDA)).toString('utf8'));
  let cache = null;
  try {
    cache = JSON.parse(fs.readFileSync(process.env.CLIENTES_CACHE || 'clientes-cache.json', 'utf8'));
  } catch {
    /* sem o histórico em licitações */
  }
  const hist = historicoLicitacoes(cache);
  let comHist = 0;
  for (const e of dados.empresas) {
    const x = hist.get(e.cnpj);
    if (x) {
      e.lic = x;
      comHist++;
    }
  }
  dados.publicadoEm = new Date().toISOString();
  const chave = await chaveDaSenha(process.env.PRIVADO_SENHA);
  fs.mkdirSync('public/prospeccao', { recursive: true });
  fs.writeFileSync(destino, await cifrar(zlib.gzipSync(JSON.stringify(dados)), chave));
  console.log(`Consulta CNPJ: ${dados.empresas.length} empresas publicadas (cifradas), ${comHist} com histórico em licitações.`);
  if (!mercados) return console.log('Mercados da Zona da Mata: o cadastro guardado é de antes da lista de mercados (rode o workflow "Cadastro CNPJ").');
  const m = listaDeMercados({ ...dados, mercados });
  fs.writeFileSync(destinoMercados, await cifrar(zlib.gzipSync(JSON.stringify({ ...m, publicadoEm: dados.publicadoEm })), chave));
  console.log(`Mercados da Zona da Mata: ${m.totais.lucro} publicados (cifrados), de ${m.totais.ativos} ativos.`);
  if (!grandes) return console.log('Empresas com mais de 50 funcionários: sem o cruzamento com a RAIS (workflow "RAIS").');
  const g = listaDeGrandes({ ...dados, grandes, rais });
  fs.writeFileSync(destinoGrandes, await cifrar(zlib.gzipSync(JSON.stringify({ ...g, publicadoEm: dados.publicadoEm })), chave));
  console.log(`Empresas com mais de 50 funcionários: ${g.totais.empresas} publicadas (cifradas), ${g.totais.vinculos} funcionários no total.`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  if (process.argv.includes('--publicar')) await publicar();
  else await extrair();
}
