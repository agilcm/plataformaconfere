import { useEffect, useRef, useState } from 'react';
import BrandLogo from './BrandLogo.tsx';
import { COMPANY_PROFILE, whatsappLink } from '../data/servicesData.ts';
import { WhatsAppIcon } from './ui.tsx';
import { ROUTES } from '../lib/routes.ts';

// '#ancora' = seção da home; o resto são páginas
export const NAV_LINKS = [
  { href: '#terceirizacao', label: 'Terceirização' },
  { href: '#prefeituras', label: 'Prefeituras' },
  { href: '#rh-dp', label: 'RH e DP' },
  { href: ROUTES.diagnostico, label: 'Diagnóstico grátis' },
  { href: ROUTES.ondeAtuamos, label: 'Onde atuamos' },
  { href: '#simular-orcamento', label: 'Pedir Orçamento' },
  { href: '#contato', label: 'Contato' },
];
const hrefNav = (base: string, href: string) => (href.startsWith('#') ? base + href : href);

export const LICITACOES_PAGE = ROUTES.licitacoes;

type Pagina = 'home' | 'licitacoes' | 'servico' | 'privado' | 'dados' | 'docpref' | 'cnpj';

/** Ferramentas da equipe (com senha): ficam juntas no botão "Área da equipe", fora do caminho de quem visita o site */
export const AREA_EQUIPE: { href: string; label: string; desc: string; page: Pagina }[] = [
  { href: ROUTES.docpref, label: 'DocPref', desc: 'Documentos das prestadoras', page: 'docpref' },
  { href: ROUTES.consultaCnpj, label: 'Consulta CNPJ', desc: 'Empresas e cadastro', page: 'cnpj' },
  { href: ROUTES.privado, label: 'Privado', desc: 'Área interna da empresa', page: 'privado' },
];
const PAGINAS_EQUIPE: Pagina[] = ['docpref', 'cnpj', 'privado', 'dados'];

interface HeaderProps {
  /** Página atual: na página de licitações os links apontam para a home (/#secao) */
  page?: Pagina;
}

function Cadeado({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path strokeLinecap="round" d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

export default function Header({ page = 'home' }: HeaderProps) {
  const base = page === 'home' ? '' : ROUTES.home;
  const [open, setOpen] = useState(false);
  const [equipe, setEquipe] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const caixaEquipe = useRef<HTMLDivElement>(null);
  const naEquipe = PAGINAS_EQUIPE.includes(page);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open && !equipe) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      setEquipe(false);
    };
    const fora = (e: MouseEvent) => {
      if (caixaEquipe.current && !caixaEquipe.current.contains(e.target as Node)) setEquipe(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', fora);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', fora);
    };
  }, [open, equipe]);

  return (
    <header
      className={`sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200 transition-shadow ${scrolled ? 'shadow-md shadow-slate-900/5' : ''}`}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 sm:gap-3 h-[72px]">
          <a href={page === 'home' ? '#inicio' : ROUTES.home} aria-label="Ágil CM Soluções Integradas – página inicial" className="shrink-0">
            <BrandLogo size="md" theme="light" className="[&>img:last-child]:hidden sm:[&>img:last-child]:block" />
          </a>

          <div className="hidden sm:flex items-center gap-2 ml-auto xl:ml-0">
            <a
              href={LICITACOES_PAGE}
              aria-current={page === 'licitacoes' ? 'page' : undefined}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-extrabold tracking-wide rounded-xl border-2 transition-colors whitespace-nowrap ${
                page === 'licitacoes' ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'border-[#0F2053] text-[#0F2053] hover:bg-[#0F2053] hover:text-white'
              }`}
            >
              <span className="relative flex w-2 h-2">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#0478CA] opacity-75 animate-ping" />
                <span className="relative inline-flex w-2 h-2 rounded-full bg-[#0478CA]" />
              </span>
              LICITAÇÕES
            </a>

            <div ref={caixaEquipe} className="relative">
              <button
                type="button"
                onClick={() => setEquipe(!equipe)}
                aria-expanded={equipe}
                aria-controls="menu-equipe"
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                  naEquipe ? 'bg-slate-100 border-slate-300 text-[#0F2053]' : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:text-[#0F2053]'
                }`}
              >
                <Cadeado />
                Área da equipe
                <svg className={`w-4 h-4 transition-transform ${equipe ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path d="M5.3 7.3a1 1 0 011.4 0L10 10.6l3.3-3.3a1 1 0 111.4 1.4l-4 4a1 1 0 01-1.4 0l-4-4a1 1 0 010-1.4z" />
                </svg>
              </button>
              {equipe && (
                <div
                  id="menu-equipe"
                  className="absolute right-0 mt-2 w-72 p-2 rounded-2xl bg-white border border-slate-200 shadow-xl shadow-slate-900/10 z-50"
                >
                  <p className="px-3 pt-1 pb-2 text-xs font-semibold text-slate-500">Só para a equipe · pede senha</p>
                  <ul>
                    {AREA_EQUIPE.map((l) => (
                      <li key={l.href}>
                        <a
                          href={l.href}
                          aria-current={page === l.page ? 'page' : undefined}
                          className={`block px-3 py-2.5 rounded-xl hover:bg-slate-50 ${page === l.page ? 'bg-slate-100' : ''}`}
                        >
                          <span className="block text-[15px] font-bold text-[#0F2053]">{l.label}</span>
                          <span className="block text-sm text-slate-500">{l.desc}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <a
              href={whatsappLink('Olá! Vim pelo site da Ágil CM e gostaria de atendimento.')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-[#0E7A3F] hover:bg-[#0B6535] rounded-xl transition-colors whitespace-nowrap"
            >
              <WhatsAppIcon className="w-4 h-4" />
              <span className="hidden 2xl:inline">{COMPANY_PROFILE.phoneDisplay}</span>
              <span className="2xl:hidden">WhatsApp</span>
            </a>
          </div>

          <a
            href={LICITACOES_PAGE}
            className="sm:hidden ml-auto inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold tracking-wide text-white bg-[#0F2053] rounded-lg"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#7cc4ff]" aria-hidden="true" />
            LICITAÇÕES
          </a>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="xl:hidden p-2 -mr-2 text-[#0F2053] cursor-pointer"
            aria-label={open ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={open}
            aria-controls="menu-mobile"
          >
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              {open ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>

        <nav
          aria-label="Navegação principal"
          className="hidden xl:flex items-center justify-center gap-5 py-3 border-t border-slate-100 text-[14px] font-semibold text-slate-700"
        >
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={hrefNav(base, l.href)} className="hover:text-[#0369B3] transition-colors whitespace-nowrap">
              {l.label}
            </a>
          ))}
        </nav>

        {open && (
          <nav
            id="menu-mobile"
            aria-label="Menu"
            className="xl:hidden border-t border-slate-200 pt-3 pb-24 flex flex-col max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain"
          >
            <a
              href={LICITACOES_PAGE}
              className="mb-2 inline-flex items-center justify-center gap-2 px-4 py-3 text-base font-extrabold tracking-wide text-white bg-[#0F2053] rounded-xl"
            >
              LICITAÇÕES · editais abertos em MG
            </a>
            {NAV_LINKS.map((l) => (
              <a
                key={l.href}
                href={hrefNav(base, l.href)}
                onClick={() => setOpen(false)}
                className="px-2 py-3 text-lg font-semibold text-[#0F2053] border-b border-slate-100 last:border-0"
              >
                {l.label}
              </a>
            ))}
            <a
              href={whatsappLink('Olá! Vim pelo site da Ágil CM e gostaria de atendimento.')}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center justify-center gap-2 px-4 py-3 text-base font-bold text-white bg-[#0E7A3F] rounded-xl"
            >
              <WhatsAppIcon className="w-5 h-5" />
              Falar no WhatsApp
            </a>
            <div className="mt-5 pt-4 border-t border-slate-200">
              <p className="px-2 flex items-center gap-1.5 text-sm font-semibold text-slate-500">
                <Cadeado />
                Área da equipe · pede senha
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {AREA_EQUIPE.map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    aria-current={page === l.page ? 'page' : undefined}
                    className={`px-2 py-2.5 text-center text-sm font-bold rounded-lg border ${
                      page === l.page ? 'bg-slate-100 border-slate-300 text-[#0F2053]' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {l.label}
                  </a>
                ))}
              </div>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
