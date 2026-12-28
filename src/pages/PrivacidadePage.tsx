// "Política de privacidade" (/privacidade/): o que o site faz com os dados de quem visita, em linguagem simples (LGPD,
// Lei 13.709/2018). Tem de bater com o que o código faz: formulários (lib/sendEmail.ts), origem da visita (lib/origem.ts),
// contador de visitas (vite.config.ts) e editais salvos (lib/meusEditais.ts). Mudou algum deles, revise aqui e a data.
import type { ReactNode } from 'react';
import Header from '../components/Header.tsx';
import Footer from '../components/Footer.tsx';
import WhatsAppFloatingButton from '../components/WhatsAppFloatingButton.tsx';
import { Container } from '../components/ui.tsx';
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { ROUTES } from '../lib/routes.ts';
import { CONTATO_URL } from '../lib/sendEmail.ts';

/** Data da última revisão do texto (AAAA-MM-DD) */
export const PRIVACIDADE_EM = '2026-12-26';

const email = (
  <a href={`mailto:${COMPANY_PROFILE.email}`} className="font-bold text-[#0369B3] hover:text-[#03609F] underline underline-offset-4">
    {COMPANY_PROFILE.email}
  </a>
);

const SECOES: { titulo: string; texto: ReactNode[] }[] = [
  {
    titulo: 'Quem cuida dos seus dados',
    texto: [
      <>
        A Ágil CM Soluções Integradas, CNPJ {COMPANY_PROFILE.cnpj}, com sede na {COMPANY_PROFILE.street}, {COMPANY_PROFILE.district},{' '}
        {COMPANY_PROFILE.cityShort} - MG. Para falar sobre privacidade, escreva para {email}.
      </>,
    ],
  },
  {
    titulo: 'O que você nos envia',
    texto: [
      'Nos formulários de orçamento e de contato, recebemos só o que você preenche: nome, empresa ou órgão, cidade, e-mail, telefone, o serviço que procura e a mensagem. Usamos esses dados para responder, montar a proposta e, se fecharmos, cumprir o contrato.',
      CONTATO_URL
        ? 'O envio por e-mail passa pelo Google: um programa na nossa própria conta recebe o formulário e entrega a mensagem na nossa caixa de entrada. Uma confirmação vai para o e-mail que você informou.'
        : 'O envio por e-mail passa pelo FormSubmit, o serviço que recebe o formulário e entrega a mensagem na nossa caixa de entrada. Uma cópia vai para o e-mail que você informou.',
      'Nos botões de WhatsApp, a conversa abre com um texto pronto e nada é enviado até você tocar em enviar. A partir daí vale também a política do próprio WhatsApp.',
    ],
  },
  {
    titulo: 'O que fica no seu navegador',
    texto: [
      'De onde você veio (por exemplo, Instagram, Google ou o link de uma divulgação) fica guardado só enquanto a aba está aberta. Se você nos mandar uma mensagem, essa informação vai junto, para sabermos qual divulgação funcionou.',
      'No painel de licitações, os editais que você salva, as etapas, as anotações e os filtros ficam guardados no seu próprio navegador. Eles não chegam até nós. Para apagar, limpe os dados do site nas configurações do navegador.',
      'O CNPJ digitado no diagnóstico de licitações serve só para montar o resultado na sua tela. Não guardamos quem pesquisou.',
    ],
  },
  {
    titulo: 'Contagem de visitas',
    texto: [
      'Contamos as visitas com o Cloudflare Web Analytics, que não usa cookies e não identifica quem visita: vemos números, como páginas abertas, país e tipo de aparelho.',
      'As empresas que hospedam e protegem o site (GitHub e Cloudflare) registram dados técnicos de acesso, como o endereço IP, para segurança. O painel de licitações também consulta o Portal Nacional de Contratações Públicas (PNCP) direto do seu navegador.',
    ],
  },
  {
    titulo: 'Dados públicos que aparecem no site',
    texto: [
      'As listas de editais, contratos, empresas vencedoras e o diagnóstico por CNPJ usam informações públicas, publicadas pelos órgãos no PNCP e pela Receita Federal no cadastro de CNPJ. Se algo da sua empresa estiver errado ou desatualizado, avise que a gente confere.',
      'Também podemos usar esses dados públicos para oferecer os nossos serviços a uma empresa. Recebeu uma mensagem nossa e não quer receber outras? Responda pedindo para parar.',
    ],
  },
  {
    titulo: 'Com quem compartilhamos',
    texto: [
      'Não vendemos os seus dados. Eles passam só pelos serviços citados nesta página, que fazem o site e o e-mail funcionarem, ou vão para uma autoridade quando a lei obriga.',
      'Guardamos as mensagens pelo tempo necessário para atender você, cumprir o contrato e as obrigações da lei.',
    ],
  },
  {
    titulo: 'Os seus direitos',
    texto: [
      <>
        Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode perguntar quais dados temos seus, pedir uma cópia, corrigir, apagar ou parar de receber
        contato. É só escrever para {email}. Se não ficar satisfeito com a resposta, você também pode procurar a Autoridade Nacional de Proteção de Dados
        (ANPD).
      </>,
    ],
  },
];

export default function PrivacidadePage() {
  return (
    <>
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:bg-[#0478CA] focus:text-white focus:rounded-lg focus:font-semibold"
      >
        Pular para o conteúdo
      </a>
      <Header page="privacidade" />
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
                  Política de privacidade
                </li>
              </ol>
            </nav>
            <h1 className="mt-5 text-3xl sm:text-5xl font-bold font-display tracking-tight">Política de privacidade</h1>
            <p className="mt-4 max-w-3xl text-lg sm:text-xl text-white/90 leading-relaxed">
              O que fazemos com os dados de quem visita o site ou fala com a gente, em poucas palavras.
            </p>
          </Container>
        </section>
        <Container className="py-10 sm:py-14">
          <div className="max-w-3xl space-y-10">
            {SECOES.map((s) => (
              <section key={s.titulo} aria-label={s.titulo}>
                <h2 className="text-xl sm:text-2xl font-bold font-display text-[#0F2053] tracking-tight">{s.titulo}</h2>
                <div className="mt-3 space-y-3 text-lg text-slate-700 leading-relaxed">
                  {s.texto.map((t, i) => (
                    <p key={i}>{t}</p>
                  ))}
                </div>
              </section>
            ))}
            <p className="text-[15px] text-slate-600">Atualizada em {PRIVACIDADE_EM.split('-').reverse().join('/')}.</p>
          </div>
        </Container>
      </main>
      <Footer page="privacidade" />
      <WhatsAppFloatingButton />
    </>
  );
}
