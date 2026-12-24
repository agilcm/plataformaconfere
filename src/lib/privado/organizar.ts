// Leitura da pasta de licitações no Drive, análise dos PDFs e execução do plano de organização (no navegador,
// com o login do Google). As leituras que o GitHub Actions já fez (privado/analises.json) são aproveitadas:
// só os arquivos novos desde a última atualização do site são baixados e lidos aqui.
import { analisarPdf as analisarComPdfjs, analiseSemBaixar, VERSAO_LEITOR } from './analise.js';
import { atualizar, baixar, criarPasta, lixeira, listarFilhos, obter, salvarTexto, type ArquivoDrive } from './drive.ts';
import { NOME_DADOS, PASTA, planejar } from './plano.js';

const LIMITE_PDF = 40 * 1024 * 1024;

export interface No extends ArquivoDrive {
  filhos?: No[];
}

export interface Analise {
  v: number;
  tipo: 'homologacao' | 'adjudicacao' | 'habilitados' | 'propostas' | 'ata' | 'outro' | 'ilegivel' | 'nao-pdf';
  termo?: any;
  habilitados?: any;
  ata?: any;
  erro?: string;
}

export interface Operacao {
  op: 'criar' | 'mover';
  ref?: string;
  id?: string;
  nome?: string;
  nomeAntes?: string;
  pai?: string;
  de?: string;
  para?: string;
  props?: Record<string, string>;
}

interface Historico {
  quando: string;
  // props: valores de antes das marcas trocadas (null = não tinha); lista = formato antigo (todas eram novas)
  movidos: { id: string; nomeAntes?: string; de: string; para: string; props?: string[] | Record<string, string | null> }[];
  criadas: string[];
}

interface Dados {
  versao: 1;
  analises: Record<string, Analise>; // por md5
  historico?: Historico | null;
}

export type Progresso = (etapa: string, feito?: number, total?: number) => void;

const CACHE_LOCAL = 'agilcm:privado:analises';

async function comLimite<T>(lista: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, lista.length) }, async () => {
      while (i < lista.length) {
        const k = i++;
        await fn(lista[k], k);
      }
    }),
  );
}

let pdfjsCarregado: Promise<any> | null = null;
function pdfjs() {
  pdfjsCarregado ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  })();
  return pdfjsCarregado;
}

async function analisarPdf(bytes: Uint8Array): Promise<Analise> {
  return (await analisarComPdfjs(await pdfjs(), bytes)) as Analise;
}

/** Leituras publicadas pelo GitHub Actions com o site (por id do arquivo, com o md5 de quando foi lido) */
async function analisesPublicadas(): Promise<Record<string, { md5: string | null; a: Analise }>> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}privado/analises.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return {};
    const j = await r.json();
    return j.versaoLeitor === VERSAO_LEITOR ? j.arquivos || {} : {};
  } catch {
    return {};
  }
}

export interface Leitura {
  raiz: No;
  analises: Map<string, Analise>;
  dados: Dados;
  arquivoDados: ArquivoDrive | null;
  resultado: ReturnType<typeof planejar>;
}

function lerCacheLocal(): Record<string, Analise> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_LOCAL) || '{}');
  } catch {
    return {};
  }
}
function salvarCacheLocal(a: Record<string, Analise>) {
  try {
    localStorage.setItem(CACHE_LOCAL, JSON.stringify(a));
  } catch {
    /* cheio ou indisponível: só fica mais lento na próxima vez */
  }
}

/** Lê toda a pasta (sem alterar nada no Drive) e calcula o plano de organização. */
export async function lerPasta(raizId: string, progresso: Progresso): Promise<Leitura> {
  progresso('Abrindo a pasta no Google Drive…');
  const raiz: No = await obter(raizId);
  if (raiz.mimeType !== PASTA) throw new Error('O endereço informado não é uma pasta do Google Drive.');

  // árvore completa
  let pastasLidas = 0;
  const fila: No[] = [raiz];
  const todos: No[] = [];
  while (fila.length) {
    const lote = fila.splice(0, fila.length);
    await comLimite(lote, 4, async (p) => {
      p.filhos = await listarFilhos(p.id);
      pastasLidas++;
      progresso('Lendo as pastas', pastasLidas);
      for (const f of p.filhos) {
        todos.push(f);
        if (f.mimeType === PASTA) fila.push(f);
      }
    });
  }

  const arquivoDados = (raiz.filhos || []).find((f) => f.name === NOME_DADOS && f.appProperties?.agil === 'dados') || null;
  let dados: Dados = { versao: 1, analises: {} };
  if (arquivoDados) {
    try {
      dados = { ...dados, ...JSON.parse(new TextDecoder().decode(await baixar(arquivoDados.id))) };
    } catch {
      /* arquivo de dados ilegível: recomeça a análise */
    }
  }
  const local = lerCacheLocal();
  progresso('Buscando as leituras que o site já fez…');
  const publicadas = await analisesPublicadas();

  const analises = new Map<string, Analise>();
  const pdfs = todos.filter((f) => f.mimeType !== PASTA && f.name !== NOME_DADOS);
  const aLer: No[] = [];
  for (const f of pdfs) {
    const semBaixar = analiseSemBaixar(f.name, f.mimeType) as Analise | null;
    if (semBaixar) {
      analises.set(f.id, semBaixar);
      continue;
    }
    const pub = publicadas[f.id];
    if (pub && pub.a?.v === VERSAO_LEITOR && (!pub.md5 || !f.md5Checksum || pub.md5 === f.md5Checksum)) {
      analises.set(f.id, pub.a);
      continue;
    }
    const k = f.md5Checksum || f.id;
    const salvo = dados.analises[k] || local[k];
    if (salvo && salvo.v === VERSAO_LEITOR) analises.set(f.id, salvo);
    else aLer.push(f);
  }

  let lidos = 0;
  await comLimite(aLer, 4, async (f) => {
    let a: Analise;
    try {
      if (Number(f.size || 0) > LIMITE_PDF) a = { v: VERSAO_LEITOR, tipo: 'outro', erro: 'PDF grande demais para ler no navegador' };
      else a = await analisarPdf(await baixar(f.id));
    } catch (e) {
      if ((e as { status?: number }).status === 401) throw e;
      a = { v: VERSAO_LEITOR, tipo: 'ilegivel', erro: String((e as Error).message || e) };
    }
    analises.set(f.id, a);
    dados.analises[f.md5Checksum || f.id] = a;
    lidos++;
    progresso('Lendo os PDFs', lidos, aLer.length);
  });
  if (aLer.length) salvarCacheLocal(dados.analises);

  return {
    raiz,
    analises,
    dados,
    arquivoDados,
    resultado: planejar(raiz, analises),
  };
}

async function gravarDados(l: Leitura, dados: Dados) {
  const conteudo = JSON.stringify(dados);
  l.arquivoDados = await salvarTexto(
    { id: l.arquivoDados?.id, nome: NOME_DADOS, pai: l.raiz.id, mimeType: 'application/json', appProperties: { agil: 'dados' } },
    conteudo,
  );
}

/** Executa as operações do plano no Drive e guarda o histórico para poder desfazer. */
export async function executar(l: Leitura, progresso: Progresso): Promise<{ feitas: number; erros: string[] }> {
  const ops = l.resultado.ops as Operacao[];
  const refs = new Map<string, string>();
  const real = (id?: string) => (id && refs.get(id)) || id || '';
  const hist: Historico = { quando: new Date().toISOString(), movidos: [], criadas: [] };
  const erros: string[] = [];
  const falhou = new Set<string>();
  let feitas = 0;
  const nos = new Map<string, No>();
  (function guardar(n: No) {
    nos.set(n.id, n);
    for (const f of n.filhos || []) guardar(f);
  })(l.raiz);
  const marcasAntes = (id: string, props?: Record<string, string>) =>
    props ? Object.fromEntries(Object.keys(props).map((k) => [k, nos.get(id)?.appProperties?.[k] ?? null])) : undefined;

  // pastas primeiro, na ordem (uma depende da outra); depois os arquivos, 4 de cada vez
  const fazer = async (o: Operacao) => {
    try {
      if (o.op === 'criar') {
        if (falhou.has(o.pai!)) throw new Error('pasta acima não foi criada');
        const p = await criarPasta(o.nome!, real(o.pai), o.props || {});
        refs.set(o.ref!, p.id);
        hist.criadas.push(p.id);
      } else {
        if (falhou.has(o.para!)) throw new Error('pasta de destino não foi criada');
        const antes = marcasAntes(o.id!, o.props);
        await atualizar(o.id!, { nome: o.nome, de: real(o.de), para: real(o.para), appProperties: o.props });
        hist.movidos.push({ id: o.id!, nomeAntes: o.nome ? o.nomeAntes : undefined, de: real(o.de), para: real(o.para), props: antes });
      }
      feitas++;
    } catch (e) {
      if (o.ref) falhou.add(o.ref);
      erros.push(`${o.op === 'criar' ? `Criar pasta "${o.nome}"` : `Mover "${o.nomeAntes || o.id}"`}: ${(e as Error).message}`);
      if ((e as { status?: number }).status === 401) throw e;
    }
    progresso('Organizando', feitas + erros.length, ops.length);
  };
  try {
    // renomear pasta de órgão (de === para) vem antes de criar as pastas novas
    for (const o of ops.filter((x) => x.op === 'mover' && x.de === x.para)) await fazer(o);
    for (const o of ops.filter((x) => x.op === 'criar')) await fazer(o);
    await comLimite(
      ops.filter((x) => x.op === 'mover' && x.de !== x.para),
      4,
      fazer,
    );
  } catch {
    /* login do Google expirou: grava o que já foi feito para poder desfazer */
  }
  progresso('Salvando o resumo na pasta…');
  await gravarDados(l, { ...l.dados, historico: hist });
  return { feitas, erros };
}

/** Volta os arquivos para onde estavam antes da última organização. */
export async function desfazer(l: Leitura, progresso: Progresso): Promise<{ feitas: number; erros: string[] }> {
  const h = l.dados.historico;
  if (!h) return { feitas: 0, erros: ['Não há organização para desfazer.'] };
  const erros: string[] = [];
  let feitas = 0;
  const movidos = [...h.movidos].reverse();
  await comLimite(movidos, 4, async (m) => {
    try {
      const props = Array.isArray(m.props) ? Object.fromEntries(m.props.map((k) => [k, null])) : m.props;
      await atualizar(m.id, { nome: m.nomeAntes, de: m.para, para: m.de, appProperties: props });
      feitas++;
    } catch (e) {
      erros.push(`${m.nomeAntes || m.id}: ${(e as Error).message}`);
    }
    progresso('Desfazendo', feitas + erros.length, movidos.length);
  });
  // pastas criadas pela organização: vão para a lixeira só se ficaram vazias
  for (const id of [...h.criadas].reverse()) {
    try {
      if ((await listarFilhos(id)).length === 0) await lixeira(id);
    } catch {
      /* deixa a pasta: o usuário pode apagar manualmente */
    }
  }
  await gravarDados(l, { ...l.dados, historico: null });
  return { feitas, erros };
}
