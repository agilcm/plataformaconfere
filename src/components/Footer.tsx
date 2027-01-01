import BrandLogo from './BrandLogo.tsx';
import { COMPANY_PROFILE, whatsappLink } from '../data/servicesData.ts';
import { hrefNav, LICITACOES_PAGE, NAV_LINKS, type Pagina } from './Header.tsx';
import { PROSPECTO_PDF, ROUTES, rotaServico } from '../lib/routes.ts';
import { PAGINAS_SERVICO } from '../data/paginasServico.ts';

// Cada serviço tem a sua página (/terceirizacao/, /gilrat/…)
const SERVICE_LINKS = PAGINAS_SERVICO.map((p) => ({ href: rotaServico(p.slug), label: p.nav }));

export default function Footer({ page = 'home' }: { page?: Pagina }) {
  return (
    <footer className="bg-[#0A1640] text-white/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-4">
            <BrandLogo variant="stacked" size="md" theme="dark" />
            <p className="mt-5 text-base leading-relaxed max-w-sm">
              Terceirização, licitações, RH, folha de pagamento e consultoria tributária para empresas e prefeituras. Somos de {COMPANY_PROFILE.cities}, na Zona
              da Mata mineira, e atendemos MG, RJ, SP e outros estados.
            </p>
          </div>

          <nav aria-label="Serviços" className="lg:col-span-3">
            <h2 className="text-base font-bold text-white mb-4">Serviços</h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 text-[15px]">
              {SERVICE_LINKS.map((l) => (
                <li key={l.label}>
                  <a href={l.href} className="hover:text-white">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Atalhos" className="lg:col-span-2">
            <h2 className="text-base font-bold text-white mb-4">Atalhos</h2>
            <ul className="space-y-2 text-[15px]">
              <li>
                <a href={LICITACOES_PAGE} className="font-semibold text-white hover:underline">
                  Editais abertos em MG
                </a>
              </li>
              <li>
                <a href={ROUTES.ondeAtuamos} className="hover:text-white">
                  Onde já atuamos
                </a>
              </li>
              <li>
                <a href={ROUTES.diagnostico} className="hover:text-white">
                  Diagnóstico de licitações grátis
                </a>
              </li>
              <li>
                <a href={PROSPECTO_PDF} target="_blank" rel="noopener noreferrer" className="hover:text-white">
                  Prospecto em PDF
                </a>
              </li>
              {NAV_LINKS.filter((l) => l.href.startsWith('#')).map((l) => (
                <li key={l.href}>
                  <a href={hrefNav(page, l.href)} className="hover:text-white">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="lg:col-span-3">
            <h2 className="text-base font-bold text-white mb-4">Contato</h2>
            <address className="not-italic space-y-2 text-[15px]">
              <a href={whatsappLink('Olá! Vim pelo site da Ágil CM.')} target="_blank" rel="noopener noreferrer" className="block hover:text-white">
                {COMPANY_PROFILE.phoneDisplay}
              </a>
              <a href={`mailto:${COMPANY_PROFILE.email}`} className="block hover:text-white break-words">
                {COMPANY_PROFILE.email}
              </a>
              <span className="block">
                {COMPANY_PROFILE.street} - {COMPANY_PROFILE.district}
                <br />
                {COMPANY_PROFILE.cityShort} - MG, {COMPANY_PROFILE.postalCode}
                <br />
                Também em Cataguases - MG
              </span>
              <a href={COMPANY_PROFILE.mapsUrl} target="_blank" rel="noopener noreferrer" className="block underline underline-offset-4 hover:text-white">
                Ver a sede no mapa
              </a>
              <span className="block">Seg a sex, 8h às 18h · sáb, 8h às 12h</span>
            </address>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:flex-wrap sm:justify-between gap-x-6 gap-y-3 text-sm text-white/60 sm:[&>p]:whitespace-nowrap">
          <p>
            © {new Date().getFullYear()} Ágil CM Soluções Integradas · CNPJ {COMPANY_PROFILE.cnpj}
          </p>
          <p>Inscrição Estadual {COMPANY_PROFILE.inscricaoEstadual}</p>
          <p>
            <a href={ROUTES.privacidade} className="hover:text-white underline-offset-4 hover:underline">
              Política de privacidade
            </a>
          </p>
          <p>
            <a href={ROUTES.termos} className="hover:text-white underline-offset-4 hover:underline">
              Termos de uso
            </a>
          </p>
          <p>
            <a href={ROUTES.privado} className="hover:text-white underline-offset-4 hover:underline">
              Privado · área da equipe
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
