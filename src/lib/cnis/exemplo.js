// Extrato fictício, mostrado enquanto ninguém importou um CNIS.
import { KM, economy } from './calculo.js';

function sampleLines() {
  const fm = (v) =>
    v
      .toFixed(2)
      .replace('.', ',')
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const C = 'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração Indicadores';
  const L = [
    'INSS',
    'CNIS - Cadastro Nacional de Informações Sociais',
    'Extrato Previdenciário 01/12/2026',
    'Identificação do Filiado',
    'NIT: 000.00000.00-0 CPF: 000.000.000-00 Nome: PESSOA DE EXEMPLO',
    'Data de nascimento: 20/09/1983 Nome da mãe: MAE DE EXEMPLO',
    'Relações Previdenciárias',
  ];
  const E = economy({ inf: 4.5, smg: 7 }),
    emp = (a, b, mult, ind) => {
      const r = [];
      for (let k = a; k <= b; k++) {
        const y = Math.floor(k / 12),
          m = (k % 12) + 1,
          x = ind[`${m}/${y}`];
        r.push(`${String(m).padStart(2, '0')}/${y} ${fm(x ? x[1] : E.sm(k) * (mult + (k - a) / 900))}${x && x[0] ? ' ' + x[0] : ''}`);
      }
      const out = [];
      for (let i = 0; i < r.length; i += 3) out.push(r.slice(i, i + 3).join(' '));
      return out;
    };
  L.push(
    '1 000.00000.00-0 12.345.678/0001-90 COMERCIAL EXEMPLO LTDA Empregado 01/03/2002 31/12/2010 12/2010',
    'Remunerações',
    C,
    ...emp(KM(2002, 3), KM(2010, 12), 2.4, {}),
  );
  L.push(
    'Página 1 de 3',
    '2 000.00000.00-0 98.765.432/0001-10 INDUSTRIA MODELO S/A Empregado 01/09/2011 28/02/2015 02/2015',
    'Remunerações',
    C,
    ...emp(KM(2011, 9), KM(2015, 2), 2.6, {}),
  );
  L.push(
    '3 000.00000.00-0 RECOLHIMENTO Contribuinte Individual 01/07/2015 31/12/2015 IREC-INDPEND',
    'Contribuições',
    'Competência Data Pgto. Contribuição Salário Contribuição Indicadores',
  );
  for (let m = 7; m <= 12; m++)
    L.push(
      `${String(m).padStart(2, '0')}/2015 ${m === 12 ? '15/01/2016' : '15/' + String(m + 1).padStart(2, '0') + '/2015'} 39,40 788,00 IREC-MEI, IREC-LC123`,
    );
  L.push(
    '4 000.00000.00-0 11.222.333/0001-44 ESCRITORIO FICTICIO LTDA Empregado 01/09/2017 11/2026',
    'Remunerações',
    C,
    ...emp(KM(2017, 9), KM(2026, 11), 2.7, { '11/2019': ['PSC-MEN-SM-EC103', 640], '1/2024': ['PSC-MEN-SM-EC103', 310] }),
    'Página 3 de 3',
  );
  return L;
}

export { sampleLines };
