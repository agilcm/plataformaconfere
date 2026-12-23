// Faixa logo abaixo do topo da home: os números de "Onde já atuamos" (src/data/ondeAtuamos.json, atualizado a cada
// publicação pelo scripts/onde-atuamos.mjs) e os atalhos para a página e para o diagnóstico grátis por CNPJ.
import onde from '../data/ondeAtuamos.json';
import { Container, Icon } from './ui.tsx';
import { ROUTES } from '../lib/routes.ts';

const t = onde.totais;
const NUMEROS = [
  { valor: t.processos, rotulo: 'pregões e dispensas vencidos' },
  { valor: t.orgaos, rotulo: 'órgãos públicos atendidos' },
  { valor: t.municipios, rotulo: 'municípios' },
];

export default function ProvaSocial() {
  return (
    <section aria-label="Resultados da Ágil CM" className="bg-[#0F2053] text-white">
      <Container className="py-6 sm:py-7">
        <div className="flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
          <p className="text-base font-semibold text-white/80 lg:max-w-[14rem] leading-snug">Nós também vendemos para o governo, desde {t.desde}:</p>
          <ul className="grid grid-cols-3 gap-3 sm:gap-6 flex-1">
            {NUMEROS.map((n) => (
              <li key={n.rotulo}>
                <span className="block text-3xl sm:text-4xl font-bold font-display leading-none">{n.valor.toLocaleString('pt-BR')}</span>
                <span className="mt-1 block text-sm sm:text-base text-white/80 leading-snug">{n.rotulo}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0">
            <a
              href={ROUTES.ondeAtuamos}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl bg-white text-[#0F2053] hover:bg-[#E8F2FC] transition-colors"
            >
              Ver onde já atuamos
              <Icon name="arrow" className="w-4 h-4" />
            </a>
            <a
              href={ROUTES.diagnostico}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl border-2 border-white/60 text-white hover:bg-white/10 transition-colors"
            >
              Diagnóstico grátis por CNPJ
            </a>
          </div>
        </div>
      </Container>
    </section>
  );
}
