// Monta o PDF no layout oficial da Ágil CM (carregado só quando alguém gera um relatório,
// porque a biblioteca pdf-lib é pesada).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import type { Align, Block, Cell } from './pdfReport.ts';

export const LOGO_URL = `${import.meta.env.BASE_URL}brand/logo-doc-branco.png`;

const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const NAVY = hex('0F2053');
const BLUE = hex('0478CA');
const FOOT = hex('3995D5');
const LIGHT = hex('E8F1FA');
const LINE = hex('B7C3D0');
const TEXT = hex('1F2933');
const MUTED = hex('5B6B7F');
const WHITE = rgb(1, 1, 1);

// Tamanho da página: A4 em pé (padrão) ou deitada (tabelas largas). Definido em buildPdf.
let W = 595.28;
let H = 841.89;
let M = 56; // margem lateral
const HEADER_H = 70;
const FOOTER_H = 78;
let TOP = H - HEADER_H - 26;
let BOTTOM = FOOTER_H + 24;
let CW = W - M * 2;

function pagina(paisagem: boolean) {
  W = paisagem ? 841.89 : 595.28;
  H = paisagem ? 595.28 : 841.89;
  M = paisagem ? 40 : 56;
  TOP = H - HEADER_H - (paisagem ? 18 : 26);
  BOTTOM = FOOTER_H + (paisagem ? 14 : 24);
  CW = W - M * 2;
}

// Fontes padrão do PDF usam WinAnsi: remove caracteres fora dessa tabela
const ALLOWED = /[\x20-\x7E -ÿ–—‘’“”•…€]/;
// Antes de limpar, troca os caracteres que têm equivalente: o sinal de menos (−) vira hífen (senão um número
// negativo sairia sem o sinal), e setas, ≥ e ≤ viram texto.
const EQUIVALENTES: Record<string, string> = { '−': '-', '‐': '-', '‑': '-', '≥': '>=', '≤': '<=', '→': '->' };
const clean = (s: string) =>
  Array.from(
    s
      .replace(/[−‐‑≥≤→]/g, (c) => EQUIVALENTES[c])
      .replace(/ /g, ' ')
      .replace(/\t/g, ' '),
  )
    .map((c) => (c === '\n' || ALLOWED.test(c) ? c : ''))
    .join('');

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const raw of clean(text).split('\n')) {
    const words = raw.split(/ +/);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= width || !line) {
        line = test;
      } else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

async function loadBytes(url: string): Promise<Uint8Array> {
  if (url.startsWith('data:')) {
    const b64 = url.slice(url.indexOf(',') + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('logo');
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Papel do documento quando quem assina é outro órgão (ex.: o parecer e a notificação do fiscal do contrato):
 * no lugar do timbre da Ágil CM, o cabeçalho traz o nome do órgão e o rodapé, a identificação dele.
 */
export interface Timbre {
  nome: string;
  linha2?: string;
  rodape?: string;
}

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  f: PDFFont;
  fb: PDFFont;
  fi: PDFFont;
  logo: PDFImage | null;
  docTitle: string;
  timbre?: Timbre;
}

/** Texto centralizado, encolhendo a letra até caber na largura útil da página */
function centralizado(c: Ctx, texto: string, y: number, tamanho: number, font: PDFFont, color: ReturnType<typeof rgb>) {
  const t = clean(texto);
  let s = tamanho;
  while (s > 7 && font.widthOfTextAtSize(t, s) > W - 2 * M) s -= 0.5;
  c.page.drawText(t, { x: (W - font.widthOfTextAtSize(t, s)) / 2, y, size: s, font, color });
}

function drawHeader(c: Ctx) {
  const p = c.page;
  if (c.timbre) {
    // papel do órgão: nome centralizado, a unidade abaixo e um fio azul-marinho
    centralizado(c, c.timbre.nome.toUpperCase(), H - 38, 14, c.fb, NAVY);
    if (c.timbre.linha2) centralizado(c, c.timbre.linha2, H - 53, 9.5, c.f, MUTED);
    p.drawLine({ start: { x: M, y: H - HEADER_H + 8 }, end: { x: W - M, y: H - HEADER_H + 8 }, thickness: 1.2, color: NAVY });
    return;
  }
  p.drawRectangle({ x: 0, y: H - HEADER_H, width: W, height: HEADER_H, color: NAVY });
  // faixa azul diagonal, como no papel timbrado
  p.drawSvgPath(`M ${W * 0.56} ${HEADER_H} L ${W} ${HEADER_H - 16} L ${W} ${HEADER_H + 4} L ${W * 0.56} ${HEADER_H + 1} Z`, {
    x: 0,
    y: H,
    color: BLUE,
  });
  if (c.logo) {
    const h = 50;
    const w = (c.logo.width / c.logo.height) * h;
    p.drawImage(c.logo, { x: M - 14, y: H - HEADER_H + 10, width: w, height: h });
  }
  const t = 'ÁGIL CM SOLUÇÕES INTEGRADAS';
  const size = 17;
  p.drawText(clean(t), { x: W - M - c.fb.widthOfTextAtSize(t, size) + 14, y: H - 44, size, font: c.fb, color: WHITE });
}

function drawFooter(c: Ctx, pageNo: number, total: number) {
  const p = c.page;
  if (c.timbre) {
    p.drawLine({ start: { x: M, y: 46 }, end: { x: W - M, y: 46 }, thickness: 0.6, color: LINE });
    if (c.timbre.rodape) centralizado(c, c.timbre.rodape, 32, 8, c.f, MUTED);
    centralizado(c, `${c.docTitle} · Página ${pageNo} de ${total}`, 20, 7.5, c.f, MUTED);
    return;
  }
  p.drawRectangle({ x: 0, y: 0, width: W, height: FOOTER_H, color: FOOT });
  const line1 = `CNPJ: ${COMPANY_PROFILE.cnpj}  ·  INSCRIÇÃO ESTADUAL: ${COMPANY_PROFILE.inscricaoEstadual}`;
  p.drawText(clean(line1), { x: M - 14, y: FOOTER_H - 17, size: 7.5, font: c.f, color: WHITE });

  const s = 10.5;
  let x = M - 14;
  const yRow = FOOTER_H - 38;
  const items = [`WhatsApp ${COMPANY_PROFILE.phoneDisplay}`, COMPANY_PROFILE.email, COMPANY_PROFILE.domain];
  items.forEach((it, i) => {
    if (i) {
      p.drawLine({ start: { x: x + 8, y: yRow - 4 }, end: { x: x + 8, y: yRow + 12 }, thickness: 0.8, color: WHITE });
      x += 16;
    }
    p.drawText(clean(it), { x, y: yRow, size: s, font: i === 0 ? c.fb : c.f, color: WHITE });
    x += c.f.widthOfTextAtSize(clean(it), s) + (i === 0 ? 6 : 0);
  });
  p.drawText(clean(`${COMPANY_PROFILE.cities}, MG · Atendimento de segunda a sexta, das 8h às 18h, e sábado, das 8h às 12h`), {
    x: M - 14,
    y: FOOTER_H - 56,
    size: 7.5,
    font: c.f,
    color: WHITE,
  });
  p.drawText(clean(`${c.docTitle} · Página ${pageNo} de ${total}`), { x: M - 14, y: 10, size: 6.5, font: c.f, color: WHITE });

  if (c.logo) {
    const h = 54;
    const w = (c.logo.width / c.logo.height) * h;
    p.drawImage(c.logo, { x: W - M - w + 18, y: 12, width: w, height: h });
  }
}

function newPage(c: Ctx) {
  c.page = c.doc.addPage([W, H]);
  drawHeader(c);
  c.y = TOP;
}

function ensure(c: Ctx, h: number) {
  if (c.y - h < BOTTOM) newPage(c);
}

function text(c: Ctx, s: string, x: number, y: number, size: number, font: PDFFont, color = TEXT) {
  c.page.drawText(s, { x, y, size, font, color });
}

function drawParagraph(
  c: Ctx,
  s: string,
  o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; indent?: number; align?: Align; gapAfter?: number },
) {
  const size = o.size ?? 10.5;
  const font = o.font ?? c.f;
  const lh = size * 1.5;
  const indent = o.indent ?? 0;
  const lines = wrap(s, font, size, CW - indent);
  lines.forEach((ln, i) => {
    ensure(c, lh);
    const w = font.widthOfTextAtSize(ln, size);
    const x = o.align === 'right' ? M + CW - w : o.align === 'center' ? M + (CW - w) / 2 : M + (i === 0 ? indent : 0);
    text(c, ln, x, c.y - size, size, font, o.color ?? TEXT);
    c.y -= lh;
  });
  c.y -= o.gapAfter ?? 6;
}

function drawTable(c: Ctx, b: Extract<Block, { type: 'table' }>) {
  const size = b.size ?? 8.8;
  const pad = size < 8.5 ? 4 : 5;
  const lh = size * 1.35;
  const totalW = b.widths.reduce((a, x) => a + x, 0);
  const cols = b.widths.map((w) => (w / totalW) * CW);
  const norm = (x: string | Cell): Cell => (typeof x === 'string' ? { text: x } : x);

  const rowHeight = (cells: Cell[], bold: boolean) =>
    Math.max(...cells.map((cell, i) => wrap(cell.text, bold || cell.bold ? c.fb : c.f, size, cols[i] - pad * 2).length)) * lh + pad * 2 - 2;

  const drawRow = (cells: Cell[], kind: 'head' | 'body' | 'total') => {
    const bold = kind !== 'body';
    const h = rowHeight(cells, bold);
    let x = M;
    const yTop = c.y;
    if (kind === 'head') c.page.drawRectangle({ x: M, y: yTop - h, width: CW, height: h, color: NAVY });
    if (kind === 'total') c.page.drawRectangle({ x: M, y: yTop - h, width: CW, height: h, color: LIGHT });
    cells.forEach((cell, i) => {
      const font = bold || cell.bold ? c.fb : c.f;
      const color = kind === 'head' ? WHITE : kind === 'total' ? NAVY : TEXT;
      const lines = wrap(cell.text, font, size, cols[i] - pad * 2);
      lines.forEach((ln, li) => {
        const w = font.widthOfTextAtSize(ln, size);
        const tx = cell.align === 'right' ? x + cols[i] - pad - w : cell.align === 'center' ? x + (cols[i] - w) / 2 : x + pad;
        text(c, ln, tx, yTop - pad - size + 1 - li * lh, size, font, color);
      });
      x += cols[i];
    });
    // grade
    c.page.drawRectangle({ x: M, y: yTop - h, width: CW, height: h, borderColor: LINE, borderWidth: 0.6 });
    let gx = M;
    cols.slice(0, -1).forEach((w) => {
      gx += w;
      c.page.drawLine({ start: { x: gx, y: yTop }, end: { x: gx, y: yTop - h }, thickness: 0.6, color: LINE });
    });
    c.y -= h;
  };

  const header = b.header?.map((t, i) => ({
    text: t,
    align: (b.headerAlign?.[i] ?? (i === b.header!.length - 1 && b.header!.length > 1 ? 'right' : 'left')) as Align,
  }));
  const first = b.rows[0] ? b.rows[0].map(norm) : [];
  ensure(c, (header ? rowHeight(header, true) : 0) + (first.length ? rowHeight(first, false) : 0));
  if (header) drawRow(header, 'head');
  b.rows.forEach((r, ri) => {
    const cells = r.map(norm);
    const kind = ri >= b.rows.length - (b.totalRows ?? 0) ? 'total' : 'body';
    const h = rowHeight(cells, kind !== 'body');
    if (c.y - h < BOTTOM) {
      newPage(c);
      if (header) drawRow(header, 'head');
    }
    drawRow(cells, kind);
  });
  c.y -= 14;
}

function drawScatter(c: Ctx, b: Extract<Block, { type: 'scatter' }>) {
  const h = b.height ?? 250;
  const legH = b.legend?.length ? 18 : 0;
  ensure(c, h + legH + 10);
  const left = M + 40;
  const right = M + CW - 10;
  const top = c.y - 14;
  const bottom = c.y - h + 30;
  const x0 = b.xMin ?? 0;
  const y0 = b.yMin ?? 0;
  const X = (v: number) => left + ((Math.max(x0, Math.min(v, b.xMax)) - x0) / (b.xMax - x0)) * (right - left);
  const Y = (v: number) => bottom + ((Math.max(y0, Math.min(v, b.yMax)) - y0) / (b.yMax - y0)) * (top - bottom);
  const tick = (v: number) => `${Math.round(v * 1000) / 10}%`.replace('.', ',');
  const GRID = hex('E3E8EF');
  // grade fina, sólida, e os valores dos eixos
  for (let i = 0; i <= 4; i++) {
    const vx = x0 + ((b.xMax - x0) * i) / 4;
    const vy = y0 + ((b.yMax - y0) * i) / 4;
    c.page.drawLine({ start: { x: X(vx), y: bottom }, end: { x: X(vx), y: top }, thickness: 0.5, color: GRID });
    c.page.drawLine({ start: { x: left, y: Y(vy) }, end: { x: right, y: Y(vy) }, thickness: 0.5, color: GRID });
    const tx = tick(vx);
    text(c, tx, X(vx) - c.f.widthOfTextAtSize(tx, 7) / 2, bottom - 10, 7, c.f, MUTED);
    const ty = tick(vy);
    text(c, ty, left - 4 - c.f.widthOfTextAtSize(ty, 7), Y(vy) - 2.5, 7, c.f, MUTED);
  }
  c.page.drawLine({ start: { x: left, y: bottom }, end: { x: right, y: bottom }, thickness: 0.8, color: LINE });
  c.page.drawLine({ start: { x: left, y: bottom }, end: { x: left, y: top }, thickness: 0.8, color: LINE });
  // médias de cada um (dividem os quatro quadrantes)
  if (b.xRef != null) c.page.drawLine({ start: { x: X(b.xRef), y: bottom }, end: { x: X(b.xRef), y: top }, thickness: 0.9, color: MUTED });
  if (b.yRef != null) c.page.drawLine({ start: { x: left, y: Y(b.yRef) }, end: { x: right, y: Y(b.yRef) }, thickness: 0.9, color: MUTED });
  // linha de tendência
  if (b.trend) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 60; i++) {
      const vx = x0 + ((b.xMax - x0) * i) / 60;
      const vy = b.trend.a + b.trend.b * vx;
      if (vy >= y0 && vy <= b.yMax) pts.push([X(vx), Y(vy)]);
    }
    if (pts.length > 1)
      c.page.drawLine({
        start: { x: pts[0][0], y: pts[0][1] },
        end: { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] },
        thickness: 1,
        color: NAVY,
        opacity: 0.6,
      });
  }
  for (const p of b.points) c.page.drawCircle({ x: X(p.x), y: Y(p.y), size: 2.8, color: hex(p.color.replace('#', '')), borderColor: WHITE, borderWidth: 0.7 });
  text(c, b.xLabel, left + (right - left) / 2 - c.fb.widthOfTextAtSize(b.xLabel, 8) / 2, bottom - 22, 8, c.fb, TEXT);
  text(c, b.yLabel, left, top + 5, 8, c.fb, TEXT);
  c.y = bottom - 30;
  if (b.legend?.length) {
    let x = M;
    for (const l of b.legend) {
      const w = 11 + c.f.widthOfTextAtSize(l.label, 8) + 16;
      if (x > M && x + w > M + CW) {
        x = M;
        c.y -= 14;
      }
      c.page.drawCircle({ x: x + 4, y: c.y - 3, size: 3.2, color: hex(l.color.replace('#', '')) });
      text(c, l.label, x + 11, c.y - 6, 8, c.f, TEXT);
      x += w;
    }
    c.y -= legH;
  }
  c.y -= 8;
}

export async function buildPdf(
  docTitle: string,
  blocks: Block[],
  { paisagem = false, timbre }: { paisagem?: boolean; timbre?: Timbre } = {},
): Promise<Uint8Array> {
  pagina(paisagem);
  const doc = await PDFDocument.create();
  doc.setTitle(`${docTitle} - ${timbre?.nome || 'Ágil CM Soluções Integradas'}`);
  doc.setAuthor(timbre?.nome || 'Ágil CM Soluções Integradas');
  doc.setCreator(COMPANY_PROFILE.domain);
  const [f, fb, fi] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.HelveticaOblique),
  ]);
  let logo: PDFImage | null = null;
  if (!timbre)
    try {
      logo = await doc.embedPng(await loadBytes(LOGO_URL));
    } catch {
      logo = null; // sem logo o documento ainda é gerado
    }
  const c: Ctx = { doc, page: null as unknown as PDFPage, y: TOP, f, fb, fi, logo, docTitle, timbre };
  newPage(c);

  for (const b of blocks) {
    switch (b.type) {
      case 'date':
        drawParagraph(c, b.text, { align: 'right', size: 10, color: MUTED, gapAfter: 10 });
        break;
      case 'title':
        c.y -= 4;
        drawParagraph(c, b.text, { size: 18, font: fb, align: 'center', gapAfter: 14 });
        break;
      case 'heading': {
        ensure(c, 120);
        c.y -= 6;
        c.page.drawRectangle({ x: M, y: c.y - 13, width: 3, height: 13, color: BLUE });
        text(c, clean(b.text), M + 9, c.y - 11, 12, fb, NAVY);
        c.y -= 22;
        break;
      }
      case 'para':
        drawParagraph(c, b.text, {
          font: b.bold ? fb : f,
          size: b.size,
          indent: b.indent ? 28 : 0,
          color: b.color === 'muted' ? MUTED : TEXT,
          gapAfter: b.gapAfter,
        });
        break;
      case 'rich': {
        // linha curta com trechos em negrito (ex.: "Empresa: X")
        const size = 10.5;
        ensure(c, size * 1.5);
        let x = M;
        for (const part of b.parts) {
          const font = part.bold ? fb : f;
          const t = clean(part.text);
          text(c, t, x, c.y - size, size, font);
          x += font.widthOfTextAtSize(t, size);
        }
        c.y -= size * 1.5 + (b.gapAfter ?? 2);
        break;
      }
      case 'bullets':
        for (const it of b.items) {
          const size = 10;
          const lines = wrap(it, f, size, CW - 14);
          lines.forEach((ln, i) => {
            ensure(c, size * 1.5);
            if (i === 0) text(c, '•', M + 2, c.y - size, size, fb, BLUE);
            text(c, ln, M + 14, c.y - size, size, f);
            c.y -= size * 1.5;
          });
          c.y -= 2;
        }
        c.y -= 6;
        break;
      case 'note':
        drawParagraph(c, b.text, { size: 8, font: fi, color: MUTED, gapAfter: 10 });
        break;
      case 'table':
        drawTable(c, b);
        break;
      case 'scatter':
        drawScatter(c, b);
        break;
      case 'space':
        c.y -= b.h;
        break;
      case 'pagebreak':
        if (c.y < TOP) newPage(c);
        break;
      case 'signature':
        ensure(c, 110);
        drawParagraph(c, 'Desde já agradecemos a oportunidade e nos colocamos à disposição para quaisquer esclarecimentos.', { indent: 28, gapAfter: 8 });
        drawParagraph(c, 'Atenciosamente,', { indent: 28, gapAfter: 26 });
        c.page.drawLine({ start: { x: M + 28, y: c.y + 4 }, end: { x: M + 248, y: c.y + 4 }, thickness: 0.6, color: LINE });
        drawParagraph(c, b.name, { indent: 28, font: fb, gapAfter: 0 });
        drawParagraph(c, b.role, { indent: 28, gapAfter: 0 });
        drawParagraph(c, `Ágil CM Soluções Integradas · CNPJ ${COMPANY_PROFILE.cnpj}`, { indent: 28, size: 9, color: MUTED });
        break;
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    c.page = p;
    drawFooter(c, i + 1, pages.length);
  });
  return doc.save();
}
