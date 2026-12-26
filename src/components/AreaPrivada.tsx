// Área Privado: um login só para todas as ferramentas da equipe. Quem entra escolhe a área:
//   Licitações Ágil     /privado/#licitacoes-agil  central das licitações ganhas, itens e notas emitidas (pasta do Drive)
//   Planilha de custos  /privado/#planilha-de-custos  termo de referência → planilha de custos do pregão
//   Possíveis clientes  /privado/#possiveis-clientes  empresas da região que disputaram e perderam licitações
//   DocPref             /docpref/       fiscalização dos documentos das prestadoras
//   Consulta CNPJ       /consulta-cnpj/ CNPJs, empresas da região e CNPJ problemático
// O login vale para a aba do navegador inteira: quem entrou numa área abre as outras sem digitar de novo.
// Atenção: num site estático o login só esconde a tela. O que é sigiloso (Possíveis clientes, empresas da região, CNPJ
// problemático, notas emitidas, pedidos) vai cifrado (src/lib/cofre.js) e só abre com a chave que o login libera:
// a senha das listas ou a ponte do login (src/lib/privado/auth.ts). Assim o login basta, sem outra senha.
import { useState, type FormEvent, type ReactNode } from 'react';
import Header from './Header.tsx';
import { Container, Icon } from './ui.tsx';
import { AvisoLiberarListas } from './CodigoListas.tsx';
import { codigoNovoLogin, conferirLogin, sair, sessaoAtiva } from '../lib/privado/auth.ts';
import { ROUTES } from '../lib/routes.ts';

export type AreaId = 'licitacoes' | 'custos' | 'clientes' | 'docpref' | 'cnpj';

export const AREAS_PRIVADO: { id: AreaId; titulo: string; desc: string; href: string; icon: string }[] = [
  {
    id: 'licitacoes',
    titulo: 'Licitações Ágil',
    desc: 'Central das licitações ganhas: processos homologados e em processo, itens ganhos e notas emitidas',
    href: `${ROUTES.privado}#licitacoes-agil`,
    icon: 'gavel',
  },
  {
    id: 'custos',
    titulo: 'Planilha de custos',
    desc: 'Importe o termo de referência e gere a planilha de custos do pregão, com o link e o valor de compra de cada item',
    href: `${ROUTES.privado}#planilha-de-custos`,
    icon: 'calc',
  },
  {
    id: 'clientes',
    titulo: 'Possíveis clientes',
    desc: 'Empresas da região que disputaram licitações e ficaram do 2º ao 5º lugar, com diagnóstico e funil de contato',
    href: `${ROUTES.privado}#possiveis-clientes`,
    icon: 'users',
  },
  {
    id: 'docpref',
    titulo: 'DocPref',
    desc: 'Fiscalização mensal dos documentos das prestadoras: painel, pareceres e notificações',
    href: ROUTES.docpref,
    icon: 'doc',
  },
  {
    id: 'cnpj',
    titulo: 'Consulta CNPJ',
    desc: 'Consultar um ou vários CNPJs, empresas da região e CNPJ problemático',
    href: ROUTES.consultaCnpj,
    icon: 'search',
  },
];

type PaginaHeader = 'privado' | 'docpref' | 'cnpj';
const PAGINA_DA_AREA: Record<AreaId, PaginaHeader> = { licitacoes: 'privado', custos: 'privado', clientes: 'privado', docpref: 'docpref', cnpj: 'cnpj' };

const botao =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const campoLogin =
  'mt-1 w-full px-4 py-3 rounded-xl border border-slate-300 text-base focus:outline-none focus:border-[#0478CA] focus:ring-2 focus:ring-[#0478CA]/20';

/**
 * Mostra o conteúdo só para quem entrou no Privado nesta aba do navegador; para os outros, a tela de login.
 * @param area  a área que a pessoa tentou abrir (aparece no login); sem ela, o login é o da entrada do Privado
 */
export function Portao({ area, children }: { area?: AreaId; children: ReactNode }) {
  const [logado, setLogado] = useState(() => sessaoAtiva());
  if (logado) return <>{children}</>;
  return (
    <>
      <Header page={area ? PAGINA_DA_AREA[area] : 'privado'} />
      <main id="conteudo" className="bg-[#F4F7FB] min-h-screen py-10 sm:py-14">
        <Container>
          <Login area={area} onEntrar={() => setLogado(true)} />
        </Container>
      </main>
    </>
  );
}

/** Faixa logo abaixo do topo, em todas as áreas do Privado: troca de área e sai */
export function BarraPrivado({ atual }: { atual: AreaId | 'inicio' }) {
  const sairDoPrivado = () => {
    sair();
    window.location.assign(ROUTES.privado);
  };
  const botaoSair = 'shrink-0 px-3 py-2 rounded-lg text-sm font-semibold text-white/85 hover:text-white hover:bg-white/10 cursor-pointer';
  const inicio = (
    <a
      href={ROUTES.privado}
      aria-current={atual === 'inicio' ? 'page' : undefined}
      className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-bold ${
        atual === 'inicio' ? 'bg-white text-[#0F2053]' : 'text-white hover:bg-white/10'
      }`}
    >
      <Icon name="shield" className="w-4 h-4" />
      Privado
    </a>
  );
  return (
    <nav aria-label="Áreas do Privado" className="bg-[#0F2053] text-white border-b border-white/15">
      {/* celular: a área numa lista, e o Sair sempre à vista */}
      <div className="sm:hidden px-4 py-2 flex items-center gap-2">
        <a
          href={ROUTES.privado}
          aria-current={atual === 'inicio' ? 'page' : undefined}
          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-bold ${
            atual === 'inicio' ? 'bg-white text-[#0F2053]' : 'text-white hover:bg-white/10'
          }`}
        >
          <Icon name="shield" className="w-5 h-5" />
          <span className={atual === 'inicio' ? '' : 'sr-only'}>Privado</span>
        </a>
        <label className="flex-1 min-w-0">
          <span className="sr-only">Trocar de área</span>
          <select
            value={atual === 'inicio' ? '' : atual}
            onChange={(e) => {
              const a = AREAS_PRIVADO.find((x) => x.id === e.target.value);
              window.location.assign(a ? a.href : ROUTES.privado);
            }}
            className="w-full px-3 py-2 rounded-lg bg-white/10 border border-white/25 text-sm font-semibold text-white"
          >
            <option value="" className="text-slate-900">
              Escolher a área…
            </option>
            {AREAS_PRIVADO.map((a) => (
              <option key={a.id} value={a.id} className="text-slate-900">
                {a.titulo}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={sairDoPrivado} className={botaoSair}>
          Sair
        </button>
      </div>
      <div className="hidden sm:flex max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-2 items-center gap-2">
        {inicio}
        <span aria-hidden="true" className="shrink-0 text-white/30">
          |
        </span>
        <ul className="flex items-center gap-1 overflow-x-auto">
          {AREAS_PRIVADO.map((a) => (
            <li key={a.id} className="shrink-0">
              <a
                href={a.href}
                aria-current={atual === a.id ? 'page' : undefined}
                className={`inline-flex px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ${
                  atual === a.id ? 'bg-white text-[#0F2053] font-bold' : 'text-white/85 hover:text-white hover:bg-white/10'
                }`}
              >
                {a.titulo}
              </a>
            </li>
          ))}
        </ul>
        <button type="button" onClick={sairDoPrivado} className={`ml-auto ${botaoSair}`}>
          Sair
        </button>
      </div>
    </nav>
  );
}

/** Entrada do Privado: escolha da área */
export function InicioPrivado() {
  return (
    <div>
      <p className="inline-flex items-center gap-2 text-sm font-bold text-[#0369B3]">
        <Icon name="shield" className="w-5 h-5" /> Área da equipe
      </p>
      <h1 className="mt-1 text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Privado · escolha a área</h1>
      <p className="mt-2 max-w-3xl text-[15px] sm:text-base text-slate-600">
        O mesmo login abre todas as áreas. Para trocar de área, use a faixa azul lá em cima; para fechar tudo, clique em Sair.
      </p>
      <AvisoLiberarListas />
      <ul className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
        {AREAS_PRIVADO.map((a) => (
          <li key={a.id}>
            <a
              href={a.href}
              className="group h-full flex gap-4 p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm hover:border-[#0478CA] hover:shadow-md transition"
            >
              <span aria-hidden="true" className="shrink-0 w-12 h-12 rounded-xl bg-[#EAF4FC] text-[#0F2053] flex items-center justify-center">
                <Icon name={a.icon} className="w-6 h-6" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-lg sm:text-xl font-bold font-display text-[#0F2053]">{a.titulo}</span>
                <span className="block mt-1 text-[15px] text-slate-600 leading-relaxed">{a.desc}</span>
                <span className="mt-3 inline-flex items-center gap-1.5 text-[15px] font-bold text-[#0369B3]">
                  Abrir
                  <Icon name="arrow" className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Senha esquecida: gera o código do login novo para quem cuida do site trocar (a senha não sai do navegador) */
function NovaSenha({ emailInicial, onVoltar }: { emailInicial: string; onVoltar: () => void }) {
  const [email, setEmail] = useState(emailInicial);
  const [senha, setSenha] = useState('');
  const [repetir, setRepetir] = useState('');
  const [erro, setErro] = useState('');
  const [codigo, setCodigo] = useState('');
  const [copiado, setCopiado] = useState(false);
  const gerar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    if (senha.length < 10) return setErro('Use uma senha com pelo menos 10 caracteres.');
    if (senha !== repetir) return setErro('As duas senhas não são iguais.');
    setCodigo(await codigoNovoLogin(email, senha));
  };
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
    } catch {
      /* sem área de transferência: dá para selecionar o texto */
    }
  };
  return (
    <div className="max-w-md mx-auto p-6 sm:p-8 rounded-2xl bg-white border border-slate-200 shadow-sm">
      <p className="inline-flex items-center gap-2 text-sm font-bold text-[#0369B3]">
        <Icon name="shield" className="w-5 h-5" /> Área restrita
      </p>
      <h1 className="mt-2 text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Criar nova senha</h1>
      {!codigo ? (
        <form onSubmit={gerar}>
          <p className="mt-2 text-[15px] text-slate-600">
            Escolha o e-mail e a senha nova. Esta tela gera um código para trocar a senha no site; a senha não sai do seu computador.
          </p>
          <label className="block mt-6">
            <span className="text-sm font-semibold text-slate-700">E-mail</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={campoLogin} />
          </label>
          <label className="block mt-4">
            <span className="text-sm font-semibold text-slate-700">Senha nova (pelo menos 10 caracteres)</span>
            <input type="password" autoComplete="new-password" required value={senha} onChange={(e) => setSenha(e.target.value)} className={campoLogin} />
          </label>
          <label className="block mt-4">
            <span className="text-sm font-semibold text-slate-700">Repita a senha nova</span>
            <input type="password" autoComplete="new-password" required value={repetir} onChange={(e) => setRepetir(e.target.value)} className={campoLogin} />
          </label>
          {erro && (
            <p role="alert" className="mt-4 text-[15px] font-semibold text-red-700">
              {erro}
            </p>
          )}
          <button type="submit" className={`${botao} mt-6 w-full py-3 bg-[#0478CA] hover:bg-[#03609F] text-white`}>
            Gerar o código
          </button>
        </form>
      ) : (
        <div>
          <ol className="mt-3 space-y-2 list-decimal pl-5 text-[15px] text-slate-700 leading-relaxed">
            <li>Copie o código abaixo e mande para quem cuida do site. Ele não revela a senha.</li>
            <li>Guarde a senha nova num lugar seguro. O mesmo código libera as listas da equipe para o login novo; não precisa mexer no GitHub.</li>
            <li>Quando o site for atualizado, entre com o e-mail e a senha nova: tudo abre sem outra senha.</li>
          </ol>
          <label className="block mt-4">
            <span className="text-sm font-semibold text-slate-700">Código do login novo</span>
            <textarea readOnly value={codigo} rows={4} onFocus={(e) => e.target.select()} className={`${campoLogin} font-mono text-sm break-all`} />
          </label>
          <button type="button" onClick={copiar} className={`${botao} mt-4 w-full py-3 bg-[#0F2053] hover:bg-[#13306f] text-white`}>
            {copiado ? 'Código copiado' : 'Copiar o código'}
          </button>
        </div>
      )}
      <button type="button" onClick={onVoltar} className="mt-4 text-[15px] font-bold text-[#0369B3] underline underline-offset-4 cursor-pointer">
        Voltar para o login
      </button>
    </div>
  );
}

function Login({ area, onEntrar }: { area?: AreaId; onEntrar: () => void }) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [conferindo, setConferindo] = useState(false);
  const [esqueci, setEsqueci] = useState(false);
  const destino = AREAS_PRIVADO.find((a) => a.id === area);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setConferindo(true);
    setErro('');
    const ok = await conferirLogin(email, senha).catch(() => false);
    setConferindo(false);
    if (ok) onEntrar();
    else setErro('E-mail ou senha incorretos.');
  };

  if (esqueci) return <NovaSenha emailInicial={email} onVoltar={() => setEsqueci(false)} />;
  return (
    <form onSubmit={enviar} className="max-w-md mx-auto p-6 sm:p-8 rounded-2xl bg-white border border-slate-200 shadow-sm">
      <p className="inline-flex items-center gap-2 text-sm font-bold text-[#0369B3]">
        <Icon name="shield" className="w-5 h-5" /> Área restrita
      </p>
      <h1 className="mt-2 text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Privado{destino ? ` · ${destino.titulo}` : ''}</h1>
      <p className="mt-2 text-[15px] text-slate-600">
        {destino ? `Para abrir ${destino.titulo}, entre com o login do Privado. ` : ''}
        Um login só para a área da equipe: Licitações Ágil, Planilha de custos, Possíveis clientes, DocPref e Consulta CNPJ.
      </p>
      <label className="block mt-6">
        <span className="text-sm font-semibold text-slate-700">E-mail</span>
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={campoLogin} />
      </label>
      <label className="block mt-4">
        <span className="text-sm font-semibold text-slate-700">Senha</span>
        <input type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} className={campoLogin} />
      </label>
      {erro && (
        <p role="alert" className="mt-4 text-[15px] font-semibold text-red-700">
          {erro}
        </p>
      )}
      <button type="submit" disabled={conferindo} className={`${botao} mt-6 w-full py-3 bg-[#0478CA] hover:bg-[#03609F] text-white`}>
        {conferindo ? 'Conferindo…' : 'Entrar'}
      </button>
      <button type="button" onClick={() => setEsqueci(true)} className="mt-4 text-[15px] font-bold text-[#0369B3] underline underline-offset-4 cursor-pointer">
        Esqueci a senha: criar uma nova
      </button>
    </form>
  );
}
