// Memória de cálculo, na tela e no PDF.
import { $, B, E, O, PN, S, brl, brl0, esc, fk, fl, fn, kfmt, nice, num, pc, yr } from './tela.js';
import { KEC, KNOW, memoria, selicSum, simulate } from '../lib/cnis/calculo.js';
import { C } from './relatorio.js';

/* ---------- memória de cálculo ---------- */
function memNow() {
  const r = S.got.find((q) => !q.nv);
  return r ? memoria(S, B, r.id) : null;
}
const fbet = (a) => `${fn(a[0])} e ${fn(a[a.length - 1])}`,
  dec = (v, n) => v.toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n }),
  fper = (a) => (a.length ? (a.length === 1 ? fn(a[0]) : `${fn(a[0])} a ${fn(a[a.length - 1])}`) : '');
/* os passos da conta, iguais na tela e no PDF: [título, conta, resultado] */
function memSteps(M) {
  const F = O.sx === 'F',
    L = [],
    p = M.V.filter((a) => !a.fut),
    n = (x) => x.toLocaleString('pt-BR'),
    fut = M.n2 > 0;
  L.push([
    'Corrigir pela inflação',
    `${n(M.n1)} ${M.n1 === 1 ? 'salário' : 'salários'} do CNIS${p.length ? `, de ${fper(p.map((a) => a.k))}` : ''}${fut ? `, mais ${n(M.n2)} até ${fk(M.k0)}` : ''}.${M.drop.length ? ` ${M.drop.length === 1 ? 'O menor fica' : `Os ${M.drop.length} menores ficam`} de fora, como a lei permite.` : ''}`,
    `${n(M.n)} salários`,
  ]);
  L.push(['Somar', fut ? `${brl0(M.s1)} do CNIS + ${brl0(M.s2)} dos próximos anos` : 'Todos os salários já corrigidos', brl0(M.s1 + M.s2)]);
  L.push(['Tirar a média', `${brl0(M.s1 + M.s2)} ÷ ${n(M.dv)} meses${M.dv > M.n ? ' (divisor mínimo da lei)' : ''}`, brl(M.med)]);
  L.push([
    'Achar o percentual',
    M.r.full
      ? 'O pedágio de 100% paga a média inteira'
      : `60% + 2% por ano completo acima de ${M.lim}${M.anos > M.lim ? `: ${M.anos} - ${M.lim} = ${M.anos - M.lim} anos, mais ${(M.anos - M.lim) * 2}%` : `: tem ${M.anos}`}${O.cap && M.anos - M.lim > 20 ? ', limitado a 100%' : ''}`,
    Math.round(M.cf * 100) + '%',
  ]);
  L.push(['Aplicar o percentual', `${brl(M.med)} × ${Math.round(M.cf * 100)}%`, brl(M.bruto)]);
  L.push([
    'Conferir o mínimo e o teto',
    `Em dinheiro de hoje, o mínimo da data vale ${brl0(M.smh)} e o teto ${brl0(M.tth)}`,
    M.bruto < M.smh - 0.005 ? 'sobe para ' + brl(M.vh) : M.bruto > M.tth + 0.005 ? 'cai para ' + brl(M.vh) : brl(M.vh),
  ]);
  if (M.inf > 1.0005)
    L.push(['Passar para a época', `${brl(M.vh)} × ${dec(M.inf, 4)}, a inflação de ${pc(O.inf)} ao ano até ${fk(M.k0)}`, brl(M.vn)]);
  return L;
}
/* salários somados por ano */
function memYears(M) {
  const m = new Map();
  for (const a of M.V) {
    const y = yr(a.k),
      q = m.get(y) || { y, n: 0, v: 0, h: 0, f: 0 };
    q.n++;
    q.v += a.v;
    q.h += a.h;
    if (a.fut) q.f++;
    m.set(y, q);
  }
  return [...m.values()].map((q) => ({ ...q, fut: q.f > q.n / 2 }));
}
/* quanto o valor muda com cada premissa */
let MSC = null;
function memScen(M) {
  if (MSC && MSC.S === S) return MSC.L;
  const L = [],
    w = O.mode === 'clt' || O.mode === 'c20',
    add = (t, o, on) => {
      const z = on ? S : simulate(B, { ...O, ...o }, true),
        x = z.early && (on ? S.res[M.r.id] : z.res[M.r.id]);
      if (x && x.vh) L.push({ t, on, med: E.real(x.med, x.k), cf: x.cf, vh: x.vh, k: x.k, piso: x.piso });
    };
  if (w && M.n2) {
    const mid = Math.round(O.inf + O.g) / 2,
      G = [...new Set([O.inf, mid, O.g])].sort((a, b) => a - b);
    for (const g of G)
      add(
        g === O.g
          ? `Salário sobe ${pc(g)} ao ano (usado aqui)`
          : g === O.inf
            ? `Salário só acompanha a inflação, ${pc(g)}`
            : `Salário sobe ${pc(g)} ao ano`,
        { g },
        g === O.g,
      );
    if (O.mode === 'clt' && Math.abs(B.sal - O.sal) > B.sal * 0.03) add(`Partindo da média dos últimos 12 meses, ${brl0(B.sal)}`, { sal: B.sal });
  } else add('Conta deste estudo', {}, true);
  if (M.cf > 1.001) add('Percentual limitado a 100% da média', { cap: true });
  if (M.X.some((q) => q.w === 'lc' && q.c)) add('Pagando o complemento do MEI desses meses', { meiC: true });
  MSC = { S, L };
  return L;
}
/* o que não entrou na média e por quê */
function memOut(M) {
  const L = [],
    lc = M.X.filter((q) => q.w === 'lc' && q.c),
    l2 = M.X.filter((q) => q.w === 'lc' && !q.c),
    lo = M.X.filter((q) => q.w === 'low'),
    mn = M.X.filter((q) => q.w === 'min'),
    ks = (a) => a.map((q) => q.k),
    nm = (a) => `${a.length} ${a.length === 1 ? 'mês' : 'meses'}`;
  if (lc.length) {
    const c = lc.reduce((t, q) => {
        const r = B.M.get(q.k);
        return t + E.sm(q.k) * (r.mei ? 0.15 : 0.09) * (1 + selicSum(q.k + 2) / 100);
      }, 0),
      z = memScen(M).find((q) => /complemento do MEI/.test(q.t));
    L.push([
      `${nm(lc)}, entre ${fbet(ks(lc))}`,
      `MEI pago junto com emprego. O salário do emprego entrou. Os 5% do MEI só entram nesta regra se for pago o complemento${z && z.vh > M.vh + 1 ? `, que custa cerca de ${brl0(c)} e subiria a aposentadoria em ${brl0(z.vh - M.vh)} por mês` : ''}.`,
    ]);
  }
  if (l2.length) L.push([`${nm(l2)}, entre ${fbet(ks(l2))}`, 'MEI ou plano simplificado sem complemento: só conta na aposentadoria por idade.']);
  if (lo.length)
    L.push([ks(lo).map(fn).join(', '), `Recolhimento abaixo do mínimo da época (${brl(lo.reduce((t, q) => t + q.v, 0))}), sem complemento.`]);
  if (mn.length) L.push([ks(mn).map(fn).join(', '), 'Mês abaixo do salário mínimo: não conta sem o acerto.']);
  const fx = [...new Set(B.miss.flatMap((m) => m.ms))].filter((k) => k > KEC && !B.M.get(k)?.nok);
  if (fx.length)
    L.push([
      fx.length > 4 ? `${nm(fx.map((k) => ({ k })))}, entre ${fbet(fx)}` : fx.map(fn).join(', '),
      'Sem remuneração no CNIS. Entram quando a empresa corrigir.',
    ]);
  if (M.drop.length)
    L.push([
      M.drop.length > 6 ? `${M.drop.length} meses, entre ${fbet(M.drop.map((a) => a.k))}` : M.drop.map((a) => fn(a.k)).join(', '),
      `${M.drop.length === 1 ? 'Menor salário' : 'Menores salários'}, descartado${M.drop.length === 1 ? '' : 's'} porque só reduziria${M.drop.length === 1 ? '' : 'm'} a média.`,
    ]);
  L.push(['13º salário', 'Paga INSS, mas a lei não deixa entrar na média.']);
  return L;
}
const eqHTML = (M) =>
  `<div class="eq"><div><span>Média dos salários</span><b>${brl0(M.med)}</b><small>${M.n.toLocaleString('pt-BR')} meses, corrigidos</small></div><i>×</i><div><span>Percentual</span><b>${Math.round(M.cf * 100)}%</b><small>${M.r.full ? 'pedágio de 100%' : `${M.anos} anos de contribuição`}</small></div><i>=</i><div class="r"><span>Aposentadoria</span><b>${brl0(M.vh)}</b><small>${M.bruto < M.smh - 0.005 ? 'subiu para o mínimo da data' : 'em dinheiro de hoje'}</small></div></div>`;
function eqBox() {
  const M = memNow();
  $('eqBox').hidden = !M;
  if (!M) return;
  $('eqI').innerHTML =
    eqHTML(M) +
    `<p class="fine">${M.n2 ? `Média do que já está no CNIS: ${brl0(M.s1 / Math.max(1, M.n1))}. Média dos salários dos próximos anos: ${brl0(M.s2 / M.n2)}, com reajuste de ${pc(O.g)} ao ano.` : ''}</p>`;
}
function renderCalc() {
  const M = memNow(),
    box = $('calcI');
  $('calcT').hidden = !M;
  if (!M) {
    box.innerHTML = '<h2>Memória de cálculo</h2><p class="sub">Nenhuma regra com valor calculável nesta situação.</p>';
    return;
  }
  const SC = memScen(M);
  box.innerHTML = `<h2>Memória de cálculo</h2><p class="sub">Regra ${esc(M.r.nome)}, em ${fl(M.k0)}. Tudo em dinheiro de hoje, até o último passo.</p>${eqHTML(M)}
 <ol class="stp">${memSteps(M)
   .map((s) => `<li><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div><strong>${esc(s[2])}</strong></li>`)
   .join('')}</ol>
 <h2 class="mt">De onde vem a média</h2>${M.n2 ? `<p class="sub">O que já está no CNIS dá média de <b>${brl0(M.s1 / Math.max(1, M.n1))}</b>. Os próximos anos têm média de <b>${brl0(M.s2 / M.n2)}</b>${M.s2 / M.n2 > M.s1 / Math.max(1, M.n1) + 1 ? ' e puxam o valor para cima' : ''}.</p>` : ''}
 <div class="g"><svg id="g3s" aria-hidden="true"></svg></div><div class="leg"><span><i class="k p0"></i>salários do CNIS</span>${M.n2 ? '<span><i class="k p1"></i>salários projetados</span>' : ''}<span><i class="k ln"></i>média final</span></div>
 ${SC.length > 1 ? `<h2 class="mt">Quanto o valor muda com a premissa</h2><div class="scroll"><table class="tb stack"><thead><tr><th>Se</th><th class="n">Média</th><th class="n">Percentual</th><th class="n">Recebe por mês, hoje</th></tr></thead><tbody>${SC.map((q) => `<tr class="${q.on ? 'win' : ''}"><td>${q.on ? '<b>' : ''}${esc(q.t)}${q.on ? '</b>' : ''}${q.k !== M.k0 ? `<small>aposenta em ${fk(q.k)}</small>` : ''}</td><td class="n">${brl0(q.med)}</td><td class="n">${Math.round(q.cf * 100)}%</td><td class="n"><b>${brl0(q.vh)}</b>${q.piso ? '<small>o próprio mínimo</small>' : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
 <h2 class="mt">O que não entrou na média</h2><dl class="exp out">${memOut(M)
   .map((t) => `<div><dt>${esc(t[0])}</dt><dd>${esc(t[1])}</dd></div>`)
   .join('')}</dl>`;
  drawCalc();
  calcTable();
}
function drawCalc() {
  const s = $('g3s'),
    M = memNow();
  if (!s || !M) return;
  const w = s.clientWidth,
    H = s.clientHeight;
  if (!w) return;
  const Y = memYears(M),
    y0 = Y[0].y,
    y1 = Y[Y.length - 1].y,
    n = y1 - y0 + 1,
    mx = Math.max(M.med, ...Y.map((q) => q.h / q.n)),
    st = nice(mx),
    top = Math.ceil(mx / st) * st,
    gx = 52,
    gw = w - gx - 2,
    gy = 16,
    gh = H - 42,
    cw = gw / n,
    bw = Math.min(24, cw * 0.76),
    yy = (v) => gy + gh - (v / top) * gh,
    sp = [1, 2, 5, 10].find((z) => (n / z) * 40 <= gw) || 10;
  let t = '';
  for (let v = 0; v <= top + 1; v += st)
    t += `<line x1="${gx}" x2="${w}" y1="${yy(v)}" y2="${yy(v)}" stroke="var(${v ? '--line' : '--sl'})"/><text x="${gx - 8}" y="${yy(v) + 4}" text-anchor="end">${kfmt(v)}</text>`;
  for (const q of Y) {
    const i = q.y - y0,
      x = gx + cw * i + (cw - bw) / 2,
      h = (q.h / q.n / top) * gh;
    t += `<rect x="${x}" y="${gy + gh - h}" width="${bw}" height="${h}" rx="2" fill="var(${q.fut ? '--c1' : '--p0'})"/>`;
  }
  for (let i = 0; i < n; i++)
    if ((y0 + i) % sp === 0 || sp === 1) t += `<text x="${Math.min(w - 17, gx + cw * (i + 0.5))}" y="${H - 7}" text-anchor="middle">${y0 + i}</text>`;
  t += `<line x1="${gx}" x2="${w}" y1="${yy(M.med)}" y2="${yy(M.med)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 4"/><text x="${gx + 6}" y="${yy(M.med) - 8}" class="b">média ${brl0(M.med)}</text>`;
  for (const q of Y)
    t += `<rect x="${gx + cw * (q.y - y0)}" y="${gy}" width="${cw}" height="${gh}" fill="transparent" data-t="${q.y}: ${q.n} ${q.n === 1 ? 'mês' : 'meses'}, média corrigida de ${brl0(q.h / q.n)}"/>`;
  s.innerHTML = t;
}
const memSit = (a) => (a.drop ? 'descartado' : a.fut ? 'projetado' : 'CNIS');
function calcTable() {
  const M = memNow(),
    mo = PN.ctab === 'mes';
  document.querySelectorAll('[data-c]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === PN.ctab));
  if (!M) return;
  $('calcS').textContent = `${M.n.toLocaleString('pt-BR')} salários somam ${brl(M.s1 + M.s2)}. Fator é a inflação do mês até ${fl(KNOW)}.`;
  $('calcB').innerHTML = mo
    ? `<div class="scroll"><table class="tb mt0"><thead><tr><th>Mês</th><th class="n">Salário</th><th class="n">Fator</th><th class="n">Corrigido, hoje</th><th>Origem</th></tr></thead><tbody>${M.A.map((a) => `<tr class="${a.drop ? 'off' : ''}"><td>${fn(a.k)}</td><td class="n">${brl(a.v)}</td><td class="n">${dec(a.h / a.v, 4)}</td><td class="n"><b>${brl(a.h)}</b></td><td>${memSit(a)}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="scroll"><table class="tb"><thead><tr><th>Ano</th><th class="n">Meses</th><th class="n">Salário médio, na época</th><th class="n">Salário médio, corrigido</th><th class="n">Soma corrigida</th></tr></thead><tbody>${memYears(
        M,
      )
        .map(
          (q) =>
            `<tr><td><b>${q.y}</b>${q.f ? `<span class="mut"> ${q.f === q.n ? 'projetado' : `${q.f} projetado${q.f > 1 ? 's' : ''}`}</span>` : ''}</td><td class="n">${q.n}</td><td class="n">${brl(q.v / q.n)}</td><td class="n"><b>${brl(q.h / q.n)}</b></td><td class="n">${brl(q.h)}</td></tr>`,
        )
        .join(
          '',
        )}<tr class="hit"><td><b>Total</b></td><td class="n"><b>${M.n}</b></td><td class="n"></td><td class="n"><b>${brl((M.s1 + M.s2) / M.n)}</b></td><td class="n"><b>${brl(M.s1 + M.s2)}</b></td></tr></tbody></table></div>`;
}
function calcMatrix() {
  const M = memNow();
  return [
    ['Mês', 'Salário de contribuição', 'Fator de correção', 'Salário corrigido (hoje)', 'Origem'],
    ...M.A.map((a) => [fn(a.k), num(a.v), dec(a.h / a.v, 6), num(a.h), memSit(a)]),
    ['Soma', '', '', num(M.s1 + M.s2), ''],
    ['Meses', '', '', M.dv, ''],
    ['Média', '', '', num(M.med), ''],
    ['Percentual', '', '', Math.round(M.cf * 100) + '%', ''],
    ['Aposentadoria (hoje)', '', '', num(M.vh), ''],
    ['Aposentadoria (na época)', '', '', num(M.vn), ''],
  ];
}
/* páginas da memória no PDF */
function repCalc(q) {
  const M = memNow();
  if (!M) return;
  const { X, R, W: FW } = q;
  q.add();
  q.text('Memória de cálculo', X, q.y + 4, { z: 22, b: 1 });
  q.y += 22;
  q.para(`Regra ${M.r.nome}, em ${fl(M.k0)}. Tudo em dinheiro de hoje, até o último passo.`, { z: 10, c: C.g, gap: 4 });
  const t0 = q.y,
    bx = (x, l, v, s, a) => {
      q.text(l, x, t0 + 18, { z: 9.5, b: 1 });
      q.text(v, x, t0 + 42, { z: 21, b: 1 });
      q.text(s, x, t0 + 56, { z: 8.5 });
    };
  q.rect(X, t0, FW, 68, C.k, 6);
  bx(X + 16, 'Média dos salários', brl0(M.med), `${M.n} meses, corrigidos`);
  q.text('×', X + 160, t0 + 42, { z: 20, b: 1, a: 'c' });
  bx(X + 190, 'Percentual', Math.round(M.cf * 100) + '%', M.r.full ? 'pedágio de 100%' : `${M.anos} anos de contribuição`);
  q.text('=', X + 318, t0 + 42, { z: 20, b: 1, a: 'c' });
  bx(X + 346, 'Aposentadoria', brl0(M.vh), M.bruto < M.smh - 0.005 ? 'subiu para o mínimo da data' : 'em dinheiro de hoje');
  q.y = t0 + 88;
  memSteps(M).forEach((s, i) => {
    const L = q.wrap(s[1], 290, 8.9),
      h = Math.max(13, L.length * 11.6) + 7;
    q.room(h);
    q.text(`${i + 1}. ${s[0]}`, X, q.y, { z: 9.2, b: 1 });
    L.forEach((l, j) => q.runs(l, X + 150, q.y + j * 11.6, 8.9, C.i));
    q.text(s[2], R, q.y, { z: 9.8, b: 1, a: 'r' });
    q.line(X, q.y + h - 11, R, q.y + h - 11, C.l, 0.5);
    q.y += h;
  });
  q.y += 4;
  q.h('De onde vem a média', 12.5, 8, 160);
  q.y += 5;
  if (M.n2)
    q.para(`O que já está no CNIS dá média de **${brl0(M.s1 / Math.max(1, M.n1))}**. Os próximos anos têm média de **${brl0(M.s2 / M.n2)}**.`, {
      z: 9.5,
      gap: 2,
    });
  {
    const Y = memYears(M),
      y0 = Y[0].y,
      n = Y[Y.length - 1].y - y0 + 1,
      gh = 84,
      tp0 = q.y + 2,
      mx = Math.max(M.med, ...Y.map((z) => z.h / z.n)),
      st = nice(mx),
      tp = Math.ceil(mx / st) * st,
      gx = X + 38,
      gw = R - gx,
      cw = gw / n,
      bw = Math.min(16, cw * 0.76),
      yy = (v) => tp0 + gh - (v / tp) * gh;
    for (let v = 0; v <= tp + 1; v += st) {
      q.line(gx, yy(v), R, yy(v), v ? C.l : C.g, 0.6);
      q.text(kfmt(v), gx - 6, yy(v) + 3, { z: 8.5, c: C.g, a: 'r' });
    }
    for (const z of Y) {
      const h = (z.h / z.n / tp) * gh;
      q.rect(gx + cw * (z.y - y0) + (cw - bw) / 2, tp0 + gh - h, bw, h, z.fut ? C.me : C.p0);
    }
    const sp = [1, 2, 5, 10].find((z) => (n / z) * 30 <= gw) || 10;
    for (let i = 0; i < n; i++)
      if ((y0 + i) % sp === 0 || sp === 1) q.text(String(y0 + i), gx + cw * (i + 0.5), tp0 + gh + 12, { z: 8.5, c: C.g, a: 'c' });
    q.line(gx, yy(M.med), R, yy(M.med), C.i, 1.4);
    q.text('média ' + brl0(M.med), gx + 4, yy(M.med) - 5, { z: 9, b: 1 });
    q.y = tp0 + gh + 27;
    q.rect(gx, q.y - 7, 9, 9, C.p0);
    const lx = gx + 14 + q.text('salários do CNIS, corrigidos', gx + 14, q.y, { z: 8.8 });
    if (M.n2) {
      q.rect(lx + 14, q.y - 7, 9, 9, C.me);
      q.text('salários projetados', lx + 28, q.y, { z: 8.8 });
    }
    q.y += 6;
  }
  const SC = memScen(M);
  if (SC.length > 1) {
    q.h('Quanto o valor muda com a premissa', 12.5, 14, 90);
    q.y += 6;
    q.table({
      z: 9,
      pad: 3,
      mark: SC.findIndex((z) => z.on),
      bold: [3],
      cols: [
        { h: 'Se', w: 270 },
        { h: 'Média', w: 70, a: 'r' },
        { h: 'Percentual', w: 64, a: 'r' },
        { h: 'Recebe, hoje', w: 95, a: 'r' },
      ],
      rows: SC.map((z) => [z.t, brl0(z.med), Math.round(z.cf * 100) + '%', brl0(z.vh) + (z.piso ? ' (mínimo)' : '')]),
    });
  }
  /* se não couber inteiro aqui, vai para o fim, junto dos salários */
  const h = memOut(M).reduce((t, r) => t + Math.max(q.wrap(r[0], 142, 9, 1).length, q.wrap(r[1], 341, 9).length) * 11.52 + 3.5, 50);
  if (q.y + h < 790) repOut(q, M);
  else
    q.late = () => {
      q.room(h);
      repOut(q, M);
    };
}
const repOut = (q, M) => {
  q.h('O que não entrou na média', 12.5, 12, 60);
  q.y += 6;
  q.table({
    z: 9,
    pad: 3,
    bold: [0],
    cols: [
      { h: 'Quando', w: 150 },
      { h: 'Por quê', w: 349 },
    ],
    rows: memOut(M),
  });
};
function repSal(q) {
  const M = memNow();
  if (!M) return;
  const { X, R, W: FW } = q,
    p = M.A.filter((a) => !a.fut);
  q.add();
  q.text('Salários usados na média', X, q.y + 4, { z: 22, b: 1 });
  q.y += 22;
  q.para(
    `Os ${p.length} meses do CNIS, com o fator de inflação de cada um até ${fl(KNOW)}.${M.drop.some((a) => !a.fut) ? ' Os meses com asterisco foram descartados.' : ''}`,
    { z: 9.5, c: C.g, gap: 6 },
  );
  const G = 3,
    cw = (FW - 28) / G,
    lh = 8.7,
    Z = 7.6;
  let i = 0;
  while (i < p.length) {
    const y0 = q.y + 10,
      rows = Math.min(Math.floor((782 - y0 - 6) / lh), Math.ceil((p.length - i) / G));
    for (let g = 0; g < G && i < p.length; g++) {
      const x = X + g * (cw + 14),
        cx = [x, x + 72, x + 103, x + cw];
      ['Mês', 'Salário', 'Fator', 'Corrigido'].forEach((h, j) => q.text(h, cx[j], y0, { z: Z, b: 1, c: C.g, a: j ? 'r' : 'l' }));
      q.line(x, y0 + 3.5, x + cw, y0 + 3.5, C.i, 0.9);
      for (let k = 0; k < rows && i < p.length; k++, i++) {
        const a = p[i],
          y = y0 + 13 + k * lh,
          c = a.drop ? C.g : C.i;
        if (k % 2) q.rect(x - 2, y - 6.5, cw + 4, lh, C.s);
        q.text(fn(a.k) + (a.drop ? ' *' : ''), x, y, { z: Z, c });
        q.text(num(a.v), cx[1], y, { z: Z, a: 'r', c });
        q.text(dec(a.h / a.v, 4), cx[2], y, { z: Z, a: 'r', c });
        q.text(num(a.h), cx[3], y, { z: Z, b: !a.drop, a: 'r', c });
      }
    }
    q.y = y0 + 13 + rows * lh + 4;
    if (i < p.length) q.add();
  }
  const pv = memYears(M).filter((z) => z.f);
  q.y += 6;
  if (pv.length) {
    q.h('Salários projetados, por ano', 13, 10, 140);
    q.y += 6;
  } else q.h('Fechamento', 13, 10, 60);
  const FY = new Map();
  for (const a of M.V)
    if (a.fut) {
      const y = yr(a.k),
        z = FY.get(y) || { y, n: 0, v: a.v, h: 0 };
      z.n++;
      z.v = a.v;
      z.h += a.h;
      FY.set(y, z);
    }
  const t = [
      ['Soma do CNIS', M.n1, '', brl0(M.s1 / Math.max(1, M.n1)), brl(M.s1)],
      ...(M.n2 ? [['Soma dos próximos anos', M.n2, '', brl0(M.s2 / M.n2), brl(M.s2)]] : []),
      ['Total e média', M.dv, '', brl(M.med), brl(M.s1 + M.s2)],
    ],
    rows = [...[...FY.values()].map((z) => [z.y, z.n, brl(z.v), brl0(z.h / z.n), brl(z.h)]), ...t];
  q.table({
    z: 8.8,
    pad: 2.7,
    hit: rows.length - 1,
    bold: [0],
    cols: [
      { h: 'Ano', w: 150 },
      { h: 'Meses', w: 60, a: 'r' },
      { h: 'Salário, na época', w: 95, a: 'r' },
      { h: 'Média corrigida, hoje', w: 97, a: 'r' },
      { h: 'Soma corrigida, hoje', w: 97, a: 'r' },
    ],
    rows,
  });
  if (q.late) q.late();
}

export { calcMatrix, calcTable, drawCalc, eqBox, memNow, renderCalc, repCalc, repSal };
