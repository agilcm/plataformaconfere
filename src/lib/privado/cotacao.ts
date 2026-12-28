// As planilhas de cotação da Ágil (link, marca e valor de compra de cada item pesquisado), de duas fontes:
//   - a lista publicada (prospeccao/pesquisas.bin, scripts/pesquisas.mjs), que abre com o login do Privado, em qualquer
//     computador e sem o Google;
//   - o Google Drive, com o login de quem tem acesso às planilhas: as da pasta PLANILHAS PARA LICITAÇÕES e as que
//     seguem o molde fora dela (o arquivo de cada cidade fica na conta da empresa, compartilhado). Só baixa o que mudou
//     depois da lista publicada, e guarda neste navegador, cifrado com a chave do login.
import { chaveDoTexto, cifrar, decifrar } from '../cofre.js';
import { lerXlsxAbas } from '../planilhaLeitura.js';
import { CHAVE_PROSPECCAO, chavePeloLogin } from './auth.ts';
import { cotacoesDe } from './baseCustos.js';
import { juntarPesquisas, pesquisasDaPlanilha } from './ondeComprar.js';
import { baixar, exportar, listarFilhos, PASTA, PLANILHA_GOOGLE, procurarArquivos, XLSX, type ArquivoDrive } from './drive.ts';

/** O que foi pesquisado para um item (link, fornecedor, marca, valor de compra) e a planilha de onde veio. */
export interface Pesquisa {
  numero: string;
  descricao: string;
  /** unidade de medida da planilha ("UN", "CX") */
  un: string;
  marca: string;
  modelo: string;
  link: string;
  /** o link é de uma busca, não do produto */
  busca: boolean;
  /** fornecedor ou catálogo, quando não é (só) um link */
  referencia: string;
  compra: number | null;
  lance: number | null;
  ganho: number | null;
  linha: number;
  arquivo: string;
  arquivoId?: string;
  arquivoLink?: string;
  aba: string;
  /** quando foi pesquisado: a data da disputa da aba */
  data: string;
  /** a aba não diz a data: `data` é a última alteração do arquivo ("até 21/05/2026") */
  ate?: boolean;
  modificado?: string;
  /** por que a aba é deste pregão ("ID do portal", "processo"...) */
  como?: string;
}

/** Uma aba de cotação: de qual pregão é (ident), quando foi pesquisada e os itens. */
export interface AbaPesquisada {
  arquivo: string;
  arquivoId?: string;
  link?: string;
  modificado?: string;
  aba: string;
  data: string;
  ident: { ids: string[]; idsSoltos: string[]; processos: string[]; pregoes: string[]; numeros: string[]; datas: string[]; texto: string };
  /** `desde`: a linha repete a compra de uma planilha mais antiga (a planilha criada já vem preenchida): a data é a dela */
  itens: (Omit<Pesquisa, 'arquivo' | 'arquivoId' | 'arquivoLink' | 'aba' | 'data' | 'modificado' | 'como'> & { desde?: { data: string; ate: boolean } })[];
  /** a licitação, quando a planilha foi criada no site (primeira linha) */
  disputa?: { orgao: string; modalidade: string; pregao: string; processo: string; idPortal: string; data: string; hora: string };
}

/** A lista publicada (só da equipe): as abas e as planilhas lidas, com a data de alteração de cada uma. */
export interface PesquisasDados {
  versao: number;
  atualizadoEm: string;
  arquivos?: { id: string; mod: string }[];
  abas: AbaPesquisada[];
}

export interface Cotacao {
  descricao: string;
  marca: string;
  referencia: string;
  link: string;
  compra: number;
  /** planilha antiga sem valor de compra: `compra` é o lance máximo da época, não o custo */
  compraEhLance?: boolean;
  colunaCompra: string;
  arquivo: string;
  arquivoId: string;
  arquivoLink: string;
  modificado: string;
  data?: string;
  ate?: boolean;
  aba: string;
  linha: number;
}

type Progresso = (etapa: string, feito?: number, total?: number) => void;

// ---------------------------------------------------------------- o que este navegador já leu (IndexedDB, cifrado)

const BANCO = 'agilcm-custos';
const LOJA = 'planilhas';
type Guardado = { mod: string; dados: Uint8Array };

function abrirBanco(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      // versão 2: a leitura mudou (link em qualquer coluna, data por aba) e passou a ser cifrada; o de antes é descartado
      const req = indexedDB.open(BANCO, 2);
      req.onupgradeneeded = () => {
        if (req.result.objectStoreNames.contains(LOJA)) req.result.deleteObjectStore(LOJA);
        req.result.createObjectStore(LOJA);
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(null);
      req.onblocked = () => ok(null);
    } catch {
      ok(null);
    }
  });
}

async function naLoja<T>(modo: IDBTransactionMode, f: (loja: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await abrirBanco();
  if (!db) return null;
  try {
    return await new Promise<T | null>((ok) => {
      const req = f(db.transaction(LOJA, modo).objectStore(LOJA));
      req.onsuccess = () => ok(req.result ?? null);
      req.onerror = () => ok(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/** A chave das listas desta sessão (quem entrou no Privado); null fora dele: aí nada fica guardado no navegador. */
async function chaveDaSessao(): Promise<CryptoKey | null> {
  try {
    const texto = sessionStorage.getItem(CHAVE_PROSPECCAO);
    return texto ? await chaveDoTexto(texto) : null;
  } catch {
    return null;
  }
}

const compactar = async (bytes: Uint8Array, fluxo: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(fluxo as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());

async function abrirGuardado(g: Guardado, chave: CryptoKey): Promise<AbaPesquisada[] | null> {
  try {
    return JSON.parse(new TextDecoder().decode(await compactar(await decifrar(g.dados, chave), new DecompressionStream('gzip'))));
  } catch {
    return null;
  }
}

async function guardar(id: string, mod: string, abas: AbaPesquisada[], chave: CryptoKey) {
  try {
    const dados = (await cifrar(await compactar(new TextEncoder().encode(JSON.stringify(abas)), new CompressionStream('gzip')), chave)) as Uint8Array;
    await naLoja('readwrite', (l) => l.put({ mod, dados } satisfies Guardado, id));
  } catch {
    /* sem espaço: lê de novo na próxima vez */
  }
}

/** As abas já lidas neste navegador, sem falar com o Google (vazio quando nunca leu ou fora do Privado). */
export async function abasGuardadas(): Promise<AbaPesquisada[]> {
  const chave = await chaveDaSessao();
  if (!chave) return [];
  const todas = (await naLoja<Guardado[]>('readonly', (l) => l.getAll())) || [];
  return (await Promise.all(todas.map((g) => abrirGuardado(g, chave)))).flatMap((abas) => abas || []);
}

// ---------------------------------------------------------------- a lista publicada

/** A lista publicada, para quem está no Privado (null: ainda não publicada, ou sem o login). */
export async function pesquisasPublicadas(): Promise<PesquisasDados | null> {
  try {
    let texto = sessionStorage.getItem(CHAVE_PROSPECCAO) || '';
    if (!texto) texto = await chavePeloLogin('');
    if (!texto) return null;
    const r = await fetch(`${import.meta.env.BASE_URL}prospeccao/pesquisas.bin?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const bytes = await decifrar(new Uint8Array(await r.arrayBuffer()), await chaveDoTexto(texto));
    return JSON.parse(new TextDecoder().decode(await compactar(bytes, new DecompressionStream('gzip'))));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- leitura do Drive

const ehPlanilha = (f: ArquivoDrive) => f.mimeType === XLSX || f.mimeType === PLANILHA_GOOGLE || /\.xlsx$/i.test(f.name);

async function planilhasDaPasta(pastaId: string): Promise<ArquivoDrive[]> {
  const filhos = await listarFilhos(pastaId);
  const dentro = await Promise.all(filhos.filter((f) => f.mimeType === PASTA).map((f) => planilhasDaPasta(f.id)));
  return [...filhos.filter(ehPlanilha), ...dentro.flat()];
}

/** O molde em qualquer lugar do Drive: "Unitário referência" só aparece no cabeçalho das planilhas de cotação. */
const planilhasDoMolde = () => procurarArquivos(`fullText contains '"Unitário referência"' and (mimeType = '${PLANILHA_GOOGLE}' or mimeType = '${XLSX}')`);

// fora do Privado nada fica gravado: o que foi lido vale enquanto a página estiver aberta
const lidasNaPagina = new Map<string, { mod: string; abas: AbaPesquisada[] }>();

/**
 * Lê no Drive as planilhas de cotação que a conta enxerga e que mudaram depois da lista publicada.
 * @param jaLidas  arquivoId → data de alteração do que já se tem (a lista publicada): essas não são baixadas
 */
export async function carregarPlanilhas(
  pastaId: string,
  progresso: Progresso,
  jaLidas: Map<string, string> = new Map(),
): Promise<{ abas: AbaPesquisada[]; planilhas: number; comErro: string[] }> {
  progresso('Listando as planilhas de cotação');
  const [daPasta, doMolde, chave] = await Promise.all([planilhasDaPasta(pastaId), planilhasDoMolde().catch(() => [] as ArquivoDrive[]), chaveDaSessao()]);
  const arquivos = [...new Map([...doMolde, ...daPasta].map((f) => [f.id, f])).values()];
  const abas: AbaPesquisada[] = [];
  const comErro: string[] = [];
  const fila = arquivos.filter((f) => !f.modifiedTime || (jaLidas.get(f.id) || '') < f.modifiedTime);
  const total = fila.length;
  let feito = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (fila.length) {
        const f = fila.shift()!;
        const mod = f.modifiedTime || '';
        try {
          const daPagina = lidasNaPagina.get(f.id);
          const guardado = !daPagina && chave ? await naLoja<Guardado>('readonly', (l) => l.get(f.id)) : null;
          let lidas = daPagina?.mod === mod ? daPagina.abas : guardado && guardado.mod === mod ? await abrirGuardado(guardado, chave!) : null;
          if (!lidas) {
            const bytes = f.mimeType === PLANILHA_GOOGLE ? await exportar(f.id, XLSX) : await baixar(f.id);
            lidas = pesquisasDaPlanilha(await lerXlsxAbas(bytes), {
              arquivo: f.name,
              arquivoId: f.id,
              link: f.webViewLink,
              modificado: mod,
            }) as AbaPesquisada[];
            if (chave) await guardar(f.id, mod, lidas, chave);
          }
          lidasNaPagina.set(f.id, { mod, abas: lidas });
          abas.push(...lidas);
        } catch {
          comErro.push(f.name);
        }
        progresso('Lendo as planilhas de cotação que mudaram', ++feito, total);
      }
    }),
  );
  return { abas, planilhas: arquivos.length, comErro };
}

/** Data de alteração de cada planilha que já está na lista publicada. */
export const planilhasPublicadas = (d: PesquisasDados | null) => new Map((d?.arquivos || []).map((a) => [a.id, a.mod]));

/** As cotações com preço, no formato da Super Sugestão e do termo de referência (Contratos). */
export async function carregarBase(pastaId: string, progresso: Progresso): Promise<{ itens: Cotacao[]; planilhas: number; comErro: string[] }> {
  const publicadas = await pesquisasPublicadas();
  const r = await carregarPlanilhas(pastaId, progresso, planilhasPublicadas(publicadas));
  return { itens: cotacoesDe(juntarPesquisas(publicadas?.abas || [], r.abas)) as Cotacao[], planilhas: r.planilhas, comErro: r.comErro };
}
