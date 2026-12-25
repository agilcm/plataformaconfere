// Aba Extrato e CNPJs.
import { $, D, MES, brl, brl0, copy, esc, num, x1 } from './tela.js';
import { catOf } from '../lib/cnis/leitura.js';

function fmtDoc(d) {
  if (!d) return '';
  if (/^\d{2}\.\d{3}\.\d{3}$/.test(d)) return d + ' (raiz)';
  return d;
}
function cnpjGroups() {
  const G = new Map(),
    names = {};
  for (const v of D.vinc) if (v.doc && !names[v.doc.slice(0, 10)]) names[v.doc.slice(0, 10)] = v.nome;
  for (const v of D.vinc) {
    if (v.ben || !v.ent.length) continue;
    for (const e of v.ent) {
      const doc = e.cnpj || v.doc,
        key = doc ? doc.slice(0, 10) : v.ci ? '__proprio' : '__' + v.nome;
      let g = G.get(key);
      if (!g) {
        g = {
          key,
          doc,
          nome: doc ? names[key] || (e.cnpj ? 'Contratante ' + e.cnpj : v.nome) : v.ci ? 'Recolhimento próprio (carnê/GPS, sem CNPJ)' : v.nome,
          ent: [],
        };
        G.set(key, g);
      }
      if (doc && (!g.doc || doc.length > g.doc.length)) g.doc = doc;
      g.ent.push({ e, v });
    }
  }
  const list = [...G.values()];
  for (const g of list) {
    g.ent.sort((a, b) => a.e.y - b.e.y || a.e.mo - b.e.mo);
    g.total = g.ent.reduce((s, x) => s + x.e.val, 0);
    g.paid = g.ent.reduce((s, x) => s + (x.e.contrib || 0), 0);
    g.comps = new Set(g.ent.map((x) => x.e.comp)).size;
    g.media = g.total / Math.max(1, g.comps);
    g.c0 = g.ent[0].e.comp;
    g.c1 = g.ent[g.ent.length - 1].e.comp;
    g.byY = {};
    for (const x of g.ent) g.byY[x.e.y] = (g.byY[x.e.y] || 0) + x.e.val;
  }
  return list.sort((a, b) => b.total - a.total);
}
function toggleYear(b) {
  const tr = b.closest('tr');
  if (b.getAttribute('aria-expanded') === 'true') {
    tr.nextElementSibling?.classList.contains('det') && tr.nextElementSibling.remove();
    b.setAttribute('aria-expanded', 'false');
    return;
  }
  const Y = D.S.list.find((x) => x.y === +b.dataset.y);
  b.setAttribute('aria-expanded', 'true');
  const det = document.createElement('tr');
  det.className = 'det';
  det.innerHTML = `<td colspan="15"><div class="ysum"><span>Meses <b>${Y.meses}</b></span><span>Total <b>${brl(Y.total)}</b></span><span>Média mensal <b>${brl(Y.media)}</b></span>${Y.contrib ? `<span>Contribuições pagas <b>${brl(Y.contrib)}</b></span>` : ''}<span>Vínculos no ano <b>${Y.vs.size}</b></span></div>
 ${Y.rows.length ? `<div class="scroll"><table class="dt"><thead><tr><th>Competência</th><th>Vínculo</th><th class="n">Remuneração / salário</th><th class="n">Contribuição paga</th><th>Data pgto.</th><th>Indicadores</th></tr></thead><tbody>${Y.rows.map(({ e, v }) => `<tr><td>${e.comp}</td><td>${esc(v.nome)}</td><td class="n">${brl(e.val)}</td><td class="n">${e.contrib != null ? brl(e.contrib) : ''}</td><td>${esc(e.pg)}</td><td>${e.ind.map(indSpan).join(' ')}</td></tr>`).join('')}</tbody></table></div>` : '<p style="margin:0;color:var(--sl)">Nenhuma competência registrada neste ano.</p>'}</td>`;
  tr.after(det);
}
function tsvDetail() {
  const r = ['Seq.\tVínculo\tTipo\tCompetência\tData pgto.\tRemuneração / salário\tContribuição paga\tIndicadores'];
  for (const v of D.vinc)
    for (const e of v.ent)
      r.push([v.seq, v.nome, v.tipo, e.comp, e.pg, num(e.val), e.contrib != null ? num(e.contrib) : '', e.ind.join(', ')].join('\t'));
  return r.join('\n');
}
const DESC = {
  'IREC-INDPEND': 'Recolhimentos com indicadores/pendências',
  'IREC-LC123': 'Recolhimento no Plano Simplificado de Previdência Social (LC 123/2006)',
  'IREC-MEI': 'Contribuição da competência recolhida com código MEI',
  'IREM-INDPEND': 'Remunerações com indicadores/pendências',
  'IVIN-JORN-DIFERENCIADA': 'Vínculo possui regime de jornada diferenciada',
  'PREC-MENOR-MIN': 'Recolhimento abaixo do valor mínimo',
  'PSC-MEN-SM-EC103': 'Soma dos salários de contribuição da competência menor que o salário mínimo; pode ser complementada (EC 103/2019)',
  PEXT: 'Pendência de vínculo com informação extemporânea',
  'PREM-EXT': 'Remuneração informada fora do prazo, passível de comprovação',
};
const CATN = { p: 'pendência', l: 'plano simplificado', i: 'informativo', a: 'acerto' };
const indSpan = (c) => `<span class="ind ${catOf(c) === 'p' ? '' : 'i'}">${esc(c)}</span>`;
const heat = (c, q) =>
  !c.n ? '' : c.p ? 'pm' : c.lc ? 'lcm' : c.val <= q[0] ? 'v1' : c.val <= q[1] ? 'v2' : c.val <= q[2] ? 'v3' : c.val <= q[3] ? 'v4' : 'v5';
const cellTxt = (v) => (v >= 10000 ? x1(v / 1000) + ' mil' : Math.round(v).toLocaleString('pt-BR'));
function renderExtrato() {
  const { vinc, legend, S: Z, lines } = D,
    T = Z.T,
    L = Z.list,
    G = cnpjGroups(),
    tot = G.reduce((s, g) => s + g.total, 0),
    ys = L.map((Y) => Y.y),
    mx = Math.max(...L.map((Y) => Y.total));
  const inds = Object.entries(Z.ind).sort((a, b) => 'plai'.indexOf(catOf(a[0])) - 'plai'.indexOf(catOf(b[0])) || b[1] - a[1]);
  $('v-extrato').innerHTML =
    `<div class="sec-h"><div><h2>Salários por ano no CNIS</h2><p class="sub" style="margin:0">${T.meses} competências de ${ys[0]} a ${ys[ys.length - 1]}, somando ${brl(T.total)}. Clique no ano para ver o detalhe.</p></div><div class="acts"><button type="button" class="ghost" id="cpY">Copiar quadro</button><button type="button" class="ghost" id="cpD">Copiar competências</button></div></div>
 <textarea id="bx4" class="bx" hidden readonly aria-label="Texto para copiar"></textarea>
 <div class="scroll"><table class="q"><thead><tr><th class="yb l">Ano</th><th>Meses</th><th class="l">Total do ano</th>${MES.map((m) => `<th>${m}</th>`).join('')}</tr></thead><tbody id="qb">${L.map((Y) => `<tr><th class="yb"><button type="button" aria-expanded="false" data-y="${Y.y}">${Y.y}</button></th><td class="m">${Y.meses || '–'}</td><td class="tt"><span style="width:calc(${((Y.total / mx) * 100).toFixed(1)}% - 20px)"></span><b>${Y.total ? brl0(Y.total) : ''}</b></td>${Y.cells.map((c, i) => `<td class="c ${heat(c, T.q)}" title="${MES[i]}/${Y.y}${c.n ? ' · ' + brl(c.val) : ' · sem registro'}">${c.n ? cellTxt(c.val) : ''}${c.vs.size > 1 ? `<sup>${c.vs.size}</sup>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
 <div class="leg"><span><i style="background:linear-gradient(to right,var(--h1),var(--h3),var(--h5))"></i>valor do mês</span><span><i style="background:var(--redbg);box-shadow:inset 0 0 0 2px var(--red)"></i>pendência</span><span><i style="background:repeating-linear-gradient(135deg,var(--h2) 0 5px,#ffd84a 5px 7px)"></i>só MEI ou simplificado</span><span>número no canto: vínculos no mês</span></div>
 <div class="sec-h mt"><h2>Por CNPJ</h2><div class="acts"><button type="button" class="ghost" id="cpC">Copiar relatório por CNPJ</button></div></div>
 <div class="scroll"><table class="tb stack"><thead><tr><th>Empresa ou fonte</th><th>Período</th><th class="n">Meses</th><th class="n">Total</th><th class="n">Média mensal</th></tr></thead><tbody>${G.map((g) => `<tr><td><b>${esc(g.nome)}</b><small>${g.doc ? esc(fmtDoc(g.doc)) : 'sem CNPJ'}</small></td><td>${g.c0} a ${g.c1}</td><td class="n">${g.comps}</td><td class="n"><b>${brl(g.total)}</b><small>${x1((g.total / tot) * 100)}% do total</small></td><td class="n">${brl(g.media)}</td></tr>`).join('')}</tbody></table></div>
 <h3 class="mt">Total por ano em cada CNPJ</h3><div class="scroll"><table class="tb mx"><thead><tr><th>Empresa</th>${ys.map((y) => `<th class="n">${y}</th>`).join('')}</tr></thead><tbody>${G.map((g) => `<tr><td title="${esc(g.nome)}">${esc(g.nome)}</td>${ys.map((y) => `<td class="n">${g.byY[y] ? Math.round(g.byY[y]).toLocaleString('pt-BR') : '<span class="mut">–</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
 <h2 class="mt" style="margin-bottom:10px">Vínculos</h2><div class="scroll"><table class="tb stack"><thead><tr><th>Seq.</th><th>Origem</th><th>Tipo</th><th>Início</th><th>Fim</th><th class="n">Meses</th><th>Indicadores</th></tr></thead><tbody>${vinc.map((v) => `<tr><td>${v.seq || ''}</td><td><b>${esc(v.nome)}</b></td><td>${esc(v.tipo)}</td><td>${esc(v.ini)}</td><td>${esc(v.fim) || 'em aberto'}</td><td class="n">${v.n || ''}</td><td>${[...new Set([...v.vind, ...v.ent.flatMap((e) => e.ind)])].map(indSpan).join(' ')}</td></tr>`).join('')}</tbody></table></div>
 ${inds.length ? `<h3 class="mt">O que significam os indicadores</h3><div class="scroll"><table class="tb stack"><thead><tr><th>Código</th><th>Tipo</th><th>Descrição</th><th class="n">Meses</th></tr></thead><tbody>${inds.map(([c, n]) => `<tr><td><b>${esc(c)}</b></td><td>${CATN[catOf(c)]}</td><td>${esc(DESC[c] || legend[c] || '')}</td><td class="n">${n || 'no vínculo'}</td></tr>`).join('')}</tbody></table></div>` : ''}
 <details class="raw"><summary>Ver o texto lido do PDF (${lines.length} linhas)</summary><pre>${esc(lines.join('\n'))}</pre></details>`;
  $('qb').onclick = (e) => {
    const b = e.target.closest('button[data-y]');
    if (b) toggleYear(b);
  };
  $('cpY').onclick = (e) =>
    copy(
      e.target,
      [
        'Ano\t' + MES.join('\t') + '\tMeses\tTotal',
        ...L.map((Y) => [Y.y, ...Y.cells.map((c) => (c.n ? num(c.val) : '')), Y.meses, num(Y.total)].join('\t')),
      ].join('\n'),
      'bx4',
    );
  $('cpD').onclick = (e) => copy(e.target, tsvDetail(), 'bx4');
  $('cpC').onclick = (e) =>
    copy(
      e.target,
      [
        'Empresa\tCNPJ\tPrimeiro mês\tÚltimo mês\tMeses\tTotal\tMédia\t' + ys.join('\t'),
        ...G.map((g) =>
          [g.nome, fmtDoc(g.doc), g.c0, g.c1, g.comps, num(g.total), num(g.media), ...ys.map((y) => (g.byY[y] ? num(g.byY[y]) : ''))].join('\t'),
        ),
      ].join('\n'),
      'bx4',
    );
}

export { cnpjGroups, renderExtrato };
