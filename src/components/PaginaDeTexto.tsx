// Página só de texto (Política de privacidade e Termos de uso): o topo com o título, as seções e a data da última mudança.
import type { ReactNode } from 'react';
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { ROUTES } from '../lib/routes.ts';
import Footer from './Footer.tsx';
import Header, { type Pagina } from './Header.tsx';
import { Container } from './ui.tsx';
import WhatsAppFloatingButton from './WhatsAppFloatingButton.tsx';

export interface SecaoDeTexto {
  titulo: string;
  texto: ReactNode[];
}

export const LINK_NO_TEXTO = 'font-bold text-[#0369B3] hover:text-[#03609F] underline underline-offset-4';
export const EMAIL_NO_TEXTO = (
  <a href={`mailto:${COMPANY_PROFILE.email}`} className={LINK_NO_TEXTO}>
    {COMPANY_PROFILE.email}
  </a>
);

export default function PaginaDeTexto({
  page,
  titulo,
  resumo,
  secoes,
  em,
}: {
  page: Pagina;
  titulo: string;
  resumo: string;
  secoes: SecaoDeTexto[];
  /** data da última mudança do texto (AAAA-MM-DD) */
  em: string;
}) {
  return (
    <>
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:bg-[#0478CA] focus:text-white focus:rounded-lg focus:font-semibold"
      >
        Pular para o conteúdo
      </a>
      <Header page={page} />
      <main id="conteudo">
        <section className="bg-gradient-to-br from-[#0F2053] via-[#13306f] to-[#0A1640] text-white">
          <Container className="py-10 sm:py-14">
            <nav aria-label="Você está em" className="text-sm text-white/75">
              <ol className="flex flex-wrap items-center gap-2">
                <li>
                  <a href={ROUTES.home} className="hover:text-white underline-offset-2 hover:underline">
                    Início
                  </a>
                </li>
                <li aria-hidden="true">›</li>
                <li aria-current="page" className="text-white">
                  {titulo}
                </li>
              </ol>
            </nav>
            <h1 className="mt-5 text-3xl sm:text-5xl font-bold font-display tracking-tight">{titulo}</h1>
            <p className="mt-4 max-w-3xl text-lg sm:text-xl text-white/90 leading-relaxed">{resumo}</p>
          </Container>
        </section>
        <Container className="py-10 sm:py-14">
          <div className="max-w-3xl space-y-10">
            {secoes.map((s) => (
              <section key={s.titulo} aria-label={s.titulo}>
                <h2 className="text-xl sm:text-2xl font-bold font-display text-[#0F2053] tracking-tight">{s.titulo}</h2>
                <div className="mt-3 space-y-3 text-lg text-slate-700 leading-relaxed">
                  {s.texto.map((t, i) => (
                    <p key={i}>{t}</p>
                  ))}
                </div>
              </section>
            ))}
            <p className="text-[15px] text-slate-600">Última mudança: {em.split('-').reverse().join('/')}.</p>
          </div>
        </Container>
      </main>
      <Footer page={page} />
      <WhatsAppFloatingButton />
    </>
  );
}
