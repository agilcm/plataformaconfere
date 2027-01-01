// As três porcentagens da planilha de custos (custo, lucro e imposto): já vêm com o padrão, a pessoa troca antes de criar a planilha e
// o exemplo embaixo mostra, em reais, o que elas dão. As contas e a conferência são de src/lib/privado/taxas.js.
import { conferirTaxas, porcentagem, precoDeVenda, TAXAS_PADRAO, taxasDigitadas, taxasIguais, type Taxas } from '../lib/privado/taxas.js';

/** Como a pessoa digitou ("12,5") */
export type TaxasDigitadas = Record<keyof Taxas, string>;
export const campoDaTaxa = (c: string) => `taxa-${c}`;

const CAMPOS: [keyof Taxas, string, string][] = [
  ['despesas', 'Custo', 'Frete, DIFAL e outras despesas, sobre o valor de compra'],
  ['lucro', 'Lucro', 'O que você quer ganhar, sobre o preço de venda'],
  ['imposto', 'Imposto', 'Simples Nacional, sobre o preço de venda'],
];
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** O exemplo em centavos certos: o lucro é o que sobra, para a soma fechar com o preço mostrado */
function exemplo(compra: number, taxas: Taxas) {
  const c = precoDeVenda(compra, taxas);
  const [custo, venda, imposto] = [c.custo, c.venda, c.imposto].map((v) => Math.round(v * 100));
  return { custo: custo / 100, venda: venda / 100, imposto: imposto / 100, lucro: (venda - custo - imposto) / 100 };
}
/** "20%, 10% e 6%" */
const emLinha = (t: Taxas) => `${porcentagem(t.despesas)}, ${porcentagem(t.lucro)} e ${porcentagem(t.imposto)}`;

/** Leva a pessoa até o campo (o que está com erro ou o primeiro) */
export function irParaTaxa(campo: string) {
  const el = document.getElementById(campoDaTaxa(campo || 'despesas')) as HTMLInputElement | null;
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el?.focus({ preventScroll: true });
}

export default function Porcentagens({ valor, mudar }: { valor: TaxasDigitadas; mudar: (v: TaxasDigitadas) => void }) {
  const { taxas, erro, campo: comErro } = conferirTaxas(valor);
  const padrao = !!taxas && taxasIguais(taxas, TAXAS_PADRAO);
  const conta = taxas && exemplo(100, taxas);
  return (
    <div role="group" aria-labelledby="t-porcentagens" className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200 max-w-4xl">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p id="t-porcentagens" className="font-bold text-[#0F2053]">
          Porcentagens desta planilha
        </p>
        {padrao ? (
          <p className="text-sm text-slate-600">Já vêm com o padrão. Mude só se este pregão pedir.</p>
        ) : (
          <button type="button" onClick={() => mudar(taxasDigitadas())} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
            Voltar ao padrão ({emLinha(TAXAS_PADRAO)})
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-3">
        {CAMPOS.map(([c, rotulo, dica]) => (
          <div key={c} className="grid grid-cols-[minmax(0,1fr)_7.5rem] sm:block items-center gap-x-3">
            <label htmlFor={campoDaTaxa(c)} className="text-[15px] font-bold text-slate-800">
              {rotulo}
            </label>
            <span className="relative block sm:mt-1 row-span-2 sm:row-span-1">
              <input
                id={campoDaTaxa(c)}
                inputMode="decimal"
                autoComplete="off"
                maxLength={9}
                value={valor[c]}
                onChange={(e) => mudar({ ...valor, [c]: e.target.value })}
                onFocus={(e) => e.target.select()}
                aria-describedby={`${campoDaTaxa(c)}-dica`}
                aria-invalid={comErro === c || undefined}
                className={`w-full pl-3 pr-9 py-2 rounded-lg border-2 bg-white text-lg font-bold text-[#0F2053] tabular-nums outline-none focus:border-[#0478CA] ${
                  comErro === c ? 'border-red-400' : 'border-slate-200'
                }`}
              />
              <span aria-hidden="true" className="absolute right-3 inset-y-0 flex items-center font-bold text-slate-500">
                %
              </span>
            </span>
            <span id={`${campoDaTaxa(c)}-dica`} className="block sm:mt-1 text-[13px] leading-snug text-slate-600">
              {dica}
            </span>
          </div>
        ))}
      </div>
      <div aria-live="polite" className="mt-3 text-sm">
        {conta ? (
          <p className="text-slate-700">
            Exemplo: o que você compra por {reais(100)} custa <strong>{reais(conta.custo)}</strong> com as despesas. Para lucrar {porcentagem(taxas.lucro)},
            venda por <strong className="text-[#0F2053]">{reais(conta.venda)}</strong>: {reais(conta.imposto)} de imposto e {reais(conta.lucro)} de lucro.
          </p>
        ) : (
          <p className="font-semibold text-red-700">{erro}</p>
        )}
      </div>
    </div>
  );
}

/** As porcentagens em uma linha, para a barra do botão de criar: clicar leva aos campos */
export function PorcentagensEmLinha({ taxas }: { taxas: Taxas | null }) {
  return (
    <button
      type="button"
      onClick={() => irParaTaxa('despesas')}
      className="text-left text-slate-600 cursor-pointer hover:text-[#0369B3]"
      title="Mudar as porcentagens"
    >
      {taxas ? (
        <>
          Custo {porcentagem(taxas.despesas)} · lucro {porcentagem(taxas.lucro)} · imposto {porcentagem(taxas.imposto)}
        </>
      ) : (
        <span className="text-red-700">Confira as porcentagens</span>
      )}{' '}
      <span className="font-bold text-[#0369B3] underline">mudar</span>
    </button>
  );
}
