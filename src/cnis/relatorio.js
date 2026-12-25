// Relatório: as páginas são desenhadas uma vez e valem para a tela (SVG) e para o PDF.
import { WB, WCH, WR } from './larguras.js';
import {
  $,
  B,
  D,
  E,
  FX,
  O,
  P2,
  PD,
  S0,
  W,
  a0,
  aU,
  avisos,
  backText,
  brl,
  brl0,
  calRows,
  dif,
  dirty,
  esc,
  fimText,
  fk,
  fl,
  heroLines,
  kfmt,
  lifeCells,
  limY,
  need,
  nice,
  nomeP,
  p1,
  payNote,
  pc,
  pendRows,
  ruleRows,
  ruleShapes,
  save,
  showN,
  showV,
  sms,
  tcOf,
  whyText,
  yearData,
  yr,
} from './tela.js';
import { KNOW, an, simulate } from '../lib/cnis/calculo.js';
import { repCalc, repSal } from './memoria.js';
import { cnpjGroups } from './extrato.js';

/* ---------- relatório: páginas A4 desenhadas uma vez e mostradas na tela (SVG) ou gravadas em PDF ---------- */
const WM = [WR, WB].map((w) => Object.fromEntries([...WCH].map((c, i) => [c, w[i]])));
const cl = (s) =>
    [
      ...String(s)
        .replace(/\u00a0/g, ' ')
        .replace(/−/g, '-'),
    ]
      .map((c) => (WM[0][c] === undefined ? (WM[0][c.normalize('NFD')[0]] === undefined ? '?' : c.normalize('NFD')[0]) : c))
      .join(''),
  tw = (s, z, b) => {
    let n = 0;
    for (const c of cl(s)) n += WM[b ? 1 : 0][c] ?? 556;
    return (n * z) / 1000;
  };
const C = {
  i: '#101418',
  g: '#55606d',
  l: '#dfe3e8',
  s: '#f4f6f8',
  k: '#ffd84a',
  w: '#fff3c4',
  law: '#d9541e',
  me: '#2f6fd0',
  p0: '#8697ab',
  c3: '#e6a700',
  kd: '#d9b52f',
};
function Pages() {
  const P = [],
    A4 = [595, 842],
    X = 48,
    R = 547,
    BT = 786;
  let o = null,
    y = 0;
  const q = {
    P,
    X,
    R,
    W: R - X,
    get y() {
      return y;
    },
    set y(v) {
      y = v;
    },
    add() {
      o = [];
      P.push(o);
      y = 56;
    },
    room(h, f) {
      if (y + h > BT) {
        q.add();
        if (f) f();
      }
    },
    rect(x, y, w, h, c, r = 0) {
      if (w > 0 && h > 0) o.push(['r', x, y, w, h, c, r]);
    },
    line(a, b, c, d, s, w = 0.6, k) {
      o.push(['l', a, b, c, d, s, w, k]);
    },
    poly(p, s, w) {
      o.push(['p', p, s, w]);
    },
    dot(x, y, r, c, s, w) {
      o.push(['c', x, y, r, c, s, w]);
    },
    text(s, x, y, { z = 10, b = 0, c = C.i, a = 'l' } = {}) {
      s = cl(s);
      const w = tw(s, z, b);
      o.push(['t', s, a === 'r' ? x - w : a === 'c' ? x - w / 2 : x, y, z, b ? 1 : 0, c, w]);
      return w;
    },
    /* parágrafo com **negrito**; devolve a linha de base seguinte */
    wrap(s, w, z, b) {
      const L = [];
      let l = [],
        n = 0,
        bo = !!b;
      for (const part of cl(s).split(/(\*\*)/)) {
        if (part === '**') {
          bo = !bo;
          continue;
        }
        for (const t of part.split(/(\s+)/)) {
          if (!t) continue;
          const sp = /^\s+$/.test(t),
            u = tw(sp ? ' ' : t, z, bo);
          if (sp) {
            if (l.length) {
              l.push([' ', bo, u]);
              n += u;
            }
            continue;
          }
          const j = l.length && !/^\s$/.test(l[l.length - 1][0]);
          if (n + u > w && l.length && !j) {
            L.push(l);
            l = [];
            n = 0;
          }
          l.push([t, bo, u]);
          n += u;
        }
      }
      if (l.length) L.push(l);
      return L;
    },
    runs(l, x, y, z, c) {
      let cur = null;
      const f = () => {
        if (cur && cur.t.trim()) q.text(cur.t.trimEnd(), cur.x, y, { z, b: cur.b, c });
        cur = null;
      };
      let px = x;
      for (const [t, b, u] of l) {
        if (!cur || cur.b !== b) {
          f();
          if (t !== ' ') cur = { t, b, x: px };
        } else cur.t += t;
        px += u;
      }
      f();
    },
    para(s, { x = X, w = R - X, z = 10.5, b = 0, c = C.i, lh = 1.45, gap = 6 } = {}) {
      const L = q.wrap(s, w, z, b);
      for (const l of L) {
        q.room(z * lh);
        q.runs(l, x, y, z, c);
        y += z * lh;
      }
      y += gap;
      return L.length;
    },
    h(s, z = 15, sp = 20, keep = 70) {
      if (y > 60) y += sp;
      q.room(keep);
      q.text(s, X, y, { z, b: 1 });
      y += z * 0.55 + 6;
    },
    table({ cols, rows, z = 9, pad = 4.4, hit = -1, mark = -1, bold = [], hz }) {
      const xs = [];
      let a = X;
      for (const c of cols) {
        xs.push(a);
        a += c.w;
      }
      const cw = (i) => cols[i].w - 8;
      const head = () => {
        const H = cols.map((c, i) => q.wrap(c.h || '', cw(i), hz || z - 0.7, 1)),
          n = Math.max(1, ...H.map((h) => h.length)),
          lz = hz || z - 0.7;
        H.forEach((h, i) =>
          h.forEach((l, j) => {
            const t = l
              .map((u) => u[0])
              .join('')
              .trim();
            q.text(t, cols[i].a === 'r' ? xs[i] + cols[i].w - 4 : xs[i] + 4, y + (n - h.length + j) * lz * 1.25, {
              z: lz,
              b: 1,
              c: C.g,
              a: cols[i].a,
            });
          }),
        );
        y += (n - 1) * lz * 1.25 + 5;
        q.line(X, y, R, y, C.i, 1.1);
        y += z + pad - 1;
      };
      head();
      rows.forEach((r, ri) => {
        const cs = r.map((t, i) => q.wrap(String(t ?? ''), cw(i), z, bold.includes(i) || ri === hit)),
          n = Math.max(1, ...cs.map((c) => c.length)),
          h = n * z * 1.28 + pad * 2 - z * 0.28;
        if (y - z - pad + 1 + h > BT) {
          q.add();
          y += 4;
          head();
        }
        const t = y - z - pad + 1.6;
        if (ri === hit || ri === mark) q.rect(X, t, R - X, h, ri === hit ? C.k : C.w);
        cs.forEach((c, i) =>
          c.forEach((l, j) => {
            const lw = l.reduce((s, u) => s + u[2], 0),
              tl = l[l.length - 1][0] === ' ' ? l[l.length - 1][2] : 0;
            q.runs(l, cols[i].a === 'r' ? xs[i] + cols[i].w - 4 - lw + tl : xs[i] + 4, y + j * z * 1.28, z, C.i);
          }),
        );
        q.line(X, t + h, R, t + h, C.l, 0.5);
        y += h;
      });
      y += 2;
    },
  };
  return q;
}
function buildRep() {
  const q = Pages(),
    { X, R, W: FW } = q,
    { e, x, h, now, kx } = W,
    H = heroLines(),
    y0 = yr(KNOW),
    nome = nomeP() || 'Segurado(a)',
    by = $('rBy').value.trim(),
    pay = W.pay,
    M = (a, b) => a.map((t) => t);
  /* 1. a resposta */
  q.add();
  q.text('Estudo de aposentadoria', X, 52, { z: 11, b: 1, c: C.g });
  let nz = 24;
  while (tw(nome, nz, 1) > FW) nz--;
  q.text(nome, X, 80, { z: nz, b: 1 });
  q.y = 98;
  q.para(
    [
      O.nasc !== null && 'Nascimento ' + new Date(O.nasc).toLocaleDateString('pt-BR', { timeZone: 'UTC' }),
      D.ident.emis && 'CNIS de ' + D.ident.emis,
      (by ? 'Elaborado por ' + by + ' em ' : 'Elaborado em ') + new Date().toLocaleDateString('pt-BR'),
      D.sample && 'exemplo com dados fictícios',
    ]
      .filter(Boolean)
      .join('  ·  '),
    { z: 9.5, c: C.g },
  );
  const t0 = q.y - 2,
    xr = X + 318,
    ls = q.wrap(H.ls, x && !e.nv ? 278 : FW - 40, 11.5),
    hh = 196;
  q.rect(X, t0, FW, hh, C.k, 8);
  q.text(H.lb, X + 20, t0 + 28, { z: 11.5, b: 1 });
  let bz = 38;
  while (tw(H.big, bz, 1) > (x ? 282 : FW - 40)) bz--;
  q.text(H.big, X + 20, t0 + 66, { z: bz, b: 1 });
  ls.forEach((l, i) => q.runs(l, X + 20, t0 + 88 + i * 16, 11.5, C.i));
  if (x) {
    q.line(xr - 10, t0 + 20, xr - 10, t0 + 112, C.kd, 1);
    q.text(now ? 'Receberia hoje, por mês' : 'Vai receber por mês', xr + 6, t0 + 28, { z: 10.5, b: 1 });
    q.text(e.nv ? 'a calcular' : brl0(x.vh), xr + 6, t0 + 61, { z: 30, b: 1 });
    if (!e.nv && !now) {
      q.text('em dinheiro de hoje', xr + 6, t0 + 78, { z: 9.5 });
      q.text(`${brl0(x.vn)} no valor da época`, xr + 6, t0 + 98, { z: 9.5 });
    }
  }
  {
    const L = lifeCells(),
      n = L.C.length,
      g = n > 45 ? 1 : 1.6,
      cw = (FW - 40 - (n - 1) * g) / n,
      cy = t0 + 146,
      ch = 22;
    q.text(L.p, X + 20, t0 + 136, { z: 11, b: 1 });
    q.text(`tem ${an(tcOf(e || {}, h))} de contribuição${now || !x ? '' : `; faltam ${dif(x.k - KNOW)}`}`, X + 26 + tw(L.p, 11, 1), t0 + 136, {
      z: 9.5,
    });
    L.C.forEach((c, i) => {
      const cx = X + 20 + i * (cw + g);
      q.rect(cx, cy, cw, ch, '#e9c53f');
      q.rect(cx, cy + ch * (1 - (c.a + c.f) / 12), cw, (ch * c.f) / 12, '#fff1b8');
      q.rect(cx, cy + ch * (1 - c.a / 12), cw, (ch * c.a) / 12, C.i);
    });
    q.text(String(L.y0), X + 20, cy + ch + 12, { z: 9, b: 1 });
    q.text(String(L.y1), R - 20, cy + ch + 12, { z: 9, b: 1, a: 'r' });
    const nx = X + 20 + (y0 - L.y0 + 0.5) * (cw + g);
    if (nx > X + 75 && nx < R - 75) q.text('hoje', nx, cy + ch + 12, { z: 9, b: 1, a: 'c' });
  }
  q.y = t0 + hh + 14;
  for (const a of avisos()) {
    q.y += 10;
    q.para(a, { z: 10 });
  }
  if (x) {
    q.h(now ? 'Por que já pode' : 'Por que ' + fl(x.k));
    q.y += 6;
    q.para(whyText(), { z: 10.5, gap: 8 });
    const r = e.pt || e.pg ? e : null;
    if (r) {
      const gh = 236;
      q.room(gh + 20);
      const g = ruleShapes(r, { x: X + 26, y: q.y + 8, w: FW - 34, h: gh - 30, lg: 17 }),
        bt = q.y + 8 + gh - 30;
      for (const t of g.ticks) {
        q.line(X + 26, t[0], R - 8, t[0], C.l, 0.6);
        q.text(t[1], X + 20, t[0] + 3, { z: 8.5, c: C.g, a: 'r' });
      }
      for (const t of g.xl) q.text(t[1], t[0], bt + 13, { z: 8.5, c: C.g, a: 'c' });
      q.poly(g.me, C.me, 2.2);
      q.poly(g.law, C.law, 2.2);
      for (const l of g.lab) q.text(l[2], l[0], l[1], { z: 8.5, b: 1, a: 'c' });
      if (g.hit) {
        q.dot(g.hit.x, g.hit.y, 6, C.k, C.i, 1.8);
        q.text(g.hit.t, Math.min(R - 8, g.hit.x + 8), g.hit.y - 12, { z: 10, b: 1, a: 'r' });
      }
      q.y = bt + 30;
      q.rect(X + 26, q.y - 6, 14, 3, C.law);
      let lx = X + 45 + q.text(r.pt ? 'pontos que a lei pede no ano' : 'idade que a lei pede no ano', X + 45, q.y - 2, { z: 9 });
      q.rect(lx + 16, q.y - 6, 14, 3, C.me);
      q.text(r.pt ? 'pontos da pessoa (idade + contribuição)' : 'idade da pessoa', lx + 35, q.y - 2, { z: 9 });
      q.y += 20;
      const K = calRows(r).slice(-10),
        lw = 66,
        cw = (FW - lw) / K.length,
        rows = [
          ['', ...K.map((c) => String(c.y))],
          ['A lei pede', ...K.map((c) => showN(r, c.n))],
          [now ? 'Tem' : 'Terá', ...K.map((c) => showV(r, c.h))],
          ['Falta', ...K.map((c) => (c.hit ? 'pode' : c.f ? (r.pt ? p1(c.f + 0.0999) : aU(c.f)) : '-'))],
        ];
      q.room(74);
      const ty = q.y - 11;
      K.forEach((c, i) => {
        if (c.hit) q.rect(X + lw + i * cw, ty, cw, 70, C.k);
      });
      rows.forEach((rw, j) => {
        rw.forEach((t, i) =>
          q.text(t, i ? X + lw + (i - 0.5) * cw : X, q.y, { z: cw < 44 && i ? 8.5 : 9.5, b: j < 2 || !i, c: j ? C.i : C.g, a: i ? 'c' : 'l' }),
        );
        q.line(X, q.y + 5.5, R, q.y + 5.5, j ? C.l : C.i, j ? 0.5 : 1.1);
        q.y += 17.5;
      });
    } else {
      const T = tcOf(e, h),
        tc = e.tc(),
        id = e.id_(yr(kx));
      for (const [l, a, n] of [id && ['Idade', h.a, id], ['Contribuição', T, tc]].filter(Boolean)) {
        q.room(30);
        q.text(l, X, q.y, { z: 10.5, b: 1 });
        q.rect(X + 90, q.y - 10, 260, 12, C.l, 3);
        q.rect(X + 90, q.y - 10, 260 * Math.min(1, a / n), 12, C.me, 3);
        q.text(`${a0(a)} de ${a0(Math.ceil(n * 12 - 1e-6) / 12)}`, X + 362, q.y, { z: 10.5 });
        q.y += 24;
      }
    }
  }
  /* todas as regras: na 1ª página se couber, senão junto do histórico */
  const RR = ruleRows(),
    rl = () => {
      q.h('Todas as regras', 15, 16, 90);
      q.y += 8;
      q.table({
        z: 9,
        pad: 3.4,
        mark: x ? 0 : -1,
        bold: [0, 3],
        cols: [
          { h: 'Regra', w: 112 },
          { h: `Pede hoje, em ${y0}`, w: 130 },
          { h: 'Vai pedir na data', w: 130 },
          { h: 'Pode em', w: 55 },
          { h: 'Recebe, hoje', w: 72, a: 'r' },
        ],
        rows: RR.map((r) => [r.r.nome, r.hoje.join(' e '), r.data.join(' e '), r.em, r.v === null ? '-' : typeof r.v === 'string' ? r.v : brl0(r.v)]),
      });
    };
  let rd = q.y + 70 + RR.length * 32 < 786;
  if (rd) rl();
  /* 2. quanto paga */
  q.add();
  q.text('Quanto paga de INSS', X, q.y + 4, { z: 22, b: 1 });
  q.y += 30;
  const tri =
    now || !x
      ? [['Já pagou até hoje', pay.ph, pay.pn]]
      : [
          ['Já pagou até hoje', pay.ph, pay.pn],
          [`Ainda vai pagar, até ${fk(kx)}`, pay.fh, pay.fn],
          ['Total da vida', pay.th, pay.tn],
        ];
  tri.forEach((t, i) => {
    const tx = X + (i * FW) / 3;
    if (i) q.line(tx - 10, q.y - 6, tx - 10, q.y + 48, C.l, 0.8);
    q.text(t[0], tx, q.y + 4, { z: 9.5, b: 1 });
    q.text(brl0(t[1]), tx, q.y + 28, { z: 21, b: 1 });
    q.text(`${brl0(t[2])} em valores da época`, tx, q.y + 43, { z: 8.5, c: C.g });
  });
  q.y += 66;
  q.para([backText() && `**${backText()}**`, 'Valores grandes em dinheiro de hoje.', payNote()].filter(Boolean).join(' '), {
    z: 9.5,
    c: C.i,
    gap: 8,
  });
  {
    const Y = pay.Y,
      gh = 130,
      top0 = q.y + 4,
      mx = Math.max(1, ...Y.map((z) => z.ph + z.fh)),
      st = nice(mx),
      tp = Math.ceil(mx / st) * st,
      gx = X + 38,
      gw = R - gx,
      cw = gw / Y.length,
      bw = Math.min(16, cw * 0.76),
      yy = (v) => top0 + gh - (v / tp) * gh;
    for (let v = 0; v <= tp + 1; v += st) {
      q.line(gx, yy(v), R, yy(v), v ? C.l : C.g, 0.6);
      q.text(kfmt(v), gx - 6, yy(v) + 3, { z: 8.5, c: C.g, a: 'r' });
    }
    const sp = [1, 2, 5, 10].find((z) => (Y.length / z) * 30 <= gw) || 10;
    Y.forEach((z, i) => {
      const bx = gx + cw * i + (cw - bw) / 2,
        a = (z.ph / tp) * gh,
        b = (z.fh / tp) * gh;
      q.rect(bx, top0 + gh - a, bw, a, C.p0);
      q.rect(bx, top0 + gh - a - b, bw, b, C.me);
      if (z.y % sp === 0 || sp === 1) q.text(String(z.y), gx + cw * (i + 0.5), top0 + gh + 12, { z: 8.5, c: C.g, a: 'c' });
    });
    q.y = top0 + gh + 30;
    q.rect(gx, q.y - 7, 9, 9, C.p0);
    let lx = gx + 14 + q.text('já pagou no ano', gx + 14, q.y, { z: 9 });
    if (!now) {
      q.rect(lx + 14, q.y - 7, 9, 9, C.me);
      q.text('vai pagar no ano, em dinheiro de hoje', lx + 28, q.y, { z: 9 });
    }
  }
  if (!now) {
    const A = yearData(),
      r = A.r,
      wg = O.mode === 'clt' ? 'Salário' : 'Base',
      yl = r ? limY(r) : 0,
      Y = A.Y;
    q.h('Ano a ano, em valores da época', 13, 22, 120);
    q.y += 8;
    const ix = Y.findIndex((z) => x && z.y === yr(kx)),
      lm = Y.findIndex((z) => z.y === yl && y0 < yl);
    const cols = [
      { h: 'Ano', w: 38 },
      { h: 'Idade', w: 48 },
      ...(r
        ? [
            { h: r.pt ? 'Pontos: tem' : 'Contribuição', w: 55, a: 'r' },
            { h: r.pt ? 'Pontos: a lei pede' : 'Idade que a lei pede', w: 58, a: 'r' },
          ]
        : [{ h: 'Contribuição', w: 55, a: 'r' }]),
      { h: 'Salário mínimo', w: 62, a: 'r' },
      { h: wg, w: 58, a: 'r' },
      { h: 'INSS por mês', w: 58, a: 'r' },
      { h: 'INSS no ano', w: 60, a: 'r' },
      { h: 'Pagou, somado', w: 62, a: 'r' },
    ];
    if (!r) cols[1].w += 58;
    q.table({
      cols,
      hit: ix,
      mark: lm,
      z: 8.8,
      pad: Y.length <= 24 ? 2.5 : 3,
      bold: [0, cols.length - 3],
      rows: Y.map((z) => [
        z.y,
        a0(z.q.a),
        ...(r ? [r.pt ? p1(z.q.a + z.q.T) : a0(z.q.T), showN(r, need(r, z.y))] : [a0(z.q.T)]),
        brl0(z.q.sm),
        brl0(z.q.sal),
        brl(z.q.ct),
        z.n ? brl0(z.n) : '-',
        brl0(z.an),
      ]),
    });
    if (lm >= 0) {
      q.y -= 2;
      q.para(
        `Em amarelo-claro, ${yl}: o ano em que ${r.pt ? 'os pontos param de subir' : 'a idade para de subir'}. Em amarelo, o ano da aposentadoria.`,
        { z: 8.8, c: C.g },
      );
    }
  }
  /* 3. fechamento */
  if (now) q.y += 34;
  else q.add();
  q.text(now ? 'Quanto vale a aposentadoria' : 'No fim das contas', X, q.y + 4, { z: 22, b: 1 });
  q.y += 32;
  const Q = W.fim;
  if (Q) {
    const mn = O.mode === 'mei' || O.mode === 's11',
      wg = O.mode === 'clt' ? 'Salário' : 'Base da guia';
    if (!now) {
      q.text(`Em ${fk(kx)},`, X + 375, q.y, { z: 9.5, b: 1, c: C.g, a: 'r' });
      q.text(`Em ${fk(kx)},`, R - 8, q.y, { z: 9.5, b: 1, c: C.g, a: 'r' });
      q.y += 12;
      const v = [
          ['', 'Hoje', 'valor na época', 'dinheiro de hoje'],
          ['Salário mínimo', brl0(Q.sm0), brl0(Q.smn), brl0(Q.smh)],
          [wg, brl0(Q.sal0), brl0(Q.saln), brl0(Q.salh)],
          ['Aposentadoria', '', Q.nv ? 'a calcular' : brl0(Q.vn), Q.nv ? 'a calcular' : brl0(Q.vh)],
        ],
        s2 = [null, null, [sms(Q.m0), sms(Q.m1), ''], ['', Q.nv ? '' : sms(Q.mv), '']],
        cx = [X + 8, X + 235, X + 375, R - 8];
      v.forEach((rw, j) => {
        if (mn && j === 2) return;
        const rh = j ? (j === 1 ? 34 : 44) : 20;
        if (j === 3) q.rect(X, q.y - 14, FW, rh, C.k);
        rw.forEach((t, i) => {
          q.text(t, cx[i], q.y + (j ? 6 : 0), { z: j ? (i ? 17 : 12) : 9.5, b: 1, c: j ? C.i : C.g, a: i ? 'r' : 'l' });
          if (j && i && s2[j] && s2[j][i - 1]) q.text(s2[j][i - 1], cx[i], q.y + 20, { z: 9, c: C.i, a: 'r' });
        });
        q.line(X, q.y - 14 + rh, R, q.y - 14 + rh, j ? C.l : C.i, j ? 0.6 : 1.1);
        q.y += rh;
      });
      q.y += 16;
    }
    q.h('Tudo em dinheiro de hoje', 12.5, 8);
    q.y += 6;
    const bars = [
        ['Salário mínimo de hoje', Q.sm0, C.p0],
        ...(mn ? [] : [[wg + ' de hoje', Q.sal0, C.me]]),
        ...(now ? [] : [[`Salário mínimo em ${yr(kx)}`, Q.smh, C.p0], ...(mn ? [] : [[`${wg} em ${yr(kx)}`, Q.salh, C.me]])]),
        ...(Q.nv ? [] : [[now ? 'Aposentadoria hoje' : `Aposentadoria em ${yr(kx)}`, Q.vh, C.c3]]),
      ],
      mx = Math.max(...bars.map((b) => b[1]));
    for (const b of bars) {
      q.text(b[0], X, q.y, { z: 10 });
      q.rect(X + 148, q.y - 12, (b[1] / mx) * 285, 16, b[2], 2);
      q.text(brl0(b[1]), X + 155 + (b[1] / mx) * 285, q.y, { z: 10.5, b: 1 });
      q.y += 23;
    }
    q.y += 16;
    for (const t of fimText()) {
      q.room(44);
      q.text(t[0], X, q.y, { z: 11, b: 1 });
      q.para(t[1], { x: X + 128, w: FW - 128, z: 11, gap: 12 });
    }
  }
  repCalc(q);
  if (PD.n || B.miss.length) {
    q.add();
    q.text('O que acertar no CNIS', X, q.y + 4, { z: 22, b: 1 });
    q.y += 34;
    q.table({
      z: 9,
      pad: 3.6,
      bold: [3],
      cols: [
        { h: 'Mês', w: 140 },
        { h: 'Problema', w: 142 },
        { h: 'Como resolver', w: 149 },
        { h: 'Custo', w: 68, a: 'r' },
      ],
      rows: pendRows().map((p) => [p.m + (p.n > 1 && / a /.test(p.m) ? ` (${p.n} meses)` : ''), p.t, p.g, p.c ? brl(p.c) : 'sem custo']),
    });
    const z = S0 && S0.early && S0.res[S0.early.id];
    q.y += 2;
    if (PD.n && x)
      q.para(
        `Custo total estimado: **${brl(PD.total)}**, com juros até hoje. ${O.mei ? (!z ? 'Sem o acerto, nenhuma regra é cumprida.' : z.k > x.k && !now ? `Este estudo já conta com o acerto. Sem ele, a primeira data passa para **${fl(z.k)}**.` : 'O acerto não muda a primeira data.') : 'Este estudo não conta com o acerto.'}`,
        { z: 10 },
      );
    if (FX && x && !now) {
      if (O.fix) q.para(`Este estudo já conta com a correção dos ${FX.n} meses sem remuneração.`, { z: 10 });
      else {
        const f = simulate(FX.b, O, true),
          k = f.early && f.res[f.early.id].k;
        if (k && k < x.k)
          q.para(`Se a empresa corrigir ${FX.n === 1 ? 'o mês' : `os ${FX.n} meses`} sem remuneração, a primeira data cai para **${fl(k)}**.`, {
            z: 10,
          });
      }
    }
  }
  if (!PD.n && !B.miss.length && q.y > 430) {
    q.add();
    q.y -= 4;
  }
  if (!rd) rl();
  const G = cnpjGroups();
  q.h('Onde contribuiu', 15, 16, 90);
  q.y += 8;
  q.table({
    z: 9,
    pad: 3.4,
    cols: [
      { h: 'Empresa ou fonte', w: 206 },
      { h: 'CNPJ', w: 104 },
      { h: 'Período', w: 98 },
      { h: 'Meses', w: 36, a: 'r' },
      { h: 'Total', w: 55, a: 'r' },
    ],
    rows: G.map((g) => [g.nome, g.doc || 'sem CNPJ', `${g.c0} a ${g.c1}`, g.comps, Math.round(g.total).toLocaleString('pt-BR')]),
  });
  q.h('Como a conta foi feita', 12.5, 14, 80);
  q.y += 5;
  q.para(
    `Regras da Emenda Constitucional 103/2019 vigentes em dezembro de 2026, para ${O.sx === 'F' ? 'mulher' : 'homem'}${O.prof ? ', com regras de professor(a)' : ''}. ${O.mode === 'clt' ? `Salário de ${brl(O.sal)} subindo ${pc(O.g)} ao ano, ` : ''}${O.mode === 'clt' ? 'salário' : 'Salário'} mínimo de ${brl0(E.sm(KNOW + 1))} em ${y0 + 1} subindo ${pc(O.smg)} ao ano e inflação de ${pc(O.inf)}. Contribuição em todos os meses até a aposentadoria. A média usa todos os salários desde 07/1994, corrigidos, e descarta os que a reduzem quando a lei permite. O teto e as faixas de desconto de 2027 em diante são estimados pela inflação.${!O.prof && D.vinc.some((v) => v.vind.includes('IVIN-JORN-DIFERENCIADA')) ? ' Um vínculo tem jornada diferenciada: se for de professor(a) da educação básica, a data pode ser anterior.' : ''} É uma estimativa: confirme no Meu INSS antes de pedir o benefício ou pagar guias.`,
    { z: 9, c: C.g },
  );
  repSal(q);
  const N = q.P.length;
  q.P.forEach((p, i) => {
    const a = [];
    const t = (s, xx, al) => {
      const w = tw(s, 8.5, 0);
      a.push(['t', cl(s), al ? xx - w : xx, 816, 8.5, 0, C.g, w]);
    };
    t(nome, X);
    t(`Página ${i + 1} de ${N}`, R, 1);
    p.push(['l', X, 802, R, 802, C.l, 0.6], ...a);
  });
  return { P: q.P, nome };
}
const svgPage = (p, i, n) =>
  `<svg viewBox="0 0 595 842" role="img" aria-label="Página ${i + 1} de ${n} do relatório" xmlns="http://www.w3.org/2000/svg"><rect width="595" height="842" fill="#fff"/>${p
    .map((o) => {
      const f = (v) => +v.toFixed(2);
      switch (o[0]) {
        case 'r':
          return `<rect x="${f(o[1])}" y="${f(o[2])}" width="${f(o[3])}" height="${f(o[4])}" fill="${o[5]}"${o[6] ? ` rx="${o[6]}"` : ''}/>`;
        case 'l':
          return `<line x1="${f(o[1])}" y1="${f(o[2])}" x2="${f(o[3])}" y2="${f(o[4])}" stroke="${o[5]}" stroke-width="${o[6]}"/>`;
        case 'p':
          return `<path d="${P2(o[1])}" fill="none" stroke="${o[2]}" stroke-width="${o[3]}" stroke-linejoin="round"/>`;
        case 'c':
          return `<circle cx="${f(o[1])}" cy="${f(o[2])}" r="${o[3]}" fill="${o[4]}" stroke="${o[5]}" stroke-width="${o[6]}"/>`;
        case 't':
          return `<text x="${f(o[2])}" y="${f(o[3])}" font-size="${o[4]}"${o[5] ? ' font-weight="700"' : ''} fill="${o[6]}" textLength="${f(o[7])}" lengthAdjust="spacingAndGlyphs">${esc(o[1])}</text>`;
      }
    })
    .join('')}</svg>`;
let REP = null;
function renderRel() {
  REP = buildRep();
  $('pgs').innerHTML = REP.P.map((p, i) => svgPage(p, i, REP.P.length)).join('');
}
let libs = null;
const pdfLib = () =>
  (libs ??= import('pdf-lib').catch((e) => {
    libs = null;
    throw e;
  }));
/* as mesmas formas da tela, gravadas em PDF; o caminho SVG do pdf-lib já usa a origem no alto da página */
async function buildPDF(R) {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib(),
    d = await PDFDocument.create(),
    F = [await d.embedFont(StandardFonts.Helvetica), await d.embedFont(StandardFonts.HelveticaBold)],
    H = 842,
    O = { x: 0, y: H },
    cor = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
  d.setTitle('Estudo de aposentadoria - ' + R.nome);
  d.setCreator('Ágil CM');
  for (const p of R.P) {
    const g = d.addPage([595, H]);
    for (const o of p)
      switch (o[0]) {
        case 'r': {
          const [, x, y, w, h, c, r0] = o,
            r = Math.min(r0 || 0, w / 2, h / 2);
          if (r)
            g.drawSvgPath(
              `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`,
              { ...O, color: cor(c) },
            );
          else g.drawRectangle({ x, y: H - y - h, width: w, height: h, color: cor(c) });
          break;
        }
        case 'l':
          g.drawLine({ start: { x: o[1], y: H - o[2] }, end: { x: o[3], y: H - o[4] }, thickness: o[6], color: cor(o[5]) });
          break;
        case 'p':
          g.drawSvgPath(P2(o[1]), { ...O, borderColor: cor(o[2]), borderWidth: o[3] });
          break;
        case 'c':
          g.drawCircle({ x: o[1], y: H - o[2], size: o[3], color: cor(o[4]), borderColor: cor(o[5]), borderWidth: o[6] });
          break;
        case 't':
          g.drawText(o[1], { x: o[2], y: H - o[3], size: o[4], font: F[o[5] ? 1 : 0], color: cor(o[6]) });
      }
  }
  return d.save();
}
const fname = () =>
  ('Estudo de aposentadoria' + (D.ident.nome ? ' - ' + nomeP() : ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim() + '.pdf';
const relSt = (t, e) => {
  const s = $('rSt');
  s.textContent = t;
  s.className = e ? 'err' : '';
};
async function makePDF() {
  if (!REP || dirty.has('relatorio')) {
    dirty.delete('relatorio');
    renderRel();
  }
  const b = $('rPdf');
  b.disabled = true;
  relSt('Gerando o PDF…');
  try {
    save(fname(), await buildPDF(REP), 'application/pdf');
    relSt('PDF baixado. Ele fica na pasta de downloads.');
  } catch (e) {
    relSt('Não consegui gerar o PDF (' + ((e && e.message) || e) + '). Use "Copiar resumo".', true);
  } finally {
    b.disabled = false;
  }
}

export { C, REP, makePDF, pdfLib, renderRel };
