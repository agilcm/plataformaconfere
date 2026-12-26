// Extrai as linhas de um PDF com o pdf.js (navegador ou Node, conforme o módulo pdf.js recebido).
import { montarLinhas } from './linhas.js';

/**
 * @param {any} pdfjs  módulo do pdf.js já configurado
 * @param {Uint8Array} bytes
 * @param {{ maxPaginas?: number }} opts
 */
export async function linhasDoPdf(pdfjs, bytes, { maxPaginas = Infinity } = {}) {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const total = Math.min(doc.numPages, maxPaginas);
    const paginas = [];
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      paginas.push(
        tc.items
          .filter((it) => 'str' in it)
          .map((it) => {
            const h = Math.abs(it.transform[3]) || it.height || 8;
            // pdf.js usa origem embaixo; convertendo para y crescente para baixo (centro do texto)
            return { str: it.str, x: it.transform[4], y: vp.height - it.transform[5] - h / 2, w: it.width, h };
          }),
      );
      page.cleanup();
    }
    return { linhas: montarLinhas(paginas), paginas: doc.numPages };
  } finally {
    await doc.destroy();
  }
}

// ---------------------------------------------------------------- trechos e bordas (termo de referência)

/** Matriz 2D [a, b, c, d, e, f] aplicada ao ponto. */
const aplicar = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const multiplicar = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * Traços retos de uma página (bordas de tabela): retângulos finos preenchidos e linhas desenhadas.
 * Coordenadas já na página como ela aparece (y cresce para baixo, rotação aplicada).
 * @returns {{ hs: { x0: number, x1: number, y: number }[], vs: { x: number, y0: number, y1: number }[] }}
 */
export function tracosDaPagina(OPS, lista, vp) {
  const pinta = new Set(
    [OPS.fill, OPS.eoFill, OPS.stroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].filter((x) => x != null),
  );
  const hs = [];
  const vs = [];
  const segmento = (ax, ay, bx, by) => {
    const dx = Math.abs(ax - bx);
    const dy = Math.abs(ay - by);
    if (dy <= 1.2 && dx >= 3) hs.push({ x0: Math.min(ax, bx), x1: Math.max(ax, bx), y: (ay + by) / 2 });
    else if (dx <= 1.2 && dy >= 3) vs.push({ x: (ax + bx) / 2, y0: Math.min(ay, by), y1: Math.max(ay, by) });
  };
  let ctm = [1, 0, 0, 1, 0, 0];
  const pilha = [];
  let caminho = null;
  for (let i = 0; i < lista.fnArray.length; i++) {
    const f = lista.fnArray[i];
    const a = lista.argsArray[i];
    if (f === OPS.save) pilha.push(ctm);
    else if (f === OPS.restore) ctm = pilha.pop() || ctm;
    else if (f === OPS.transform) ctm = multiplicar(ctm, a);
    else if (f === OPS.paintFormXObjectBegin) {
      pilha.push(ctm);
      if (Array.isArray(a?.[0]) && a[0].length === 6) ctm = multiplicar(ctm, a[0]);
    } else if (f === OPS.paintFormXObjectEnd) ctm = pilha.pop() || ctm;
    else if (f === OPS.constructPath) caminho = { ops: a?.[0] || [], nums: a?.[1] || [], ctm };
    else if (f === OPS.endPath) caminho = null;
    else if (pinta.has(f) && caminho) {
      const m = multiplicar(vp.transform, caminho.ctm);
      const preenche = f === OPS.fill || f === OPS.eoFill;
      let k = 0;
      let atual = null;
      let inicio = null;
      for (const op of caminho.ops) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = caminho.nums.slice(k, k + 4);
          k += 4;
          const cantos = [aplicar(m, x, y), aplicar(m, x + w, y), aplicar(m, x + w, y + h), aplicar(m, x, y + h)];
          const xs = cantos.map((c) => c[0]);
          const ys = cantos.map((c) => c[1]);
          const x0 = Math.min(...xs);
          const x1 = Math.max(...xs);
          const y0 = Math.min(...ys);
          const y1 = Math.max(...ys);
          if (y1 - y0 <= 2.5 && x1 - x0 >= 3) hs.push({ x0, x1, y: (y0 + y1) / 2 });
          else if (x1 - x0 <= 2.5 && y1 - y0 >= 3) vs.push({ x: (x0 + x1) / 2, y0, y1 });
          else if (!preenche) {
            // contorno desenhado (não o fundo pintado, que no Word vem atrás de cada linha de texto)
            hs.push({ x0, x1, y: y0 }, { x0, x1, y: y1 });
            vs.push({ x: x0, y0, y1 }, { x: x1, y0, y1 });
          }
        } else if (op === OPS.moveTo) {
          atual = aplicar(m, caminho.nums[k], caminho.nums[k + 1]);
          inicio = atual;
          k += 2;
        } else if (op === OPS.lineTo) {
          const p = aplicar(m, caminho.nums[k], caminho.nums[k + 1]);
          k += 2;
          if (atual) segmento(atual[0], atual[1], p[0], p[1]);
          atual = p;
        } else if (op === OPS.curveTo) {
          atual = aplicar(m, caminho.nums[k + 4], caminho.nums[k + 5]);
          k += 6;
        } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
          atual = aplicar(m, caminho.nums[k + 2], caminho.nums[k + 3]);
          k += 4;
        } else if (op === OPS.closePath) {
          if (atual && inicio) segmento(atual[0], atual[1], inicio[0], inicio[1]);
          atual = inicio;
        }
      }
      caminho = null;
    }
  }
  return { hs, vs };
}

/**
 * Páginas do PDF com os trechos de texto (posição na página como aparece, y para baixo) e as bordas desenhadas.
 * @param {any} pdfjs
 * @param {Uint8Array} bytes
 * @param {{ maxPaginas?: number, aoLer?: ((n: number, total: number) => void) | null }} [opts]
 * @returns {Promise<{ paginas: { numero: number, largura: number, altura: number, trechos: { t: string, x: number, xf: number, y: number, h: number }[], hs: any[], vs: any[] }[], total: number }>}
 */
export async function paginasDoPdf(pdfjs, bytes, { maxPaginas = Infinity, aoLer = null } = {}) {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const total = Math.min(doc.numPages, maxPaginas);
    const paginas = [];
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const trechos = [];
      for (const it of tc.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        const [a, b, c, d, e, f] = it.transform;
        const escala = Math.hypot(a, b) || 1;
        const h = Math.hypot(c, d) || it.height || 8;
        // começo e fim da linha de base, na página como aparece
        const p0 = aplicar(vp.transform, e, f);
        const p1 = aplicar(vp.transform, e + (a / escala) * it.width, f + (b / escala) * it.width);
        if (Math.abs(p1[1] - p0[1]) > Math.abs(p1[0] - p0[0]) + 0.5) continue; // texto em pé (carimbo, margem)
        trechos.push({ t: it.str, x: Math.min(p0[0], p1[0]), xf: Math.max(p0[0], p1[0]), y: (p0[1] + p1[1]) / 2 - h / 2, h });
      }
      const { hs, vs } = tracosDaPagina(pdfjs.OPS, await page.getOperatorList(), vp);
      paginas.push({ numero: n, largura: vp.width, altura: vp.height, trechos, hs, vs });
      page.cleanup();
      aoLer?.(n, total);
    }
    return { paginas, total: doc.numPages };
  } finally {
    await doc.destroy();
  }
}
