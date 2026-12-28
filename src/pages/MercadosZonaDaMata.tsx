// Possíveis clientes · Mercados da Zona da Mata (/privado/#possiveis-clientes): hipermercados, supermercados, minimercados e
// mercearias ativos da Zona da Mata que não são do Simples nem MEI, ou seja, no Lucro Presumido ou no Real. Vem de
// prospeccao/mercados.bin (cadastro de CNPJ da Receita, scripts/cadastro-cnpj.mjs), cifrado com a senha do Privado.
import { useEffect, useMemo, useState } from 'react';
import { Container, Icon } from '../components/ui.tsx';
import { baixarXlsx } from '../lib/xlsx.js';
import { linkWhatsApp } from '../lib/contatoCnpj.js';
import { useSemWhats } from '../lib/meusEditais.ts';
import { cnpjFormatado } from '../lib/possiveisClientes.js';
import {
  assuntoMercado,
  ehCelular,
  filtrarMercados,
  linhasMercados,
  lojasPorEmpresa,
  mensagemMercado,
  microDe,
  nomeDaCidade,
  nomeDoMercado,
  ORDENS_MERCADO,
  ordenarMercados,
  PORTES,
  telefoneFormatado,
  TIPOS_MERCADO,
} from '../lib/mercados.js';
import { Cadeado, campo, chip, useClientesCifrados } from './prospeccaoUi.tsx';

interface Mercado {
  cnpj: string;
  matriz: boolean;
  fantasia: string;
  razao: string;
  abertura: string;
  cnae: string;
  endereco: string;
  bairro: string;
  cep: string;
  cidade: string;
  uf: string;
  tel1: string;
  tel2: string;
  email: string;
  natureza: string;
  porte: string;
  capital: number;
}
interface MercadosDados {
  geradoEm: string;
  publicadoEm?: string;
  criterio: string;
  cnae: Record<string, string>;
  natureza: Record<string, string>;
  totais: { ativos: number; simples: number; mei: number; lucro: number };
  mercados: Mercado[];
}
type Ordem = keyof typeof ORDENS_MERCADO;

const CHAVE_CONTATOS = 'agilcm:mercados-contatados';
const lerContatos = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_CONTATOS) || '{}');
  } catch {
    return {};
  }
};
const dataBR = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const anos = (iso: string) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / (365.25 * 864e5))) : null);
const botao = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold transition-colors cursor-pointer';
const seletor = 'px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-700 focus:outline-none focus:border-[#0478CA] max-w-full';

export default function MercadosZonaDaMata() {
  const { dados, estado } = useClientesCifrados<MercadosDados>('mercados');
  const semWhats = useSemWhats();
  const [busca, setBusca] = useState('');
  const [micro, setMicro] = useState('');
  const [cidade, setCidade] = useState('');
  const [tipo, setTipo] = useState('');
  const [porte, setPorte] = useState('');
  const [soMatriz, setSoMatriz] = useState(false);
  const [situacao, setSituacao] = useState<'' | 'novos' | 'contatados'>('');
  const [ordem, setOrdem] = useState<Ordem>('capital');
  const [mostrar, setMostrar] = useState(30);
  const [contatados, setContatados] = useState<Record<string, string>>(lerContatos);
  const [copiado, setCopiado] = useState('');
  const [verTexto, setVerTexto] = useState(false);
  useEffect(() => {
    localStorage.setItem(CHAVE_CONTATOS, JSON.stringify(contatados));
  }, [contatados]);

  const todos = useMemo(() => dados?.mercados || [], [dados]);
  const lojas = useMemo(() => lojasPorEmpresa(todos), [todos]);
  const micros = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of todos) m.set(microDe(x.cidade), (m.get(microDe(x.cidade)) || 0) + 1);
    return [...m].filter(([k]) => k).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [todos]);
  const cidades = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of todos) if (!micro || microDe(x.cidade) === micro) m.set(x.cidade, (m.get(x.cidade) || 0) + 1);
    return [...m].sort((a, b) => nomeDaCidade(a[0]).localeCompare(nomeDaCidade(b[0]), 'pt-BR'));
  }, [todos, micro]);
  const filtrados = useMemo(
    () => filtrarMercados(todos, { busca, micro, cidade, tipo, porte, soMatriz, situacao, contatados }) as Mercado[],
    [todos, busca, micro, cidade, tipo, porte, soMatriz, situacao, contatados],
  );
  const lista = useMemo(() => ordenarMercados(filtrados, ordem, lojas) as Mercado[], [filtrados, ordem, lojas]);
  const empresas = new Set(filtrados.map((x) => x.cnpj.slice(0, 8))).size;
  const contaTipo = (t: string) => filtrarMercados(todos, { busca, micro, cidade, porte, soMatriz, situacao, contatados, tipo: t }).length;

  const copiar = async (x: Mercado) => {
    try {
      await navigator.clipboard.writeText(mensagemMercado(x));
      setCopiado(x.cnpj);
      setTimeout(() => setCopiado((c) => (c === x.cnpj ? '' : c)), 2500);
    } catch {
      window.prompt('Copie a mensagem:', mensagemMercado(x));
    }
  };
  const marcar = (x: Mercado) =>
    setContatados((c) => {
      const n = { ...c };
      if (n[x.cnpj]) delete n[x.cnpj];
      else n[x.cnpj] = new Date().toISOString().slice(0, 10);
      return n;
    });
  const excel = () => {
    if (!dados) return;
    const colunas: { titulo: string; largura?: number; tipo?: 'texto' | 'numero' | 'moeda' | 'data' }[] = [
      { titulo: 'Mercado', largura: 34 },
      { titulo: 'Razão social', largura: 40 },
      { titulo: 'CNPJ', largura: 20 },
      { titulo: 'Matriz ou filial', largura: 12 },
      { titulo: 'Tipo', largura: 22 },
      { titulo: 'Porte', largura: 14 },
      { titulo: 'Capital social', largura: 16, tipo: 'moeda' },
      { titulo: 'Abertura', largura: 12, tipo: 'data' },
      { titulo: 'Cidade', largura: 22 },
      { titulo: 'Microrregião', largura: 18 },
      { titulo: 'Bairro', largura: 20 },
      { titulo: 'Endereço', largura: 40 },
      { titulo: 'CEP', largura: 11 },
      { titulo: 'Telefone 1', largura: 16 },
      { titulo: 'Telefone 2', largura: 16 },
      { titulo: 'E-mail', largura: 30 },
      { titulo: 'Lojas da empresa na lista', largura: 12, tipo: 'numero' },
      { titulo: 'Natureza jurídica', largura: 30 },
      { titulo: 'Contatado em', largura: 14 },
    ];
    baixarXlsx(`mercados-zona-da-mata-lucro-presumido-ou-real-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      { nome: 'Mercados', colunas, linhas: linhasMercados(lista, dados, contatados) },
    ]);
  };

  return (
    <section aria-labelledby="titulo-mercados" className="bg-[#F4F7FB] py-8 sm:py-10">
      <Container>
        <h2 id="titulo-mercados" className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053] tracking-tight">
          Mercados da Zona da Mata no Lucro Presumido ou Real
        </h2>
        <p className="mt-2 max-w-4xl text-base sm:text-lg text-slate-700 leading-relaxed">
          Hipermercados, supermercados, minimercados e mercearias ativos nos municípios da Zona da Mata que não são do Simples Nacional nem MEI: quem não é,
          está no Lucro Presumido ou no Lucro Real. São empresas maiores, com tributação mais complexa e mais espaço para a consultoria.
        </p>

        {estado === 'sem' && (
          <p className="mt-6 p-5 rounded-2xl bg-white border border-slate-200 text-[15px] text-slate-700">
            A lista está sendo montada a partir da base de CNPJ da Receita e aparece aqui assim que a leitura terminar.
          </p>
        )}
        {estado !== 'ok' && estado !== 'sem' && <Cadeado estado={estado} oQue="A lista de mercados" />}

        {estado === 'ok' && dados && (
          <>
            <p className="mt-2 text-sm text-slate-600">
              Lista só da equipe, aberta com o login do Privado · cadastro da Receita lido em {dataBR(dados.geradoEm)}.
            </p>
            <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  [
                    'Mercados na lista',
                    dados.totais.lucro.toLocaleString('pt-BR'),
                    `de ${dados.totais.ativos.toLocaleString('pt-BR')} mercados ativos na Zona da Mata`,
                  ],
                  ['Empresas', new Set(todos.map((x) => x.cnpj.slice(0, 8))).size.toLocaleString('pt-BR'), 'uma empresa pode ter várias lojas'],
                  ['Cidades', new Set(todos.map((x) => x.cidade)).size.toLocaleString('pt-BR'), `em ${micros.length} microrregiões`],
                  [
                    'Com telefone ou e-mail',
                    todos.filter((x) => x.tel1 || x.tel2 || x.email).length.toLocaleString('pt-BR'),
                    `${todos.filter((x) => ehCelular(x.tel1) || ehCelular(x.tel2)).length.toLocaleString('pt-BR')} com celular (WhatsApp)`,
                  ],
                ] as const
              ).map(([k, v, s]) => (
                <div key={k} className="p-4 rounded-2xl bg-white border border-slate-200">
                  <p className="text-sm text-slate-500">{k}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-[#0F2053]">{v}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{s}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Ficaram de fora {dados.totais.simples.toLocaleString('pt-BR')} mercados do Simples Nacional e {dados.totais.mei.toLocaleString('pt-BR')} MEI. A
              base da Receita diz quem é do Simples e do MEI, mas não separa o Lucro Presumido do Real: isso se confirma na conversa.
            </p>

            <div className="mt-5 p-4 sm:p-5 rounded-2xl bg-white border border-slate-200">
              <button
                type="button"
                onClick={() => setVerTexto(!verTexto)}
                aria-expanded={verTexto}
                className="text-left font-bold text-[#0F2053] cursor-pointer hover:text-[#0369B3]"
              >
                <span aria-hidden="true" className="inline-block w-4 text-slate-400">
                  {verTexto ? '▾' : '▸'}
                </span>
                Mensagem de contato (vai com o nome de cada mercado)
              </button>
              {verTexto && (
                <p className="mt-2 whitespace-pre-line text-[15px] text-slate-700 leading-relaxed">
                  {mensagemMercado({ fantasia: 'Supermercado Exemplo', cidade: '' })}
                </p>
              )}
            </div>

            <div className="mt-5 flex flex-col lg:flex-row gap-3 [&>label]:max-w-full">
              <label className="relative flex-1 min-w-[14rem]">
                <span className="sr-only">Procurar mercado</span>
                <Icon name="search" className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    setMostrar(30);
                  }}
                  placeholder="Nome, CNPJ, bairro ou cidade"
                  className={`${campo} pl-11`}
                />
              </label>
              <label>
                <span className="sr-only">Microrregião</span>
                <select
                  value={micro}
                  onChange={(e) => {
                    setMicro(e.target.value);
                    setCidade('');
                    setMostrar(30);
                  }}
                  className={seletor}
                >
                  <option value="">Todas as microrregiões</option>
                  {micros.map(([m, n]) => (
                    <option key={m} value={m}>
                      {m} ({n})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Cidade</span>
                <select
                  value={cidade}
                  onChange={(e) => {
                    setCidade(e.target.value);
                    setMostrar(30);
                  }}
                  className={seletor}
                >
                  <option value="">Todas as cidades</option>
                  {cidades.map(([c, n]) => (
                    <option key={c} value={c}>
                      {nomeDaCidade(c)} ({n})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {['', ...Object.keys(TIPOS_MERCADO)].map((t) => (
                <button
                  key={t || 'todos'}
                  type="button"
                  aria-pressed={tipo === t}
                  onClick={() => {
                    setTipo(t);
                    setMostrar(30);
                  }}
                  className={chip(tipo === t)}
                >
                  {t ? TIPOS_MERCADO[t as unknown as keyof typeof TIPOS_MERCADO] : 'Todos os tipos'}{' '}
                  <span className="tabular-nums opacity-80">({contaTipo(t)})</span>
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 [&>label]:max-w-full">
              <label>
                <span className="sr-only">Porte</span>
                <select value={porte} onChange={(e) => setPorte(e.target.value)} className={seletor}>
                  <option value="">Todos os portes</option>
                  {Object.entries(PORTES).map(([k, n]) => (
                    <option key={k} value={k}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Contato</span>
                <select value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)} className={seletor}>
                  <option value="">Contatados e não contatados</option>
                  <option value="novos">Só os que ainda não contatei</option>
                  <option value="contatados">Só os que já contatei</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-2 text-[15px] text-slate-700 cursor-pointer">
                <input type="checkbox" checked={soMatriz} onChange={(e) => setSoMatriz(e.target.checked)} className="w-4 h-4" />
                Só matrizes
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-600">
                Ordenar
                <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className={seletor}>
                  {Object.entries(ORDENS_MERCADO).map(([k, n]) => (
                    <option key={k} value={k}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={excel} className={`${botao} ml-auto bg-[#0478CA] hover:bg-[#03609F] text-white !text-[15px] !px-4 !py-2.5`}>
                <Icon name="sheet" className="w-5 h-5" /> Baixar Excel
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-600" aria-live="polite">
              {lista.length.toLocaleString('pt-BR')} {lista.length === 1 ? 'mercado' : 'mercados'} de {empresas.toLocaleString('pt-BR')}{' '}
              {empresas === 1 ? 'empresa' : 'empresas'}
              {Object.keys(contatados).length > 0 && ` · ${Object.keys(contatados).length} marcados como contatados neste computador`}
            </p>

            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {lista.slice(0, mostrar).map((x) => {
                const n = lojas.get(x.cnpj.slice(0, 8)) || 1;
                const tels = [x.tel1, x.tel2].filter(Boolean);
                const cel = tels.find((t) => ehCelular(t) && !semWhats[t]);
                const idade = anos(x.abertura);
                const feito = contatados[x.cnpj];
                const local = [x.endereco, x.bairro, `${nomeDaCidade(x.cidade)}-MG`].filter(Boolean).join(', ');
                return (
                  <li key={x.cnpj} className={`p-4 sm:p-5 rounded-2xl bg-white border ${feito ? 'border-emerald-300' : 'border-slate-200'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-lg font-bold text-[#0F2053] break-words">{nomeDoMercado(x)}</h3>
                        {x.fantasia && x.razao && x.fantasia !== x.razao && <p className="text-sm text-slate-600 break-words">{x.razao}</p>}
                      </div>
                      {feito && <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 text-xs font-bold">Contatado em {dataBR(feito)}</span>}
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {[
                        TIPOS_MERCADO[x.cnae as unknown as keyof typeof TIPOS_MERCADO] || dados.cnae[x.cnae],
                        x.matriz ? 'Matriz' : 'Filial',
                        PORTES[x.porte as keyof typeof PORTES],
                        x.capital > 0 && `capital ${moeda(x.capital)}`,
                        idade != null && `${idade} ${idade === 1 ? 'ano' : 'anos'} de CNPJ`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {n > 1 && (
                      <p className="mt-1 text-sm font-semibold text-[#0369B3]">
                        Rede com {n} lojas na Zona da Mata · CNPJ raiz {x.cnpj.slice(0, 8)}
                      </p>
                    )}
                    <p className="mt-2 text-[15px] text-slate-700">{local}</p>
                    <p className="mt-1 text-sm text-slate-600 tabular-nums">
                      CNPJ {cnpjFormatado(x.cnpj)}
                      {tels.length > 0 && <> · {tels.map((t) => `${telefoneFormatado(t)}${semWhats[t] ? ' (sem WhatsApp)' : ''}`).join(' · ')}</>}
                      {x.email && <> · {x.email}</>}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => copiar(x)} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}>
                        {copiado === x.cnpj ? 'Mensagem copiada' : 'Copiar mensagem'}
                      </button>
                      {cel && (
                        <a
                          href={linkWhatsApp(cel, mensagemMercado(x))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${botao} bg-emerald-600 hover:bg-emerald-700 text-white`}
                        >
                          WhatsApp
                        </a>
                      )}
                      {x.email && (
                        <a
                          href={`mailto:${x.email}?subject=${encodeURIComponent(assuntoMercado(x))}&body=${encodeURIComponent(mensagemMercado(x))}`}
                          className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
                        >
                          E-mail
                        </a>
                      )}
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(local)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
                      >
                        Mapa
                      </a>
                      <button
                        type="button"
                        onClick={() => marcar(x)}
                        aria-pressed={!!feito}
                        className={`${botao} ${feito ? 'bg-emerald-50 text-emerald-800 border-2 border-emerald-200' : 'border-2 border-slate-200 text-slate-700 hover:border-[#0478CA]'}`}
                      >
                        {feito ? 'Desmarcar contato' : 'Marcar como contatado'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {lista.length > mostrar && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => setMostrar(mostrar + 60)}
                  className={`${botao} !text-[15px] !px-5 !py-2.5 border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
                >
                  Mostrar mais ({(lista.length - mostrar).toLocaleString('pt-BR')} restantes)
                </button>
              </div>
            )}
            {!lista.length && <p className="mt-4 p-5 rounded-2xl bg-white border border-slate-200 text-slate-600">Nenhum mercado com esses filtros.</p>}
            <p className="mt-6 text-sm text-slate-500">
              {dados.criterio}. Telefone e e-mail são os do cadastro da Receita e podem estar desatualizados. A marcação de contato fica guardada neste
              computador.
            </p>
          </>
        )}
      </Container>
    </section>
  );
}
