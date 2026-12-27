// Leitura do edital, do termo de referência ou da planilha de itens do portal, no navegador (nada sai do computador): PDF
// pelo pdf.js, Word (.docx) pelo document.xml e planilha (.xlsx/.csv). Os itens saem de termoItens.js e os dados do pregão
// de dadosPregao.js, que são puros e testados.
import { lerCsv, lerXlsxAbas, lerZip } from '../planilhaLeitura.js';
import { dadosDoTexto, tipoDoDocumento } from './dadosPregao.js';
import { idDoArquivo } from './montagem.js';
import { paginasDoPdf } from './pdfTexto.js';
import { avisosDosItens, itensDaMatriz, itensDasPaginas, itensDoDocx, textoDasPaginas, textoDoDocx } from './termoItens.js';

export interface ItemTermo {
  lote: string;
  loteNome: string;
  numero: string;
  descricao: string;
  unidade: string;
  quantidade: number | null;
  valorUnit: number | null;
  valorTotal: number | null;
  marcaRef: string;
  codigo: string;
  pagina?: number;
}

export interface DadosPregao {
  orgao: string;
  /** só os números */
  cnpj: string;
  /** Pregão, Dispensa, Credenciamento... ('' quando o documento não diz) */
  modalidade: string;
  /** "18/2026" */
  pregao: string;
  processo: string;
  /** "2026-12-14" */
  data: string;
  /** "09:00" */
  hora: string;
  portal: string;
  idPortal: string;
  /** o número da compra no Compras.gov.br ("999767-190/2026") ou só o código do órgão lá */
  gov: string;
}

export interface TermoLido {
  nome: string;
  tipo: 'edital' | 'termo' | 'planilha' | 'arquivo';
  itens: ItemTermo[];
  avisos: string[];
  dados: DadosPregao;
  /** totais estimados que o documento informa */
  declarados: number[];
  origem: 'PDF' | 'Word' | 'planilha';
  /** "páginas 16 a 19 de 40", "aba Itens"... */
  onde: string;
}

// órgão, pregão, processo e data vêm nas primeiras páginas do edital; o que faltar é procurado no documento inteiro
const PAGINAS_DO_COMECO = 4;
const PARAGRAFOS_DO_COMECO = 120;

let pdfjs: Promise<any> | null = null;
async function carregarPdfjs() {
  pdfjs ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return pdfjs;
}

// dentro do .zip do portal: o que interessa e o que nunca traz a lista de itens nem os dados do pregão
const INTERESSA = /edital|termo de ref|\btr\b|itens|planilha/;
const NAO_INTERESSA =
  /parecer|juridic|minuta|contrato|declara|proposta|pesquisa de|cotac|mapa|estudo|\betp\b|\bdfd\b|demanda|autoriza|decreto|\blei\b|portaria|\bata\b|esclarec|impugna|dotac|risco/;

/**
 * Abre o .zip baixado do portal: devolve os arquivos que podem trazer os itens ou os dados do pregão (sem lei, parecer, minuta) e
 * o nome dos que interessam mas estão em formato antigo (.doc e .xls), que não dá para ler.
 */
export async function abrirZip(arquivo: File): Promise<{ arquivos: File[]; antigos: string[] }> {
  const semAcento = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/_/g, ' ')
      .toLowerCase();
  const curto = (n: string) => n.split('/').pop() || n;
  const interessa = (n: string) => INTERESSA.test(semAcento(curto(n)));
  const antigo = (n: string) => /\.(doc|xls)$/i.test(n);
  const buf = await arquivo.arrayBuffer();
  const erro = 'o .zip está com defeito.';
  const nomes: string[] = [];
  // a primeira passada só vê os nomes: há .zip com dezenas de MB de anexo escaneado
  await lerZip(buf, (n: string) => (/\.(pdf|docx?|xlsx?|csv)$/i.test(n) && !/^__MACOSX/.test(n) && nomes.push(n), false), erro);
  const uteis = nomes.filter((n) => interessa(n) || !NAO_INTERESSA.test(semAcento(curto(n))));
  const lista = (uteis.length ? uteis : nomes).filter((n) => !antigo(n)).slice(0, 8);
  const dentro = await lerZip(buf, (n: string) => lista.includes(n), erro);
  // dois "termo.pdf" em pastas diferentes: o nome leva a pasta
  const nome = (n: string) => (lista.filter((x) => curto(x) === curto(n)).length > 1 ? n.replaceAll('/', ' - ') : curto(n));
  return {
    arquivos: lista.map((n) => new File([dentro[n] as BlobPart], nome(n))),
    antigos: uteis.filter((n) => antigo(n) && interessa(n)).map(curto),
  };
}

/** Lê o arquivo e devolve os itens e os dados do pregão que deu para achar no texto. */
export async function lerTermo(arquivo: File, progresso: (etapa: string) => void = () => {}): Promise<TermoLido> {
  const nome = arquivo.name.toLowerCase();
  const buf = new Uint8Array(await arquivo.arrayBuffer());
  if (/\.doc$/.test(nome)) throw new Error('Arquivo .doc antigo: abra no Word e salve como .docx ou PDF, e importe de novo.');
  if (/\.xls$/.test(nome)) throw new Error('Arquivo .xls antigo: abra no Excel e salve como .xlsx, e importe de novo.');
  if (/\.pdf$/.test(nome) || (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46)) {
    progresso('Abrindo o PDF');
    const lib = await carregarPdfjs();
    const { paginas, total } = await paginasDoPdf(lib, buf, { aoLer: (n: number, t: number) => progresso(`Lendo a página ${n} de ${t}`) });
    progresso('Procurando a tabela de itens');
    const r = itensDasPaginas(paginas);
    const pags = [...new Set(r.itens.map((i: ItemTermo) => i.pagina))].filter(Boolean) as number[];
    const onde = pags.length
      ? `${pags.length === 1 ? 'página' : 'páginas'} ${pags.length === 1 ? pags[0] : `${Math.min(...pags)} a ${Math.max(...pags)}`} de ${total}`
      : `${total} ${total === 1 ? 'página' : 'páginas'}`;
    const semTexto = paginas.reduce((s: number, p: any) => s + p.trechos.length, 0) < 30;
    const avisos = semTexto
      ? ['O PDF parece escaneado (é imagem, sem texto): não dá para ler os itens. Tente o arquivo em PDF com texto, Word ou Excel.']
      : r.avisos;
    const comeco = textoDasPaginas(paginas, PAGINAS_DO_COMECO);
    const dados = dadosDoTexto(comeco, textoDasPaginas(paginas));
    return { nome: arquivo.name, tipo: tipoDoDocumento(comeco), itens: r.itens, avisos, dados, declarados: r.declarados, origem: 'PDF', onde };
  }
  if (/\.docx$/.test(nome)) {
    progresso('Abrindo o Word');
    const arq = await lerZip(buf, (n: string) => n === 'word/document.xml', 'Arquivo não é um Word (.docx) válido');
    const xml = new TextDecoder().decode(arq['word/document.xml'] || new Uint8Array());
    if (!xml) throw new Error('Não achei o texto do documento dentro do .docx');
    progresso('Procurando a tabela de itens');
    const r = itensDoDocx(xml);
    const comeco = textoDoDocx(xml, PARAGRAFOS_DO_COMECO);
    const dados = dadosDoTexto(comeco, textoDoDocx(xml));
    return {
      nome: arquivo.name,
      tipo: tipoDoDocumento(comeco),
      itens: r.itens,
      avisos: r.avisos,
      dados,
      declarados: r.declarados,
      origem: 'Word',
      onde: '',
    };
  }
  if (/\.(xlsx|csv|txt)$/.test(nome)) {
    progresso('Abrindo a planilha');
    const abas = /\.(csv|txt)$/.test(nome) ? [{ nome: 'CSV', linhas: lerCsv(buf) }] : await lerXlsxAbas(buf);
    // a aba com mais itens
    let melhor = { itens: [] as ItemTermo[], aba: '', idPortal: '' };
    let texto = '';
    for (const a of abas) {
      const r = itensDaMatriz(a.linhas);
      if (r.itens.length > melhor.itens.length) melhor = { itens: r.itens, aba: a.nome, idPortal: r.idPortal };
      texto += `${a.linhas
        .slice(0, 15)
        .map((l: any[]) => l.join(' '))
        .join('\n')}\n`;
    }
    const dados = dadosDoTexto(texto) as DadosPregao;
    return {
      nome: arquivo.name,
      tipo: 'planilha',
      itens: melhor.itens,
      avisos: avisosDosItens(melhor.itens),
      dados: { ...dados, idPortal: melhor.idPortal || idDoArquivo(arquivo.name) || dados.idPortal },
      declarados: [],
      origem: 'planilha',
      onde: abas.length > 1 && melhor.aba ? `aba "${melhor.aba}"` : '',
    };
  }
  if (/\.(rar|7z)$/.test(nome)) throw new Error('abra o arquivo compactado no computador e solte aqui o edital e o termo que estão dentro.');
  throw new Error('Formato não reconhecido: use PDF, Word (.docx), Excel (.xlsx/.csv) ou .zip.');
}
