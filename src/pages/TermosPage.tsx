// "Termos de uso" (/termos/): as regras do site e das ferramentas gratuitas, em linguagem simples. O endereço também aparece na tela
// de permissão do Google (Google Auth Platform › Branding). Mudou uma regra, revise aqui e a data.
import PaginaDeTexto, { EMAIL_NO_TEXTO, LINK_NO_TEXTO, type SecaoDeTexto } from '../components/PaginaDeTexto.tsx';
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { ROUTES } from '../lib/routes.ts';

/** Data da última revisão do texto (AAAA-MM-DD) */
export const TERMOS_EM = '2027-01-01';

const privacidade = (
  <a href={ROUTES.privacidade} className={LINK_NO_TEXTO}>
    Política de privacidade
  </a>
);

const SECOES: SecaoDeTexto[] = [
  {
    titulo: 'De quem é o site',
    texto: [
      <>
        O site é da Ágil CM Soluções Integradas, CNPJ {COMPANY_PROFILE.cnpj}, com sede na {COMPANY_PROFILE.street}, {COMPANY_PROFILE.district},{' '}
        {COMPANY_PROFILE.cityShort} - MG. Ao usar o site, você concorda com estas regras. Ficou com dúvida? Escreva para {EMAIL_NO_TEXTO}.
      </>,
    ],
  },
  {
    titulo: 'As ferramentas gratuitas',
    texto: [
      'O painel de licitações, o diagnóstico por CNPJ, as calculadoras e os textos do site servem de apoio. Você pode usar os resultados no dia a dia da sua empresa ou do seu órgão, sem pagar.',
      'Muitos desses dados vêm de fontes públicas, como o Portal Nacional de Contratações Públicas e a Receita Federal, e podem chegar com atraso ou com erro da própria fonte.',
      'Antes de participar de uma licitação, recolher um tributo ou tomar outra decisão, confira no edital, no portal oficial ou com um profissional. O que aparece na tela não substitui o documento oficial, e usar sem essa conferência é por sua conta.',
    ],
  },
  {
    titulo: 'O que não pode',
    texto: [
      'Tentar entrar na área da equipe sem autorização, sobrecarregar o site com programas automáticos, usar o site para enganar alguém ou usar o nome e a marca da Ágil CM como se fossem seus.',
    ],
  },
  {
    titulo: 'Orçamentos e serviços',
    texto: [
      'Pedir orçamento pelo site ou pelo WhatsApp não cria obrigação para nenhum dos lados. Preço, prazo e responsabilidades de cada serviço ficam na proposta e no contrato.',
    ],
  },
  {
    titulo: 'Login com o Google',
    texto: [
      <>
        Algumas ferramentas leem e criam planilhas no Google Drive. Elas só funcionam quando você clica e permite, e usam a conta que você escolheu só para
        isso. A {privacidade} explica o que fica guardado e como cancelar.
      </>,
    ],
  },
  {
    titulo: 'Páginas de outros sites',
    texto: ['O site tem links para órgãos públicos, portais de compras e outras empresas. O que está nessas páginas é responsabilidade de quem as publica.'],
  },
  {
    titulo: 'Mudanças',
    texto: [
      'Podemos corrigir, mudar ou tirar do ar uma ferramenta e atualizar estes termos. A data da última mudança fica no fim da página. Valem as leis do Brasil.',
    ],
  },
];

export default function TermosPage() {
  return (
    <PaginaDeTexto
      page="termos"
      titulo="Termos de uso"
      resumo="As regras para usar o site da Ágil CM e as ferramentas gratuitas dele, em poucas palavras."
      secoes={SECOES}
      em={TERMOS_EM}
    />
  );
}
