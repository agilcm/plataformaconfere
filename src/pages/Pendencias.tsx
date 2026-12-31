// Pendências da semana e do mês, no alto do Painel da Licitações Ágil (src/lib/privado/pendencias.js): o que já venceu, o que vence
// em cada dia e, no mês, o que não tem data. As anotadas têm o botão "Feito", que vale para a equipe toda (src/lib/meusEditais.ts); as
// outras saem sozinhas quando a nota, o pagamento ou a data entra na central.
import { useMemo, useState } from 'react';
import { marcarPendencia, type PendenciasFeitas } from '../lib/meusEditais.ts';
import { DIAS_DA_SEMANA, DIAS_DO_MES, somaDias } from '../lib/privado/pendencias.js';
import { dataBR } from '../lib/privado/relatorios.js';

/** Uma pendência anotada, como vem no lote selado (scripts/pendencias.mjs) */
export interface Anotada {
  id: string;
  titulo?: string;
  ate?: string;
  hora?: string;
  orgao?: string;
  detalhe?: string;
  valor?: number;
  link?: string;
  pedidos?: string[];
  /** pedidos em que o órgão escreveu e que esta pendência já trata */
  sobre?: string[];
  /** um lote mais novo deu por feita */
  feita?: string;
}
export interface PendenciasDados {
  versao: number;
  atualizadoEm: string;
  pendencias: Anotada[];
}
/** Uma linha da lista (montarPendencias) */
export interface Pendencia {
  id: string;
  tipo: 'anotada' | 'entrega' | 'prazo' | 'disputa' | 'ata' | 'retorno' | 'conta';
  quando: 'ja' | 'semana' | 'mes' | 'sem-data';
  dia: string;
  hora: string;
  titulo: string;
  orgao: string;
  detalhe: string;
  valor: number;
  link: string;
  pedidos: string[];
  chave: string;
  abrir: string;
}

const cartao = 'p-4 sm:p-5 rounded-2xl bg-white border border-slate-200';
const elo = 'font-bold text-[#0369B3] underline cursor-pointer';
const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaDaSemana = (d: string) => SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()];
const curta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** O e-mail da pendência abre no Gmail; o resto, no site dele */
const nomeDoLink = (link: string) =>
  /^https:\/\/mail\.google\.com\//.test(link) ? 'Abrir o e-mail' : /ammlicita|licitardigital/.test(link) ? 'Abrir no portal' : 'Abrir';

export function Pendencias({
  lista,
  anotadas,
  feitas,
  hoje,
  verPedido,
  verItens,
  irPara,
  abrir,
}: {
  lista: Pendencia[];
  anotadas: Anotada[];
  feitas: PendenciasFeitas;
  hoje: string;
  verPedido: (id: string) => void;
  verItens: (chave: string) => void;
  irPara: (aba: 'disputa') => void;
  /** as linhas que a central soma: o que o botão "Ver" faz em cada uma */
  abrir: Record<string, () => void>;
}) {
  const [periodo, setPeriodo] = useState<'semana' | 'mes'>('semana');
  const [verFeitas, setVerFeitas] = useState(false);
  const [ultima, setUltima] = useState<{ id: string; titulo: string } | null>(null);
  const daSemana = useMemo(() => lista.filter((p) => p.quando === 'ja' || p.quando === 'semana'), [lista]);
  const naTela = periodo === 'semana' ? daSemana : lista;
  // o que já passou junto; depois, um grupo por dia; no fim, o que não tem data
  const grupos = useMemo(() => {
    const g = new Map<string, Pendencia[]>();
    for (const p of naTela) {
      const k = p.quando === 'ja' || p.quando === 'sem-data' ? p.quando : p.dia;
      g.set(k, [...(g.get(k) || []), p]);
    }
    return [...g];
  }, [naTela]);
  const jaFeitas = useMemo(
    () =>
      anotadas
        .filter((p) => p.titulo && feitas.has(p.id))
        .map((p) => ({ ...p, ...feitas.get(p.id)! }))
        .sort((a, b) => b.em.localeCompare(a.em)),
    [anotadas, feitas],
  );
  const titulo = (k: string) =>
    k === 'ja'
      ? 'Para já'
      : k === 'sem-data'
        ? 'Sem data marcada'
        : k === hoje
          ? 'Hoje'
          : k === somaDias(hoje, 1)
            ? `Amanhã, ${diaDaSemana(k)} ${curta(k)}`
            : `${diaDaSemana(k)}, ${dataBR(k)}`;
  const periodos = [
    ['semana', 'Da semana', daSemana.length, somaDias(hoje, DIAS_DA_SEMANA)],
    ['mes', 'Do mês', lista.length, somaDias(hoje, DIAS_DO_MES)],
  ] as const;

  return (
    <div className={`${cartao} border-[#0478CA]/40`} id="pendencias">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold font-display text-[#0F2053]">Pendências</h2>
        <div className="flex gap-2" role="group" aria-label="Período das pendências">
          {periodos.map(([id, nome, n]) => (
            <button
              key={id}
              type="button"
              aria-pressed={periodo === id}
              onClick={() => setPeriodo(id)}
              className={`px-3.5 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
                periodo === id ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0F2053]'
              }`}
            >
              {nome} · {n}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-[15px] text-slate-600">
        {periodo === 'semana'
          ? `O que já venceu e o que vence até ${diaDaSemana(periodos[0][3])}, ${curta(periodos[0][3])}.`
          : `O que já venceu, o que vence até ${diaDaSemana(periodos[1][3])}, ${curta(periodos[1][3])}, e o que não tem data.`}{' '}
        As que têm o botão <strong>Feito</strong> saem quando alguém da equipe clica nele; as outras saem sozinhas quando se resolvem.
      </p>
      {ultima && feitas.has(ultima.id) && (
        <p role="status" className="mt-2 text-[15px] text-emerald-800">
          Feito: {ultima.titulo}.{' '}
          <button
            type="button"
            onClick={() => {
              marcarPendencia(ultima.id, false);
              setUltima(null);
            }}
            className={elo}
          >
            Desfazer
          </button>
        </p>
      )}
      {!grupos.length && <p className="mt-3 text-[15px] font-semibold text-emerald-700">Nada pendente.</p>}
      <div className="xl:columns-2 xl:gap-10">
        {grupos.map(([k, linhas]) => (
          <div key={k} className="pt-4 break-inside-avoid">
            <h3
              className={`text-[15px] font-bold first-letter:uppercase ${k === 'ja' ? 'text-red-800' : k === hoje ? 'text-[#0369B3]' : k === 'sem-data' ? 'text-slate-600' : 'text-[#0F2053]'}`}
            >
              {titulo(k)} <span className="font-semibold text-slate-500">· {linhas.length}</span>
            </h3>
            <ul
              className={`mt-1 border-l-4 pl-3 divide-y divide-slate-100 ${k === 'ja' ? 'border-red-300' : k === hoje ? 'border-[#0478CA]' : 'border-slate-200'}`}
            >
              {linhas.map((p) => (
                <li key={p.id} className="py-2.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                  <span className="min-w-[15rem] flex-1">
                    <strong className="text-[15px] text-[#0F2053]">
                      {p.hora && <span className="tabular-nums">{p.hora} · </span>}
                      {p.titulo}
                      {p.valor > 0 && ` · ${moeda(p.valor)}`}
                    </strong>
                    {k === 'ja' && p.dia && <span className="ml-2 text-xs font-bold text-red-700 whitespace-nowrap">venceu em {dataBR(p.dia)}</span>}
                    <span className="block text-sm text-slate-700">{[p.orgao, p.detalhe].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    {p.link && (
                      <a href={p.link} target="_blank" rel="noopener noreferrer" className={elo}>
                        {nomeDoLink(p.link)}
                      </a>
                    )}
                    {p.pedidos.length > 0 && (
                      <button type="button" onClick={() => (p.pedidos.length === 1 ? verPedido(p.pedidos[0]) : abrir.entregar())} className={elo}>
                        {p.pedidos.length === 1 ? 'Ver o pedido' : 'Ver os pedidos'}
                      </button>
                    )}
                    {(p.tipo === 'disputa' || p.tipo === 'prazo') && (
                      <button type="button" onClick={() => irPara('disputa')} className={elo}>
                        Ver a disputa
                      </button>
                    )}
                    {p.tipo === 'ata' && (
                      <button type="button" onClick={() => verItens(p.chave)} className={elo}>
                        Ver os itens
                      </button>
                    )}
                    {abrir[p.abrir] && (
                      <button type="button" onClick={abrir[p.abrir]} className={elo}>
                        Ver
                      </button>
                    )}
                    {p.tipo === 'anotada' && (
                      <button
                        type="button"
                        onClick={() => {
                          marcarPendencia(p.id);
                          setUltima({ id: p.id, titulo: p.titulo });
                        }}
                        aria-label={`Feito: ${p.titulo}`}
                        className="px-3 py-1.5 rounded-lg border-2 border-emerald-600 text-sm font-bold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                      >
                        Feito
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {jaFeitas.length > 0 && (
        <div className="mt-4">
          <button type="button" onClick={() => setVerFeitas((v) => !v)} aria-expanded={verFeitas} className={`text-sm ${elo}`}>
            {verFeitas ? 'Esconder as feitas' : jaFeitas.length === 1 ? 'Ver a que já foi feita' : `Ver as ${jaFeitas.length} já feitas`}
          </button>
          {verFeitas && (
            <ul className="mt-2 divide-y divide-slate-100">
              {jaFeitas.map((p) => (
                <li key={p.id} className="py-2 flex flex-wrap items-start justify-between gap-3 text-sm text-slate-600">
                  <span className="min-w-[15rem] flex-1">
                    {p.titulo}
                    {p.orgao && ` · ${p.orgao}`} · feita{p.por && ` por ${p.por}`}
                    {p.em && ` em ${dataBR(p.em)}`}
                  </span>
                  <button type="button" onClick={() => marcarPendencia(p.id, false)} className={elo}>
                    Voltar para a lista
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
