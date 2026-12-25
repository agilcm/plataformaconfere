// CNIS e aposentadoria (/cnis/): entrada da página.
import './cnis/cnis.css';
import {
  $,
  PN,
  RG,
  anoMatrix,
  copy,
  csv,
  fill,
  handleFile,
  num,
  panelEvents,
  recalc,
  renderAno,
  route,
  run,
  save,
  status,
  syncR,
} from './cnis/tela.js';
import { sampleLines } from './lib/cnis/exemplo.js';
import { calcMatrix } from './cnis/memoria.js';
import { REP, makePDF, renderRel } from './cnis/relatorio.js';

/* celular: a tabela vira lista e cada valor leva o nome da coluna */
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    let i = 0,
      p = c;
    while ((p = p.previousElementSibling)) i += p.colSpan;
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
  }
}).observe(document, { childList: true, subtree: true });
window.addEventListener('hashchange', () => {
  route();
  window.scrollTo({ top: 0 });
});
$('file').addEventListener('change', (e) => {
  handleFile(e.target.files[0]);
  e.target.value = '';
});
let dc = 0;
const dg = (on) => document.body.classList.toggle('drag', on);
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dc++;
  dg(true);
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', () => {
  if (--dc <= 0) {
    dc = 0;
    dg(false);
  }
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dc = 0;
  dg(false);
  handleFile(e.dataTransfer?.files?.[0]);
});
$('pasteBtn').onclick = () => {
  const b = $('pasteBox');
  b.hidden = !b.hidden;
  if (!b.hidden) $('pasteTxt').focus();
};
$('pasteGo').onclick = () => {
  const t = $('pasteTxt').value;
  if (!t.trim()) {
    status('Cole o texto do extrato antes de gerar.', true);
    return;
  }
  $('pasteBox').hidden = true;
  run(t.split(/\r?\n/), 'Texto colado');
};
$('sampleBtn').onclick = () => run(sampleLines(), 'Exemplo', true);
document.querySelectorAll('.seg [data-s]').forEach(
  (b) =>
    (b.onclick = () => {
      $('pSx').value = b.dataset.s;
      recalc();
    }),
);
document.querySelectorAll('[data-t]').forEach(
  (b) =>
    (b.onclick = () => {
      PN.tab = b.dataset.t;
      renderAno();
    }),
);
$('cpA').onclick = (e) =>
  copy(
    e.target,
    anoMatrix()
      .map((r) => r.join('\t'))
      .join('\n'),
    'bx0',
  );
$('dlA').onclick = () => save(PN.tab === 'mes' ? 'Projecao mes a mes.csv' : 'Projecao ano a ano.csv', csv(anoMatrix()));
$('cpM').onclick = (e) =>
  copy(
    e.target,
    calcMatrix()
      .map((r) => r.join('\t'))
      .join('\n'),
    'bx6',
  );
$('dlM').onclick = () => save('Memoria de calculo.csv', csv(calcMatrix()));
$('rPdf').onclick = makePDF;
$('rZ').onclick = () => {
  const z = $('pgs').classList.toggle('zoom');
  $('rZ').textContent = z ? 'Ajustar à tela' : 'Ampliar';
};
try {
  $('rBy').value = localStorage.getItem('cnis-por') || '';
} catch {}
$('rBy').addEventListener('input', () => {
  try {
    localStorage.setItem('cnis-por', $('rBy').value);
  } catch {}
  if (REP) renderRel();
});
panelEvents();
let raf = 0;
const soon = () => {
  if (!raf)
    raf = requestAnimationFrame(() => {
      raf = 0;
      recalc();
    });
};
let tm = 0;
$('pf').addEventListener('input', (e) => {
  const p = RG.find((q) => q[1] === e.target.id);
  if (p) {
    const v = +e.target.value;
    $(p[0]).value = p[0] === 'pSal' ? num(v) : v.toLocaleString('pt-BR');
    fill(e.target);
    soon();
    return;
  }
  clearTimeout(tm);
  tm = setTimeout(() => {
    syncR();
    recalc();
  }, 250);
});
$('pf').addEventListener('submit', (e) => e.preventDefault());
run(sampleLines(), 'Exemplo', true);
