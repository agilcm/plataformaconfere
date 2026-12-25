// Leitura do extrato CNIS: texto do PDF em linhas, vínculos, competências e indicadores.

const RX = {
  comp: /^(0[1-9]|1[0-2])\/(19[4-9]\d|20\d\d)$/,
  date: /^\d{2}\/\d{2}\/\d{4}$/,
  money: /^\d{1,3}(\.\d{3})*,\d{2}$/,
  ind: /^(?:[A-Z]{2,}[A-Z0-9]*(?:-[A-Z0-9]*)+|P[A-Z]{3,5})$/,
  seq: /^(\d{1,3})\s+(\d{3}\.\d{5}\.\d{2}-\d|\d\.\d{3}\.\d{3}\.\d{3}-\d)(?=\s|$)/,
};
const HIND = /^(?:[PAI][A-Z]{2,}(?:-[A-Z0-9]+)+|PEXT|AEXT|PRPPS)$/;
const TIPO =
  /Empregado Dom[ée]stico|Empregado ou Agente(?: P[úu]blico)?|Contribuinte Individual|Contribuinte Facultativo|Facultativo|Segurado Especial|Trabalhador Avulso|Benef[íi]cio|Empregado|Agente P[úu]blico/i;
const SKIP =
  /\d{2}:\d{2}:\d{2}|Seq\.|Origem do V|Remunera[çc]|Contribui[çc][õo]es|Rela[çc][õo]es Previd|P[áa]gina\s+\d|Extrato|INSS|Identifica[çc]|NIT:|nascimento|Matr[íi]cula|Tipo Filiado|segurado somente|agrupamento/i;
const STOPW = new Set(['INSS', 'CNIS', 'NIT', 'CPF', 'RGPS', 'CF']);
const money = (s) => +s.replace(/\./g, '').replace(',', '.');
const toDate = (s) => {
  const [d, m, y] = s.split('/').map(Number);
  return Date.UTC(y, m - 1, d);
};
const isLC = (c) => /^IREC-(LC123|MEI)$/.test(c);
const catOf = (c) => (c[0] === 'P' ? 'p' : isLC(c) ? 'l' : c[0] === 'A' ? 'a' : 'i');

function itemsToLines(items) {
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  let cur = [],
    cy = null;
  for (const i of items) {
    if (cy === null || Math.abs(i.y - cy) > 2.5) {
      if (cur.length) rows.push(cur);
      cur = [i];
      cy = i.y;
    } else cur.push(i);
  }
  if (cur.length) rows.push(cur);
  rows.forEach((r) => r.sort((a, b) => a.x - b.x));
  const isComp = (r) => r.some((i) => RX.comp.test(i.s.trim()));
  const isFrag = (r) =>
    !isComp(r) &&
    r.every((i) => {
      const t = i.s.trim();
      return /^[A-Z0-9-]+$/.test(t) && /[-\d]/.test(t) && !STOPW.has(t);
    });
  const keep = [];
  for (let k = 0; k < rows.length; k++) {
    const r = rows[k];
    if (!isFrag(r)) {
      r._c = isComp(r);
      keep.push(r);
      continue;
    }
    const prev = keep[keep.length - 1],
      nxt = rows[k + 1],
      rest = [];
    for (const f of r) {
      const t = f.s.trim();
      const host = prev && prev._c && prev.find((it) => it._f && it.s.endsWith('-') && Math.abs(it.x - f.x) < 45);
      if (host) {
        host.s += t;
        continue;
      }
      const tgt = nxt && isComp(nxt) ? nxt : prev && prev._c ? prev : null;
      if (tgt) {
        tgt.push({ ...f, s: t, _f: true });
        tgt.sort((a, b) => a.x - b.x);
      } else rest.push(f);
    }
    if (rest.length) keep.push(rest);
  }
  return keep.map((r) => {
    let t = '',
      end = null;
    for (const i of r) {
      t += (end !== null && i.x - end > 1.2 ? ' ' : '') + i.s;
      end = i.x + i.w;
    }
    return t.replace(/\s+/g, ' ').trim();
  });
}

function parseCNIS(lines) {
  const full = lines.join('\n'),
    ident = {},
    legend = {};
  const g = (re) => {
    const m = full.match(re);
    return m ? m[1].trim() : '';
  };
  ident.nome = g(/Nome:\s*([^\n]*?)(?=\s+(?:Data de nasc|Nome da m|CPF:|NIT:)|\n|$)/i);
  ident.nit = g(/NIT:\s*([\d.\-]+)/i);
  ident.nasc = g(/nascimento:\s*(\d{2}\/\d{2}\/\d{4})/i);
  ident.emis = g(/Extrato Previdenci[áa]rio\s+(\d{2}\/\d{2}\/\d{4})/i);
  const vinc = [];
  let cur = null,
    state = 'none',
    extra = 0,
    last = null,
    dang = [],
    prev = '';
  for (const raw of lines) {
    const line = String(raw).replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const pv = prev;
    prev = line;
    if (/Valores Consolidados/i.test(line)) {
      state = 'none';
      continue;
    }
    if (/Legenda de Indicadores/i.test(line)) {
      state = 'leg';
      continue;
    }
    if (state === 'leg') {
      const tk = line.split(' ');
      let code = null,
        desc = [];
      const flush = () => {
        if (code && desc.length && !legend[code]) legend[code] = desc.join(' ');
      };
      for (const t of tk) {
        if (RX.ind.test(t) && t !== 'Indicador') {
          flush();
          code = t;
          desc = [];
        } else if (code && t !== 'Descrição') desc.push(t);
      }
      flush();
      continue;
    }
    const m = line.match(RX.seq);
    if (m) {
      cur = {
        seq: +m[1],
        nit: m[2],
        hdr: (pv.length <= 40 && TIPO.test(pv) && !SKIP.test(pv) ? pv + ' ' : '') + line.slice(m[0].length).trim(),
        vind: [],
        ent: [],
      };
      vinc.push(cur);
      state = 'hdr';
      extra = 0;
      last = null;
      dang = [];
      continue;
    }
    if (/^Compet[êe]ncia/i.test(line)) {
      if (state !== 'none' || cur) state = 'data';
      continue;
    }
    if (state === 'hdr') {
      if (/^Indicadores:/i.test(line)) {
        cur.vind.push(
          ...line
            .replace(/^Indicadores:/i, '')
            .split(/[\s,]+/)
            .filter((t) => RX.ind.test(t)),
        );
        continue;
      }
      if (extra < 3 && line.length <= 40 && !SKIP.test(line)) {
        cur.hdr += ' ' + line;
        extra++;
      }
      continue;
    }
    if (state !== 'data') continue;
    const tk = line.split(' ');
    if (!tk.some((t) => RX.comp.test(t))) {
      if (tk.every((t) => /^[A-Z0-9]+(-[A-Z0-9]*)*,?$/.test(t) && !STOPW.has(t))) {
        const parts = tk.flatMap((t) => t.split(',')).filter(Boolean);
        if (dang.length) {
          for (const p of parts) {
            const d = dang.shift();
            if (!d) break;
            d.e.ind[d.k] += p;
          }
        } else if (last && parts.every((p) => RX.ind.test(p))) last.ind.push(...parts);
      }
      continue;
    }
    if (!cur) {
      cur = { seq: 0, nit: '', hdr: 'Vínculo não identificado', vind: [], ent: [] };
      vinc.push(cur);
    }
    dang = [];
    let e = null,
      vals = [];
    const close = () => {
      if (!e) return;
      if (e.pg && vals.length >= 2) {
        e.contrib = vals[0];
        e.val = vals[1];
      } else if (vals.length) e.val = vals[vals.length - 1];
      cur.ent.push(e);
      last = e;
    };
    for (const t of tk) {
      if (RX.comp.test(t)) {
        close();
        e = { comp: t, y: +t.slice(3), mo: +t.slice(0, 2), val: 0, contrib: null, pg: '', ind: [] };
        vals = [];
        continue;
      }
      if (!e) continue;
      if (RX.date.test(t)) {
        if (!e.pg) e.pg = t;
        continue;
      }
      if (RX.money.test(t)) {
        vals.push(money(t));
        continue;
      }
      if (/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(t)) {
        if (!e.cnpj) e.cnpj = t;
        continue;
      }
      for (const p of t.split(',')) {
        if (p && RX.ind.test(p)) {
          e.ind.push(p);
          if (p.endsWith('-')) dang.push({ e, k: e.ind.length - 1 });
        }
      }
    }
    close();
  }
  for (const v of vinc) {
    const h = v.hdr;
    const tm = h.match(TIPO);
    v.tipo = tm ? (/Agente/i.test(tm[0]) && /Empregado/i.test(tm[0]) ? 'Empregado ou Agente Público' : tm[0]) : '';
    const ds = h.match(/\d{2}\/\d{2}\/\d{4}/g) || [];
    v.ini = ds[0] || '';
    v.fim = ds[1] || '';
    v.doc = (h.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{2}\.\d{3}\.\d{5}\/\d{2}|\b\d{2}\.\d{3}\.\d{3}\b/) || [''])[0];
    for (const w of h.split(' ')) if (HIND.test(w)) v.vind.push(w);
    const n = h
      .replace(TIPO, ' ')
      .split(' ')
      .filter((w) => w && !HIND.test(w) && !/^[\d.\/\-]+$/.test(w) && !/^P[úu]blico$/i.test(w))
      .join(' ')
      .trim();
    v.ben = /benef/i.test(v.tipo);
    v.ci = /Contribuinte|Facultativo/i.test(v.tipo);
    v.nome = n || v.tipo || 'Vínculo';
    if (/^RECOLHIMENTO$/i.test(v.nome)) v.nome = 'Recolhimento próprio (carnê/GPS)';
    v.total = v.ent.reduce((s, e) => s + e.val, 0);
    v.paid = v.ent.reduce((s, e) => s + (e.contrib || 0), 0);
    v.n = new Set(v.ent.map((e) => e.comp)).size;
    v.lc = v.ent.length > 0 && v.ent.every((e) => e.ind.some(isLC));
    v.pend = v.ent.filter((e) => e.ind.some((i) => i[0] === 'P')).length;
    if (v.ent.length) {
      const a = v.ent.reduce((x, e) => (e.y * 12 + e.mo < x.y * 12 + x.mo ? e : x)),
        b = v.ent.reduce((x, e) => (e.y * 12 + e.mo > x.y * 12 + x.mo ? e : x));
      v.c0 = a;
      v.c1 = b;
    }
  }
  return { ident, vinc, legend };
}

function summarize(vinc) {
  const years = new Map(),
    mk = (y) => ({
      y,
      cells: Array.from({ length: 12 }, () => ({ vs: new Set(), val: 0, p: false, lc: true, n: 0 })),
      total: 0,
      contrib: 0,
      vs: new Set(),
      rows: [],
    });
  const ind = {};
  for (const v of vinc)
    for (const e of v.ent) {
      let Y = years.get(e.y);
      if (!Y) {
        Y = mk(e.y);
        years.set(e.y, Y);
      }
      const c = Y.cells[e.mo - 1];
      c.vs.add(v.seq);
      c.n++;
      c.val += e.val;
      if (e.ind.some((i) => i[0] === 'P')) c.p = true;
      if (!e.ind.some(isLC)) c.lc = false;
      for (const i of e.ind) {
        ind[i] = (ind[i] || 0) + 1;
      }
      Y.total += e.val;
      Y.contrib += e.contrib || 0;
      Y.vs.add(v.seq);
      Y.rows.push({ e, v });
    }
  for (const v of vinc) for (const i of v.vind) if (!(i in ind)) ind[i] = 0;
  const ys = [...years.keys()].sort((a, b) => a - b),
    list = [];
  if (ys.length)
    for (let y = ys[0]; y <= ys[ys.length - 1]; y++) {
      const Y = years.get(y) || mk(y);
      for (const c of Y.cells) if (!c.n) c.lc = false;
      Y.meses = Y.cells.filter((c) => c.n).length;
      Y.media = Y.meses ? Y.total / Y.meses : 0;
      Y.rows.sort((a, b) => a.e.mo - b.e.mo || a.v.seq - b.v.seq);
      list.push(Y);
    }
  const T = { meses: 0, total: 0, contrib: 0 };
  for (const Y of list) {
    T.meses += Y.meses;
    T.total += Y.total;
    T.contrib += Y.contrib;
  }
  const vals = list.flatMap((Y) => Y.cells.filter((c) => c.n && c.val > 0).map((c) => c.val)).sort((a, b) => a - b);
  T.q = [0.2, 0.4, 0.6, 0.8].map((p) => vals[Math.floor(p * (vals.length - 1))] || 0);
  return { list, T, ind };
}

export { catOf, isLC, itemsToLines, parseCNIS, summarize, toDate };
