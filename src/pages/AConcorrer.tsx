// Tela A concorrer (Licitações Ágil, submenu Pregões): as licitações em que a Ágil vai entrar. Cada planilha de custos criada entra sozinha aqui
// (e na Agenda, quando tem data); também dá para pôr à mão ou puxar uma planilha que já está no Drive. Os dados são os de Meus
// editais (src/lib/meusEditais.ts), iguais para toda a equipe; os grupos e o próximo passo saem de src/lib/privado/concorrer.js.
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/ui.tsx';
import {
  agendaIcs,
  atualizarMeuEdital,
  baixarTexto,
  corrigirMeuEdital,
  equipe,
  ETAPAS,
  guardarParticipacao,
  removerMeuEdital,
  useSincronizacao,
  type Etapa,
  type MeuEdital,
} from '../lib/meusEditais.ts';
import { editalDigitado, montarConcorrer, planilhasForaDaLista } from '../lib/privado/concorrer.js';
import type { AbaPesquisada } from '../lib/privado/cotacao.ts';
import { dataBR } from '../lib/privado/relatorios.js';
import { ROUTES } from '../lib/routes.ts';

interface AvisoDoPortal {
  situacao: string;
  prazo: string;
  link: string;
  ultimo: { data: string; resumo: string };
}
export interface LinhaConcorrer extends MeuEdital {
  id: string;
  data: string;
  dia: string;
  hora: string;
  dias: number | null;
  passou: boolean;
  portal: AvisoDoPortal | null;
  passo: { id: string; texto: string };
}
export interface GruposConcorrer {
  concorrer: LinhaConcorrer[];
  resultado: LinhaConcorrer[];
  estudo: LinhaConcorrer[];
  fechadas: LinhaConcorrer[];
}
/** Os grupos da lista da equipe, com o que os portais avisaram */
export const gruposDe = (meus: Record<string, MeuEdital>, disputas: unknown[]) => montarConcorrer(meus, disputas) as unknown as GruposConcorrer;

const cartao = 'p-4 sm:p-5 rounded-2xl bg-white border border-slate-200';
const botao = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[15px] font-bold transition-colors cursor-pointer';
const campo = 'w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-base focus:outline-none focus:border-[#0478CA]';
const elo = 'text-sm font-bold text-[#0369B3] underline underline-offset-4 cursor-pointer';
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const etapaDe = (id: string) => ETAPAS.find((x) => x.id === id);
const quando = (l: LinhaConcorrer) =>
  l.dia ? `${DIAS[new Date(`${l.dia}T12:00:00Z`).getUTCDay()]}, ${dataBR(l.dia)}${l.hora ? ` às ${l.hora}` : ''}` : 'Sem data';
const faltam = (l: LinhaConcorrer) =>
  l.dias == null
    ? ''
    : l.dias === 0
      ? 'hoje'
      : l.dias === 1
        ? 'amanhã'
        : l.dias > 0
          ? `faltam ${l.dias} dias`
          : `há ${-l.dias} ${l.dias === -1 ? 'dia' : 'dias'}`;

/** Data e hora da disputa: mostra e deixa corrigir no lugar */
function DataDaDisputa({ l }: { l: LinhaConcorrer }) {
  const [aberto, setAberto] = useState(false);
  const [dia, setDia] = useState(l.dia);
  const [hora, setHora] = useState(l.hora);
  const id = useId();
  const salvar = (e: FormEvent) => {
    e.preventDefault();
    corrigirMeuEdital(l.id, { propostasAte: dia ? `${dia}${hora ? `T${hora}` : ''}` : null });
    setAberto(false);
  };
  if (!aberto)
    return (
      <span className="block">
        <strong className={`block text-[15px] ${l.dia ? 'text-[#0F2053]' : 'text-amber-800'}`}>{quando(l)}</strong>
        <span className="block text-sm text-slate-600">{faltam(l)}</span>
        <button
          type="button"
          onClick={() => {
            setDia(l.dia);
            setHora(l.hora);
            setAberto(true);
          }}
          className={elo}
        >
          {l.dia ? 'Mudar a data' : 'Colocar a data'}
        </button>
      </span>
    );
  return (
    <form onSubmit={salvar} className="flex flex-wrap items-end gap-2">
      <label className="text-sm text-slate-600" htmlFor={`${id}-d`}>
        Dia
        <input id={`${id}-d`} type="date" value={dia} onChange={(e) => setDia(e.target.value)} className={campo} />
      </label>
      <label className="text-sm text-slate-600" htmlFor={`${id}-h`}>
        Hora
        <input id={`${id}-h`} type="time" value={hora} onChange={(e) => setHora(e.target.value)} className={campo} />
      </label>
      <button type="submit" className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
        Salvar
      </button>
      <button type="button" onClick={() => setAberto(false)} className={elo}>
        Cancelar
      </button>
    </form>
  );
}

function Anotacao({ l }: { l: LinhaConcorrer }) {
  const [texto, setTexto] = useState<string | null>(null);
  if (texto == null)
    return (
      <p className="mt-1 text-sm text-slate-700">
        {l.nota && <span className="whitespace-pre-wrap">{l.nota} </span>}
        <button type="button" onClick={() => setTexto(l.nota || '')} className={elo}>
          {l.nota ? 'Editar' : 'Anotar'}
        </button>
      </p>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        atualizarMeuEdital(l.id, { nota: texto.trim() });
        setTexto(null);
      }}
      className="mt-2 flex flex-wrap items-end gap-2"
    >
      <label className="flex-1 min-w-[14rem] text-sm text-slate-600">
        Anotação de {l.edital.titulo}
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} className={campo} />
      </label>
      <button type="submit" className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
        Salvar
      </button>
    </form>
  );
}

function Linha({ l, mudou }: { l: LinhaConcorrer; mudou: (l: LinhaConcorrer, para: Etapa) => void }) {
  const e = l.edital;
  const portal = e.linkLocal || e.linkOrigem || '';
  const noPncp = /pncp\.gov\.br/.test(e.link || '') ? e.link : '';
  const mudar = (para: Etapa) => {
    atualizarMeuEdital(l.id, { etapa: para });
    mudou(l, para);
  };
  return (
    <li className="py-4 grid gap-3 md:grid-cols-[13.5rem_minmax(0,1fr)_15rem]">
      <DataDaDisputa l={l} />
      <div className="min-w-0">
        <p className="text-[17px] font-bold text-[#0F2053]">
          {e.titulo} <span className="font-semibold">· {e.orgao || e.municipio}</span>
        </p>
        <p className="text-sm text-slate-600">
          {[
            e.processo && `processo ${e.processo}`,
            e.local && `${e.local}${e.idPortal ? ` (ID ${e.idPortal})` : ''}`,
            e.itens && `${e.itens} ${e.itens === 1 ? 'item' : 'itens'}`,
            e.valor && `referência ${moeda(e.valor)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {l.passo.texto && (
          <p className={`mt-1 text-[15px] ${l.passo.id === 'sem-data' || l.passo.id === 'resultado' ? 'text-amber-900 font-semibold' : 'text-slate-800'}`}>
            {l.passo.texto}
          </p>
        )}
        {l.portal && (
          <p className="mt-1 text-sm text-slate-700">
            <strong>O portal avisou em {dataBR(l.portal.ultimo.data, true)}:</strong> {l.portal.ultimo.resumo}
          </p>
        )}
        <Anotacao l={l} />
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {e.planilha && (
            <a href={e.planilha} target="_blank" rel="noopener noreferrer" className={elo}>
              Abrir a planilha
            </a>
          )}
          {portal && (
            <a href={portal} target="_blank" rel="noopener noreferrer" className={elo}>
              Abrir no portal
            </a>
          )}
          {noPncp && (
            <a href={noPncp} target="_blank" rel="noopener noreferrer" className={elo}>
              Edital no PNCP
            </a>
          )}
          {l.dia && !l.passou && (
            <button type="button" onClick={() => baixarTexto('disputa.ics', agendaIcs([l]), 'text/calendar;charset=utf-8')} className={elo}>
              Pôr no calendário
            </button>
          )}
        </p>
      </div>
      <div className="flex flex-wrap md:flex-col items-start md:items-end gap-2">
        {l.passo.id === 'resultado' ? (
          <span className="flex flex-wrap md:justify-end gap-2" role="group" aria-label={`Resultado de ${e.titulo}`}>
            {(['ganhamos', 'perdemos', 'desistimos'] as Etapa[]).map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => mudar(x)}
                className={`px-3.5 py-2 rounded-full text-sm font-bold border cursor-pointer ${
                  x === 'ganhamos'
                    ? 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:border-[#0F2053]'
                }`}
              >
                {etapaDe(x)?.nome}
              </button>
            ))}
          </span>
        ) : (
          <label className="text-sm text-slate-600">
            <span className="sr-only">Etapa de {e.titulo}</span>
            <select
              value={l.etapa}
              onChange={(ev) => mudar(ev.target.value as Etapa)}
              className={`px-3 py-2 rounded-full border border-slate-300 font-bold cursor-pointer ${etapaDe(l.etapa)?.cor || 'bg-white'}`}
            >
              {ETAPAS.map((x) => (
                <option key={x.id} value={x.id} className="bg-white text-slate-800">
                  {x.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => window.confirm(`Tirar "${e.titulo}, ${e.orgao}" da lista? A planilha no Drive não é apagada.`) && removerMeuEdital(l.id)}
          className="text-sm text-slate-500 underline underline-offset-4 hover:text-red-700 cursor-pointer"
        >
          Tirar da lista
        </button>
      </div>
    </li>
  );
}

interface PlanilhaDeFora {
  id: string;
  nome: string;
  link: string;
  data: string;
  modificado: string;
  pregao: string;
  /** a planilha criada no site diz qual é a licitação */
  disputa: NonNullable<AbaPesquisada['disputa']> | null;
}

const NOVO = { orgao: '', pregao: '', processo: '', data: '', hora: '', portal: '', idPortal: '', planilha: '' };
/** Pôr uma licitação à mão (ou completar a de uma planilha que já está no Drive) */
function PorNaLista({ inicio, fechar }: { inicio: Partial<typeof NOVO>; fechar: () => void }) {
  const [f, setF] = useState({ ...NOVO, ...inicio });
  const id = useId();
  const mudar = (k: keyof typeof NOVO) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const salvar = (e: FormEvent) => {
    e.preventDefault();
    if (!f.orgao.trim() || !f.pregao.trim()) return;
    guardarParticipacao(editalDigitado(f) as unknown as Parameters<typeof guardarParticipacao>[0]);
    fechar();
  };
  const c = (k: keyof typeof NOVO, rotulo: string, extra: Record<string, unknown> = {}) => (
    <label className="text-sm font-semibold text-slate-700" htmlFor={`${id}-${k}`}>
      {rotulo}
      <input id={`${id}-${k}`} value={f[k]} onChange={mudar(k)} className={`${campo} mt-1 font-normal`} {...extra} />
    </label>
  );
  return (
    <form onSubmit={salvar} className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200" aria-label="Pôr uma licitação na lista">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {c('orgao', 'Órgão', { required: true, placeholder: 'Prefeitura Municipal de Ubá' })}
        {c('pregao', 'Número do pregão', { required: true, placeholder: '12/2027' })}
        {c('data', 'Dia da disputa', { type: 'date' })}
        {c('hora', 'Hora', { type: 'time' })}
        {c('processo', 'Processo (se souber)', { placeholder: '45/2027' })}
        <label className="text-sm font-semibold text-slate-700" htmlFor={`${id}-portal`}>
          Portal
          <select id={`${id}-portal`} value={f.portal} onChange={mudar('portal')} className={`${campo} mt-1 font-normal`}>
            {['', 'AMM Licita', 'Licitar Digital', 'BLL', 'BNC', 'Portal de Compras Públicas', 'Compras.gov.br', 'Outro'].map((x) => (
              <option key={x} value={x}>
                {x || 'Escolha'}
              </option>
            ))}
          </select>
        </label>
        {c('idPortal', 'ID no portal (se souber)', { inputMode: 'numeric' })}
        {c('planilha', 'Link da planilha (se já tem)', { type: 'url', placeholder: 'https://docs.google.com/…' })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
          Pôr na lista
        </button>
        <button type="button" onClick={fechar} className={elo}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function AConcorrer({ grupos, meus, abas }: { grupos: GruposConcorrer; meus: Record<string, MeuEdital>; abas: AbaPesquisada[] }) {
  useSincronizacao();
  const [novo, setNovo] = useState<Partial<typeof NOVO> | null>(null);
  const [verFechadas, setVerFechadas] = useState(false);
  const [verFora, setVerFora] = useState(false);
  const [mudanca, setMudanca] = useState<{ id: string; titulo: string; antes: Etapa; agora: Etapa } | null>(null);
  const fora = useMemo(() => planilhasForaDaLista(abas, meus) as PlanilhaDeFora[], [abas, meus]);
  const mudou = (l: LinhaConcorrer, agora: Etapa) => setMudanca({ id: l.id, titulo: `${l.edital.titulo}, ${l.edital.orgao}`, antes: l.etapa as Etapa, agora });
  const semData = grupos.concorrer.filter((l) => l.passo.id === 'sem-data').length;
  const bloco = (titulo: string, texto: string, lista: LinhaConcorrer[], destaque = '') =>
    lista.length > 0 && (
      <div className={`${cartao} ${destaque}`}>
        <h2 className="text-xl font-bold font-display text-[#0F2053]">
          {titulo} <span className="text-slate-500 font-semibold">· {lista.length}</span>
        </h2>
        {texto && <p className="mt-1 text-[15px] text-slate-600">{texto}</p>}
        <ul className="mt-2 divide-y divide-slate-100">
          {lista.map((l) => (
            <Linha key={l.id} l={l} mudou={mudou} />
          ))}
        </ul>
      </div>
    );
  return (
    <section aria-label="Licitações a concorrer" className="space-y-4">
      <div className={cartao}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-3xl">
            <h2 className="text-xl font-bold font-display text-[#0F2053]">Licitações a concorrer</h2>
            <p className="mt-1 text-[15px] text-slate-600">
              Criou a{' '}
              <a href={`${ROUTES.privado}#planilha-de-custos`} className="font-bold text-[#0369B3] underline">
                planilha de custos
              </a>
              , a licitação entra aqui sozinha. Com a data da disputa, ela vai também para a{' '}
              <a href={`${ROUTES.privado}#agenda`} className="font-bold text-[#0369B3] underline">
                Agenda
              </a>{' '}
              e para o aviso do Telegram.
            </p>
          </div>
          {!novo && (
            <button
              type="button"
              onClick={() => setNovo({})}
              className={`${botao} border-2 border-[#0F2053] text-[#0F2053] hover:bg-[#0F2053] hover:text-white`}
            >
              Pôr uma à mão
            </button>
          )}
        </div>
        {!equipe() && Object.keys(meus).length > 0 && (
          <p className="mt-2 text-sm text-amber-900">
            Esta lista está só neste navegador: a planilha da equipe ainda não respondeu. Ela junta tudo quando voltar.
          </p>
        )}
        {novo && <PorNaLista key={JSON.stringify(novo)} inicio={novo} fechar={() => setNovo(null)} />}
        {mudanca && (
          <p role="status" className="mt-3 text-[15px] text-slate-700">
            {mudanca.titulo}: {etapaDe(mudanca.agora)?.nome}.{' '}
            <button
              type="button"
              onClick={() => {
                atualizarMeuEdital(mudanca.id, { etapa: mudanca.antes });
                setMudanca(null);
              }}
              className={elo}
            >
              Desfazer
            </button>
          </p>
        )}
      </div>

      {bloco('Falta dizer o resultado', 'A disputa já passou. Diga como foi para a lista ficar em dia.', grupos.resultado, 'border-amber-300')}
      {bloco(
        'Vamos disputar',
        semData ? `${semData} sem a data da disputa: sem data, não ${semData === 1 ? 'aparece' : 'aparecem'} na Agenda.` : '',
        grupos.concorrer,
        'border-[#0478CA]/40',
      )}
      {!grupos.concorrer.length && !grupos.resultado.length && (
        <p className={`${cartao} text-[15px] text-slate-700`}>Nenhuma licitação a concorrer agora. A próxima planilha de custos que você criar aparece aqui.</p>
      )}
      {bloco('Em estudo', 'Editais marcados com a estrela, ainda sem decisão. Mudou para "Vamos participar", passa para a lista de cima.', grupos.estudo)}

      {fora.length > 0 && (
        <div className={cartao}>
          <h2 className="text-xl font-bold font-display text-[#0F2053]">
            Planilhas no Drive que não estão nesta lista <span className="text-slate-500 font-semibold">· {fora.length}</span>
          </h2>
          <p className="mt-1 text-[15px] text-slate-600">Cotações recentes, criadas antes desta tela ou direto no Google. Se for disputar, ponha na lista.</p>
          <ul className="mt-2 divide-y divide-slate-100">
            {(verFora ? fora : fora.slice(0, 5)).map((p) => (
              <li key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <span className="min-w-0">
                  <a href={p.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline break-words">
                    {p.nome}
                  </a>
                  <span className="block text-sm text-slate-600">
                    {p.disputa ? `${p.disputa.orgao} · ` : ''}
                    {p.data ? `disputa em ${dataBR(p.data)}${p.data.length > 10 ? ` às ${p.data.slice(11, 16)}` : ''}` : `mexida em ${dataBR(p.modificado)}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    // criada no site: já diz o órgão e o pregão, entra direto
                    if (p.disputa)
                      return guardarParticipacao(editalDigitado({ ...p.disputa, planilha: p.link }) as unknown as Parameters<typeof guardarParticipacao>[0]);
                    setNovo({ planilha: p.link, pregao: p.pregao, data: p.data.slice(0, 10), hora: p.data.slice(11, 16) });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={elo}
                >
                  Pôr na lista
                </button>
              </li>
            ))}
          </ul>
          {fora.length > 5 && (
            <button type="button" onClick={() => setVerFora((v) => !v)} aria-expanded={verFora} className={`mt-2 ${elo}`}>
              {verFora ? 'Mostrar menos' : `Ver as ${fora.length}`}
            </button>
          )}
        </div>
      )}

      {grupos.fechadas.length > 0 && (
        <div className={cartao}>
          <button
            type="button"
            onClick={() => setVerFechadas((v) => !v)}
            aria-expanded={verFechadas}
            className="flex items-center gap-2 text-left cursor-pointer"
          >
            <Icon name="check" className="w-5 h-5 text-slate-500" />
            <span className="text-lg font-bold text-[#0F2053]">
              Encerradas <span className="text-slate-500 font-semibold">· {grupos.fechadas.length}</span>
            </span>
            <span className={elo}>{verFechadas ? 'Esconder' : 'Ver'}</span>
          </button>
          {verFechadas && (
            <ul className="mt-2 divide-y divide-slate-100">
              {grupos.fechadas.map((l) => (
                <Linha key={l.id} l={l} mudou={mudou} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
