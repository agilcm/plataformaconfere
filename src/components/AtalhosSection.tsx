// Logo abaixo do topo da home: cada visitante acha o serviço dele em um clique (prefeitura ou empresa) e vê onde a
// Ágil CM já forneceu. Os números vêm do mesmo resumo da página "Onde já atuamos", refeito a cada publicação.
import { Container, Icon } from './ui.tsx';
import { ROUTES, rotaServico } from '../lib/routes.ts';
import { totais } from '../data/ondeAtuamos.json';

const CAMINHOS = [
  {
    titulo: 'Sou de prefeitura ou órgão público',
    icon: 'bank',
    links: [
      { texto: 'Estudo do GILRAT', href: rotaServico('gilrat') },
      { texto: 'Reparcelamento da dívida do INSS', href: rotaServico('reparcelamento-previdenciario') },
      { texto: 'Consultoria de folha e RH', href: rotaServico('prefeituras') },
      { texto: 'Capina, limpeza urbana e jardinagem', href: rotaServico('limpeza-urbana') },
      { texto: 'Merenda, material escolar e informática', href: rotaServico('suprimentos') },
    ],
  },
  {
    titulo: 'Tenho uma empresa',
    icon: 'building',
    links: [
      { texto: 'Folha de pagamento, DP e RH', href: rotaServico('folha-de-pagamento') },
      { texto: 'Recuperação de imposto pago a mais na folha', href: rotaServico('recuperacao-tributaria') },
      { texto: 'Assessoria para vender em licitações', href: rotaServico('assessoria-licitacoes') },
      { texto: 'Limpeza, conservação e portaria', href: rotaServico('terceirizacao') },
      { texto: 'Diagnóstico grátis de licitações pelo CNPJ', href: ROUTES.diagnostico },
    ],
  },
];

const NUMEROS: [number, string][] = [
  [totais.processos, 'pregões e dispensas vencidos'],
  [totais.orgaos, 'órgãos públicos atendidos'],
  [totais.municipios, 'municípios'],
];

export default function AtalhosSection() {
  return (
    <section id="atalhos" aria-labelledby="titulo-atalhos" className="pb-12 sm:pb-16 bg-white">
      <Container>
        <h2 id="titulo-atalhos" className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053] tracking-tight">
          Encontre o que você precisa
        </h2>
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
          {CAMINHOS.map((c) => (
            <div key={c.titulo} className="p-6 sm:p-7 rounded-2xl border border-slate-200 bg-[#F7FAFD]">
              <h3 className="flex items-center gap-3 text-xl font-bold font-display text-[#0F2053]">
                <span className="w-11 h-11 shrink-0 rounded-xl bg-[#0F2053] text-white flex items-center justify-center">
                  <Icon name={c.icon} className="w-6 h-6" />
                </span>
                {c.titulo}
              </h3>
              <ul className="mt-4 divide-y divide-slate-200">
                {c.links.map((l) => (
                  <li key={l.texto}>
                    <a href={l.href} className="group flex items-center justify-between gap-3 py-3 text-base font-semibold text-[#0369B3] hover:text-[#03609F]">
                      {l.texto}
                      <Icon name="arrow" className="w-5 h-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-5 p-6 sm:p-7 rounded-2xl bg-[#0F2053] text-white flex flex-col lg:flex-row lg:items-center gap-6">
          <div className="lg:w-72 shrink-0">
            <h3 className="text-xl font-bold font-display">Fornecedora do poder público</h3>
            <p className="mt-1 text-base text-white/85">
              Licitações que a Ágil CM venceu de {totais.desde} a {totais.ate}.
            </p>
          </div>
          <ul className="grid grid-cols-3 gap-4 flex-1">
            {NUMEROS.map(([valor, rotulo]) => (
              <li key={rotulo}>
                <strong className="block text-3xl sm:text-4xl font-bold font-display">{valor}</strong>
                <span className="mt-1 block text-sm sm:text-base text-white/85 leading-snug">{rotulo}</span>
              </li>
            ))}
          </ul>
          <a
            href={ROUTES.ondeAtuamos}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white text-[#0F2053] text-base font-bold hover:bg-slate-100 whitespace-nowrap"
          >
            Ver onde já fornecemos
            <Icon name="arrow" className="w-5 h-5" />
          </a>
        </div>
      </Container>
    </section>
  );
}
