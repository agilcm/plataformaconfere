// Licitações Ágil: a central das licitações que a AGIL ganhou (área da equipe, atrás do login do Privado).
//   Inicial         um processo por linha: HOMOLOGADO ou EM PROCESSO
//   Itens ganhos    um item por linha (PEDIDO, Falta pedir e Situação: colunas a definir)
//   Notas emitidas  as notas fiscais emitidas (cifradas: abrem só com a senha do Privado)
//   Pasta do Drive  a pasta "Licitacoes - Agil": a VER, a organização no Drive e o que precisa de atenção
// Os dados vêm de privado/leitura.json, que o GitHub Actions grava a cada 3 horas lendo a pasta pelo link público
// (scripts/privado-dados.mjs). Só os termos (documentos públicos) passam por lá; as notas vão cifradas.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../components/ui.tsx';
import { PASTA_LICITACOES_ID } from '../data/privadoConfig.ts';
import { baixarHistorico, salvarHistorico } from '../lib/historicoVitorias.js';
import { garantirGoogle, lerClientId, salvarClientId } from '../lib/privado/googleLogin.ts';
import type { Leitura as LeituraDrive } from '../lib/privado/organizar.ts';
import { rotuloProcesso } from '../lib/privado/plano.js';
import { dataBR, textoVigencia, vigencia } from '../lib/privado/relatorios.js';
import { ROUTES } from '../lib/routes.ts';
import { Cadeado, useClientesCifrados } from './prospeccaoUi.tsx';

type Situacao = 'homologado' | 'em-processo';
interface Item {
  lote?: string | number | null;
  descricao: string;
  quantidade: number | null;
  medida?: string;
  unitario: number | null;
  subtotal: number | null;
  marca?: string;
  fabricante?: string;
  modelo?: string;
  conferir?: boolean;
}
interface Arquivo {
  id: string;
  nome: string;
  link?: string;
  tipo?: string;
}
interface Processo {
  chave: string;
  situacao: Situacao;
  orgao: string;
  cnpjOrgao: string;
  processo: { numero: string; ano: string };
  edital: { numero: string; ano: string } | null;
  modalidade: string;
  objeto: string;
  amm: string | null;
  linkAmm: string;
  pncp?: { id: string; link: string };
  linkSistema?: string;
  dataPregao: string | null;
  dataTermo: string | null;
  dataDocumento?: string | null;
  dataHomologacao: string | null;
  dataAdjudicacao: string | null;
  valorAgil: number | null;
  estimadoAgil: number | null;
  somaItens: number;
  conferido: boolean | null;
  itens: Item[];
  termos: Arquivo[];
  habilitados: Arquivo[];
  pasta: { id: string; nome: string; link?: string } | null;
}
interface Pendencia {
  id: string;
  nome: string;
  link?: string;
  motivo: string;
  arquivos?: number;
  ilegiveis?: number;
  ver?: boolean;
}
interface Aviso {
  id: string;
  nome: string;
  link?: string;
  motivo: string;
}
interface Ver {
  arquivos: number;
  grupos: number;
  agil: number;
  semAgil: number;
  conferir: number;
  id: string;
  link: string | null;
}
interface Leitura {
  atualizadoEm: string;
  arquivos: number;
  faltamLer?: number;
  raiz: { id: string; name: string; webViewLink: string };
  resultado: {
    processos: Processo[];
    semAgil?: { chave: string; orgao: string; processo: { numero: string; ano: string }; amm: string | null }[];
    pendencias: Pendencia[];
    avisos: Aviso[];
    ver?: Ver | null;
    ops?: number;
  };
}
interface Nota {
  numero: number;
  serie: number;
  chave: string;
  emissao: string | null;
  cnpj: string;
  orgao: string;
  municipio: string;
  natureza: string;
  total: number;
  itens: { codigo: string; descricao: string; un: string; quantidade: number; unitario: number; total: number }[];
  ref: { processo: string[]; empenho: string[]; ordem: string[]; solicitacao: string[]; pregao: string[]; parcial: boolean };
  obs: string;
}
interface NotasDados {
  versao: number;
  atualizadoEm: string;
  fonte: string;
  faltando: number[];
  notas: Nota[];
}

const RELER_AGORA = 'https://github.com/agilcm/plataformaconfere/actions/workflows/pages.yml';
const moeda = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const qtd = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }));
const semAcento = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const contem = (texto: string, busca: string) => !busca || semAcento(texto).includes(semAcento(busca.trim()));
const soma = <T,>(lista: T[], f: (x: T) => number | null | undefined) => Math.round(lista.reduce((s, x) => s + (f(x) || 0), 0) * 100) / 100;
const pad3 = (n: string) => (/^\d+$/.test(n) ? n.padStart(3, '0') : n);
const editalDe = (p: Processo) => (p.edital ? `${p.modalidade || 'Edital'} ${pad3(String(Number(p.edital.numero)))}/${p.edital.ano}` : p.modalidade || '');
const dataDoTermo = (p: Processo) => p.dataHomologacao || p.dataAdjudicacao || p.dataTermo || null;

const botao =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const cartao = 'p-4 sm:p-5 rounded-2xl bg-white border border-slate-200';
const campoBusca = 'w-full pl-11 pr-4 py-2.5 rounded-xl border border-slate-300 text-base bg-white focus:outline-none focus:border-[#0478CA]';
const seletor = 'px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-700 focus:outline-none focus:border-[#0478CA] max-w-[16rem]';

function SituacaoSelo({ s, pequeno = false }: { s: Situacao; pequeno?: boolean }) {
  const tamanho = pequeno ? 'px-1.5 py-0.5 text-[10px] tracking-wide' : 'px-2.5 py-1 text-xs';
  return s === 'homologado' ? (
    <span className={`inline-block rounded-full font-bold bg-emerald-100 text-emerald-800 whitespace-nowrap ${tamanho}`}>HOMOLOGADO</span>
  ) : (
    <span className={`inline-block rounded-full font-bold bg-amber-100 text-amber-900 whitespace-nowrap ${tamanho}`}>EM PROCESSO</span>
  );
}

/** Texto longo em até 2 linhas, com "ver mais" */
function TextoCurto({ texto }: { texto: string }) {
  const [aberto, setAberto] = useState(false);
  const longo = texto.length > 110;
  return (
    <span className="block">
      <span className={aberto || !longo ? '' : 'line-clamp-2'}>{texto}</span>
      {longo && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAberto((v) => !v);
          }}
          className="text-sm font-bold text-[#0369B3] underline cursor-pointer"
        >
          {aberto ? 'ver menos' : 'ver mais'}
        </button>
      )}
    </span>
  );
}

function Busca({ valor, mudar, rotulo }: { valor: string; mudar: (v: string) => void; rotulo: string }) {
  return (
    <label className="relative flex-1 min-w-[14rem]">
      <span className="sr-only">{rotulo}</span>
      <Icon name="search" className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
      <input type="search" value={valor} onChange={(e) => mudar(e.target.value)} placeholder={rotulo} className={campoBusca} />
    </label>
  );
}

function Opcoes({ valor, mudar, rotulo, todos, opcoes }: { valor: string; mudar: (v: string) => void; rotulo: string; todos: string; opcoes: string[] }) {
  return (
    <label>
      <span className="sr-only">{rotulo}</span>
      <select value={valor} onChange={(e) => mudar(e.target.value)} className={seletor}>
        <option value="">{todos}</option>
        {opcoes.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function FiltroSituacao({ valor, mudar, contagem }: { valor: '' | Situacao; mudar: (v: '' | Situacao) => void; contagem: Record<string, number> }) {
  return (
    <div role="group" aria-label="Situação" className="flex flex-wrap gap-2">
      {(
        [
          ['', 'Todas'],
          ['homologado', 'Homologado'],
          ['em-processo', 'Em processo'],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={valor === v}
          onClick={() => mudar(v)}
          className={`px-3.5 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
            valor === v ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0478CA]'
          }`}
        >
          {label} <span className={valor === v ? 'text-white/75' : 'text-slate-500'}>· {contagem[v || 'todos'] || 0}</span>
        </button>
      ))}
    </div>
  );
}

type Direcao = 'asc' | 'desc';
function Cabecalho({
  id,
  ordem,
  ordenar,
  children,
  direita,
  dica,
  largura = '',
  justo = false,
}: {
  id: string;
  ordem: { col: string; dir: Direcao };
  ordenar: (col: string) => void;
  children: ReactNode;
  direita?: boolean;
  dica?: string;
  largura?: string;
  justo?: boolean;
}) {
  const ativo = ordem.col === id;
  return (
    <th
      scope="col"
      aria-sort={ativo ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`${justo ? 'px-2' : 'px-2.5'} py-3 font-semibold align-bottom ${direita ? 'text-right' : ''} ${largura}`}
    >
      <button
        type="button"
        onClick={() => ordenar(id)}
        title={dica}
        className={`inline-flex items-center gap-1 cursor-pointer hover:text-[#0F2053] ${direita ? 'flex-row-reverse' : ''} ${ativo ? 'text-[#0F2053]' : ''}`}
      >
        <span className={dica ? 'underline decoration-dotted underline-offset-4' : ''}>{children}</span>
        <span aria-hidden="true" className="text-xs">
          {ativo ? (ordem.dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

function useOrdem(inicial: string, dirInicial: Direcao = 'desc') {
  const [ordem, setOrdem] = useState<{ col: string; dir: Direcao }>({ col: inicial, dir: dirInicial });
  const ordenar = (col: string) => setOrdem((o) => (o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'asc' }));
  return { ordem, ordenar };
}

/** Compara valores de coluna (vazio sempre por último) */
function comparar(a: string | number | null | undefined, b: string | number | null | undefined, dir: Direcao) {
  const va = a == null || a === '' ? null : a;
  const vb = b == null || b === '' ? null : b;
  if (va === vb) return 0;
  if (va === null) return 1;
  if (vb === null) return -1;
  const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'pt-BR', { numeric: true });
  return dir === 'asc' ? r : -r;
}

type Aba = 'inicial' | 'itens' | 'notas' | 'pasta';

export default function LicitacoesAgil() {
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aba, setAba] = useState<Aba>('inicial');
  const [processoItens, setProcessoItens] = useState('');

  const carregar = async () => {
    setErro('');
    setCarregando(true);
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}privado/leitura.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      const l = (await r.json()) as Leitura;
      setLeitura(l);
      salvarHistorico(l.resultado.processos, (p: Processo) => vigencia(p).situacao);
    } catch {
      setErro('A leitura da pasta ainda não foi publicada. O GitHub lê a pasta a cada 3 horas; para ler agora, use "Reler a pasta agora".');
    } finally {
      setCarregando(false);
    }
  };
  useEffect(() => {
    carregar();
  }, []);

  const processos = useMemo(() => leitura?.resultado.processos || [], [leitura]);
  const numeros = useMemo(
    () => ({
      licitacoes: processos.length,
      homologados: processos.filter((p) => p.situacao === 'homologado').length,
      emProcesso: processos.filter((p) => p.situacao === 'em-processo').length,
      contratado: soma(processos, (p) => p.valorAgil),
      itens: processos.reduce((s, p) => s + p.itens.length, 0),
      orgaos: new Set(processos.map((p) => p.orgao)).size,
    }),
    [processos],
  );
  const atencao = (leitura?.resultado.pendencias.length || 0) + (leitura?.resultado.ver?.arquivos || 0);

  const abas: [Aba, string, string, string | number | null][] = [
    ['inicial', 'Inicial', 'gavel', numeros.licitacoes],
    ['itens', 'Itens ganhos', 'box', numeros.itens],
    ['notas', 'Notas emitidas', 'receipt', null],
    ['pasta', 'Pasta do Drive', 'doc', atencao || null],
  ];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Licitações Ágil</h1>
          <p className="mt-1 text-[15px] text-slate-600">
            Central das licitações ganhas
            {leitura && (
              <>
                {' '}
                · pasta{' '}
                <a href={leitura.raiz.webViewLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0369B3] underline">
                  {leitura.raiz.name}
                </a>{' '}
                lida em {dataBR(leitura.atualizadoEm, true)} · o GitHub relê a cada 3 horas
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={carregar} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}>
            Atualizar
          </button>
          <a
            href={RELER_AGORA}
            target="_blank"
            rel="noopener noreferrer"
            className={`${botao} border-2 border-slate-200 text-slate-700 hover:border-[#0478CA]`}
          >
            Reler a pasta agora
          </a>
        </div>
      </div>

      {erro && (
        <p role="alert" className="mt-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[15px]">
          {erro}
        </p>
      )}
      {carregando && !leitura && (
        <p className="mt-6 p-5 rounded-2xl bg-white border border-slate-200 text-[15px] text-slate-600 animate-pulse" aria-live="polite">
          Carregando as licitações…
        </p>
      )}

      {leitura && (
        <>
          <div className="mt-6 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3">
            {(
              [
                ['Licitações', numeros.licitacoes.toLocaleString('pt-BR'), 'col-span-2 md:col-span-1'],
                ['Homologadas', numeros.homologados.toLocaleString('pt-BR'), ''],
                ['Em processo', numeros.emProcesso.toLocaleString('pt-BR'), ''],
                ['Valor total dos contratos', moeda(numeros.contratado), 'col-span-2 md:col-span-1 lg:col-span-2'],
                ['Itens ganhos', numeros.itens.toLocaleString('pt-BR'), ''],
                ['Órgãos', numeros.orgaos.toLocaleString('pt-BR'), ''],
              ] as const
            ).map(([k, v, extra]) => (
              <div key={k} className={`p-4 rounded-2xl bg-white border border-slate-200 ${extra}`}>
                <p className="text-sm text-slate-500">{k}</p>
                <p className="mt-1 text-xl xl:text-2xl font-bold tabular-nums text-[#0F2053] whitespace-nowrap">{v}</p>
              </div>
            ))}
          </div>

          <div role="tablist" aria-label="Telas da central" className="mt-6 flex flex-wrap gap-1 p-1 rounded-2xl bg-slate-200/60">
            {abas.map(([id, label, icone, n]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`aba-${id}`}
                aria-selected={aba === id}
                aria-controls={`painel-${id}`}
                onClick={() => setAba(id)}
                className={`flex-1 min-w-[9rem] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[15px] font-bold cursor-pointer ${
                  aba === id ? 'bg-white text-[#0F2053] shadow-sm' : 'text-slate-600 hover:text-[#0F2053]'
                }`}
              >
                <Icon name={icone} className="w-5 h-5" />
                {label}
                {n != null && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs tabular-nums ${id === 'pasta' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600'}`}
                  >
                    {typeof n === 'number' ? n.toLocaleString('pt-BR') : n}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`} className="mt-4">
            {aba === 'inicial' && (
              <Inicial
                processos={processos}
                verItens={(chave) => {
                  setProcessoItens(chave);
                  setAba('itens');
                }}
              />
            )}
            {aba === 'itens' && <ItensGanhos processos={processos} processo={processoItens} limparProcesso={() => setProcessoItens('')} />}
            {aba === 'notas' && <NotasEmitidas />}
            {aba === 'pasta' && <PastaDrive leitura={leitura} recarregar={carregar} />}
          </div>

          <p className="mt-8">
            <a
              href={`${ROUTES.privado}#possiveis-clientes`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-[#0F2053] text-[#0F2053] text-[15px] font-bold hover:bg-[#0F2053] hover:text-white"
            >
              <Icon name="users" className="w-5 h-5" />
              Possíveis clientes: empresas da região do 2º ao 5º lugar nas licitações
              <Icon name="arrow" className="w-4 h-4" />
            </a>
          </p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Inicial

function Inicial({ processos, verItens }: { processos: Processo[]; verItens: (chave: string) => void }) {
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<'' | Situacao>('');
  const [orgao, setOrgao] = useState('');
  const [ano, setAno] = useState('');
  const [aberto, setAberto] = useState('');
  const { ordem, ordenar } = useOrdem('termo');

  const orgaos = useMemo(() => [...new Set(processos.map((p) => p.orgao))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [processos]);
  const anos = useMemo(() => [...new Set(processos.map((p) => p.processo.ano))].sort().reverse(), [processos]);
  const base = useMemo(
    () =>
      processos.filter(
        (p) =>
          (!orgao || p.orgao === orgao) &&
          (!ano || p.processo.ano === ano) &&
          contem(`${p.orgao} ${rotuloProcesso(p.processo)} ${editalDe(p)} ${p.amm || ''} ${p.cnpjOrgao} ${p.objeto}`, busca),
      ),
    [processos, orgao, ano, busca],
  );
  const contagem = useMemo(
    () => ({
      todos: base.length,
      homologado: base.filter((p) => p.situacao === 'homologado').length,
      'em-processo': base.filter((p) => p.situacao === 'em-processo').length,
    }),
    [base],
  );
  const lista = useMemo(() => {
    const valor: Record<string, (p: Processo) => string | number | null> = {
      processo: (p) => `${p.processo.ano}-${pad3(String(p.processo.numero)).padStart(8, '0')}`,
      id: (p) => (p.amm ? Number(p.amm) : null),
      pregao: (p) => p.dataPregao,
      termo: (p) => dataDoTermo(p),
      orgao: (p) => p.orgao,
      cnpj: (p) => p.cnpjOrgao,
      valor: (p) => p.estimadoAgil,
      contrato: (p) => p.valorAgil,
      situacao: (p) => p.situacao,
    };
    const f = valor[ordem.col] || valor.termo;
    return base.filter((p) => !situacao || p.situacao === situacao).sort((a, b) => comparar(f(a), f(b), ordem.dir) || a.orgao.localeCompare(b.orgao, 'pt-BR'));
  }, [base, situacao, ordem]);

  return (
    <section aria-label="Inicial: licitações ganhas">
      <div className="flex flex-wrap items-center gap-3">
        <FiltroSituacao valor={situacao} mudar={setSituacao} contagem={contagem} />
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        <Opcoes valor={ano} mudar={setAno} rotulo="Ano do processo" todos="Todos os anos" opcoes={anos} />
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por órgão, processo, ID, CNPJ ou objeto" />
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full min-w-[68rem] text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200 bg-slate-50/70">
              <Cabecalho id="processo" ordem={ordem} ordenar={ordenar}>
                N° do Processo
              </Cabecalho>
              <Cabecalho id="id" ordem={ordem} ordenar={ordenar} dica="Número do processo no portal (AMM Licita / Licitar Digital)">
                ID do processo
              </Cabecalho>
              <Cabecalho id="pregao" ordem={ordem} ordenar={ordenar}>
                Data do Pregão
              </Cabecalho>
              <Cabecalho id="termo" ordem={ordem} ordenar={ordenar} largura="min-w-[12rem]">
                Data do Termo de homologação ou adjudicação
              </Cabecalho>
              <Cabecalho id="orgao" ordem={ordem} ordenar={ordenar}>
                Organização
              </Cabecalho>
              <Cabecalho id="cnpj" ordem={ordem} ordenar={ordenar}>
                CNPJ
              </Cabecalho>
              <Cabecalho
                id="valor"
                ordem={ordem}
                ordenar={ordenar}
                direita
                dica="Valor estimado (de referência) dos lotes que a Ágil ganhou, como está no termo"
              >
                Valor
              </Cabecalho>
              <Cabecalho id="contrato" ordem={ordem} ordenar={ordenar} direita dica="Valor homologado para a Ágil (soma do que ela ganhou no processo)">
                Valor Total Contrato
              </Cabecalho>
              <Cabecalho id="situacao" ordem={ordem} ordenar={ordenar}>
                Situação
              </Cabecalho>
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => {
              const abrir = aberto === p.chave;
              return (
                <Fragment key={p.chave}>
                  <tr className={`border-b border-slate-100 align-top ${abrir ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'}`}>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setAberto(abrir ? '' : p.chave)}
                        aria-expanded={abrir}
                        className="text-left font-bold text-[#0F2053] tabular-nums cursor-pointer hover:text-[#0369B3]"
                      >
                        <span aria-hidden="true" className="inline-block w-4 text-slate-400">
                          {abrir ? '▾' : '▸'}
                        </span>
                        {rotuloProcesso(p.processo)}
                        <span className="block pl-4 text-xs font-semibold text-slate-500">{editalDe(p)}</span>
                      </button>
                    </td>
                    <td className="px-2.5 py-3 tabular-nums whitespace-nowrap">
                      {p.amm ? (
                        <a href={p.linkAmm} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0369B3] underline">
                          {p.amm}
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-2.5 py-3 tabular-nums whitespace-nowrap">
                      {dataBR(p.dataPregao || '', true) || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-2.5 py-3 tabular-nums whitespace-nowrap">
                      {dataBR(dataDoTermo(p) || '') || <span className="text-slate-400">—</span>}
                      <span className="block text-xs text-slate-500">{p.dataHomologacao ? 'homologação' : p.dataAdjudicacao ? 'adjudicação' : ''}</span>
                    </td>
                    <td className="px-2.5 py-3 min-w-[14rem]">{p.orgao}</td>
                    <td className="px-2.5 py-3 tabular-nums whitespace-nowrap">{p.cnpjOrgao || <span className="text-slate-400">—</span>}</td>
                    <td className="px-2.5 py-3 text-right tabular-nums whitespace-nowrap">{moeda(p.estimadoAgil)}</td>
                    <td className="px-2.5 py-3 text-right tabular-nums whitespace-nowrap font-bold text-[#0F2053]">{moeda(p.valorAgil)}</td>
                    <td className="p-3">
                      <SituacaoSelo s={p.situacao} />
                    </td>
                  </tr>
                  {abrir && (
                    <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                      <td colSpan={9} className="px-4 pb-4 pt-1">
                        <Detalhe p={p} verItens={() => verItens(p.chave)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          {lista.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 font-bold text-[#0F2053]">
                <td className="p-3" colSpan={6}>
                  {lista.length} {lista.length === 1 ? 'licitação' : 'licitações'}
                </td>
                <td className="px-2.5 py-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista, (p) => p.estimadoAgil))}</td>
                <td className="px-2.5 py-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista, (p) => p.valorAgil))}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
        {!lista.length && <p className="p-6 text-center text-slate-600">Nenhuma licitação com esse filtro.</p>}
      </div>
      <p className="mt-2 text-sm text-slate-500">Clique no número do processo para ver o objeto, os documentos e os links do portal.</p>
    </section>
  );
}

function Detalhe({ p, verItens }: { p: Processo; verItens: () => void }) {
  const v = vigencia(p);
  const link = 'font-semibold text-[#0369B3] underline';
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_auto] text-[15px]">
      <div>
        {p.objeto && <p className="text-slate-700">{p.objeto}</p>}
        <p className="mt-1 text-sm text-slate-600">
          {[
            p.modalidade && editalDe(p),
            p.dataHomologacao && `Homologação: ${dataBR(p.dataHomologacao)}`,
            p.dataAdjudicacao && `Adjudicação: ${dataBR(p.dataAdjudicacao)}`,
            p.situacao === 'homologado' && textoVigencia(v),
            `${p.itens.length} ${p.itens.length === 1 ? 'item' : 'itens'}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          {p.conferido === false && (
            <strong className="block text-amber-800">A soma dos itens ({moeda(p.somaItens)}) não bate com o total do termo: confira.</strong>
          )}
        </p>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {p.termos.map((t) =>
            t.link ? (
              <a key={t.id} href={t.link} target="_blank" rel="noopener noreferrer" className={link}>
                {t.nome}
              </a>
            ) : (
              <span key={t.id}>{t.nome}</span>
            ),
          )}
          {p.habilitados.map((t) =>
            t.link ? (
              <a key={t.id} href={t.link} target="_blank" rel="noopener noreferrer" className={link}>
                {t.nome}
              </a>
            ) : null,
          )}
        </p>
      </div>
      <div className="flex flex-wrap lg:flex-col gap-2 lg:items-stretch">
        <button type="button" onClick={verItens} className={`${botao} !py-2 bg-[#0478CA] hover:bg-[#03609F] text-white`}>
          <Icon name="box" className="w-5 h-5" /> Ver os itens ganhos
        </button>
        {p.pasta?.link && (
          <a
            href={p.pasta.link}
            target="_blank"
            rel="noopener noreferrer"
            className={`${botao} !py-2 border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
          >
            Pasta no Drive
          </a>
        )}
        {p.linkAmm && (
          <a
            href={p.linkAmm}
            target="_blank"
            rel="noopener noreferrer"
            className={`${botao} !py-2 border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
          >
            Processo no portal
          </a>
        )}
        {p.pncp && (
          <a
            href={p.pncp.link}
            target="_blank"
            rel="noopener noreferrer"
            className={`${botao} !py-2 border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
          >
            No PNCP
          </a>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Itens ganhos

const POR_PAGINA = 300;

function ItensGanhos({ processos, processo, limparProcesso }: { processos: Processo[]; processo: string; limparProcesso: () => void }) {
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<'' | Situacao>('');
  const [orgao, setOrgao] = useState('');
  const [limite, setLimite] = useState(POR_PAGINA);
  const { ordem, ordenar } = useOrdem('pregao');

  const linhas = useMemo(() => processos.flatMap((p) => p.itens.map((it, i) => ({ p, it, k: `${p.chave}#${i}` }))), [processos]);
  const orgaos = useMemo(() => [...new Set(processos.map((p) => p.orgao))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [processos]);
  const doProcesso = processo ? processos.find((p) => p.chave === processo) : null;
  const base = useMemo(
    () =>
      linhas.filter(
        ({ p, it }) =>
          (!processo || p.chave === processo) &&
          (!orgao || p.orgao === orgao) &&
          contem(`${it.descricao} ${it.marca || ''} ${p.orgao} ${rotuloProcesso(p.processo)} ${p.cnpjOrgao}`, busca),
      ),
    [linhas, processo, orgao, busca],
  );
  const contagem = useMemo(
    () => ({
      todos: base.length,
      homologado: base.filter(({ p }) => p.situacao === 'homologado').length,
      'em-processo': base.filter(({ p }) => p.situacao === 'em-processo').length,
    }),
    [base],
  );
  const lista = useMemo(() => {
    type L = (typeof linhas)[number];
    const valor: Record<string, (l: L) => string | number | null> = {
      processo: ({ p }) => `${p.processo.ano}-${pad3(String(p.processo.numero)).padStart(8, '0')}`,
      orgao: ({ p }) => p.orgao,
      cnpj: ({ p }) => p.cnpjOrgao,
      pregao: ({ p }) => p.dataPregao || dataDoTermo(p),
      item: ({ it }) => it.descricao,
      quantidade: ({ it }) => it.quantidade,
      unitario: ({ it }) => it.unitario,
      total: ({ it }) => it.subtotal,
    };
    const f = valor[ordem.col] || valor.pregao;
    return base.filter(({ p }) => !situacao || p.situacao === situacao).sort((a, b) => comparar(f(a), f(b), ordem.dir) || a.k.localeCompare(b.k));
  }, [base, situacao, ordem]);
  useEffect(() => setLimite(POR_PAGINA), [busca, situacao, orgao, processo]);

  return (
    <section aria-label="Itens ganhos">
      <div className="flex flex-wrap items-center gap-3">
        <FiltroSituacao valor={situacao} mudar={setSituacao} contagem={contagem} />
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por item, marca, órgão ou processo" />
      </div>
      {doProcesso && (
        <p className="mt-3 inline-flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-[#0478CA]/10 text-[15px] text-[#0F2053]">
          Só o processo <strong>{rotuloProcesso(doProcesso.processo)}</strong> · {doProcesso.orgao}
          <button type="button" onClick={limparProcesso} className="font-bold text-[#0369B3] underline cursor-pointer">
            ver todos os itens
          </button>
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full min-w-[70rem] text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200 bg-slate-50/70">
              <Cabecalho id="processo" ordem={ordem} ordenar={ordenar} justo>
                Processo
              </Cabecalho>
              <Cabecalho id="orgao" ordem={ordem} ordenar={ordenar} justo>
                Órgão
              </Cabecalho>
              <Cabecalho id="cnpj" ordem={ordem} ordenar={ordenar} justo>
                CNPJ
              </Cabecalho>
              <Cabecalho id="pregao" ordem={ordem} ordenar={ordenar} justo>
                Data do Pregão
              </Cabecalho>
              <Cabecalho id="item" ordem={ordem} ordenar={ordenar} justo>
                Item
              </Cabecalho>
              <Cabecalho id="quantidade" ordem={ordem} ordenar={ordenar} direita justo>
                Quantidade
              </Cabecalho>
              <Cabecalho id="unitario" ordem={ordem} ordenar={ordenar} direita justo>
                Preço Unitário
              </Cabecalho>
              <Cabecalho id="total" ordem={ordem} ordenar={ordenar} direita justo>
                Total
              </Cabecalho>
              <th scope="col" title="Coluna a definir" className="px-2 py-3 font-semibold align-bottom bg-slate-100/80 text-slate-500">
                PEDIDO<span aria-hidden="true">*</span>
              </th>
              <th scope="col" title="Coluna a definir" className="px-2 py-3 font-semibold align-bottom bg-slate-100/80 text-slate-500">
                Falta Pedir<span aria-hidden="true">*</span>
              </th>
              <th scope="col" title="Coluna a definir" className="px-2 py-3 font-semibold align-bottom bg-slate-100/80 text-slate-500">
                SITUAÇÃO<span aria-hidden="true">*</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, limite).map(({ p, it, k }) => (
              <tr key={k} className="border-b border-slate-100 align-top hover:bg-slate-50">
                <td className="px-2 py-3 whitespace-nowrap">
                  <span className="font-bold text-[#0F2053] tabular-nums">{rotuloProcesso(p.processo)}</span>
                  <span className="block">
                    <SituacaoSelo s={p.situacao} pequeno />
                  </span>
                </td>
                <td className="px-2 py-3 min-w-[8.5rem]">{p.orgao}</td>
                <td className="px-2 py-3 text-[13px] tabular-nums whitespace-nowrap">{p.cnpjOrgao || <span className="text-slate-400">—</span>}</td>
                <td className="px-2 py-3 tabular-nums whitespace-nowrap">{dataBR(p.dataPregao || '') || <span className="text-slate-400">—</span>}</td>
                <td className="px-2 py-3 min-w-[13rem] [overflow-wrap:anywhere]">
                  {it.lote != null && it.lote !== '' && <span className="text-xs font-semibold text-slate-500">Lote {it.lote} · </span>}
                  <TextoCurto texto={it.descricao} />
                  {(it.marca || it.modelo) && (
                    <span className="block text-slate-500">
                      {[it.marca && `Marca: ${it.marca}`, it.modelo && `Modelo: ${it.modelo}`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                  {it.conferir && <span className="block text-amber-800 font-semibold">Quantidade × unitário não bate com o total</span>}
                </td>
                <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                  {qtd(it.quantidade)} {it.medida}
                </td>
                <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">{moeda(it.unitario)}</td>
                <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap font-semibold">{moeda(it.subtotal)}</td>
                <td className="px-2 py-3 text-slate-400 bg-slate-50">—</td>
                <td className="px-2 py-3 text-slate-400 bg-slate-50">—</td>
                <td className="px-2 py-3 text-slate-400 bg-slate-50">—</td>
              </tr>
            ))}
          </tbody>
          {lista.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 font-bold text-[#0F2053]">
                <td className="p-3" colSpan={7}>
                  {lista.length.toLocaleString('pt-BR')} {lista.length === 1 ? 'item' : 'itens'}
                </td>
                <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista, ({ it }) => it.subtotal))}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
        {!lista.length && <p className="p-6 text-center text-slate-600">Nenhum item com esse filtro.</p>}
      </div>
      {lista.length > limite && (
        <button
          type="button"
          onClick={() => setLimite((n) => n + POR_PAGINA)}
          className={`${botao} mt-3 border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
        >
          Mostrar mais {Math.min(POR_PAGINA, lista.length - limite)} de {(lista.length - limite).toLocaleString('pt-BR')} restantes
        </button>
      )}
      <p className="mt-2 text-sm text-slate-500">* PEDIDO, Falta Pedir e SITUAÇÃO ficam vazios até combinarmos como serão preenchidos.</p>
    </section>
  );
}

// ---------------------------------------------------------------- Notas emitidas

const referencia = (n: Nota) =>
  [
    n.ref?.processo?.length ? `Processo ${n.ref.processo.join(', ')}` : '',
    n.ref?.pregao?.length ? `Pregão ${n.ref.pregao.join(', ')}` : '',
    n.ref?.empenho?.length ? `Empenho ${n.ref.empenho.join(', ')}` : '',
    n.ref?.ordem?.length ? `OF/AF ${n.ref.ordem.join(', ')}` : '',
    n.ref?.solicitacao?.length ? `Solicitação ${n.ref.solicitacao.join(', ')}` : '',
    n.ref?.parcial ? 'nota parcial' : '',
  ]
    .filter(Boolean)
    .join(' · ');

function NotasEmitidas() {
  const { dados, estado, desbloquear, trancar } = useClientesCifrados<NotasDados>('notas');
  const [busca, setBusca] = useState('');
  const [orgao, setOrgao] = useState('');
  const [ano, setAno] = useState('');
  const [aberta, setAberta] = useState<number | null>(null);
  const { ordem, ordenar } = useOrdem('emissao');
  const notas = useMemo(() => dados?.notas || [], [dados]);
  const orgaos = useMemo(() => [...new Set(notas.map((n) => n.orgao))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [notas]);
  const anos = useMemo(() => [...new Set(notas.map((n) => (n.emissao || '').slice(0, 4)).filter(Boolean))].sort().reverse(), [notas]);
  const lista = useMemo(() => {
    const valor: Record<string, (n: Nota) => string | number | null> = {
      numero: (n) => n.numero,
      emissao: (n) => `${n.emissao || ''}#${String(n.numero).padStart(6, '0')}`,
      cnpj: (n) => n.cnpj,
      orgao: (n) => n.orgao,
      total: (n) => n.total,
    };
    const f = valor[ordem.col] || valor.emissao;
    return notas
      .filter(
        (n) =>
          (!orgao || n.orgao === orgao) &&
          (!ano || (n.emissao || '').startsWith(ano)) &&
          contem(`${n.numero} ${n.orgao} ${n.cnpj} ${n.municipio} ${referencia(n)} ${n.itens.map((i) => i.descricao).join(' ')}`, busca),
      )
      .sort((a, b) => comparar(f(a), f(b), ordem.dir));
  }, [notas, orgao, ano, busca, ordem]);

  if (estado === 'bloqueado' || estado === 'senha') return <Cadeado estado={estado} desbloquear={desbloquear} oQue="A lista de notas emitidas" />;
  if (estado === 'abrindo') return <p className={`${cartao} text-slate-600 animate-pulse`}>Abrindo as notas…</p>;
  if (estado === 'sem')
    return (
      <p className={`${cartao} text-[15px] text-slate-700`}>
        As notas emitidas ainda não foram publicadas no site. Elas vão cifradas com a senha do Privado e aparecem aqui na próxima atualização.
      </p>
    );
  if (estado === 'erro' || !dados)
    return <p className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800">Não consegui abrir as notas agora. Tente de novo.</p>;

  return (
    <section aria-label="Notas emitidas">
      <div className="flex flex-wrap items-center gap-3">
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        <Opcoes valor={ano} mudar={setAno} rotulo="Ano de emissão" todos="Todos os anos" opcoes={anos} />
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por número, órgão, CNPJ, empenho, processo ou produto" />
        <button type="button" onClick={trancar} className={`${botao} !py-2 border-2 border-slate-200 text-slate-700 hover:border-[#0478CA]`}>
          <Icon name="shield" className="w-5 h-5" /> Trancar
        </button>
      </div>
      <p className="mt-3 text-sm text-slate-600">
        {notas.length} notas · {dados.fonte} · atualizado em {dataBR(dados.atualizadoEm)}
        {dados.faltando?.length > 0 && (
          <>
            {' '}
            · <strong className="text-amber-800">Números que não estão no relatório: {dados.faltando.join(', ')}</strong> (canceladas, inutilizadas ou fora do
            período? Vale conferir.)
          </>
        )}
      </p>

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full min-w-[64rem] text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200 bg-slate-50/70">
              <Cabecalho id="numero" ordem={ordem} ordenar={ordenar}>
                Nº da nota
              </Cabecalho>
              <Cabecalho id="emissao" ordem={ordem} ordenar={ordenar}>
                Data de emissão
              </Cabecalho>
              <Cabecalho id="cnpj" ordem={ordem} ordenar={ordenar}>
                CNPJ
              </Cabecalho>
              <Cabecalho id="orgao" ordem={ordem} ordenar={ordenar}>
                Órgão
              </Cabecalho>
              <Cabecalho id="total" ordem={ordem} ordenar={ordenar} direita>
                Valor total
              </Cabecalho>
              <th scope="col" className="p-3 font-semibold">
                Referência na nota
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.map((n) => {
              const abrir = aberta === n.numero;
              return (
                <Fragment key={`${n.serie}-${n.numero}`}>
                  <tr className={`border-b border-slate-100 align-top ${abrir ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'}`}>
                    <td className="p-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setAberta(abrir ? null : n.numero)}
                        aria-expanded={abrir}
                        className="font-bold text-[#0F2053] tabular-nums cursor-pointer hover:text-[#0369B3]"
                      >
                        <span aria-hidden="true" className="inline-block w-4 text-slate-400">
                          {abrir ? '▾' : '▸'}
                        </span>
                        {n.numero}
                      </button>
                    </td>
                    <td className="p-3 tabular-nums whitespace-nowrap">{dataBR(n.emissao || '')}</td>
                    <td className="p-3 tabular-nums whitespace-nowrap">{n.cnpj}</td>
                    <td className="p-3 min-w-[14rem]">
                      {n.orgao}
                      <span className="block text-xs text-slate-500">{n.municipio}</span>
                    </td>
                    <td className="p-3 text-right tabular-nums whitespace-nowrap font-bold text-[#0F2053]">{moeda(n.total)}</td>
                    <td className="p-3 text-slate-600 min-w-[16rem]">{referencia(n) || <span className="text-slate-400">—</span>}</td>
                  </tr>
                  {abrir && (
                    <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                      <td colSpan={6} className="px-4 pb-4 pt-1">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-left text-slate-500">
                              <th className="py-1.5 pr-3 font-semibold">Produto</th>
                              <th className="py-1.5 pr-3 font-semibold text-right">Qtde</th>
                              <th className="py-1.5 pr-3 font-semibold text-right">Unitário</th>
                              <th className="py-1.5 font-semibold text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {n.itens.map((i, k) => (
                              <tr key={k} className="border-t border-slate-200/70">
                                <td className="py-1.5 pr-3">{i.descricao}</td>
                                <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap">
                                  {qtd(i.quantidade)} {i.un}
                                </td>
                                <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(i.unitario)}</td>
                                <td className="py-1.5 text-right tabular-nums whitespace-nowrap">{moeda(i.total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="mt-2 text-xs text-slate-500">
                          {n.natureza} · chave {n.chave}
                          {n.obs && <> · {n.obs}</>}
                        </p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          {lista.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 font-bold text-[#0F2053]">
                <td className="p-3" colSpan={4}>
                  {lista.length} {lista.length === 1 ? 'nota' : 'notas'}
                </td>
                <td className="p-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista, (n) => n.total))}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
        {!lista.length && <p className="p-6 text-center text-slate-600">Nenhuma nota com esse filtro.</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Pasta do Drive

type Prog = { etapa: string; feito?: number; total?: number } | null;

function resumoOps(ops: { op: string; props?: Record<string, string> }[]) {
  const criar = ops.filter((o) => o.op === 'criar').length;
  const renomear = ops.filter((o) => o.op === 'mover' && o.props?.agil === 'termo').length;
  return { criar, renomear, mover: ops.length - criar - renomear };
}

function PastaDrive({ leitura, recarregar }: { leitura: Leitura; recarregar: () => void }) {
  const res = leitura.resultado;
  const [clientId, setClientId] = useState(lerClientId());
  const [editarId, setEditarId] = useState(!lerClientId());
  const [prog, setProg] = useState<Prog>(null);
  const [erro, setErro] = useState('');
  const [plano, setPlano] = useState<LeituraDrive | null>(null);
  const [feito, setFeito] = useState<{ feitas: number; erros: string[]; desfeito?: boolean } | null>(null);
  const progresso = (etapa: string, f?: number, total?: number) => setProg({ etapa, feito: f, total });

  const lerDrive = async () => {
    setErro('');
    setFeito(null);
    try {
      progresso('Entrando com o Google');
      await garantirGoogle();
      const org = await import('../lib/privado/organizar.ts');
      setPlano(await org.lerPasta(PASTA_LICITACOES_ID, progresso));
    } catch (e) {
      setErro(`Não consegui ler a pasta pelo Google: ${(e as Error).message}`);
    } finally {
      setProg(null);
    }
  };
  const organizar = async () => {
    if (!plano) return;
    setErro('');
    try {
      const org = await import('../lib/privado/organizar.ts');
      setFeito(await org.executar(plano, progresso));
      setPlano(null);
    } catch (e) {
      setErro(`A organização parou: ${(e as Error).message}`);
    } finally {
      setProg(null);
    }
  };
  const desfazer = async () => {
    if (!plano) return;
    setErro('');
    try {
      const org = await import('../lib/privado/organizar.ts');
      setFeito({ ...(await org.desfazer(plano, progresso)), desfeito: true });
      setPlano(null);
    } catch (e) {
      setErro(`Não consegui desfazer: ${(e as Error).message}`);
    } finally {
      setProg(null);
    }
  };

  const pendentes = res.ops ?? 0;
  const ver = res.ver;
  const r = plano ? resumoOps(plano.resultado.ops as never) : null;
  return (
    <section aria-label="Pasta do Drive" className="space-y-4">
      <div className={cartao}>
        <h2 className="text-lg font-bold text-[#0F2053]">Pasta "{leitura.raiz.name}"</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          {leitura.arquivos.toLocaleString('pt-BR')} arquivos lidos em {dataBR(leitura.atualizadoEm, true)}.
          {leitura.faltamLer ? ` Ainda faltam ${leitura.faltamLer} para ler: a próxima leitura do GitHub continua de onde parou.` : ''} Entram na central só as
          licitações em que a Ágil ganhou alguma coisa: <strong>HOMOLOGADO</strong> quando há termo de homologação com a Ágil, <strong>EM PROCESSO</strong>{' '}
          quando ela aparece adjudicada ou habilitada e ainda não há homologação. A Ágil é achada pelo CNPJ ou pela palavra "Ágil" no nome do fornecedor.
        </p>
      </div>

      <div className={`${cartao} ${ver && ver.arquivos ? 'border-2 border-amber-300' : ''}`}>
        <h2 className="text-lg font-bold text-[#0F2053]">Pasta VER (caixa de entrada)</h2>
        {ver ? (
          <>
            <p className="mt-1 text-[15px] text-slate-700">
              {ver.arquivos ? (
                <>
                  <strong>{ver.arquivos.toLocaleString('pt-BR')} arquivos</strong> em {ver.grupos.toLocaleString('pt-BR')} licitações conferidas:{' '}
                  <strong className="text-emerald-800">{ver.agil} com a Ágil</strong> (vão para a pasta do processo, com o nome no padrão) e{' '}
                  <strong>{ver.semAgil} sem a Ágil</strong> (vão para "Sem Ágil", separadas por órgão).
                  {ver.conferir > 0 && <strong className="text-red-700"> {ver.conferir} arquivo(s) não deu para identificar e ficam na VER.</strong>}
                </>
              ) : (
                'A VER está vazia: tudo o que chegou já foi organizado.'
              )}
            </p>
            {ver.link && (
              <a href={ver.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[15px] font-bold text-[#0369B3] underline">
                Abrir a VER no Drive
              </a>
            )}
          </>
        ) : (
          <p className="mt-1 text-[15px] text-slate-700">
            Crie uma pasta chamada <strong>VER</strong> dentro de "{leitura.raiz.name}" e coloque nela os documentos baixados do portal (termos de homologação e
            de adjudicação, fornecedores habilitados, atas). O site confere cada licitação e diz para onde cada arquivo vai.
          </p>
        )}
      </div>

      <div className={cartao}>
        <h2 className="text-lg font-bold text-[#0F2053]">Organizar o Drive</h2>
        <p className="mt-1 text-[15px] text-slate-700">
          {pendentes ? (
            <>
              Há <strong>{pendentes.toLocaleString('pt-BR')} mudanças</strong> a fazer na pasta (criar pastas, mover e renomear arquivos no padrão "Processo
              052-2025 - Termo de Homologação.pdf"). Nada é apagado: o que não é da Ágil vai para "Sem Ágil" e o resto fica em "Outros" do processo.
            </>
          ) : (
            'A pasta está organizada.'
          )}{' '}
          Quem organiza é o seu navegador, com o seu login do Google (o site não tem permissão de mexer no Drive). Antes de mudar qualquer coisa, a tela mostra
          o plano e pede confirmação; depois dá para desfazer.
        </p>

        {editarId ? (
          <form
            className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row gap-2 sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              salvarClientId(clientId);
              setEditarId(!clientId.trim());
            }}
          >
            <label className="flex-1 block">
              <span className="text-sm font-bold text-slate-700">Client ID do Google (OAuth, aplicativo da Web)</span>
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="000000000000-xxxxxxxx.apps.googleusercontent.com"
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] focus:outline-none focus:border-[#0478CA]"
              />
              <span className="mt-1 block text-xs text-slate-500">
                Fica só neste navegador. É o mesmo da Cotação e da Super Sugestão (Google Cloud → APIs e serviços → Credenciais, com a Google Drive API ativa e
                https://www.agilcm.com.br nas origens autorizadas).
              </span>
            </label>
            <button type="submit" className={`${botao} bg-[#0F2053] hover:bg-[#1a2f6e] text-white`}>
              Salvar
            </button>
          </form>
        ) : (
          <p className="mt-2 text-sm text-slate-500">
            Login do Google configurado neste navegador.{' '}
            <button type="button" onClick={() => setEditarId(true)} className="font-bold text-[#0369B3] underline cursor-pointer">
              Trocar o Client ID
            </button>
          </p>
        )}

        {!plano && !prog && (
          <button type="button" onClick={lerDrive} disabled={editarId} className={`${botao} mt-3 bg-[#0478CA] hover:bg-[#03609F] text-white`}>
            <Icon name="doc" className="w-5 h-5" /> Entrar com o Google e ver o plano
          </button>
        )}
        {prog && (
          <div className="mt-3" aria-live="polite">
            <p className="text-[15px] font-semibold text-slate-700">
              {prog.etapa}
              {prog.feito != null && ` · ${prog.feito}${prog.total ? ` de ${prog.total}` : ''}`}
            </p>
            <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full bg-[#0478CA] transition-all ${prog.total ? '' : 'animate-pulse w-1/3'}`}
                style={prog.total ? { width: `${Math.min(100, ((prog.feito || 0) / prog.total) * 100)}%` } : undefined}
              />
            </div>
          </div>
        )}
        {plano && r && !prog && (
          <div className="mt-3 p-4 rounded-xl bg-[#0478CA]/5 border border-[#0478CA]/30">
            <p className="text-[15px] text-[#0F2053]">
              {plano.resultado.ops.length ? (
                <>
                  Plano: <strong>{r.criar}</strong> pastas novas, <strong>{r.renomear}</strong> termos renomeados e levados para a pasta do processo,{' '}
                  <strong>{r.mover}</strong> arquivos e pastas movidos (Sem Ágil, Outros). {plano.resultado.processos.length} licitações com a Ágil.
                </>
              ) : (
                'Nada a mudar: a pasta já está organizada.'
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {plano.resultado.ops.length > 0 && (
                <button type="button" onClick={organizar} className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
                  Organizar agora ({plano.resultado.ops.length.toLocaleString('pt-BR')} mudanças)
                </button>
              )}
              {plano.dados.historico && (
                <button type="button" onClick={desfazer} className={`${botao} border-2 border-red-200 text-red-800 hover:border-red-400`}>
                  Desfazer a última organização ({dataBR(plano.dados.historico.quando, true)})
                </button>
              )}
              <button type="button" onClick={() => setPlano(null)} className={`${botao} border-2 border-slate-200 text-slate-700 hover:border-[#0478CA]`}>
                Cancelar
              </button>
            </div>
          </div>
        )}
        {feito && (
          <div
            className={`mt-3 p-4 rounded-xl ${feito.erros.length ? 'bg-amber-50 border border-amber-200' : 'bg-emerald-50 border border-emerald-200'}`}
            role="status"
          >
            <p className="text-[15px] font-semibold text-slate-800">
              {feito.desfeito ? 'Desfeito' : 'Pronto'}: {feito.feitas.toLocaleString('pt-BR')} mudanças feitas no Drive.
              {feito.erros.length > 0 && ` ${feito.erros.length} não deram certo:`} A central atualiza na próxima leitura do GitHub (até 3 horas, ou "Reler a
              pasta agora").
            </p>
            {feito.erros.length > 0 && (
              <ul className="mt-2 max-h-48 overflow-auto text-sm text-amber-900 list-disc pl-5">
                {feito.erros.slice(0, 100).map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
            <button type="button" onClick={recarregar} className="mt-2 text-sm font-bold text-[#0369B3] underline cursor-pointer">
              Atualizar a central
            </button>
          </div>
        )}
        {erro && (
          <p role="alert" className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[15px]">
            {erro}
          </p>
        )}
      </div>

      {res.pendencias.length > 0 && (
        <section aria-label="Pendências" className="p-5 rounded-2xl bg-red-50 border-2 border-red-300">
          <h2 className="text-lg font-bold text-red-800">Para conferir ({res.pendencias.length})</h2>
          <ul className="mt-3 space-y-2">
            {res.pendencias.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 rounded-xl bg-white border border-red-200">
                <span className="font-bold text-red-800">{p.nome}</span>
                <span className="text-sm text-red-700">
                  {p.motivo}
                  {p.arquivos != null && ` · ${p.arquivos} ${p.arquivos === 1 ? 'arquivo' : 'arquivos'}`}
                  {p.ilegiveis ? ` · ${p.ilegiveis} PDF sem texto (escaneado?)` : ''}
                </span>
                {p.link && (
                  <a href={p.link} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm font-bold text-[#0369B3] underline">
                    Abrir no Drive
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {res.avisos.length > 0 && (
        <details className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-[15px] text-amber-900">
          <summary className="font-bold cursor-pointer">{res.avisos.length} aviso(s) da organização</summary>
          <ul className="mt-2 space-y-1">
            {res.avisos.map((a, i) => (
              <li key={`${a.id}${i}`}>
                {a.link ? (
                  <a href={a.link} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                    {a.nome || 'Arquivo sem nome'}
                  </a>
                ) : (
                  <strong>{a.nome || 'Arquivo sem nome'}</strong>
                )}
                : {a.motivo}
              </li>
            ))}
          </ul>
        </details>
      )}

      {(res.semAgil?.length || 0) > 0 && (
        <details className="p-4 rounded-2xl bg-white border border-slate-200 text-[15px] text-slate-700">
          <summary className="font-bold cursor-pointer text-[#0F2053]">
            {res.semAgil!.length} licitações sem nada homologado para a Ágil (ficam fora da central, em "Sem Ágil")
          </summary>
          <ul className="mt-2 columns-1 md:columns-2 gap-6 text-sm">
            {res.semAgil!.map((s) => (
              <li key={s.chave} className="py-0.5 break-inside-avoid">
                {s.orgao} · {rotuloProcesso(s.processo)}
                {s.amm && (
                  <>
                    {' '}
                    ·{' '}
                    <a href={`https://app2.ammlicita.org.br/pesquisa/${s.amm}`} target="_blank" rel="noopener noreferrer" className="text-[#0369B3] underline">
                      ID {s.amm}
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="text-sm text-slate-500">
        A Super Sugestão usa as licitações ganhas automaticamente.{' '}
        <button type="button" onClick={() => baixarHistorico()} className="font-bold text-[#0369B3] underline cursor-pointer">
          Baixar o histórico para importar em outro computador
        </button>
        .
      </p>
    </section>
  );
}
