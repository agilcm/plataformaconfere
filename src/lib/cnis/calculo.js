// Regras da aposentadoria (EC 103/2019), média dos salários, INSS pago, pendências e memória de cálculo.
// Tabelas que mudam: INPCM e SELIC (todo mês), SMT e TTT (todo janeiro).
import { isLC, toDate } from './leitura.js';

/* ---------- tabelas oficiais ---------- */
/* Fatores da Portaria MPS 78/2006 (base mar/2006), de jul/1994 a fev/2006; depois INPC mensal (IBGE) até nov/2026 */
const FT = {
  1994: [3.972202, 3.744534, 3.550668, 3.49785, 3.433978, 3.325243],
  1995: [3.253981, 3.200532, 3.169157, 3.125093, 3.066222, 2.989394, 2.93596, 2.865469, 2.836537, 2.803733, 2.765023, 2.723892],
  1996: [2.679677, 2.641117, 2.622497, 2.614914, 2.596737, 2.553832, 2.523051, 2.495846, 2.495747, 2.492506, 2.487035, 2.480091],
  1997: [2.458456, 2.420217, 2.410094, 2.382458, 2.368484, 2.3614, 2.344985, 2.342876, 2.342876, 2.329134, 2.321242, 2.302134],
  1998: [2.286358, 2.266414, 2.265961, 2.260761, 2.260761, 2.255573, 2.249275, 2.249275, 2.249275, 2.249275, 2.249275, 2.249275],
  1999: [2.227446, 2.202122, 2.108504, 2.067566, 2.066946, 2.066946, 2.046076, 2.014053, 1.985267, 1.956506, 1.920214, 1.872831],
  2000: [1.850075, 1.831395, 1.827922, 1.824638, 1.822269, 1.810141, 1.793462, 1.753825, 1.722476, 1.710673, 1.704366, 1.697745],
  2001: [1.68494, 1.676724, 1.671042, 1.65778, 1.639256, 1.632075, 1.60859, 1.582946, 1.568827, 1.562888, 1.54055, 1.52893],
  2002: [1.526183, 1.523288, 1.520551, 1.518881, 1.508322, 1.491764, 1.466251, 1.436797, 1.40367, 1.367566, 1.312318, 1.239907],
  2003: [1.20731, 1.181668, 1.163173, 1.14418, 1.139508, 1.147194, 1.155281, 1.157596, 1.150463, 1.138509, 1.133521, 1.128107],
  2004: [1.121378, 1.112478, 1.108157, 1.101876, 1.097377, 1.093005, 1.087567, 1.079685, 1.074314, 1.07249, 1.07067, 1.06598],
  2005: [1.056891, 1.0509, 1.046297, 1.038714, 1.029347, 1.022192, 1.023317, 1.023011, 1.023011, 1.021478, 1.015588, 1.010133],
  2006: [1.006109, 1.0023],
};
const INPCM = {
  2006: [0.38, 0.23, 0.27, 0.12, 0.13, -0.07, 0.11, -0.02, 0.16, 0.43, 0.42, 0.62],
  2007: [0.49, 0.42, 0.44, 0.26, 0.26, 0.31, 0.32, 0.59, 0.25, 0.3, 0.43, 0.97],
  2008: [0.69, 0.48, 0.51, 0.64, 0.96, 0.91, 0.58, 0.21, 0.15, 0.5, 0.38, 0.29],
  2009: [0.64, 0.31, 0.2, 0.55, 0.6, 0.42, 0.23, 0.08, 0.16, 0.24, 0.37, 0.24],
  2010: [0.88, 0.7, 0.71, 0.73, 0.43, -0.11, -0.07, -0.07, 0.54, 0.92, 1.03, 0.6],
  2011: [0.94, 0.54, 0.66, 0.72, 0.57, 0.22, 0, 0.42, 0.45, 0.32, 0.57, 0.51],
  2012: [0.51, 0.39, 0.18, 0.64, 0.55, 0.26, 0.43, 0.45, 0.63, 0.71, 0.54, 0.74],
  2013: [0.92, 0.52, 0.6, 0.59, 0.35, 0.28, -0.13, 0.16, 0.27, 0.61, 0.54, 0.72],
  2014: [0.63, 0.64, 0.82, 0.78, 0.6, 0.26, 0.13, 0.18, 0.49, 0.38, 0.53, 0.62],
  2015: [1.48, 1.16, 1.51, 0.71, 0.99, 0.77, 0.58, 0.25, 0.51, 0.77, 1.11, 0.9],
  2016: [1.51, 0.95, 0.44, 0.64, 0.98, 0.47, 0.64, 0.31, 0.08, 0.17, 0.07, 0.14],
  2017: [0.42, 0.24, 0.32, 0.08, 0.36, -0.3, 0.17, -0.03, -0.02, 0.37, 0.18, 0.26],
  2018: [0.23, 0.18, 0.07, 0.21, 0.43, 1.43, 0.25, 0, 0.3, 0.4, -0.25, 0.14],
  2019: [0.36, 0.54, 0.77, 0.6, 0.15, 0.01, 0.1, 0.12, -0.05, 0.04, 0.54, 1.22],
  2020: [0.19, 0.17, 0.18, -0.23, -0.25, 0.3, 0.44, 0.36, 0.87, 0.89, 0.95, 1.46],
  2021: [0.27, 0.82, 0.86, 0.38, 0.96, 0.6, 1.02, 0.88, 1.2, 1.16, 0.84, 0.73],
  2022: [0.67, 1, 1.71, 1.04, 0.45, 0.62, -0.6, -0.31, -0.32, 0.47, 0.38, 0.69],
  2023: [0.46, 0.77, 0.64, 0.53, 0.36, -0.1, -0.09, 0.2, 0.11, 0.12, 0.1, 0.55],
  2024: [0.57, 0.81, 0.19, 0.37, 0.46, 0.25, 0.26, -0.14, 0.48, 0.61, 0.33, 0.48],
  2025: [0, 1.48, 0.51, 0.48, 0.35, 0.23, 0.21, -0.21, 0.52, 0.03, 0.03, 0.21],
  2026: [0.39, 0.56, 0.91, 0.81, 0.65, 0.14, -0.01, -0.32, 0.82, 0.22, 0.41],
};
const SELIC = {
  2015: [0, 0, 0, 0, 0, 0, 1.18, 1.11, 1.11, 1.11, 1.06, 1.16],
  2016: [1.06, 1, 1.16, 1.06, 1.11, 1.16, 1.11, 1.22, 1.11, 1.05, 1.04, 1.12],
  2017: [1.09, 0.87, 1.05, 0.79, 0.93, 0.81, 0.8, 0.8, 0.64, 0.64, 0.57, 0.54],
  2018: [0.58, 0.47, 0.53, 0.52, 0.52, 0.52, 0.54, 0.57, 0.47, 0.54, 0.49, 0.49],
  2019: [0.54, 0.49, 0.47, 0.52, 0.54, 0.47, 0.57, 0.5, 0.46, 0.48, 0.38, 0.37],
  2020: [0.38, 0.29, 0.34, 0.28, 0.24, 0.21, 0.19, 0.16, 0.16, 0.16, 0.15, 0.16],
  2021: [0.15, 0.13, 0.2, 0.21, 0.27, 0.31, 0.36, 0.43, 0.44, 0.49, 0.59, 0.77],
  2022: [0.73, 0.76, 0.93, 0.83, 1.03, 1.02, 1.03, 1.17, 1.07, 1.02, 1.02, 1.12],
  2023: [1.12, 0.92, 1.17, 0.92, 1.12, 1.07, 1.07, 1.14, 0.97, 1, 0.92, 0.89],
  2024: [0.97, 0.8, 0.83, 0.89, 0.83, 0.79, 0.91, 0.87, 0.84, 0.93, 0.79, 0.93],
  2025: [1.01, 0.99, 0.96, 1.06, 1.14, 1.1, 1.28, 1.16, 1.22, 1.28, 1.05, 1.22],
  2026: [1.16, 1, 1.21, 1.09, 1.07, 1.12, 1.22, 1.09, 1.08, 1.07, 0.97],
};
const KM = (y, m) => y * 12 + m - 1;
const SMT = [
  [KM(1994, 7), 64.79],
  [KM(1994, 9), 70],
  [KM(1995, 5), 100],
  [KM(1996, 5), 112],
  [KM(1997, 5), 120],
  [KM(1998, 5), 130],
  [KM(1999, 5), 136],
  [KM(2000, 4), 151],
  [KM(2001, 4), 180],
  [KM(2002, 4), 200],
  [KM(2003, 4), 240],
  [KM(2004, 5), 260],
  [KM(2005, 5), 300],
  [KM(2006, 4), 350],
  [KM(2007, 4), 380],
  [KM(2008, 3), 415],
  [KM(2009, 2), 465],
  [KM(2010, 1), 510],
  [KM(2011, 1), 540],
  [KM(2011, 3), 545],
  [KM(2012, 1), 622],
  [KM(2013, 1), 678],
  [KM(2014, 1), 724],
  [KM(2015, 1), 788],
  [KM(2016, 1), 880],
  [KM(2017, 1), 937],
  [KM(2018, 1), 954],
  [KM(2019, 1), 998],
  [KM(2020, 1), 1039],
  [KM(2020, 2), 1045],
  [KM(2021, 1), 1100],
  [KM(2022, 1), 1212],
  [KM(2023, 1), 1302],
  [KM(2023, 5), 1320],
  [KM(2024, 1), 1412],
  [KM(2025, 1), 1518],
  [KM(2026, 1), 1621],
  [KM(2027, 1), 1743],
];
const TTT = [
  [KM(1994, 7), 582.86],
  [KM(1995, 5), 832.66],
  [KM(1996, 5), 957.56],
  [KM(1997, 6), 1031.87],
  [KM(1998, 6), 1081.5],
  [KM(1998, 12), 1200],
  [KM(1999, 6), 1255.32],
  [KM(2000, 6), 1328.25],
  [KM(2001, 6), 1430],
  [KM(2002, 6), 1561.56],
  [KM(2003, 6), 1869.34],
  [KM(2004, 1), 2400],
  [KM(2004, 5), 2508.72],
  [KM(2005, 5), 2668.15],
  [KM(2006, 4), 2801.56],
  [KM(2006, 8), 2801.82],
  [KM(2007, 4), 2894.28],
  [KM(2008, 3), 3038.99],
  [KM(2009, 2), 3218.9],
  [KM(2010, 1), 3467.4],
  [KM(2011, 1), 3691.74],
  [KM(2012, 1), 3916.2],
  [KM(2013, 1), 4159],
  [KM(2014, 1), 4390.24],
  [KM(2015, 1), 4663.75],
  [KM(2016, 1), 5189.82],
  [KM(2017, 1), 5531.31],
  [KM(2018, 1), 5645.8],
  [KM(2019, 1), 5839.45],
  [KM(2020, 1), 6101.06],
  [KM(2021, 1), 6433.57],
  [KM(2022, 1), 7087.22],
  [KM(2023, 1), 7507.49],
  [KM(2024, 1), 7786.02],
  [KM(2025, 1), 8157.41],
  [KM(2026, 1), 8475.55],
];
const K94 = KM(1994, 7),
  KB = KM(2006, 3),
  KNOW = Math.max(
    KM(2026, 12),
    (() => {
      const d = new Date();
      return d.getFullYear() * 12 + d.getMonth();
    })(),
  ),
  KEC = KM(2019, 11);
const step = (T, k) => {
  let v = T[0][1];
  for (const [a, b] of T) {
    if (a <= k) v = b;
    else break;
  }
  return v;
};
/* cenário econômico: L = nível de preços; fator de correção do mês j até o mês k = L(k)/L(j) */
function economy(p) {
  const inf = p.inf / 100,
    sg = p.smg / 100,
    N = 12 * 110,
    L = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const k = K94 + i,
      y = Math.floor(k / 12),
      m = k % 12;
    if (k < KB) L[i] = 1 / (y === 1994 ? FT[1994][m - 6] : FT[y][m]);
    else if (k === KB) L[i] = 1;
    else {
      const j = k - 1,
        jy = Math.floor(j / 12),
        v = INPCM[jy]?.[j % 12];
      L[i] = L[i - 1] * (v === undefined ? Math.pow(1 + inf, 1 / 12) : 1 + v / 100);
    }
  }
  const lv = (k) => L[Math.max(0, Math.min(N - 1, k - K94))];
  const t27 = (8475.55 * lv(KM(2027, 1))) / lv(KM(2026, 1));
  const sm = (k) => {
    const y = Math.floor(k / 12);
    return y <= 2027 ? step(SMT, k) : 1743 * Math.pow(1 + sg, y - 2027);
  };
  const teto = (k) => {
    const y = Math.floor(k / 12);
    return y <= 2026 ? (k < K94 ? Infinity : step(TTT, k)) : t27 * Math.pow(1 + inf, y - 2027);
  };
  const real = (v, k) => (v * lv(KNOW)) / lv(k);
  /* desconto do empregado: 7,5/9/12/14% progressivo; 1ª faixa no mínimo, demais pelo INPC como o teto */
  const clt = (s, k) => {
    const r = teto(k) / 8475.55,
      f = [sm(k), 2902.84 * r, 4354.27 * r, teto(k)],
      a = [0.075, 0.09, 0.12, 0.14];
    if (f[1] < f[0]) f[1] = f[0];
    if (f[2] < f[1]) f[2] = f[1];
    let t = 0,
      b = 0;
    const x = Math.min(s, f[3]);
    for (let i = 0; i < 4; i++) {
      if (x > b) t += (Math.min(x, f[i]) - b) * a[i];
      b = f[i];
    }
    return t;
  };
  return { lv, sm, teto, real, clt };
}
/* ---------- base do CNIS: tempo em dias até 13/11/2019, por competência depois ---------- */
function buildBase(D) {
  const M = new Map(),
    get = (k) => {
      let r = M.get(k);
      if (!r) {
        r = { k, ok: 0, lc: 0, low: 0, mei: false, mask: 0, ben: 0, psc: false, nok: 0, nlow: 0, nlc: 0 };
        M.set(k, r);
      }
      return r;
    };
  const FULL = (1 << 30) - 1;
  const span = (ini, fim, f) => {
    const a = new Date(ini),
      b = new Date(fim);
    let k = a.getUTCFullYear() * 12 + a.getUTCMonth();
    const e = b.getUTCFullYear() * 12 + b.getUTCMonth();
    for (; k <= e; k++) {
      const y = Math.floor(k / 12),
        m = k % 12,
        dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      let d1 = k === a.getUTCFullYear() * 12 + a.getUTCMonth() ? a.getUTCDate() : 1,
        d2 = k === e ? b.getUTCDate() : dim;
      if (d2 >= dim) d2 = 30;
      d1 = Math.min(30, d1);
      d2 = Math.min(30, d2);
      let mask = 0;
      for (let d = d1; d <= d2; d++) mask |= 1 << (d - 1);
      f(k, mask);
    }
  };
  const miss = [];
  let firstK = Infinity,
    lastK = -Infinity,
    lastV = null;
  for (const v of D.vinc)
    for (const e of v.ent) {
      const k = e.y * 12 + e.mo - 1,
        r = get(k);
      if (e.ind.some(isLC)) {
        r.lc += e.val;
        r.nlc++;
        if (e.ind.includes('IREC-MEI')) r.mei = true;
      } else if (e.ind.some((i) => /^PREC-MENOR/.test(i))) {
        r.low += e.val;
        r.nlow++;
      } else {
        r.ok += e.val;
        r.nok++;
        if (v.ci && k <= KEC) r.mask |= FULL;
      }
      if (e.ind.some((i) => /^PSC/.test(i))) r.psc = true;
      if (!v.ben) {
        firstK = Math.min(firstK, k);
        if (k >= lastK) {
          lastK = k;
          lastV = v;
        }
      }
    }
  for (const v of D.vinc) {
    if (v.ben || v.ci || !v.ini) continue;
    const st = toDate(v.ini);
    let en = v.fim ? toDate(v.fim) : v.c1 ? Date.UTC(v.c1.y, v.c1.mo, 0) : null;
    if (en === null || en < st) continue;
    firstK = Math.min(firstK, new Date(st).getUTCFullYear() * 12 + new Date(st).getUTCMonth());
    const have = new Set(v.ent.map((e) => e.y * 12 + e.mo - 1)),
      ms = [];
    span(st, en, (k, mask) => {
      if (k <= KEC) get(k).mask |= mask;
      if (k >= K94 && !have.has(k) && k <= lastK) ms.push(k);
    });
    if (ms.length) miss.push({ v, ms });
  }
  for (const v of D.vinc) {
    if (!v.ben || !v.ini || !v.fim) continue;
    if (!/\b(31|91|32|92)\b/.test(v.hdr)) continue;
    const en = toDate(v.fim),
      ek = new Date(en).getUTCFullYear() * 12 + new Date(en).getUTCMonth();
    if (ek >= lastK) continue;
    span(toDate(v.ini), en, (k, mask) => {
      get(k).ben |= mask;
    });
  }
  const ks = [...M.keys()].filter((k) => k <= lastK).sort((a, b) => a - b);
  const l12 = ks
    .filter((k) => k > lastK - 12)
    .map((k) => {
      const r = M.get(k);
      return r.ok + r.low + r.lc;
    });
  const nasc = D.ident.nasc ? toDate(D.ident.nasc) : null;
  const le = lastV && lastV.ent[lastV.ent.length - 1];
  const mode = !lastV ? 'clt' : !lastV.ci ? 'clt' : le.ind.includes('IREC-MEI') ? 'mei' : le.ind.some(isLC) ? 's11' : 'c20';
  return { M, ks, firstK, lastK, miss, nasc, sal: l12.reduce((a, b) => a + b, 0) / Math.max(1, l12.length), lastVal: l12[l12.length - 1] || 0, mode };
}
const pop = (x) => {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
};
/* mês de MEI/simplificado ou abaixo do mínimo que o acerto torna válido para as regras de tempo: só quando não há emprego no mesmo mês */
const soLC = (r, k) => r.nlc > 0 && !r.nok && (k > KEC || r.mask === 0),
  soLow = (r, k) => r.nlow > 0 && (k >= KEC || (!r.nok && !r.nlc && !r.mask));
/* tempo (em dias, mês=30) e salário de cada competência passada, para as regras de tempo (T) e para a regra por idade (I) */
function pastMonths(B, E, o) {
  const T = [],
    I = [],
    X = [],
    C19 = (1 << 13) - 1,
    AJ = new Map();
  let car = 0,
    car19 = 0,
    u19 = 0,
    m19 = 0;
  if (o.psc) for (const x of pendencias(B, E).ps) if (x.livre) for (const f of x.fontes) AJ.set(f.k, (AJ.get(f.k) || 0) - f.q);
  for (const k of B.ks) {
    const r = B.M.get(k),
      sm = E.sm(k),
      cap = E.teto(k),
      mag = o.prof && o.mag != null && k >= o.mag;
    const calc = (lcOn, lowOn) => {
      const lc = lcOn ? r.lc : 0,
        lcHas = lcOn && r.nlc > 0,
        low = lowOn ? r.low : 0,
        lowHas = lowOn && r.nlow > 0;
      let u = 0,
        u13 = 0,
        v = null,
        s = r.ok + lc + low;
      const any = r.nok > 0 || lcHas || lowHas;
      const valid = any && (s >= sm - 0.01 || o.psc);
      if (k < KEC) {
        let mask = r.mask | r.ben;
        if (lcHas || (lowHas && o.psc)) mask = (1 << 30) - 1;
        u = pop(mask);
      } else if (k === KEC) {
        let mask = r.mask | r.ben;
        if (lcHas || (lowHas && o.psc)) mask = (1 << 30) - 1;
        u13 = pop(mask & C19);
        u = u13 + (valid || r.ben ? 17 : 0);
      } else u = valid || r.ben ? 30 : 0;
      if (k < KEC) u13 = u;
      if (u > 0 && k >= K94) {
        if (k >= KEC && any) v = valid ? Math.max(s, sm) + (AJ.get(k) || 0) : null;
        else if (s > 0) v = lowHas && !r.nok && !lcHas ? Math.max(s, sm) : s;
        else if (r.mask) v = sm;
        if (v !== null) v = Math.min(v, cap);
      }
      return { u, u13, v };
    };
    const lw = soLow(r, k) && (o.psc || k >= KEC),
      t = calc(r.nlc > 0 && (o.meiC || (o.mei && soLC(r, k))), lw),
      i = calc(true, lw);
    if (t.u) {
      T.push({ k, u: t.u, v: t.v, m: mag ? t.u : 0 });
      u19 += t.u13;
      if (mag) m19 += t.u13;
    }
    if (i.u) {
      I.push({ k, u: i.u, v: i.v });
      car++;
      if (k <= KEC) car19++;
    }
    if (r.nlc && !o.meiC && !(o.mei && soLC(r, k))) X.push({ k, v: r.lc, w: 'lc', c: r.nok > 0 || r.mask > 0 });
    if (r.nlow && !lw) X.push({ k, v: r.low, w: 'low' });
    if (k > KEC && r.nok && !t.u) X.push({ k, v: r.ok, w: 'min' });
  }
  return { T, I, X, car, car19, T19: u19 / 360, M19: m19 / 360 };
}
/* ---------- regras ---------- */
const an = (x) => {
  const m = Math.round(x * 12 * 30) / 30,
    mm = Math.floor(m + 1e-6);
  const a = Math.floor(mm / 12),
    r = mm % 12;
  return (a ? a + (a === 1 ? ' ano' : ' anos') : '') + (a && r ? ' e ' : '') + (r || !a ? r + (r === 1 ? ' mês' : ' meses') : '');
};
/* pontos: 86/96 em 2019, +1 todo janeiro, até 100 (mulher, 2033) e 105 (homem, 2028) */
function rulesFor(F, B, P, o) {
  const pre = B.firstK <= KEC,
    T0 = F ? 30 : 35,
    p0 = F ? 86 : 96,
    pM = F ? 100 : 105,
    i0 = F ? 56 : 61,
    iM = F ? 62 : 65,
    pd = F ? 57 : 60,
    lim = F ? 15 : 20;
  const R = [],
    pts = (y) => Math.min(pM, p0 + y - 2019),
    idp = (y) => Math.min(iM, i0 + 0.5 * (y - 2019));
  const add = (r) => R.push(r);
  if (pre) {
    add({ id: 'pts', nome: 'Pontos', id_: () => 0, tc: () => T0, pt: pts });
    add({ id: 'idp', nome: 'Idade mínima progressiva', id_: idp, tc: () => T0, pg: 1 });
    add({ id: 'p100', nome: 'Pedágio de 100%', id_: () => pd, tc: () => T0 + Math.max(0, T0 - P.T19), full: 1 });
    if (P.T19 > T0 - 2 && P.T19 < T0) add({ id: 'p50', nome: 'Pedágio de 50%', id_: () => 0, tc: () => T0 + 0.5 * (T0 - P.T19), nv: 1 });
    add({ id: 'ida', nome: 'Por idade', id_: () => (F ? 62 : 65), tc: () => 15, I: 1 });
  } else add({ id: 'ida', nome: 'Por idade', id_: () => (F ? 62 : 65), tc: () => (F ? 15 : 20), I: 1 });
  if (o.prof && o.mag != null) {
    const q = F ? 25 : 30,
      a0 = F ? 81 : 91,
      aM = F ? 92 : 100,
      j0 = F ? 51 : 56,
      jM = F ? 57 : 60;
    if (pre) {
      add({ id: 'qpts', nome: 'Professor: pontos', id_: () => 0, tc: () => q, pt: (y) => Math.min(aM, a0 + y - 2019), M: 1 });
      add({ id: 'qidp', nome: 'Professor: idade progressiva', id_: (y) => Math.min(jM, j0 + 0.5 * (y - 2019)), tc: () => q, M: 1, pg: 1 });
      add({ id: 'qp100', nome: 'Professor: pedágio de 100%', id_: () => (F ? 52 : 55), tc: () => q + Math.max(0, q - P.M19), M: 1, full: 1 });
    }
    add({ id: 'qper', nome: 'Professor: regra permanente', id_: () => (F ? 57 : 60), tc: () => 25, M: 1 });
  }
  return { R, lim, T0 };
}
/* ---------- simulação ---------- */
function simulate(B, o, quick) {
  const E = o.E || economy(o),
    F = o.sx === 'F',
    P = pastMonths(B, E, o),
    { R, lim, T0 } = rulesFor(F, B, P, o);
  const nd = new Date(o.nasc),
    kb = nd.getUTCFullYear() * 12 + nd.getUTCMonth(),
    db = Math.min(30, nd.getUTCDate());
  const age = (k) => (k - kb + (30 - db) / 30) / 12;
  const mk = (A) => {
    const s = A.filter((x) => x.v !== null && x.v > 0).map((x) => ({ r: x.v / E.lv(x.k), u: x.u, m: x.m || 0 }));
    s.sort((a, b) => a.r - b.r);
    return { s, S: s.reduce((a, b) => a + b.r, 0), U: A.reduce((a, b) => a + b.u, 0), Mg: A.reduce((a, b) => a + (b.m || 0), 0) };
  };
  const LT = mk(P.T),
    LI = mk(P.I);
  const ins = (L, r, m) => {
    let a = 0,
      b = L.s.length;
    while (a < b) {
      const c = (a + b) >> 1;
      if (L.s[c].r < r) a = c + 1;
      else b = c;
    }
    L.s.splice(a, 0, { r, u: 30, m });
    L.S += r;
  };
  const okR = (r, c, cut) => {
    const tr = (r.M ? c.TM : r.I ? c.TI : c.T) - cut;
    return c.car >= 180 && c.a + 1e-9 >= r.id_(c.y) && tr + 1e-9 >= r.tc() && (!r.pt || c.a + c.T - cut + 1e-9 >= r.pt(c.y));
  };
  const value = (r, c) => {
    const L = r.I ? LI : LT,
      T = r.I ? c.TI : c.T,
      lv = E.lv(c.k);
    let S = L.S,
      n = L.s.length,
      cut = 0,
      best = null;
    for (let d = 0; ; d++) {
      const med = (S / Math.max(108, n)) * lv,
        cf = r.full ? 1 : Math.min(o.cap ? 1 : 9, 0.6 + 0.02 * Math.max(0, Math.floor(T - cut + 1e-9) - lim)),
        v = cf * med;
      if (!best || v > best.v + 0.005) best = { v, med, cf, d };
      if (d >= L.s.length || n <= 108) break;
      const x = L.s[d];
      S -= x.r;
      n--;
      cut += x.u / 360;
      if (!okR(r, c, cut)) break;
    }
    best.vn = Math.min(E.teto(c.k), Math.max(E.sm(c.k), best.v));
    best.piso = best.v < E.sm(c.k);
    best.vh = E.real(best.vn, c.k);
    best.sms = best.vn / E.sm(c.k);
    return best;
  };
  const gap = KNOW - B.lastK > 3,
    start = gap ? KNOW : B.lastK + 1,
    c0 = gap ? KNOW + 1 : start,
    res = {},
    rows = [],
    end = KNOW + 12 * 62;
  let sal = o.sal,
    car = P.car;
  for (let k = start; k <= end; k++) {
    const y = Math.floor(k / 12);
    if (k % 12 === 0 && y >= 2027) {
      sal *= 1 + o.g / 100;
    }
    const sm = E.sm(k),
      tt = E.teto(k);
    let sc,
      ct,
      full = true;
    if (o.mode === 'clt') {
      sc = Math.max(sm, Math.min(sal, tt));
      ct = E.clt(Math.max(sm, sal), k);
    } else if (o.mode === 'mei') {
      sc = sm;
      ct = 0.05 * sm;
      full = false;
    } else if (o.mode === 's11') {
      sc = sm;
      ct = 0.11 * sm;
      full = false;
    } else {
      sc = Math.max(sm, Math.min(sal, tt));
      ct = 0.2 * sc;
    }
    const r = sc / E.lv(k);
    if (k < c0) ct = 0;
    else {
      if (full) {
        ins(LT, r, o.prof ? 30 : 0);
        LT.U += 30;
        if (o.prof && o.mag != null) LT.Mg += 30;
      }
      ins(LI, r, 0);
      LI.U += 30;
      car++;
    }
    const c = { k, y, a: age(k), T: LT.U / 360, TI: LI.U / 360, TM: LT.Mg / 360, car };
    let b = null;
    const ev = [];
    if (k >= KNOW)
      for (const x of R) {
        if (!res[x.id]) {
          if (!okR(x, c, 0)) continue;
          res[x.id] = { k, a: c.a, T: x.I ? c.TI : c.T, pts: c.a + c.T };
          ev.push(x);
          if (!x.nv) Object.assign(res[x.id], value(x, c));
        }
        if (x.nv) continue;
        if (!quick) {
          const v = ev.includes(x) ? res[x.id] : value(x, c);
          if (!b || v.vn > b.vn) b = { r: x, ...v };
        }
      }
    rows.push({
      k,
      a: c.a,
      T: c.T,
      TI: c.TI,
      TM: c.TM,
      sal: o.mode === 'clt' || o.mode === 'c20' ? Math.max(sm, sal) : sc,
      sc,
      ct,
      sm,
      tt,
      ev,
      best: b,
    });
    if (R.every((x) => res[x.id]) && k >= Math.max(...R.map((x) => res[x.id].k)) + (quick ? 0 : 12)) break;
  }
  const got = R.filter((x) => res[x.id]).sort((p, q) => res[p.id].k - res[q.id].k || (res[q.id].vh || 0) - (res[p.id].vh || 0));
  /* direito adquirido antes da reforma */
  const a19 = age(KEC),
    da = P.T19 >= T0 ? 'tempo' : a19 >= (F ? 60 : 65) && P.car19 >= 180 ? 'idade' : null;
  return { E, P, R, res, rows, got, early: got[0] || null, da, age, T0, start, o };
}
/* total recolhido do 1º mês futuro até o mês da aposentadoria; empregado inclui o 13º */
function paid(S, upto) {
  let n = 0,
    h = 0,
    m = 0;
  for (const r of S.rows) {
    if (r.k <= KNOW || r.k > upto) continue;
    const f = S.o.mode === 'clt' && r.k % 12 === 11 ? 2 : 1;
    n += r.ct * f;
    h += S.E.real(r.ct * f, r.k);
    m++;
  }
  return { n, h, m };
}
/* o que já foi pago até hoje: guias pelo valor do CNIS; empregado pela tabela de desconto da época, sem o 13º */
const AL20 = KM(2020, 3);
function pastPaid(D, E) {
  const m = new Map(),
    g = (k) => {
      let r = m.get(k);
      if (!r) {
        r = { e: 0, c: 0, p: 0 };
        m.set(k, r);
      }
      return r;
    };
  for (const v of D.vinc) {
    if (v.ben) continue;
    for (const e of v.ent) {
      const k = e.y * 12 + e.mo - 1;
      if (k < K94) continue;
      const r = g(k);
      if (e.contrib) r.p += e.contrib;
      else if (v.ci) r.c += e.val;
      else r.e += e.val;
    }
  }
  const Y = new Map();
  let n = 0,
    h = 0;
  /* 13º: desconto separado, sobre a média do ano proporcional aos meses com emprego */
  const yr = new Map();
  for (const [k, r] of m)
    if (r.e > 0) {
      const y = Math.floor(k / 12),
        q = yr.get(y) || { s: 0, k: 0 };
      q.s += r.e;
      q.k = Math.max(q.k, k);
      yr.set(y, q);
    }
  for (const [y, q] of yr)
    if (y < Math.floor(KNOW / 12) || q.k % 12 === 11) {
      const tt = E.teto(q.k),
        b = Math.min(q.s / 12, tt);
      m.set(-y, { k: q.k, b });
    }
  for (const [k0, r] of m) {
    const k = k0 < 0 ? r.k : k0;
    if (k0 < 0) {
      const b = r.b,
        tt = E.teto(k),
        t = k >= AL20 ? E.clt(b, k) : b * (b <= tt * 0.3 + 0.01 ? 0.08 : b <= tt * 0.5 + 0.01 ? 0.09 : 0.11);
      n += t;
      h += E.real(t, k);
      const q = Y.get(-k0);
      q.n += t;
      q.h += E.real(t, k);
      continue;
    }
    const tt = E.teto(k),
      b = Math.min(r.e, tt);
    let t = r.p + (k >= KM(2003, 4) ? 0.11 : 0.2) * Math.min(r.c, Math.max(0, tt - b));
    if (b > 0) t += k >= AL20 ? E.clt(b, k) : b * (b <= tt * 0.3 + 0.01 ? 0.08 : b <= tt * 0.5 + 0.01 ? 0.09 : 0.11);
    n += t;
    h += E.real(t, k);
    const y = Math.floor(k / 12),
      q = Y.get(y) || { y, n: 0, h: 0, m: 0 };
    q.n += t;
    q.h += E.real(t, k);
    q.m++;
    Y.set(y, q);
  }
  return { n, h, Y: [...Y.values()].sort((a, b) => a.y - b.y) };
}
/* memória de cálculo: refaz a média da regra escolhida, salário por salário */
function memoria(S, B, id, kk) {
  const { E, o } = S,
    r = S.R.find((q) => q.id === id),
    x = S.res[id];
  if (!r || !x || r.nv) return null;
  const F = o.sx === 'F',
    lim = B.firstK <= KEC ? (F ? 15 : 20) : F ? 15 : 20,
    k0 = x.k,
    A = [],
    P = r.I ? S.P.I : S.P.T;
  let days = 0;
  for (const m of P) {
    days += m.u;
    if (m.v !== null && m.v > 0) A.push({ k: m.k, v: m.v, u: m.u, h: E.real(m.v, m.k), fut: false });
  }
  const ok = o.mode !== 'mei' && o.mode !== 's11';
  for (const q of S.rows) {
    if (q.k > k0) break;
    if (q.ct <= 0) continue;
    if (ok || r.I) {
      A.push({ k: q.k, v: q.sc, u: 30, h: E.real(q.sc, q.k), fut: true });
      days += 30;
    }
  }
  const Z = [...A].sort((a, b) => a.h - b.h);
  let cut = 0;
  for (let i = 0; i < x.d; i++) {
    Z[i].drop = true;
    cut += Z[i].u;
  }
  const V = A.filter((a) => !a.drop),
    pa = V.filter((a) => !a.fut),
    fu = V.filter((a) => a.fut),
    sum = (a) => a.reduce((t, q) => t + q.h, 0),
    s1 = sum(pa),
    s2 = sum(fu),
    n = V.length,
    dv = Math.max(108, n),
    med = (s1 + s2) / dv,
    anos = Math.floor((days - cut) / 360 + 1e-9),
    cf = r.full ? 1 : Math.min(o.cap ? 1 : 9, 0.6 + 0.02 * Math.max(0, anos - lim)),
    inf = E.lv(k0) / E.lv(KNOW),
    smh = E.real(E.sm(k0), k0),
    tth = E.real(E.teto(k0), k0),
    bruto = med * cf,
    vh = Math.min(tth, Math.max(smh, bruto));
  return {
    r,
    x,
    A,
    V,
    n1: pa.length,
    n2: fu.length,
    s1,
    s2,
    n,
    dv,
    med,
    anos,
    lim,
    cf,
    bruto,
    smh,
    tth,
    vh,
    vn: vh * inf,
    inf,
    k0,
    X: r.I ? [] : S.P.X,
    drop: A.filter((a) => a.drop),
    ok: Math.abs(vh - x.vh) < 0.02,
  };
}
/* ---------- pendências ---------- */
function selicSum(from) {
  let t = 1;
  for (let k = from; k < KNOW; k++) {
    const y = Math.floor(k / 12);
    t += k >= KM(2015, 7) ? (SELIC[y]?.[k % 12] ?? 1) : 0.86;
  }
  return t;
}
function pendencias(B, E) {
  const lc = [],
    ps = [],
    lw = [];
  for (const k of B.ks) {
    const r = B.M.get(k),
      sm = E.sm(k);
    if (r.nlc && !r.nok && (k > KEC || r.mask === 0)) {
      const al = r.mei ? 0.15 : 0.09,
        p = sm * al,
        j = selicSum(k + 2);
      lc.push({ k, mei: r.mei, base: sm, al, p, j, t: p * (1 + j / 100) });
    } else if (k >= KEC && (r.nok || r.nlow) && r.ok + r.low + r.lc < sm - 0.01)
      ps.push({ k, val: r.ok + r.low + r.lc, sm, falta: sm - r.ok - r.low - r.lc });
    else if (k < KEC && r.nlow && !r.nok && !r.nlc && !r.mask) lw.push({ k, val: r.low, sm, falta: sm - r.low });
  }
  const us = new Map();
  for (const x of ps) {
    const y = Math.floor(x.k / 12);
    x.fontes = [];
    let f = x.falta;
    for (const k of B.ks) {
      if (Math.floor(k / 12) !== y || k < KEC || k === x.k) continue;
      const r = B.M.get(k),
        s = r.ok + r.low + r.lc - E.sm(k) - (us.get(k) || 0);
      if (s > 0.01 && f > 0.01) {
        const q = Math.min(s, f);
        f -= q;
        x.fontes.push({ k, q });
      }
    }
    x.livre = f <= 0.01;
    if (!x.livre) x.fontes = [];
    for (const q of x.fontes) us.set(q.k, (us.get(q.k) || 0) + q.q);
    x.p = x.falta * 0.075;
    x.j = selicSum(x.k + 2);
    x.t = x.livre ? 0 : x.p * (1.2 + x.j / 100);
  }
  for (const x of lw) {
    x.p = x.falta * 0.2;
    x.j = selicSum(x.k + 2);
    x.t = x.p * (1.2 + x.j / 100);
  }
  const total = lc.reduce((a, b) => a + b.t, 0) + ps.reduce((a, b) => a + b.t, 0) + lw.reduce((a, b) => a + b.t, 0);
  return { lc, ps, lw, total, n: lc.length + ps.length + lw.length };
}

export { KEC, KM, KNOW, an, buildBase, economy, memoria, paid, pastPaid, pendencias, rulesFor, selicSum, simulate };
