// Tela do CNIS e aposentadoria: estado, painel, ano a ano e pendências.
import { KEC, KM, KNOW, an, buildBase, economy, pastPaid, pendencias, simulate } from '../lib/cnis/calculo.js';
import { itemsToLines, parseCNIS, summarize } from '../lib/cnis/leitura.js';
import { calcTable, drawCalc, eqBox, memNow, renderCalc } from './memoria.js';
import { pdfLib, renderRel } from './relatorio.js';
import { renderExtrato } from './extrato.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(v || 0).replace(/\s/g, '\u00a0'),
  brl0 = (v) => 'R$\u00a0' + Math.round(v || 0).toLocaleString('pt-BR');
const num = (v) => (v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pc = (v) => (v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
const MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const fk = (k) => MES[k % 12].toLowerCase() + '/' + Math.floor(k / 12),
  fn = (k) => String((k % 12) + 1).padStart(2, '0') + '/' + Math.floor(k / 12);
const MESL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
  fl = (k) => MESL[k % 12] + ' de ' + Math.floor(k / 12);
const ac = (x) => {
    const m = Math.floor(x * 12 + 1e-6);
    return Math.floor(m / 12) + 'a ' + (m % 12) + 'm';
  },
  a0 = (x) => ac(x).replace(' 0m', ''),
  aU = (x) => a0(Math.ceil(x * 12 - 1e-6) / 12);
const x1 = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  p1 = (x) => x1(Math.floor(x * 10 + 1e-6) / 10),
  pI = (x) => (Math.round(x * 10) / 10).toLocaleString('pt-BR');
const dif = (m) => an(Math.max(0, m) / 12),
  yr = (k) => Math.floor(k / 12),
  cap = (s) => s[0].toUpperCase() + s.slice(1);
const sms = (v) => (v < 1.05 ? '1 salário mínimo' : x1(v) + (v < 1.95 ? ' salário mínimo' : ' salários mínimos'));
const pnum = (s) => {
  s = String(s)
    .trim()
    .replace(/[R$\s]/g, '');
  if (/,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isFinite(n) ? Math.max(0, n) : 0;
};
let D = null,
  B = null,
  B0 = null,
  FX = null,
  O = null,
  S = null,
  S0 = null,
  PD = null,
  PP = null,
  E = null,
  W = null;
const status = (t, err) => {
  const s = $('status');
  s.textContent = t;
  s.className = err ? 'err' : '';
};
const PN = { mon: 'h', rule: null, y1: null, y2: null, wait: 0, tab: 'ano', ctab: 'ano', play: 0, mag: null };
const RM = matchMedia('(prefers-reduced-motion:reduce)');

/* leitura */
let pdfjsP = null;
const pdfjs = () =>
  (pdfjsP ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  })().catch((e) => {
    pdfjsP = null;
    throw e;
  }));
async function pdfLines(buf) {
  const lib = await pdfjs(),
    pdf = await lib.getDocument({ data: buf, isEvalSupported: false }).promise,
    out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p),
      vp = page.getViewport({ scale: 1 }),
      tc = await page.getTextContent();
    out.push(
      ...itemsToLines(
        tc.items
          .filter((i) => i.str && i.str.trim())
          .map((i) => {
            const t = lib.Util.transform(vp.transform, i.transform);
            return { s: i.str, x: t[4], y: t[5], w: i.width || 0 };
          }),
      ),
    );
  }
  return { lines: out, pages: pdf.numPages };
}
function run(lines, origem, sample) {
  const P = parseCNIS(lines),
    n = P.vinc.reduce((s, v) => s + v.ent.length, 0);
  if (!n) {
    status('Não encontrei competências neste arquivo. Se o PDF for uma imagem escaneada, use "Colar texto".', true);
    return;
  }
  D = { ...P, S: summarize(P.vinc), lines, sample };
  B = B0 = buildBase(D);
  Object.assign(PN, { rule: null, y1: null, y2: null, wait: 0 });
  $('pFix').checked = false;
  $('pSx').value = 'F';
  $('pNasc').value = D.ident.nasc ? D.ident.nasc.split('/').reverse().join('-') : '';
  $('pSal').value = num(B.lastVal);
  $('pProf').checked = false;
  $('pMag').value = '';
  recalc();
  dirty.add('extrato');
  syncR();
  route();
  status(
    sample
      ? 'Exemplo com dados fictícios. Importe o CNIS para ver o resultado da pessoa.'
      : `${origem}: ${P.vinc.length} vínculos e ${n} competências lidas. Confira se é mulher ou homem: o CNIS não informa.`,
  );
}
async function handleFile(f) {
  if (!f) return;
  status('Lendo ' + f.name + '…');
  try {
    if (/\.txt$/i.test(f.name) || f.type === 'text/plain') {
      run((await f.text()).split(/\r?\n/), f.name);
      return;
    }
    const r = await pdfLines(new Uint8Array(await f.arrayBuffer()));
    run(r.lines, f.name);
  } catch (e) {
    status('Não consegui ler o arquivo: ' + ((e && e.message) || e) + ' Tente "Colar texto".', true);
  }
}

/* conta */
function readO() {
  const mg = $('pMag').value.split('-').map(Number),
    nv = $('pNasc').value.split('-').map(Number);
  const o = {
    sx: $('pSx').value,
    nasc: nv.length === 3 && nv[0] > 1900 ? Date.UTC(nv[0], nv[1] - 1, nv[2]) : null,
    mode: B0.mode,
    sal: pnum($('pSal').value),
    g: pnum($('pG').value),
    smg: pnum($('pSm').value),
    inf: pnum($('pInf').value),
    mei: $('pMei').checked,
    psc: $('pMei').checked,
    cap: $('pCap').checked,
    prof: $('pProf').checked,
    fix: $('pFix').checked,
    mag: mg.length === 2 ? KM(mg[0], mg[1]) : null,
  };
  o.E = economy(o);
  return o;
}
const VW = {
  resposta: ['v-resposta', () => renderPanel()],
  calculo: ['v-calc', () => renderCalc()],
  'ano-a-ano': ['v-ano', () => renderAno()],
  relatorio: ['v-rel', () => renderRel()],
  pendencias: ['v-pend', () => renderPend()],
  extrato: ['v-extrato', () => renderExtrato()],
};
let dirty = new Set(),
  cur = 'resposta';
const sit = () => {
  const e = S.early,
    x = e && S.res[e.id],
    h = S.rows.find((r) => r.k >= KNOW) || S.rows[0];
  return { e, x, h, now: !!x && x.k <= KNOW, kx: x ? Math.max(x.k, KNOW) : null };
};
function recalc() {
  O = readO();
  E = O.E;
  FX = fixBase();
  B = O.fix && FX ? FX.b : B0;
  $('pFixL').hidden = !FX;
  $('pMagL').hidden = !O.prof;
  const w = O.mode === 'clt' || O.mode === 'c20';
  $('pSalL').hidden = $('pGL').hidden = !w;
  $('pSalT').textContent = O.mode === 'c20' ? 'Base da última guia' : 'Último salário no CNIS';
  PD = pendencias(B, E);
  $('pMeiL').hidden = !PD.n;
  const np = PD.n + B.miss.length;
  $('tabN').textContent = np || '';
  $('tabN').hidden = !np;
  document.querySelectorAll('.seg [data-s]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.s === O.sx));
  $('ppS').textContent = [
    O.nasc !== null ? 'nascimento ' + new Date(O.nasc).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : 'falta a data de nascimento',
    O.prof ? 'professor(a)' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const ok = O.nasc !== null;
  $('needN').hidden = ok;
  document.body.classList.toggle('nodate', !ok);
  if (!ok) return;
  S = simulate(B, O);
  S0 = PD.n ? simulate(B, { ...O, mei: false, psc: false }, true) : null;
  PP = pastPaid(D, E);
  W = sit();
  W.pay = payYears();
  W.fim = fimData();
  for (const v in VW) if (v !== 'extrato') dirty.add(v);
  draw();
}
function draw() {
  if (dirty.has(cur) && ((O && O.nasc !== null) || cur === 'extrato')) {
    dirty.delete(cur);
    VW[cur][1]();
  }
}
/* base com os meses sem remuneração posteriores à reforma preenchidos */
function fixBase() {
  const ks = [...new Set(B0.miss.flatMap((m) => m.ms))].filter((k) => k > KEC && !B0.M.get(k)?.nok);
  if (!ks.length) return null;
  const M = new Map(B0.M);
  for (const k of ks)
    M.set(k, {
      k,
      ok: Math.max(E.sm(k), (B0.lastVal * E.lv(k)) / E.lv(B0.lastK)),
      lc: 0,
      low: 0,
      mei: false,
      mask: 0,
      ben: 0,
      psc: false,
      nok: 1,
      nlow: 0,
      nlc: 0,
    });
  return { n: ks.length, ks, b: { ...B0, M, ks: [...M.keys()].filter((k) => k <= B0.lastK).sort((a, b) => a - b) } };
}
/* INSS por ano: o que já foi pago e o que falta pagar até se aposentar */
const f13 = (r) => (O.mode === 'clt' && r.k % 12 === 11 ? 2 : 1);
function payYears() {
  const kx = W.kx ?? KNOW + 360,
    m = new Map(),
    g = (y) => {
      let z = m.get(y);
      if (!z) {
        z = { y, pn: 0, ph: 0, fn: 0, fh: 0, mn: 0, mh: 0, r: null };
        m.set(y, z);
      }
      return z;
    };
  for (const q of PP.Y) {
    const z = g(q.y);
    z.pn += q.n;
    z.ph += q.h;
    z.mn = q.n / q.m;
    z.mh = q.h / q.m;
  }
  for (const r of S.rows) {
    if (r.k > kx) break;
    const z = g(yr(r.k)),
      n = r.ct * f13(r),
      h = E.real(n, r.k);
    if (r.k <= KNOW) {
      z.pn += n;
      z.ph += h;
    } else {
      z.fn += n;
      z.fh += h;
    }
    z.r = r;
    z.mn = r.ct;
    z.mh = E.real(r.ct, r.k);
  }
  const ys = [...m.keys()],
    Y = [];
  let an = 0,
    ah = 0,
    pn = 0,
    ph = 0,
    fn = 0,
    fh = 0;
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    const z = g(y);
    an += z.pn + z.fn;
    ah += z.ph + z.fh;
    pn += z.pn;
    ph += z.ph;
    fn += z.fn;
    fh += z.fh;
    Y.push({ ...z, an, ah });
  }
  return { Y, pn, ph, fn, fh, tn: pn + fn, th: ph + fh };
}
/* fechamento: mínimo, salário e aposentadoria, hoje, na época e em dinheiro de hoje */
function fimData() {
  const { x, e, kx, now } = W;
  if (!x) return null;
  const r = S.rows.filter((q) => q.k <= kx).pop(),
    sm0 = E.sm(KNOW),
    sal0 = O.mode === 'clt' || O.mode === 'c20' ? O.sal : sm0,
    vn = e.nv ? null : x.vn,
    q = { now, nv: !!e.nv, sm0, sal0, smn: E.sm(kx), smh: E.real(E.sm(kx), kx), saln: r.sal, salh: E.real(r.sal, kx), vn, vh: e.nv ? null : x.vh };
  q.m0 = sal0 / sm0;
  q.m1 = r.sal / q.smn;
  q.mv = vn / q.smn;
  q.kz = null;
  if (vn)
    for (let k = kx + 1; k < kx + 420; k++)
      if (E.sm(k) >= (vn * E.lv(k)) / E.lv(x.k)) {
        q.kz = k;
        break;
      }
  q.kz = vn && vn > q.smn + 0.01 ? q.kz : null;
  return q;
}
const pct = (a, b) => Math.round(Math.abs(a / b - 1) * 100);
function fimText() {
  const q = W.fim,
    k = W.kx,
    L = [],
    [w0, w1, w2] =
      O.mode === 'clt'
        ? ['o salário de hoje', 'o último salário', 'Hoje o salário vale']
        : ['a base da guia de hoje', 'a última base', 'Hoje a base da guia vale'],
    mn = O.mode === 'mei' || O.mode === 's11';
  if (!q) return L;
  if (!q.now)
    L.push([
      'Salário mínimo',
      `Em ${fl(k)} ele seria de **${brl0(q.smn)}**. O número é maior porque os preços também sobem: esse valor compra o que **${brl0(q.smh)}** compram hoje. O mínimo de hoje é ${brl0(q.sm0)}.`,
    ]);
  if (q.nv) L.push(['Aposentadoria', 'A regra que libera primeiro usa fator previdenciário. Peça o cálculo do valor ao INSS.']);
  else {
    const d = (a, b) => (pct(a, b) < 1 ? 'praticamente o mesmo que' : pct(a, b) + (a > b ? '% mais que' : '% menos que'));
    if (mn) {
      L.push([
        'Aposentadoria',
        q.now
          ? `Hoje seria de **${brl0(q.vh)}** por mês.`
          : `Serão **${brl0(q.vn)}** por mês na época, que compram o que **${brl0(q.vh)}** compram hoje. ${q.mv < 1.01 ? 'É o próprio salário mínimo da época.' : `São ${sms(q.mv)} da época.`}`,
      ]);
      return L;
    }
    L.push([
      'Aposentadoria',
      q.now
        ? `Hoje seria de **${brl0(q.vh)}** por mês, ${d(q.vh, q.sal0)} ${w1} (${brl0(q.sal0)}).`
        : `Serão **${brl0(q.vn)}** por mês na época, que compram o que **${brl0(q.vh)}** compram hoje. É ${d(q.vh, q.sal0)} ${w0} (${brl0(q.sal0)}) e ${d(q.vh, q.salh)} ${w1} antes de se aposentar (${brl0(q.salh)} em dinheiro de hoje).`,
    ]);
    L.push([
      'Em salários mínimos',
      q.now
        ? `${cap(w1)} vale ${x1(q.m0)} mínimo. A aposentadoria vale ${x1(q.mv)}.`
        : `${w2} ${x1(q.m0)} mínimo. A aposentadoria vai valer **${x1(q.mv)}**.${q.kz ? ` Depois ela só acompanha a inflação (${pc(O.inf)}), e o mínimo sobe ${pc(O.smg)}. Em ${yr(q.kz)} o mínimo alcança a aposentadoria, que passa a ser de 1 salário mínimo.` : ''}`,
    ]);
  }
  return L;
}
/* regras que sobem todo ano: pontos e idade mínima */
const steps = () => S.R.filter((r) => r.pt || r.pg);
const need = (r, y) => (r.pt ? r.pt(y) : r.id_(y)),
  limY = (r) => {
    let y = 2019;
    while (need(r, y) < need(r, 2060)) y++;
    return y;
  };
const showV = (r, v) => (r.pt ? p1(v) : a0(v)),
  showN = (r, v) => (r.pt ? String(v) : a0(v));
/* quanto a pessoa terá (pontos ou idade) no mês k */
function has(r, k) {
  const h = S.rows.find((q) => q.k === k),
    a = S.age(k);
  if (!r.pt) return a;
  if (h) return a + h.T;
  const l = S.rows[S.rows.length - 1];
  return a + l.T + Math.max(0, k - l.k) / 12;
}
const tcOf = (r, h) => (r.M ? h.TM : r.I ? h.TI : h.T);
const rAll = () => [...S.got, ...S.R.filter((q) => !S.res[q.id])];
function defRule() {
  const s = steps();
  return s.find((r) => r.id === PN.rule) || (W.e && s.find((r) => r.id === W.e.id)) || s[0] || null;
}
/* anos do gráfico: de hoje até dois anos depois da data (ou até a regra parar de subir) */
function ruleYears(r) {
  const x = S.res[r.id],
    y0 = yr(KNOW),
    y1 = Math.max(limY(r) + 1, x ? yr(Math.max(x.k, KNOW)) + 1 : y0 + 30, y0 + 3);
  return { y0, y1, x };
}
const kAt = (r, y) => {
  const x = S.res[r.id];
  return x && yr(x.k) === y && x.k > KNOW ? x.k : Math.max(KNOW, y * 12 + 11);
};
/* anos do calendário: cada ano em que a exigência sobe, e o ano da aposentadoria */
function calRows(r) {
  const y0 = yr(KNOW),
    yl = limY(r),
    x = S.res[r.id],
    yx = x ? yr(Math.max(x.k, KNOW)) : null,
    ys = [];
  for (let y = y0; y <= Math.max(yl, y0 + 1); y++) ys.push(y);
  if (yx && !ys.includes(yx)) ys.push(yx);
  return ys.map((y) => {
    const k = kAt(r, y),
      h = has(r, k),
      n = need(r, y);
    return { y, k, h, n, f: Math.max(0, n - h), lim: y === yl, ok: yx !== null && y >= yx, hit: y === yx, gap: y > yl && y !== yl + 1 };
  });
}
/* resumo do porquê, em uma frase por tipo de regra */
function whyText() {
  const { e, x, h, now } = W;
  if (!x) return '';
  const y0 = yr(KNOW),
    r = e,
    yl = r.pt || r.pg ? limY(r) : 0,
    T = tcOf(r, h),
    tc = r.tc();
  const falta = T < tc ? ` Também precisa de ${an(tc)} de contribuição: hoje tem ${an(T)}.` : '';
  const sobe = (u, f) =>
    y0 >= yl
      ? `Desde ${yl} o número é fixo: **${f(need(r, y0))}**${u}.`
      : `Hoje, em ${y0}, a lei pede **${f(need(r, y0))}**${u}. Em ${y0 + 1} serão **${f(need(r, y0 + 1))}**${y0 + 2 <= yl ? `, em ${y0 + 2} **${f(need(r, y0 + 2))}**` : ''}${yl > y0 + 2 ? `, e assim até **${yl}**, quando para em **${f(need(r, yl))}**` : ''}.`;
  if (r.pt)
    return `A regra soma idade e tempo de contribuição. ${sobe(' pontos', String)} Hoje a soma é ${p1(has(r, KNOW))}${now ? ', o que já basta.' : ` e cresce 2 pontos por ano com contribuição em todos os meses. Ela chega a ${need(r, yr(x.k))} em **${fl(x.k)}**.`}${falta}`;
  if (r.pg)
    return `A regra exige uma idade mínima que sobe 6 meses por ano. ${sobe('', an)} A pessoa tem ${an(h.a)}${now ? ', o que já basta.' : ` e cumpre idade e contribuição em **${fl(x.k)}**.`}${falta}`;
  const id = r.id_(yr(x.k));
  return `A regra ${r.nome} pede ${id ? an(id) + ' de idade e ' : ''}${an(Math.ceil(tc * 12 - 1e-6) / 12)} de contribuição. Hoje a pessoa tem ${an(h.a)} de idade e ${an(T)} de contribuição.`;
}

/* ---------- painel ---------- */
const TW = new Map();
function tween(el, v, f) {
  const o = TW.get(el),
    a = o ? o.cur : v;
  if (o) cancelAnimationFrame(o.raf);
  const t = { cur: v, raf: 0 };
  TW.set(el, t);
  if (!o || RM.matches || Math.abs(a - v) < 0.5) {
    el.textContent = f(v);
    return;
  }
  const t0 = performance.now(),
    st = (n) => {
      const p = Math.min(1, (n - t0) / 380),
        q = 1 - (1 - p) ** 3;
      t.cur = a + (v - a) * q;
      el.textContent = f(t.cur);
      if (p < 1) t.raf = requestAnimationFrame(st);
      else t.cur = v;
    };
  t.raf = requestAnimationFrame(st);
}
const mny = (h, n) => (PN.mon === 'h' ? h : n),
  inM = (v, k) => (PN.mon === 'h' ? E.real(v, k) : v),
  press = () => document.querySelectorAll('[data-m]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === PN.mon));
const heroLines = () => {
  const { e, x, now } = W;
  return {
    lb: now ? 'Situação hoje' : 'Primeira data para se aposentar',
    big: !x ? 'Sem data' : now ? 'Já pode se aposentar' : cap(fl(x.k)),
    ls: !x
      ? 'Com esta forma de contribuir, nenhuma regra é cumprida nos próximos 60 anos.'
      : now
        ? `Requisitos cumpridos pela regra ${e.nome}.`
        : `Aos ${an(x.a)}, com ${an(x.T)} de contribuição, pela regra ${e.nome}.`,
  };
};
function avisos() {
  const { x } = W,
    N = [];
  if (S.da)
    N.push(
      `**Há direito adquirido.** Em 13/11/2019 já estavam cumpridos os requisitos antigos por ${S.da === 'tempo' ? 'tempo de contribuição' : 'idade'}. O pedido pode ser feito agora e pode pagar mais pela regra anterior. Peça o cálculo no Meu INSS.`,
    );
  if (KNOW - B.lastK > 3) N.push(`A última contribuição é de ${fn(B.lastK)}. A conta supõe que a pessoa volta a contribuir em ${fl(KNOW + 1)}.`);
  if (x && x.piso) N.push('O valor calculado ficou abaixo do salário mínimo, então a aposentadoria é o próprio mínimo da época.');
  return N;
}
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function renderPanel() {
  const { e, x, now } = W,
    H = heroLines(),
    el = $('hWord');
  press();
  $('hLb').textContent = H.lb;
  if (el.textContent !== H.big) {
    el.textContent = H.big;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  $('hP').textContent = H.ls;
  $('kpis').hidden = !x;
  if (x) {
    if (e.nv) {
      TW.delete($('kR'));
      $('kR').textContent = 'a calcular';
    } else tween($('kR'), mny(x.vh, x.vn), brl0);
    tween($('kD'), mny(W.pay.ph, W.pay.pn), brl0);
    $('kPb').hidden = now;
    if (!now) tween($('kP'), mny(W.pay.fh, W.pay.fn), brl0);
  }
  life();
  $('avisos').innerHTML = avisos()
    .map((n) => `<p class="call">${md(n)}</p>`)
    .join('');
  ruleBox();
  eqBox();
  payBox();
  waitBox();
  whatIf();
  rulesTable();
  fimBox();
  $('mDate').textContent = !x ? 'Sem data' : now ? 'Já pode' : fk(x.k);
  $('mVal').textContent = x && !e.nv ? `recebe ${brl0(mny(x.vh, x.vn))}` : '';
  $('mPay').textContent = x && !now ? `paga ${brl0(mny(W.pay.fh, W.pay.fn))}` : '';
}
/* régua: um quadro por ano da vida contributiva */
function lifeCells() {
  const { e, x, h, now } = W,
    by = new Map(),
    use = e && e.I ? S.P.I : S.P.T;
  for (const m of use) {
    const y = yr(m.k);
    by.set(y, (by.get(y) || 0) + m.u / 30);
  }
  const kn = x && !now ? x.k : KNOW,
    y0 = Math.min(...by.keys(), yr(B.firstK)),
    y1 = yr(kn),
    C = [];
  for (let y = y0; y <= y1; y++) {
    const a = Math.min(12, by.get(y) || 0),
      f = Math.max(0, Math.min(kn, y * 12 + 11) - Math.max(S.start, y * 12) + 1),
      past = y * 12 + 11 <= KNOW;
    C.push({ y, a: a + (past ? f : 0), f: past ? 0 : f });
  }
  const T = e ? tcOf(e, h) : h.T,
    p = x && !now ? Math.floor((T / x.T) * 100) : 100;
  return {
    C,
    y0,
    y1,
    p: x ? (now ? 'Caminho completo' : p + '% do caminho') : '',
    t: `tem ${an(T)} de contribuição e ${an(h.a)} de idade${x && !now ? `; faltam ${dif(x.k - KNOW)}` : ''}`,
  };
}
function life() {
  const { C, y0, y1, p, t } = lifeCells(),
    box = $('cells');
  if (box.childElementCount !== C.length) box.innerHTML = C.map(() => '<span><i></i><u></u></span>').join('');
  C.forEach((c, i) => {
    const s = box.children[i];
    s.firstElementChild.style.height = (c.a / 12) * 100 + '%';
    s.lastElementChild.style.height = (c.f / 12) * 100 + '%';
    s.dataset.t = c.f && !c.a ? `${c.y}: ${c.f} ${c.f === 1 ? 'mês' : 'meses'} ainda a contribuir` : `${c.y}: ${pI(c.a)} de 12 meses contribuídos`;
    s.className = c.y === yr(KNOW) ? 'now' : '';
  });
  box.style.setProperty('--n', C.length);
  $('lPct').textContent = p;
  $('lTxt').textContent = t;
  $('l0').textContent = y0;
  $('l1').textContent = y1;
  const nx = ((yr(KNOW) - y0 + 0.5) / C.length) * 100;
  $('lN').style.left = nx + '%';
  $('lN').hidden = nx > 88 || nx < 12;
  box.setAttribute('aria-label', `Contribuições de ${y0} a ${y1}: ${t}`);
}
const nice = (v) => {
  const p = 10 ** Math.floor(Math.log10(v || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => v / s <= 4.2);
};
const kfmt = (v) =>
  v >= 1e6 ? (v / 1e6).toLocaleString('pt-BR') + ' mi' : v >= 1e4 ? Math.round(v / 1e3) + ' mil' : Math.round(v).toLocaleString('pt-BR');
/* gráfico 1: o que a lei pede em cada ano contra o que a pessoa tem. g = {x,y,w,h}; devolve formas simples, usadas na tela e no PDF */
function ruleShapes(r, g) {
  const { y0, y1, x } = ruleYears(r),
    k0 = y0 * 12,
    k1 = y1 * 12 + 12,
    X = (k) => g.x + ((k - k0) / (k1 - k0)) * g.w,
    yl = limY(r),
    nmax = need(r, 2060),
    h0 = has(r, KNOW),
    st = r.pt ? 10 : nmax - h0 > 15 ? 5 : 2;
  const lo = Math.max(0, Math.floor((Math.min(h0, need(r, y0)) - (r.pt ? 4 : 1)) / st) * st),
    hi = nmax + (r.pt ? 8 : nmax - h0 > 15 ? 3 : 1.6),
    Y = (v) => g.y + g.h - ((v - lo) / (hi - lo)) * g.h,
    ticks = [];
  for (let t = lo; t <= nmax + 0.01; t += st) ticks.push([Y(t), String(t)]);
  const law = [];
  for (let y = y0; y <= y1; y++) {
    law.push([X(y * 12), Y(need(r, y))], [X(y * 12 + 12), Y(need(r, y))]);
  }
  const me = [];
  for (let k = KNOW; k <= k1 - 1; k++) {
    const v = has(r, k);
    if (v > hi) break;
    me.push([X(k + 1), Y(v)]);
  }
  const sw = g.w / (y1 - y0 + 1),
    lab = [],
    gp = (g.lg || 22) * (r.pt ? 1 : 1.9),
    sk = Math.ceil(gp / sw);
  for (let y = y0; y <= Math.min(yl, y1); y++) {
    if (y !== y0 && ((yl - y) % sk || (y - y0) * sw < gp)) continue;
    lab.push([X(y * 12 + 6), Y(need(r, y)) - 7, r.pt ? String(need(r, y)) : a0(need(r, y)).replace('a ', 'a')]);
  }
  const xl = [],
    n = y1 - y0 + 1,
    sp = [1, 2, 5, 10].find((s) => (n / s) * 38 <= g.w) || 10;
  for (let y = y0; y <= y1; y++) if (sp === 1 || y % sp === 0) xl.push([X(y * 12 + 6), String(y)]);
  const hit = x && x.k > KNOW ? { x: X(x.k + 1), y: Y(has(r, x.k)), t: fk(x.k) } : null;
  return { X, Y, k0, k1, y0, y1, ticks, law, me, lab, xl, hit, sw };
}
const P2 = (a) => a.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('');
function ruleBox() {
  const s = steps(),
    r = defRule();
  $('ptBox').hidden = !r;
  if (!r) return;
  const yl = limY(r),
    y0 = yr(KNOW);
  $('ptR').hidden = s.length < 2;
  $('ptR').innerHTML = s
    .map(
      (q) =>
        `<button type="button" data-r="${q.id}" aria-pressed="${q.id === r.id}">${q.pt ? (q.M ? 'Pontos (professor)' : 'Pontos') : q.M ? 'Idade (professor)' : 'Idade mínima'}</button>`,
    )
    .join('');
  $('ptH').textContent =
    y0 >= yl
      ? r.pt
        ? `Regra dos pontos: a lei pede ${need(r, y0)}`
        : `Idade mínima: a lei pede ${a0(need(r, y0))}`
      : r.pt
        ? `A lei pede ${need(r, y0)} pontos hoje e ${need(r, yl)} de ${yl} em diante`
        : `A lei pede ${a0(need(r, y0))} hoje e ${a0(need(r, yl))} de ${yl} em diante`;
  const h = W.h,
    T = tcOf(r, h),
    tc = r.tc(),
    x = S.res[r.id];
  $('ptS').textContent =
    (r.pt ? 'Pontos são a idade somada ao tempo de contribuição.' : 'A idade exigida sobe 6 meses por ano.') +
    ` Além disso, a regra pede ${an(tc)} de contribuição${r.M ? ' no magistério' : ''}: ${T >= tc ? 'já cumprido.' : `hoje são ${an(T)}.`}`;
  const C = calRows(r);
  $('cal').innerHTML =
    `<table><thead><tr><th>Ano</th><th>A lei pede</th><th>Terá</th><th>Falta</th></tr></thead><tbody>${C.map((c) => `<tr class="${c.hit ? 'hit' : ''}${c.gap ? ' gap' : ''}" data-y="${c.y}"><td><b>${c.y}</b>${c.lim && y0 < yl ? '<small>para de subir</small>' : ''}</td><td><b>${showN(r, c.n)}</b></td><td>${showV(r, c.h)}</td><td>${c.hit && x ? `<b>${x.k <= KNOW ? 'já pode' : 'pode em ' + MES[x.k % 12].toLowerCase()}</b>` : c.f ? (r.pt ? p1(c.f + 0.0999) : aU(c.f)) : tcOf(r, { T: 0, TM: 0, TI: 0, ...(S.rows.find((q) => q.k === c.k) || h) }) < tc ? 'contribuição' : '–'}</td></tr>`).join('')}</tbody></table>`;
  if (PN.y1 === null) PN.y1 = y0;
  drawRule();
}
function drawRule() {
  const r = defRule(),
    s = $('g1s');
  if (!r) return;
  const w = s.clientWidth,
    H = s.clientHeight;
  if (!w) return;
  const g = ruleShapes(r, { x: 34, y: 20, w: w - 42, h: H - 46 });
  PN.g1 = g;
  PN.y1 = Math.max(g.y0, Math.min(g.y1, PN.y1));
  const y = PN.y1,
    k = kAt(r, y),
    v = has(r, k),
    n = need(r, y),
    X = Math.min(g.X(k + 1), g.X(y * 12 + 12)),
    bx = g.X(y * 12);
  s.innerHTML = `<rect x="${bx}" y="20" width="${g.sw}" height="${H - 46}" fill="var(--ink)" opacity=".09"/>${g.ticks.map((t) => `<line x1="34" x2="${w - 8}" y1="${t[0]}" y2="${t[0]}" stroke="var(--line)"/><text x="28" y="${t[0] + 4}" text-anchor="end">${t[1]}</text>`).join('')}${g.xl.map((t) => `<text x="${Math.min(w - 17, t[0])}" y="${H - 7}" text-anchor="middle">${t[1]}</text>`).join('')}
 <path d="${P2(g.me)}" fill="none" stroke="var(--c1)" stroke-width="3" stroke-linejoin="round"/><path d="${P2(g.law)}" fill="none" stroke="var(--c2)" stroke-width="3" stroke-linejoin="round"/>
 ${g.lab.map((l) => `<text x="${l[0]}" y="${l[1]}" text-anchor="middle" class="b">${l[2]}</text>`).join('')}
 ${v < n ? `<line x1="${X}" x2="${X}" y1="${g.Y(v)}" y2="${g.Y(n)}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3"/>` : ''}<circle cx="${X}" cy="${g.Y(n)}" r="5" fill="var(--c2)" stroke="var(--bg)" stroke-width="2"/>${v * 1 <= n + 8 ? `<circle cx="${X}" cy="${g.Y(v)}" r="6" fill="var(--c1)" stroke="var(--bg)" stroke-width="2"/>` : ''}
 ${g.hit ? `<circle cx="${g.hit.x}" cy="${g.hit.y}" r="9" fill="var(--key)" stroke="#101418" stroke-width="2.5"/><text x="${Math.min(w - 8, g.hit.x + 10)}" y="${g.hit.y - 16}" text-anchor="end" class="b">${g.hit.t}</text>` : ''}`;
  const now = y === yr(KNOW),
    f = n - v,
    ro = $('r1');
  ro.querySelector('b').textContent = y;
  ro.querySelector('span').textContent = now ? 'hoje' : k % 12 === 11 ? 'no fim do ano' : 'em ' + MESL[k % 12];
  const d = [...ro.querySelectorAll('dl div')];
  d[0].lastElementChild.textContent = showN(r, n);
  d[1].firstElementChild.textContent = now ? 'Tem' : 'Terá';
  d[1].lastElementChild.textContent = showV(r, v);
  d[2].lastElementChild.textContent = f > 1e-6 ? (r.pt ? p1(f + 0.0999) : aU(f)) : 'nada';
  document.querySelectorAll('#cal tr[data-y]').forEach((t) => t.classList.toggle('sel', +t.dataset.y === y));
  aria($('g1'), g.y0, g.y1, y, `${y}: a lei pede ${showN(r, n)}, terá ${showV(r, v)}`);
}
function aria(b, a, c, v, t) {
  b.setAttribute('aria-valuemin', a);
  b.setAttribute('aria-valuemax', c);
  b.setAttribute('aria-valuenow', v);
  b.setAttribute('aria-valuetext', t);
}
/* INSS pago: total e ano a ano */
function backText() {
  const { x, e, now } = W;
  if (!x || e.nv || !x.vh) return '';
  const m = Math.ceil(W.pay.th / x.vh);
  return `Tudo o que paga na vida, ${brl0(W.pay.th)} em dinheiro de hoje, volta em ${dif(m)} de aposentadoria.`;
}
const payNote = () =>
  O.mode === 'clt'
    ? 'É só a parte descontada do salário, com o 13º. O que já pagou é uma estimativa pelas remunerações do CNIS e pela tabela de desconto de cada época.'
    : 'O que já pagou vem das guias do CNIS. Remunerações de emprego entram pela tabela de desconto de cada época.';
function payBox() {
  const p = W.pay,
    n = W.now;
  $('trio').className = 'trio' + (n ? ' n1' : '');
  $('trio').innerHTML =
    `<div><span><i class="k p0"></i>Já pagou até hoje</span><b>${brl0(mny(p.ph, p.pn))}</b><small>de ${p.Y[0].y} a ${yr(KNOW)}</small></div>${n ? '' : `<div><span><i class="k p1"></i>Ainda vai pagar</span><b>${brl0(mny(p.fh, p.fn))}</b><small>de ${yr(KNOW + 1)} a ${W.kx ? fk(W.kx) : yr(KNOW + 360)}</small></div><div><span>Total da vida</span><b>${brl0(mny(p.th, p.tn))}</b><small>${esc(W.x && !W.e.nv ? `volta em ${dif(Math.ceil(p.th / W.x.vh))} de aposentadoria` : '')}</small></div>`}`;
  $('inN').textContent = payNote();
  if (PN.y2 === null || !p.Y.some((q) => q.y === PN.y2)) PN.y2 = Math.min(p.Y[p.Y.length - 1].y, yr(KNOW) + 1);
  drawPay();
}
function drawPay() {
  const s = $('g2s'),
    w = s.clientWidth,
    H = s.clientHeight,
    Y = W.pay.Y;
  if (!w) return;
  const V = Y.map((q) => [mny(q.ph, q.pn), mny(q.fh, q.fn)]),
    mx = Math.max(1, ...V.map((v) => v[0] + v[1])),
    st = nice(mx),
    top = Math.ceil(mx / st) * st,
    gx = 52,
    gw = w - gx - 2,
    gy = 12,
    gh = H - 38,
    cw = gw / Y.length,
    bw = Math.min(24, cw * 0.76),
    yy = (v) => gy + gh - (v / top) * gh;
  let t = '';
  for (let v = 0; v <= top + 1; v += st)
    t += `<line x1="${gx}" x2="${w}" y1="${yy(v)}" y2="${yy(v)}" stroke="var(${v ? '--line' : '--sl'})"/><text x="${gx - 8}" y="${yy(v) + 4}" text-anchor="end">${kfmt(v)}</text>`;
  const n = Y.length,
    sp = [1, 2, 5, 10].find((z) => (n / z) * 40 <= gw) || 10;
  s.innerHTML =
    t +
    Y.map((q, i) => {
      const x = gx + cw * i + (cw - bw) / 2,
        a = (V[i][0] / top) * gh,
        b = (V[i][1] / top) * gh,
        sel = q.y === PN.y2;
      return `${sel ? `<rect x="${gx + cw * i}" y="${gy}" width="${cw}" height="${gh}" fill="var(--ink)" opacity=".12"/>` : ''}${a > 0.3 ? `<rect x="${x}" y="${gy + gh - a}" width="${bw}" height="${a}" rx="${Math.min(2, a / 2)}" fill="var(--p0)"/>` : ''}${b > 0.3 ? `<rect x="${x}" y="${gy + gh - a - b}" width="${bw}" height="${b}" rx="${Math.min(2, b / 2)}" fill="var(--c1)"/>` : ''}${q.y % sp === 0 || sp === 1 ? `<text x="${Math.min(w - 17, gx + cw * (i + 0.5))}" y="${H - 7}" text-anchor="middle">${q.y}</text>` : ''}`;
    }).join('');
  PN.g2 = { gx, gw, n, y0: Y[0].y, y1: Y[n - 1].y };
  const q = Y.find((z) => z.y === PN.y2),
    ro = $('r2'),
    past = q.y <= yr(KNOW),
    d = [...ro.querySelectorAll('dl div')];
  ro.querySelector('b').textContent = q.y;
  ro.querySelector('span').textContent = past ? 'já pago' : q.r ? `${O.mode === 'clt' ? 'salário de ' : 'base de '}${brl0(inM(q.r.sal, q.r.k))}` : '';
  d[0].lastElementChild.textContent = brl0(mny(q.mh, q.mn));
  d[1].lastElementChild.textContent = brl0(mny(q.ph + q.fh, q.pn + q.fn));
  d[2].lastElementChild.textContent = brl0(mny(q.ah, q.an));
  aria($('g2'), PN.g2.y0, PN.g2.y1, q.y, `${q.y}: ${d.map((z) => z.firstElementChild.textContent + ' ' + z.lastElementChild.textContent).join(', ')}`);
}
/* esperar mais */
function waitBox() {
  const x = W.x,
    bx = $('wBox'),
    R = x && !W.e.nv ? S.rows.filter((r) => r.best && r.k >= W.kx).slice(0, 121) : [];
  bx.hidden = R.length < 13;
  if (bx.hidden) return;
  PN.R = R;
  PN.wait = Math.min(PN.wait, R.length - 1);
  const g = $('wR');
  g.max = R.length - 1;
  g.value = PN.wait;
  fill(g);
  waitDraw();
}
function waitDraw() {
  const R = PN.R,
    i = PN.wait,
    r = R[i],
    b = R[0],
    val = (q) => (PN.mon === 'h' ? q.best.vh : q.best.vn);
  $('wD').textContent = i ? `Pedindo em ${fl(r.k)}, ${dif(i)} depois` : `Pedindo logo, em ${fl(r.k)}`;
  tween($('wV'), val(r), (v) => brl0(v) + ' por mês');
  const ga = r.best.vh - b.best.vh,
    lost = i * b.best.vh;
  $('wT').textContent = !i
    ? 'Arraste para a direita e veja quanto aumenta se a pessoa esperar.'
    : ga < 1
      ? `Esperar não aumenta o valor, e deixa de receber ${brl0(lost)} no período.`
      : `São ${brl0(ga)} a mais por mês, mas deixa de receber ${brl0(lost)} no período. Só compensa depois de ${dif(Math.ceil(lost / ga))} recebendo. Em dinheiro de hoje.`;
  const s = $('wS'),
    w = s.clientWidth,
    H = s.clientHeight;
  if (!w) return;
  const V = R.map(val),
    lo = Math.min(...V),
    hi = Math.max(...V),
    pd = (hi - lo) * 0.12 || 1,
    X = (j) => 10 + (j / (R.length - 1)) * (w - 20),
    Y = (v) => H - 26 - ((v - lo + pd) / (hi - lo + 2 * pd)) * (H - 52);
  s.innerHTML = `<line x1="10" x2="${w - 10}" y1="${H - 24}" y2="${H - 24}" stroke="var(--line)"/><path d="${P2(V.map((v, j) => [X(j), Y(v)]))}" fill="none" stroke="var(--c3)" stroke-width="3" stroke-linejoin="round"/><line x1="${X(i)}" x2="${X(i)}" y1="${Y(V[i])}" y2="${H - 24}" stroke="var(--ink)" stroke-dasharray="3 3"/><circle cx="${X(i)}" cy="${Y(V[i])}" r="8" fill="var(--ink)" stroke="var(--bg)" stroke-width="2"/><text x="10" y="${H - 7}">${fk(b.k)}</text><text x="${w - 10}" y="${H - 7}" text-anchor="end">${fk(R[R.length - 1].k)}</text><text x="${w - 10}" y="${Math.max(13, Y(V[V.length - 1]) - 10)}" text-anchor="end">${brl0(V[V.length - 1])}</text>`;
}
/* liga e desliga o que muda a data */
function whatIf() {
  const k = W.kx,
    alt = (b, o) => {
      const z = simulate(b, o, true);
      return z.early ? Math.max(z.res[z.early.id].k, KNOW) : null;
    },
    L = [];
  if (PD.n)
    L.push({
      id: 'pMei',
      on: O.mei,
      t: `Acertar ${PD.n} ${PD.n === 1 ? 'mês pendente' : 'meses pendentes'}`,
      s: `custa cerca de ${brl0(PD.total)}`,
      k: alt(B, { ...O, mei: !O.mei, psc: !O.mei }),
    });
  if (FX)
    L.push({
      id: 'pFix',
      on: O.fix,
      t: `Recuperar ${FX.n} ${FX.n === 1 ? 'mês' : 'meses'} sem remuneração`,
      s: `${FX.ks.slice(0, 3).map(fn).join(', ')}${FX.n > 3 ? ' e outros' : ''}: a empresa corrige, sem custo`,
      k: alt(O.fix ? B0 : FX.b, O),
    });
  const jd = D.vinc.find((q) => q.vind.includes('IVIN-JORN-DIFERENCIADA')),
    lv = jd || [...D.vinc].reverse().find((q) => !q.ben && !q.ci && q.ini);
  if (jd || O.prof) {
    const m = O.mag ?? (lv ? +lv.ini.slice(6) * 12 + +lv.ini.slice(3, 5) - 1 : null);
    PN.mag = m;
    if (m !== null)
      L.push({
        id: 'pProf',
        on: O.prof,
        t: 'É professor(a) da educação básica',
        s: `magistério desde ${fn(m)}`,
        k: alt(B, O.prof ? { ...O, prof: false } : { ...O, prof: true, mag: m }),
      });
  }
  $('ifBox').hidden = !L.length;
  $('duo').hidden = !L.length && $('wBox').hidden;
  $('duo').classList.toggle('one', !L.length || $('wBox').hidden);
  const ef = (q) => {
    const a = q.on ? k : q.k,
      b = q.on ? q.k : k;
    if (a === null && b === null) return ['não muda a data', 0];
    if (b === null) return [q.on ? 'só assim há data' : 'passa a ter data', 1];
    if (a === null) return ['deixa sem data', 0];
    const d = b - a;
    return d > 0
      ? [`${q.on ? 'adianta' : 'adiantaria'} ${dif(d)}`, 1]
      : d < 0
        ? [`${q.on ? 'atrasa' : 'atrasaria'} ${dif(-d)}`, 0]
        : ['não muda a data', 0];
  };
  const f = document.activeElement && document.activeElement.dataset.sw;
  $('ifs').innerHTML = L.map((q) => {
    const [t, g] = ef(q);
    return `<button type="button" class="sw" role="switch" aria-checked="${q.on}" data-sw="${q.id}"><i></i><span><b>${esc(q.t)}</b><small>${esc(q.s)}</small></span><em class="${g ? 'g' : ''}">${esc(t)}</em></button>`;
  }).join('');
  if (f) document.querySelector(`[data-sw="${f}"]`)?.focus();
}
/* todas as regras: o que cada uma pede hoje e o que vai pedir na data */
function ruleRows() {
  const y0 = yr(KNOW),
    h = W.h;
  return rAll().map((r) => {
    const x = S.res[r.id],
      yx = x ? yr(Math.max(x.k, KNOW)) : null,
      T = tcOf(r, h),
      tc = Math.ceil(r.tc() * 12 - 1e-6) / 12;
    const q = (y) => [r.pt && need(r, y) + ' pontos', r.id_(y) && a0(r.id_(y)) + ' de idade', a0(tc) + ' de contribuição'].filter(Boolean);
    return {
      r,
      x,
      hoje: q(y0),
      tem: [r.pt && p1(h.a + h.T) + ' pontos', r.id_(y0) && a0(h.a) + ' de idade', a0(T) + ' de contribuição'].filter(Boolean),
      data: yx ? q(yx) : q(2033),
      em: x ? (x.k <= KNOW ? 'já pode' : fk(x.k)) : 'não atinge',
      v: x ? (r.nv ? 'a calcular' : x.vh) : null,
      vn: x && x.vn,
    };
  });
}
function rulesTable() {
  const Q = ruleRows(),
    y0 = yr(KNOW),
    li = (a, b) => a.map((t, i) => `<span${b && b[i] !== t ? ' class="ch"' : ''}>${esc(t)}</span>`).join('');
  $('rgT').innerHTML =
    `<div class="scroll"><table class="tb rg stack"><thead><tr><th>Regra</th><th>Pede hoje, em ${y0}</th><th>Tem hoje</th><th>Vai pedir na data</th><th>Pode em</th><th class="n">Recebe por mês</th></tr></thead><tbody>${Q.map((q, i) => `<tr class="${i === 0 && q.x ? 'win' : ''}"><td><b>${esc(q.r.nome)}</b></td><td>${li(q.hoje)}</td><td>${li(q.tem)}</td><td>${li(q.data, q.hoje)}</td><td><b>${q.em}</b></td><td class="n">${q.v === null ? '' : typeof q.v === 'string' ? q.v : `<b>${brl0(mny(q.v, q.vn))}</b>`}</td></tr>`).join('')}</tbody></table></div>`;
}
/* no fim das contas */
function fimBox() {
  const q = W.fim;
  $('fimBox').hidden = !q;
  if (!q) return;
  const k = W.kx,
    mn = O.mode === 'mei' || O.mode === 's11',
    wg = O.mode === 'clt' ? 'Salário' : 'Base da guia',
    M = (v) => `<small>${sms(v)}</small>`;
  const bars = [
      ['Salário mínimo de hoje', q.sm0, 'p0'],
      ...(mn ? [] : [[`${wg} de hoje`, q.sal0, 'p1']]),
      ...(q.now ? [] : [[`Salário mínimo em ${yr(k)}`, q.smh, 'p0'], ...(mn ? [] : [[`${wg} em ${yr(k)}`, q.salh, 'p1']])]),
      ...(q.nv ? [] : [[q.now ? 'Aposentadoria hoje' : `Aposentadoria em ${yr(k)}`, q.vh, 'p2']]),
    ],
    mx = Math.max(...bars.map((b) => b[1]));
  $('fim').innerHTML = `${
    q.now
      ? ''
      : `<div class="scroll"><table class="tb cmp"><thead><tr><th></th><th class="n">Hoje</th><th class="n">Em ${fk(k)}, <br>valor na época</th><th class="n">Em ${fk(k)}, <br>dinheiro de hoje</th></tr></thead><tbody>
 <tr><td>Salário mínimo</td><td class="n"><b>${brl0(q.sm0)}</b></td><td class="n"><b>${brl0(q.smn)}</b></td><td class="n"><b>${brl0(q.smh)}</b></td></tr>
 ${mn ? '' : `<tr><td>${wg}</td><td class="n"><b>${brl0(q.sal0)}</b>${M(q.m0)}</td><td class="n"><b>${brl0(q.saln)}</b>${M(q.m1)}</td><td class="n"><b>${brl0(q.salh)}</b></td></tr>`}
 <tr class="hit"><td>Aposentadoria</td><td class="n"></td><td class="n"><b>${q.nv ? 'a calcular' : brl0(q.vn)}</b>${q.nv ? '' : M(q.mv)}</td><td class="n"><b>${q.nv ? 'a calcular' : brl0(q.vh)}</b></td></tr></tbody></table></div>`
  }
 <h3 class="mt2">Tudo em dinheiro de hoje</h3><div class="bars">${bars.map((b) => `<div><span>${b[0]}</span><p><i class="${b[2]}" style="width:${(b[1] / mx) * 78}%"></i><b>${brl0(b[1])}</b></p></div>`).join('')}</div>
 <dl class="exp">${fimText()
   .map((t) => `<div><dt>${t[0]}</dt><dd>${md(t[1])}</dd></div>`)
   .join('')}</dl>`;
}
function scrub(id, get, set, lim, draw) {
  const g = $(id),
    at = (e) => {
      const r = g.getBoundingClientRect(),
        y = get(e.clientX - r.left);
      if (y !== null) set(y);
    };
  g.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.buttons) {
      stopPlay();
      at(e);
    }
  });
  g.addEventListener('pointerdown', (e) => {
    stopPlay();
    at(e);
  });
  g.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!d && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    stopPlay();
    const [a, b, c] = lim();
    set(e.key === 'Home' ? a : e.key === 'End' ? b : Math.max(a, Math.min(b, c + d)));
  });
}
function stopPlay() {
  clearInterval(PN.play);
  PN.play = 0;
  $('gPlay').textContent = 'Ver ano a ano';
}
const setY1 = (y) => {
    if (y !== PN.y1) {
      PN.y1 = y;
      drawRule();
    }
  },
  setY2 = (y) => {
    if (y !== PN.y2) {
      PN.y2 = y;
      drawPay();
    }
  };
function panelEvents() {
  document.querySelectorAll('[data-m]').forEach(
    (b) =>
      (b.onclick = () => {
        PN.mon = b.dataset.m;
        dirty.add('resposta');
        dirty.add('ano-a-ano');
        draw();
      }),
  );
  scrub(
    'g1',
    (x) => {
      const g = PN.g1;
      return g ? Math.max(g.y0, Math.min(g.y1, g.y0 + Math.floor((x - 34) / g.sw))) : null;
    },
    setY1,
    () => [PN.g1.y0, PN.g1.y1, PN.y1],
  );
  scrub(
    'g2',
    (x) => {
      const g = PN.g2;
      return g ? g.y0 + Math.max(0, Math.min(g.n - 1, Math.floor(((x - g.gx) / g.gw) * g.n))) : null;
    },
    setY2,
    () => [PN.g2.y0, PN.g2.y1, PN.y2],
  );
  $('ptR').addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (b) {
      PN.rule = b.dataset.r;
      stopPlay();
      ruleBox();
    }
  });
  $('cal').addEventListener('click', (e) => {
    const t = e.target.closest('tr[data-y]');
    if (t) {
      stopPlay();
      setY1(+t.dataset.y);
    }
  });
  $('gPlay').onclick = () => {
    if (PN.play) {
      stopPlay();
      return;
    }
    const g = PN.g1,
      x = S.res[defRule().id],
      end = x ? yr(Math.max(x.k, KNOW)) : g.y1;
    let y = g.y0;
    $('gPlay').textContent = 'Parar';
    setY1(y);
    PN.play = setInterval(() => {
      if (++y > end || cur !== 'resposta') {
        stopPlay();
        return;
      }
      setY1(y);
    }, 260);
  };
  $('wR').addEventListener('input', (e) => {
    PN.wait = +e.target.value;
    fill(e.target);
    waitDraw();
  });
  $('ifs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sw]');
    if (!b) return;
    const c = $(b.dataset.sw);
    c.checked = !c.checked;
    if (c.id === 'pProf') {
      PN.rule = null;
      if (c.checked && !$('pMag').value && PN.mag !== null) $('pMag').value = `${yr(PN.mag)}-${String((PN.mag % 12) + 1).padStart(2, '0')}`;
    }
    recalc();
  });
  $('pProf').addEventListener('change', () => {
    PN.rule = null;
  });
  const tip = $('tip'),
    show = (e) => {
      const s = e.target.closest('[data-t]');
      if (!s || !s.dataset.t || s.tagName === 'BUTTON') {
        tip.hidden = true;
        return;
      }
      tip.hidden = false;
      tip.textContent = s.dataset.t;
      const r = s.getBoundingClientRect(),
        w = tip.offsetWidth;
      tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
      tip.style.top = r.top - tip.offsetHeight - 8 + 'px';
    };
  for (const i of ['cells', 'calcI']) {
    $(i).addEventListener('pointermove', show);
    $(i).addEventListener('pointerdown', show);
    $(i).addEventListener('pointerleave', () => (tip.hidden = true));
  }
  document.querySelectorAll('[data-c]').forEach(
    (b) =>
      (b.onclick = () => {
        PN.ctab = b.dataset.c;
        calcTable();
      }),
  );
  new ResizeObserver(() => {
    if (cur === 'calculo' && W) drawCalc();
  }).observe($('v-calc'));
  window.addEventListener('scroll', () => (tip.hidden = true), { passive: true });
  for (const i of ['cpR', 'cpR2']) $(i).onclick = (e) => copy(e.target, textResp(), i === 'cpR' ? 'bx1' : 'bx5');
  $('mini').onclick = () => window.scrollTo({ top: 0, behavior: RM.matches ? 'auto' : 'smooth' });
  new IntersectionObserver(([e]) =>
    $('mini').classList.toggle('on', cur === 'resposta' && !e.isIntersecting && e.boundingClientRect.top < 0),
  ).observe($('hero'));
  const ro = new ResizeObserver(() => {
    if (cur !== 'resposta' || !W || dirty.has('resposta')) return;
    drawRule();
    drawPay();
    if (PN.R && !$('wBox').hidden) waitDraw();
  });
  ro.observe($('g1s'));
}
/* texto para mandar por mensagem */
function textResp() {
  const { e, x, h, now } = W,
    H = heroLines(),
    p = W.pay,
    t = (s) => s.replace(/\u00a0/g, ' ').replace(/\*\*/g, ''),
    L = [`Aposentadoria pelo INSS${D.ident.nome ? ' - ' + nomeP() : ''}`, now || !x ? H.big + '. ' + H.ls : `Primeira data: ${fl(x.k)}. ${H.ls}`];
  if (x) {
    const M = memNow();
    L.push(
      '',
      whyText(),
      '',
      ...(M
        ? [
            `Valor: média de ${brl0(M.med)} (${M.n} salários corrigidos) x ${Math.round(M.cf * 100)}% = ${brl0(M.vh)} por mês, em dinheiro de hoje.`,
            '',
          ]
        : []),
      now
        ? `INSS pago até hoje: ${brl0(p.ph)} em dinheiro de hoje.`
        : `INSS: já pagou ${brl0(p.ph)} e ainda vai pagar ${brl0(p.fh)} até lá, em dinheiro de hoje.`,
      '',
    );
    for (const q of fimText()) L.push(q[0] + ': ' + q[1]);
  }
  if (PD.n) L.push('', `Pendências no CNIS: ${PD.n} ${PD.n === 1 ? 'mês' : 'meses'} a acertar, custo estimado de ${brl(PD.total)}.`);
  L.push(
    '',
    `Premissas: ${O.mode === 'clt' ? 'salário +' + pc(O.g) + ', ' : ''}salário mínimo +${pc(O.smg)} e inflação de ${pc(O.inf)} ao ano.`,
    'Estimativa pelas regras vigentes em dezembro de 2026. Confirme no Meu INSS.',
  );
  return L.map(t).join('\n');
}
const nomeP = () =>
  (D.ident.nome || '')
    .toLowerCase()
    .replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase())
    .replace(/ (Da|De|Do|Das|Dos|E) /g, (m) => m.toLowerCase());

/* ---------- ano a ano ---------- */
function yearData() {
  const r = defRule(),
    kx = W.kx ?? KNOW + 360,
    m = new Map();
  let an = W.pay.pn,
    ah = W.pay.ph;
  for (const q of S.rows) {
    if (q.k < KNOW) continue;
    if (q.k > kx) break;
    const n = q.k > KNOW ? q.ct * f13(q) : 0;
    an += n;
    ah += E.real(n, q.k);
    const y = yr(q.k),
      z = m.get(y) || { y, n: 0, h: 0 };
    z.n += n;
    z.h += E.real(n, q.k);
    z.q = q;
    z.an = an;
    z.ah = ah;
    m.set(y, z);
  }
  const c = m.get(yr(KNOW)),
    t = W.pay.Y.find((q) => q.y === yr(KNOW));
  if (c && t) {
    c.n = t.pn + t.fn;
    c.h = t.ph + t.fh;
  }
  return { r, Y: [...m.values()], kx };
}
function monthData() {
  let an = W.pay.pn,
    ah = W.pay.ph;
  const kx = W.kx ?? KNOW + 360;
  return S.rows
    .filter((q) => q.k >= KNOW && q.k <= kx)
    .map((q) => {
      const n = q.k > KNOW ? q.ct * f13(q) : 0;
      an += n;
      ah += E.real(n, q.k);
      return { q, n, h: E.real(n, q.k), an, ah };
    });
}
function renderAno() {
  press();
  const { r, Y, kx } = yearData(),
    mo = PN.tab === 'mes',
    yl = r ? limY(r) : 0,
    wg = O.mode === 'clt' ? 'Salário' : 'Base',
    L = r ? (r.pt ? ['Pontos que tem', 'Pontos que a lei pede'] : ['Idade que tem', 'Idade que a lei pede']) : [];
  document.querySelectorAll('[data-t]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === PN.tab));
  $('anS').textContent =
    `${r && yr(KNOW) < yl ? `${r.pt ? 'Os pontos exigidos sobem' : 'A idade exigida sobe'} todo janeiro até ${yl}, quando ${r.pt ? `param em ${need(r, yl)}` : `para em ${a0(need(r, yl))}`}. ` : ''}Valores em ${PN.mon === 'h' ? 'dinheiro de hoje' : 'valor da época'}.`;
  const head = [
    mo ? 'Mês' : 'Ano',
    'Idade',
    'Contribuição',
    ...L,
    'Salário mínimo',
    wg,
    'INSS por mês',
    ...(mo ? [] : ['INSS no ano']),
    'Já pagou, somado',
  ];
  const row = (l, q, n, h, an, ah, hit, mark) =>
    `<tr class="${hit ? 'hit' : mark ? 'win' : ''}"><td><b>${l}</b>${hit ? `<small>${W.now ? 'já pode' : 'aposenta'}${mo || W.now ? '' : ' em ' + MESL[kx % 12]}</small>` : mark ? '<small>para de subir</small>' : ''}</td><td>${ac(q.a)}</td><td>${ac(q.T)}</td>${r ? `<td class="n">${showV(r, r.pt ? q.a + q.T : q.a)}</td><td class="n"><b>${showN(r, need(r, yr(q.k)))}</b></td>` : ''}<td class="n">${brl0(inM(q.sm, q.k))}</td><td class="n">${brl0(inM(q.sal, q.k))}</td><td class="n">${brl(inM(q.ct, q.k))}</td>${mo ? '' : `<td class="n">${n ? brl0(mny(h, n)) : ''}</td>`}<td class="n">${brl0(mny(ah, an))}</td></tr>`;
  let body;
  if (mo) {
    let y = 0;
    body = monthData()
      .map((m) => {
        const c = yr(m.q.k),
          g =
            c !== y
              ? `<tr class="yh"><th colspan="${head.length}" scope="rowgroup">${c}${r ? ` <span>a lei pede ${showN(r, need(r, c))}${r.pt ? ' pontos' : ''}</span>` : ''}</th></tr>`
              : '';
        y = c;
        return g + row(fk(m.q.k), m.q, m.n, m.h, m.an, m.ah, m.q.k === kx && W.x);
      })
      .join('');
  } else body = Y.map((z) => row(z.y, z.q, z.n, z.h, z.an, z.ah, W.x && z.y === yr(kx), z.y === yl && yr(KNOW) < yl)).join('');
  $('anT').innerHTML =
    `<div class="scroll"><table class="tb yt"><thead><tr>${head.map((h, i) => `<th class="${i > 2 ? 'n' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function anoMatrix() {
  const mo = PN.tab === 'mes',
    { r, Y } = yearData(),
    A = mo
      ? monthData().map((m) => ({ l: fn(m.q.k), q: m.q, n: m.n, h: m.h, an: m.an, ah: m.ah }))
      : Y.map((z) => ({ l: z.y, q: z.q, n: z.n, h: z.h, an: z.an, ah: z.ah }));
  return [
    [
      mo ? 'Mês' : 'Ano',
      'Idade',
      'Contribuição',
      ...(r ? [r.pt ? 'Pontos que tem' : 'Idade que tem', r.pt ? 'Pontos que a lei pede' : 'Idade que a lei pede'] : []),
      'Salário mínimo',
      'Salário',
      'INSS por mês',
      'INSS no período',
      'INSS somado',
      'INSS por mês (hoje)',
      'INSS no período (hoje)',
      'INSS somado (hoje)',
    ],
    ...A.map((a) => [
      a.l,
      ac(a.q.a),
      ac(a.q.T),
      ...(r ? [showV(r, r.pt ? a.q.a + a.q.T : a.q.a), showN(r, need(r, yr(a.q.k)))] : []),
      num(a.q.sm),
      num(a.q.sal),
      num(a.q.ct),
      num(a.n),
      num(a.an),
      num(E.real(a.q.ct, a.q.k)),
      num(a.h),
      num(a.ah),
    ]),
  ];
}

/* ---------- pendências ---------- */
function pendRows() {
  const R = [];
  for (const [z, t, g] of [
    [PD.lc.filter((q) => q.mei), 'Pago só como MEI (5%)', 'Complementar 15% do mínimo em GPS código 1910'],
    [PD.lc.filter((q) => !q.mei), 'Pago só no plano simplificado (11%)', 'Complementar 9% do mínimo em GPS'],
  ])
    if (z.length)
      R.push({ m: z.length > 1 ? `${fn(z[0].k)} a ${fn(z[z.length - 1].k)}` : fn(z[0].k), n: z.length, t, g, c: z.reduce((p, q) => p + q.t, 0) });
  for (const q of PD.ps)
    R.push({
      m: fn(q.k),
      n: 1,
      t: `Faltam ${brl(q.falta)} para chegar ao mínimo`,
      g: q.livre ? 'Pedir ao INSS para usar a sobra de ' + q.fontes.map((f) => fn(f.k)).join(' e ') : 'Complementar em DARF código 1872',
      c: q.t,
    });
  for (const q of PD.lw) R.push({ m: fn(q.k), n: 1, t: `Recolhido abaixo do mínimo, faltam ${brl(q.falta)}`, g: 'Complementar a diferença', c: q.t });
  for (const m of B.miss)
    R.push({
      m: m.ms.length > 6 ? `${fn(m.ms[0])} a ${fn(m.ms[m.ms.length - 1])}` : m.ms.map(fn).join(', '),
      n: m.ms.length,
      t: 'Sem remuneração: ' + m.v.nome,
      g: 'A empresa corrige a informação, ou a pessoa leva os holerites ao INSS',
      c: 0,
    });
  return R;
}
function renderPend() {
  const has = PD.n || B.miss.length;
  if (!has) {
    $('v-pend').innerHTML = '<h2>Pendências</h2><p class="sub">Nenhum mês a acertar neste CNIS.</p>';
    return;
  }
  const y = simulate(B, { ...O, mei: true, psc: true }, true),
    z = simulate(B, { ...O, mei: false, psc: false }, true),
    a = y.early && y.res[y.early.id],
    b = z.early && z.res[z.early.id],
    g = a && b ? Math.max(b.k, KNOW) - Math.max(a.k, KNOW) : 0,
    dt = (q) => (!q ? 'não atinge' : q.k <= KNOW ? 'já pode' : fk(q.k)),
    R = pendRows();
  $('v-pend').innerHTML =
    `<h2>O que acertar no CNIS</h2>${PD.n ? `<div class="trio"><div><span>Custo estimado</span><b>${brl0(PD.total)}</b><small>${PD.n} ${PD.n === 1 ? 'mês' : 'meses'}, com juros até hoje</small></div><div><span>Sem acertar</span><b>${dt(b)}</b><small>primeira data</small></div><div><span>Acertando</span><b>${dt(a)}</b><small>${g > 0 ? dif(g) + ' antes' : a && !b ? 'passa a ter data' : 'mesma data'}</small></div></div>` : ''}
 <div class="scroll mt2"><table class="tb stack"><thead><tr><th>Mês</th><th>Problema</th><th>Como resolver</th><th class="n">Custo</th></tr></thead><tbody>${R.map((q) => `<tr><td><b>${q.m}</b>${q.n > 1 ? `<small>${q.n} meses</small>` : ''}</td><td>${esc(q.t)}</td><td>${esc(q.g)}</td><td class="n"><b>${q.c ? brl(q.c) : 'sem custo'}</b></td></tr>`).join('')}</tbody></table></div>
 ${PD.ps.some((x) => !x.livre && x.t < 10) ? '<p class="fine">DARF abaixo de R$ 10,00 não é aceito pelo banco. Pergunte no INSS como juntar os meses do mesmo ano.</p>' : ''}<p class="fine">O valor final sai na guia emitida pela Receita ou pelo INSS. Confirme antes de pagar.</p>`;
}

/* navegação e controles de arrastar */
function route() {
  const h = location.hash.slice(1);
  cur = VW[h] ? h : 'resposta';
  document
    .querySelectorAll('.tabs a')
    .forEach((a) => (a.dataset.v === cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  for (const k in VW) $(VW[k][0]).hidden = k !== cur;
  $('hero').hidden = cur !== 'resposta';
  $('mini').classList.remove('on');
  const c = document.querySelector('.tabs a[aria-current]'),
    n = c && c.parentElement;
  if (n) n.scrollLeft = c.offsetLeft - n.offsetLeft - 16;
  $('pf').hidden = cur === 'extrato';
  document.body.dataset.tab = cur;
  document.querySelector('footer').hidden = cur === 'relatorio';
  if (cur === 'relatorio') pdfLib().catch(() => {});
  draw();
}
const RG = [
    ['pSal', 'rSal'],
    ['pG', 'rG'],
    ['pSm', 'rSm'],
    ['pInf', 'rInf'],
  ],
  fill = (r) => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min)) * 100 + '%');
const syncR = () => {
  for (const [a, b] of RG) {
    $(b).value = pnum($(a).value);
    fill($(b));
  }
};
const csv = (T) =>
  '\ufeff' +
  T.map((r) =>
    r
      .map((c) => {
        c = String(c);
        return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      })
      .join(';'),
  ).join('\r\n');
function save(nome, dados, tipo = 'text/csv;charset=utf-8') {
  const u = URL.createObjectURL(new Blob([dados], { type: tipo })),
    a = document.createElement('a');
  a.href = u;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4e4);
}
async function copy(btn, txt, box) {
  const old = btn.dataset.t0 || (btn.dataset.t0 = btn.textContent);
  try {
    await navigator.clipboard.writeText(txt);
    btn.textContent = 'Copiado';
  } catch {
    const b = $(box);
    b.hidden = false;
    b.value = txt;
    b.focus();
    b.select();
    btn.textContent = 'Selecionado: use Ctrl+C';
  }
  setTimeout(() => (btn.textContent = old), 2400);
}

export {
  $,
  B,
  D,
  E,
  FX,
  MES,
  O,
  P2,
  PD,
  PN,
  RG,
  S,
  S0,
  W,
  a0,
  aU,
  anoMatrix,
  avisos,
  backText,
  brl,
  brl0,
  calRows,
  copy,
  csv,
  dif,
  dirty,
  esc,
  fill,
  fimText,
  fk,
  fl,
  fn,
  handleFile,
  heroLines,
  kfmt,
  lifeCells,
  limY,
  need,
  nice,
  nomeP,
  num,
  p1,
  panelEvents,
  payNote,
  pc,
  pendRows,
  recalc,
  renderAno,
  route,
  ruleRows,
  ruleShapes,
  run,
  save,
  showN,
  showV,
  sms,
  status,
  syncR,
  tcOf,
  whyText,
  x1,
  yearData,
  yr,
};
