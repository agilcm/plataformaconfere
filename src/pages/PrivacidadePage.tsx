// "Política de privacidade" (/privacidade/): o que o site faz com os dados de quem visita, em linguagem simples (LGPD,
// Lei 13.709/2018). Tem de bater com o que o código faz: formulários (lib/sendEmail.ts), origem da visita (lib/origem.ts),
// contador de visitas (vite.config.ts), editais salvos (lib/meusEditais.ts) e login do Google (lib/privado/googleLogin.ts; esta
// página é a que aparece na tela de permissão dele). Mudou algum deles, revise aqui e a data.
import PaginaDeTexto, { EMAIL_NO_TEXTO, LINK_NO_TEXTO, type SecaoDeTexto } from '../components/PaginaDeTexto.tsx';
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { EMAIL_LIGADO } from '../lib/sendEmail.ts';

/** Data da última revisão do texto (AAAA-MM-DD) */
export const PRIVACIDADE_EM = '2027-01-01';

const SECOES: SecaoDeTexto[] = [
  {
    titulo: 'Quem cuida dos seus dados',
    texto: [
      <>
        A Ágil CM Soluções Integradas, CNPJ {COMPANY_PROFILE.cnpj}, com sede na {COMPANY_PROFILE.street}, {COMPANY_PROFILE.district},{' '}
        {COMPANY_PROFILE.cityShort} - MG. Para falar sobre privacidade, escreva para {EMAIL_NO_TEXTO}.
      </>,
    ],
  },
  {
    titulo: 'O que você nos envia',
    texto: [
      'Nos formulários de orçamento e de contato, recebemos só o que você preenche e envia: nome, empresa ou órgão, cidade, e-mail, telefone, o serviço que procura e a mensagem. Usamos esses dados para responder, montar a proposta e, se fecharmos, cumprir o contrato.',
      ...(EMAIL_LIGADO
        ? [
            'O envio por e-mail passa pelo Google: um programa na nossa própria conta recebe o formulário e entrega a mensagem na nossa caixa de entrada. Uma confirmação vai para o e-mail que você informou.',
          ]
        : []),
      'Nos botões e formulários que usam o WhatsApp, a conversa abre com um texto pronto e nada é enviado até você tocar em enviar. A partir daí vale também a política do próprio WhatsApp.',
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
    titulo: 'Login com o Google',
    texto: [
      'Algumas ferramentas de licitação leem e criam planilhas no Google Drive. Elas só fazem isso quando você clica e permite, na janela do próprio Google. Não vemos a sua senha.',
      'O acesso serve para ler as planilhas de cotação, criar as novas e organizar os arquivos das licitações na conta que você escolheu. Tudo acontece entre o seu navegador e o Google: não mandamos os seus arquivos para terceiros, não vendemos essas informações e não as usamos para propaganda.',
      'No seu navegador ficam o e-mail da conta usada e uma autorização que vale cerca de uma hora.',
      <>
        Para cancelar a permissão quando quiser, abra{' '}
        <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className={LINK_NO_TEXTO}>
          myaccount.google.com/permissions
        </a>
        . O uso do que recebemos do Google segue a{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className={LINK_NO_TEXTO}>
          Política de Dados do Usuário dos Serviços de API do Google
        </a>
        , incluindo os requisitos de uso limitado.
      </>,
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
        contato. É só escrever para {EMAIL_NO_TEXTO}. Se não ficar satisfeito com a resposta, você também pode procurar a Autoridade Nacional de Proteção de
        Dados (ANPD).
      </>,
    ],
  },
];

export default function PrivacidadePage() {
  return (
    <PaginaDeTexto
      page="privacidade"
      titulo="Política de privacidade"
      resumo="O que fazemos com os dados de quem visita o site ou fala com a gente, em poucas palavras."
      secoes={SECOES}
      em={PRIVACIDADE_EM}
    />
  );
}
