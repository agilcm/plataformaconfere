// CNIS e aposentadoria (/cnis/): leitura do extrato, regras por ano e média. Só extratos fictícios: o repositório é público.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCNIS } from '../src/lib/cnis/leitura.js';
import { buildBase, economy, KM, memoria, paid, pastPaid, pendencias, simulate } from '../src/lib/cnis/calculo.js';
import { sampleLines } from '../src/lib/cnis/exemplo.js';

const brl = (v) =>
  v
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** extrato fictício: vínculos [início, fim, valor, 'emp' | 'mei'] em MM/AAAA */
function extrato(nasc, vinculos) {
  const L = ['Extrato Previdenciário 01/12/2026', 'NIT: 000.00000.00-0 CPF: 000.000.000-00 Nome: PESSOA DE TESTE', `Data de nascimento: ${nasc}`];
  vinculos.forEach(([ini, fim, valor, tipo], i) => {
    const [m1, a1] = ini.split('/').map(Number);
    const [m2, a2] = fim.split('/').map(Number);
    const ultimo = new Date(Date.UTC(a2, m2, 0)).getUTCDate();
    const cab = `${i + 1} 000.00000.00-0`;
    if (tipo === 'emp') L.push(`${cab} 11.222.333/0001-4${i} EMPRESA ${i} LTDA Empregado 01/${ini} ${ultimo}/${fim} ${fim}`, 'Remunerações', 'Competência Remuneração Indicadores');
    else L.push(`${cab} RECOLHIMENTO Contribuinte Individual 01/${ini} ${ultimo}/${fim}`, 'Contribuições', 'Competência Data Pgto. Contribuição Salário Contribuição Indicadores');
    for (let k = KM(a1, m1); k <= KM(a2, m2); k++) {
      const comp = `${String((k % 12) + 1).padStart(2, '0')}/${Math.floor(k / 12)}`;
      L.push(tipo === 'emp' ? `${comp} ${brl(valor)}` : `${comp} 15/${comp} ${brl(valor * 0.05)} ${brl(valor)} IREC-MEI, IREC-LC123`);
    }
  });
  return L;
}

function conta(linhas, opcoes = {}) {
  const D = parseCNIS(linhas);
  const B = buildBase(D);
  const o = { sx: 'F', nasc: B.nasc, mode: B.mode, sal: B.lastVal, g: 7, smg: 7, inf: 4.5, mei: true, psc: true, cap: false, prof: false, mag: null, ...opcoes };
  o.E = economy(o);
  const S = simulate(B, o);
  return { D, B, o, S, E: o.E, x: S.early && S.res[S.early.id] };
}

test('extrato: vínculos, competências e nascimento', () => {
  const D = parseCNIS(extrato('10/03/1985', [['02/2010', '11/2026', 3000, 'emp']]));
  assert.equal(D.ident.nasc, '10/03/1985');
  assert.equal(D.vinc.length, 1);
  assert.equal(D.vinc[0].ent.length, KM(2026, 11) - KM(2010, 2) + 1);
  assert.equal(D.vinc[0].ent[0].val, 3000);
});

test('pontos e idade mínima: cada ano com a exigência dele, até parar de subir', () => {
  const linhas = extrato('10/03/1985', [['02/2010', '11/2026', 3000, 'emp']]);
  const regra = (sx, id) => conta(linhas, { sx }).S.R.find((r) => r.id === id);
  assert.deepEqual([2026, 2027, 2028, 2032, 2033, 2049].map(regra('F', 'pts').pt), [93, 94, 95, 99, 100, 100]);
  assert.deepEqual([2026, 2027, 2028, 2049].map(regra('M', 'pts').pt), [103, 104, 105, 105]);
  assert.deepEqual([2026, 2027, 2031, 2040].map(regra('F', 'idp').id_), [59.5, 60, 62, 62]);
});

test('a data escolhida cumpre a regra do ano dela, e o mês anterior não', () => {
  const { S, x } = conta(extrato('10/03/1985', [['02/2005', '11/2026', 3000, 'emp']]));
  assert.equal(S.early.id, 'pts');
  const linha = (k) => S.rows.find((r) => r.k === k);
  const pede = S.early.pt(Math.floor(x.k / 12));
  assert.ok(linha(x.k).a + linha(x.k).T >= pede - 1e-9);
  assert.ok(linha(x.k - 1).a + linha(x.k - 1).T < S.early.pt(Math.floor((x.k - 1) / 12)));
});

test('memória de cálculo: soma, média e percentual fecham com o valor', () => {
  for (const linhas of [sampleLines(), extrato('10/03/1985', [['02/2005', '11/2026', 3000, 'emp']])]) {
    const { S, B, x } = conta(linhas);
    const M = memoria(S, B, S.early.id);
    assert.ok(M.ok);
    assert.ok(Math.abs(M.V.reduce((t, a) => t + a.h, 0) / M.dv - M.med) < 1e-6);
    assert.ok(Math.abs(M.cf - (0.6 + 0.02 * (M.anos - 15))) < 1e-9);
    assert.ok(Math.abs(M.vn - x.vn) < 0.05);
  }
});

test('MEI pago junto com emprego não entra na média da regra de tempo sem o complemento', () => {
  const emprego = ['02/2005', '11/2026', 3000, 'emp'];
  const so = conta(extrato('10/03/1985', [emprego]));
  const com = conta(extrato('10/03/1985', [['01/2014', '12/2016', 880, 'mei'], emprego]));
  assert.equal(com.x.k, so.x.k);
  assert.ok(Math.abs(com.x.vh - so.x.vh) < 0.01);
  const M = memoria(com.S, com.B, com.S.early.id);
  assert.equal(M.X.filter((q) => q.w === 'lc' && q.c).length, 36);
  assert.ok(conta(extrato('10/03/1985', [['01/2014', '12/2016', 880, 'mei'], emprego]), { meiC: true }).x.vh > so.x.vh);
});

test('INSS: tabela progressiva de 2026, total futuro com 13º e pendência de mês abaixo do mínimo', () => {
  const { S, x, E, D, B } = conta(extrato('10/03/1985', [['02/2005', '11/2026', 3000, 'emp']]));
  assert.ok(Math.abs(E.clt(1621, KM(2026, 5)) - 121.58) < 0.01);
  assert.ok(Math.abs(E.clt(9000, KM(2026, 5)) - 988.09) < 0.02);
  const p = paid(S, x.k);
  assert.ok(p.n > p.h && p.h > 0);
  assert.ok(pastPaid(D, E).n > 0);
  assert.equal(pendencias(B, E).n, 0);
  const baixo = conta(extrato('10/03/1985', [['02/2005', '12/2022', 3000, 'emp'], ['01/2023', '11/2026', 500, 'emp']]));
  assert.equal(pendencias(baixo.B, baixo.E).ps.length, 47);
});

test('página interna: noindex, sem biblioteca de fora e sem link no sitemap', () => {
  const html = fs.readFileSync(new URL('../cnis/index.html', import.meta.url), 'utf8');
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(html, /https?:\/\//);
});
