// Possíveis clientes · Empresas com mais de 50 funcionários (/privado/#possiveis-clientes): estabelecimentos da Zona da
// Mata com mais de 50 empregados na RAIS (Ministério do Trabalho), de todos os setores. A RAIS aberta não tem CNPJ: cada
// estabelecimento foi casado com a empresa do cadastro da Receita de mesma cidade, CEP e atividade (scripts/rais.mjs e
// scripts/cadastro-cnpj.mjs). Vem de prospeccao/grandes.bin, cifrado com a senha do Privado.
import { useEffect, useMemo, useState } from 'react';
import { Container, Icon } from '../components/ui.tsx';
import { baixarXlsx } from '../lib/xlsx.js';
import { linkWhatsApp } from '../lib/contatoCnpj.js';
import { useSemWhats } from '../lib/meusEditais.ts';
import { cnpjFormatado } from '../lib/possiveisClientes.js';
import {
  assuntoGrande,
  ehCelular,
  FAIXAS_FUNCIONARIOS,
  filtrarMercados,
  linhasGrandes,
  mensagemGrande,
  microDe,
  obrigada100,
  nomeDaCidade,
  nomeDoMercado,
  ORDENS_GRANDES,
  ordenarMercados,
  PORTES,
  setorDe,
  SITE_CERTIDAO_PCD,
  telefoneFormatado,
} from '../lib/mercados.js';
import { Cadeado, campo, useClientesCifrados } from './prospeccaoUi.tsx';

interface Grande {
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
  simples: boolean;
  vinculos: number;
  certeza: 'alta' | 'media';
}
interface GrandesDados {
  geradoEm: string;
  publicadoEm?: string;
  rais?: { ano: string; fonte: string; contagem: Record<string, number> };
  criterio: string;
  cnae: Record<string, string>;
  natureza: Record<string, string>;
  totais: { empresas: number; vinculos: number };
  empresas: Grande[];
}
type Ordem = keyof typeof ORDENS_GRANDES;

const CHAVE_CONTATOS = 'agilcm:grandes-contatados';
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

export default function GrandesZonaDaMata() {
  const { dados, estado } = useClientesCifrados<GrandesDados>('grandes');
  const semWhats = useSemWhats();
  const [busca, setBusca] = useState('');
  const [micro, setMicro] = useState('');
  const [cidade, setCidade] = useState('');
  const [setor, setSetor] = useState('');
  const [funcionarios, setFuncionarios] = useState('');
  const [soMatriz, setSoMatriz] = useState(false);
  const [situacao, setSituacao] = useState<'' | 'novos' | 'contatados'>('');
  const [ordem, setOrdem] = useState<Ordem>('funcionarios');
  const [mostrar, setMostrar] = useState(30);
  const [contatados, setContatados] = useState<Record<string, string>>(lerContatos);
  const [copiado, setCopiado] = useState('');
  const [cnpjCopiado, setCnpjCopiado] = useState('');
  const [verTexto, setVerTexto] = useState(false);
  useEffect(() => {
    localStorage.setItem(CHAVE_CONTATOS, JSON.stringify(contatados));
  }, [contatados]);

  const todos = useMemo(() => dados?.empresas || [], [dados]);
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
  const setores = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of todos) m.set(setorDe(x.cnae), (m.get(setorDe(x.cnae)) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [todos]);
  const filtrados = useMemo(
    () => filtrarMercados(todos, { busca, micro, cidade, setor, funcionarios, soMatriz, situacao, contatados }) as Grande[],
    [todos, busca, micro, cidade, setor, funcionarios, soMatriz, situacao, contatados],
  );
  const lista = useMemo(() => ordenarMercados(filtrados, ordem) as Grande[], [filtrados, ordem]);
  const somaVinculos = filtrados.reduce((s, x) => s + (x.vinculos || 0), 0);
  const c = dados?.rais?.contagem || {};

  const copiar = async (x: Grande) => {
    try {
      await navigator.clipboard.writeText(mensagemGrande(x));
      setCopiado(x.cnpj);
      setTimeout(() => setCopiado((v) => (v === x.cnpj ? '' : v)), 2500);
    } catch {
      window.prompt('Copie a mensagem:', mensagemGrande(x));
    }
  };
  // a certidão tem captcha: copia o CNPJ e abre o site, a pessoa cola e confere
  const certidao = async (x: Grande) => {
    try {
      await navigator.clipboard.writeText(x.cnpj);
      setCnpjCopiado(x.cnpj);
      setTimeout(() => setCnpjCopiado((v) => (v === x.cnpj ? '' : v)), 4000);
    } catch {
      /* sem permissão para copiar: o CNPJ está no cartão */
    }
    window.open(SITE_CERTIDAO_PCD, '_blank', 'noopener');
  };
  const marcar = (x: Grande) =>
    setContatados((atual) => {
      const n = { ...atual };
      if (n[x.cnpj]) delete n[x.cnpj];
      else n[x.cnpj] = new Date().toISOString().slice(0, 10);
      return n;
    });
  const excel = () => {
    if (!dados) return;
    const colunas: { titulo: string; largura?: number; tipo?: 'texto' | 'numero' | 'moeda' | 'data' }[] = [
      { titulo: 'Empresa', largura: 34 },
      { titulo: 'Razão social', largura: 40 },
      { titulo: 'CNPJ', largura: 20 },
      { titulo: `Funcionários (RAIS ${dados.rais?.ano || ''})`, largura: 14, tipo: 'numero' },
      { titulo: 'Setor', largura: 24 },
      { titulo: 'Atividade', largura: 44 },
      { titulo: 'Matriz ou filial', largura: 12 },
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
      { titulo: 'Regime', largura: 22 },
      { titulo: 'Certeza do cruzamento', largura: 28 },
      { titulo: '100 ou mais (cota de PcD e igualdade salarial)', largura: 16 },
      { titulo: 'Natureza jurídica', largura: 30 },
      { titulo: 'Contatado em', largura: 14 },
    ];
    baixarXlsx(`empresas-mais-de-50-funcionarios-zona-da-mata-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      { nome: 'Empresas', colunas, linhas: linhasGrandes(lista, dados, contatados) },
    ]);
  };

  return (
    <section aria-labelledby="titulo-grandes" className="bg-[#F4F7FB] py-8 sm:py-10">
      <Container>
        <h2 id="titulo-grandes" className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053] tracking-tight">
          Empresas da Zona da Mata com mais de 50 funcionários
        </h2>
        <p className="mt-2 max-w-4xl text-base sm:text-lg text-slate-700 leading-relaxed">
          Estabelecimentos de todos os setores com mais de 50 empregados com carteira na RAIS, do Ministério do Trabalho. A RAIS aberta não traz o CNPJ: cada
          estabelecimento foi casado com a empresa do cadastro da Receita de mesma cidade, CEP e atividade.
        </p>

        {estado === 'sem' && (
          <p className="mt-6 p-5 rounded-2xl bg-white border border-slate-200 text-[15px] text-slate-700">
            A lista está sendo montada (RAIS cruzada com o cadastro de CNPJ) e aparece aqui assim que a leitura terminar.
          </p>
        )}
        {estado !== 'ok' && estado !== 'sem' && <Cadeado estado={estado} oQue="A lista de empresas" />}

        {estado === 'ok' && dados && (
          <>
            <p className="mt-2 text-sm text-slate-600">
              Lista só da equipe, aberta com o login do Privado · RAIS {dados.rais?.ano} · cadastro da Receita lido em {dataBR(dados.geradoEm)}.
            </p>
            <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  ['Empresas na lista', dados.totais.empresas.toLocaleString('pt-BR'), 'estabelecimentos com mais de 50 funcionários'],
                  ['Funcionários somados', dados.totais.vinculos.toLocaleString('pt-BR'), `pela RAIS ${dados.rais?.ano || ''}`],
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
                  <p className="mt-1 text-lg sm:text-xl font-bold tabular-nums text-[#0F2053]">{v}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{s}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-sm text-slate-700">
              <strong>{todos.filter(obrigada100).length.toLocaleString('pt-BR')}</strong> têm 100 funcionários ou mais: por lei, precisam cumprir a cota de PcD
              (Lei 8.213/1991, art. 93) e entregar o Relatório de Transparência Salarial duas vezes por ano (Lei 14.611/2023). A certidão de cota PcD de cada
              empresa sai pelo CNPJ no site do Ministério do Trabalho (com verificação de robô, então é você quem consulta).
            </p>
            {c.rais != null && (
              <p className="mt-2 text-sm text-slate-600">
                Na RAIS, {Number(c.rais).toLocaleString('pt-BR')} estabelecimentos da Zona da Mata têm mais de 50 funcionários (sem contar órgãos públicos).{' '}
                {Number(c.casados || 0).toLocaleString('pt-BR')} foram achados no cadastro;{' '}
                {(Number(c.semEmpresa || 0) + Number(c.ambiguos || 0) + Number(c.repetidos || 0)).toLocaleString('pt-BR')} não deu para identificar (o CEP ou a
                atividade no cadastro é outro, ou há mais de uma empresa no mesmo endereço).
              </p>
            )}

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
                Mensagem de contato (vai com o nome de cada empresa)
              </button>
              {verTexto && (
                <p className="mt-2 whitespace-pre-line text-[15px] text-slate-700 leading-relaxed">
                  {mensagemGrande({ fantasia: 'Empresa Exemplo', cidade: '' })}
                </p>
              )}
            </div>

            <div className="mt-5 flex flex-col lg:flex-row gap-3 [&>label]:max-w-full">
              <label className="relative flex-1 min-w-[14rem]">
                <span className="sr-only">Procurar empresa</span>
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
                  {cidades.map(([cid, n]) => (
                    <option key={cid} value={cid}>
                      {nomeDaCidade(cid)} ({n})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 [&>label]:max-w-full">
              <label>
                <span className="sr-only">Setor</span>
                <select
                  value={setor}
                  onChange={(e) => {
                    setSetor(e.target.value);
                    setMostrar(30);
                  }}
                  className={seletor}
                >
                  <option value="">Todos os setores</option>
                  {setores.map(([st, n]) => (
                    <option key={st} value={st}>
                      {st} ({n})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Funcionários</span>
                <select
                  value={funcionarios}
                  onChange={(e) => {
                    setFuncionarios(e.target.value);
                    setMostrar(30);
                  }}
                  className={seletor}
                >
                  <option value="">Qualquer número de funcionários</option>
                  {FAIXAS_FUNCIONARIOS.map(([id, nome]) => (
                    <option key={id} value={id}>
                      {nome} funcionários
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Contato</span>
                <select value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)} className={seletor}>
                  <option value="">Contatadas e não contatadas</option>
                  <option value="novos">Só as que ainda não contatei</option>
                  <option value="contatados">Só as que já contatei</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-2 text-[15px] text-slate-700 cursor-pointer">
                <input type="checkbox" checked={soMatriz} onChange={(e) => setSoMatriz(e.target.checked)} className="w-4 h-4" />
                Só matrizes
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-600">
                Ordenar
                <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className={seletor}>
                  {Object.entries(ORDENS_GRANDES).map(([k, n]) => (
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
              {lista.length.toLocaleString('pt-BR')} {lista.length === 1 ? 'empresa' : 'empresas'} · {somaVinculos.toLocaleString('pt-BR')} funcionários
              {Object.keys(contatados).length > 0 && ` · ${Object.keys(contatados).length} marcadas como contatadas neste computador`}
            </p>

            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {lista.slice(0, mostrar).map((x) => {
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
                      <span className="px-2.5 py-1 rounded-full bg-[#0478CA]/10 text-[#0F2053] text-sm font-bold tabular-nums">
                        {x.vinculos.toLocaleString('pt-BR')} funcionários
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {[
                        setorDe(x.cnae),
                        dados.cnae[x.cnae],
                        x.matriz ? 'Matriz' : 'Filial',
                        PORTES[x.porte as keyof typeof PORTES],
                        x.capital > 0 && `capital ${moeda(x.capital)}`,
                        idade != null && `${idade} ${idade === 1 ? 'ano' : 'anos'} de CNPJ`,
                        x.simples ? 'Simples Nacional' : 'Lucro Presumido ou Real',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p className="mt-2 text-[15px] text-slate-700">{local}</p>
                    <p className="mt-1 text-sm text-slate-600 tabular-nums">
                      CNPJ {cnpjFormatado(x.cnpj)}
                      {tels.length > 0 && <> · {tels.map((t) => `${telefoneFormatado(t)}${semWhats[t] ? ' (sem WhatsApp)' : ''}`).join(' · ')}</>}
                      {x.email && <> · {x.email}</>}
                    </p>
                    {obrigada100(x) && (
                      <p className="mt-1 text-sm font-semibold text-[#0F2053]">
                        100+ funcionários: obrigada à cota de PcD e ao relatório de igualdade salarial
                      </p>
                    )}
                    <p className={`mt-1 text-xs ${x.certeza === 'alta' ? 'text-emerald-700' : 'text-amber-800'}`}>
                      {x.certeza === 'alta'
                        ? 'Cruzamento conferido: mesmo CEP, atividade e natureza jurídica da RAIS'
                        : 'Cruzamento pelo CEP e atividade (a natureza jurídica mudou desde a RAIS): confira na conversa'}
                      {feito && <span className="ml-2 font-bold text-emerald-800">· contatada em {dataBR(feito)}</span>}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => copiar(x)} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}>
                        {copiado === x.cnpj ? 'Mensagem copiada' : 'Copiar mensagem'}
                      </button>
                      {cel && (
                        <a
                          href={linkWhatsApp(cel, mensagemGrande(x))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${botao} bg-emerald-600 hover:bg-emerald-700 text-white`}
                        >
                          WhatsApp
                        </a>
                      )}
                      {x.email && (
                        <a
                          href={`mailto:${x.email}?subject=${encodeURIComponent(assuntoGrande(x))}&body=${encodeURIComponent(mensagemGrande(x))}`}
                          className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
                        >
                          E-mail
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => certidao(x)}
                        title="Copia o CNPJ e abre o site da Certidão de Cota PcD do Ministério do Trabalho"
                        className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
                      >
                        {cnpjCopiado === x.cnpj ? 'CNPJ copiado: cole no site' : 'Certidão de cota PcD'}
                      </button>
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
                        {feito ? 'Desmarcar contato' : 'Marcar como contatada'}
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
            {!lista.length && <p className="mt-4 p-5 rounded-2xl bg-white border border-slate-200 text-slate-600">Nenhuma empresa com esses filtros.</p>}
            <p className="mt-6 text-sm text-slate-500">
              {dados.criterio}. O número de funcionários é o do fim do ano da RAIS e pode ter mudado. Telefone e e-mail são os do cadastro da Receita e podem
              estar desatualizados. A marcação de contato fica guardada neste computador.
            </p>
          </>
        )}
      </Container>
    </section>
  );
}
