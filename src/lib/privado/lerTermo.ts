// Leitura do termo de referência no navegador (nada sai do computador): PDF pelo pdf.js, Word (.docx) pelo
// document.xml e planilha (.xlsx/.csv). Os itens saem de termoItens.js, que é puro e testado.
import { lerCsv, lerXlsxAbas, lerZip } from '../planilhaLeitura.js';
import { paginasDoPdf } from './pdfTexto.js';
import { avisosDosItens, dadosDoTexto, itensDaMatriz, itensDasPaginas, itensDoDocx, textoDasPaginas, textoDoDocx } from './termoItens.js';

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
  pregao: string;
  processo: string;
  data: string;
}

export interface TermoLido {
  itens: ItemTermo[];
  avisos: string[];
  dados: DadosPregao;
  origem: 'PDF' | 'Word' | 'planilha';
  /** "2 tabelas nas páginas 16 a 19", "aba Itens"... */
  onde: string;
}

let pdfjs: Promise<any> | null = null;
async function carregarPdfjs() {
  pdfjs ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return pdfjs;
}

/** Lê o arquivo do termo e devolve os itens e os dados do pregão que deu para achar no texto. */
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
      ? ['O PDF parece escaneado (é imagem, sem texto): não dá para ler os itens. Peça o termo em PDF com texto, Word ou Excel.']
      : r.avisos;
    return { itens: r.itens, avisos, dados: dadosDoTexto(textoDasPaginas(paginas)), origem: 'PDF', onde };
  }
  if (/\.docx$/.test(nome)) {
    progresso('Abrindo o Word');
    const arq = await lerZip(buf, (n: string) => n === 'word/document.xml', 'Arquivo não é um Word (.docx) válido');
    const xml = new TextDecoder().decode(arq['word/document.xml'] || new Uint8Array());
    if (!xml) throw new Error('Não achei o texto do documento dentro do .docx');
    progresso('Procurando a tabela de itens');
    const r = itensDoDocx(xml);
    return { itens: r.itens, avisos: r.avisos, dados: dadosDoTexto(textoDoDocx(xml)), origem: 'Word', onde: '' };
  }
  if (/\.(xlsx|csv|txt)$/.test(nome)) {
    progresso('Abrindo a planilha');
    const abas = /\.(csv|txt)$/.test(nome) ? [{ nome: 'CSV', linhas: lerCsv(buf) }] : await lerXlsxAbas(buf);
    // a aba com mais itens
    let melhor = { itens: [] as ItemTermo[], aba: '' };
    let texto = '';
    for (const a of abas) {
      const r = itensDaMatriz(a.linhas);
      if (r.itens.length > melhor.itens.length) melhor = { itens: r.itens, aba: a.nome };
      texto += `${a.linhas
        .slice(0, 15)
        .map((l: any[]) => l.join(' '))
        .join('\n')}\n`;
    }
    return {
      itens: melhor.itens,
      avisos: avisosDosItens(melhor.itens),
      dados: dadosDoTexto(texto),
      origem: 'planilha',
      onde: abas.length > 1 && melhor.aba ? `aba "${melhor.aba}"` : '',
    };
  }
  throw new Error('Formato não reconhecido: importe o termo em PDF, Word (.docx) ou Excel (.xlsx/.csv).');
}
