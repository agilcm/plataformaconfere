// Planilha de custos, passos 1 e 2: os arquivos do pregão (termo de referência, edital, planilha de itens do portal) com o
// que cada um trouxe, e os dados do pregão com a origem de cada valor. O que os arquivos não dizem (o ID do portal, a data,
// os itens de um edital sem a tabela) vem do PNCP, consultado em segundo plano: a tela não espera por ele.
import { useEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import { Icon } from '../components/ui.tsx';
import orgaosCnpj from '../data/orgaosCnpj.json';
import type { Pesquisa } from '../lib/privado/cotacao.ts';
import { MODALIDADES, semDisputa } from '../lib/privado/dadosPregao.js';
import type { DadosPregao, ItemTermo, TermoLido } from '../lib/privado/lerTermo.ts';
import { CAMPOS, diferenca, faltando, juntarCompra, mudarDado, precisaDoPncp, recusarCompra, tirarCompra, usarOutro } from '../lib/privado/montagem.js';
import { slug } from '../lib/privado/plano.js';
import { detalheDaCompra, itensDaCompra, linkNoPncp, linkNoPortal, procurarNoPncp } from '../lib/privado/pncpDoPregao.js';
import { orgaoCurto } from '../lib/privado/planilhaCustos.js';
import { dataBR } from '../lib/privado/relatorios.js';
import type { TaxasDigitadas } from './Porcentagens.tsx';

export interface Linha extends ItemTermo {
  id: number;
  /** pesquisa que entra na planilha (link, marca e valor de compra) */
  base: Pesquisa | null;
  /** a pesquisa é da mesma descrição (senão, de uma quase igual ou da que a pessoa escolheu) */
  igual?: boolean;
  /** outras pesquisas do mesmo item ou de um parecido, para a pessoa decidir */
  parecidas: Pesquisa[];
  /** a pessoa escolheu ("usar este", "não usar"): a busca automática não mexe mais */
  decidido?: boolean;
  /** o que a pessoa corrigiu na linha: um arquivo novo não desfaz */
  mexido?: Partial<ItemTermo>;
}
export type Campo = keyof typeof CAMPOS;
type Tipo = TermoLido['tipo'] | 'pncp';
type Fonte = Tipo | 'voce';
/** Uma licitação do PNCP (pncpDoPregao.js) */
interface Compra {
  cnpj: string;
  ano: string;
  seq: string;
  modalidade: string;
  pregao: string;
  processo: string;
  /** fim do prazo das propostas */
  data: string;
  hora: string;
  portal: string;
  idPortal: string;
  /** a página da licitação no portal */
  link: string;
  objeto: string;
  valores: number[];
  /** nas sugestões: o valor é igual ao total da lista */
  peloValor?: boolean;
  /** como o site chegou nela: 'gov', 'numero', 'valor', 'processo' ou 'escolhida' pela pessoa */
  como?: string;
}

/** O trabalho em andamento (montagem.js) */
export interface Trabalho {
  arquivos: { nome: string; tipo: Tipo; origem: string; onde: string; itens: number; preencheu: Campo[]; avisos: string[]; acao: string }[];
  itens: Linha[];
  dados: DadosPregao;
  fonte: Partial<Record<Campo, Fonte>>;
  outros: Partial<Record<Campo, { valor: string; junto: string; fonte: Fonte }>>;
  declarados: number[];
  apagados: ItemTermo[];
  pendentes: { lido: Omit<TermoLido, 'tipo'> & { tipo: Tipo }; motivo: 'outro' | 'itens' }[];
  compra: Compra | null;
  recusadas: string[];
  total: null | { bate: boolean; declarado: number; soma: number; fonte?: 'pncp' };
  nomeLivre: string | null;
  /** custo, lucro e imposto desta planilha, como a pessoa digitou */
  taxas: TaxasDigitadas;
  /** a planilha criada; `agenda` é o que já foi para a agenda das licitações */
  criado: { nome: string; link: string; agenda?: string } | null;
}
type Mudar = (f: (t: Trabalho) => Trabalho) => void;

export const moeda = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const botao = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const primario = `${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`;
export const secundario = `${botao} border-2 border-slate-200 bg-white text-[#0F2053] hover:border-[#0478CA]`;
export const card = 'p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm';
export const campo = 'w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-[#0478CA] outline-none text-[15px] bg-white';
const linkBotao = 'font-bold text-[#0369B3] underline cursor-pointer';

const TIPOS: Record<Tipo, string> = { edital: 'Edital', termo: 'Termo de referência', planilha: 'Planilha', arquivo: 'Arquivo', pncp: 'PNCP' };
const DE_ONDE: Record<Fonte, string> = {
  edital: 'do edital',
  termo: 'do termo',
  planilha: 'da planilha',
  arquivo: 'do arquivo',
  pncp: 'do PNCP',
  voce: '',
};
const NOMES: Record<Campo, string> = { orgao: 'o órgão', pregao: 'o número', processo: 'o processo', data: 'a data da disputa', idPortal: 'o ID do portal' };
/** ["a", "b", "c"] → "a, b e c" */
const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}` : xs[0] || '');
const itensDe = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'item' : 'itens'}`;
const quando = (data: string, hora: string) => (data ? `${dataBR(data)}${hora ? ` às ${hora}` : ''}` : '');
/** "Pregão 18/2026, Reduto" */
const qualPregao = (d: DadosPregao) =>
  lista([d.pregao && `${d.modalidade || 'Pregão'} ${d.pregao}`, orgaoCurto(d.orgao)].filter(Boolean) as string[]).replace(' e ', ', ');

const Selo = ({ children }: { children: ReactNode }) => (
  <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold align-middle whitespace-nowrap">{children}</span>
);

// ---------------------------------------------------------------- passo 1: arquivos

const ACEITA =
  '.pdf,.docx,.xlsx,.csv,.zip,application/zip,application/x-zip-compressed,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';

export function Arquivos({
  t,
  lendo,
  entrada,
  importar,
  resolver,
  digitar,
  recomecar,
  pncp,
}: {
  t: Trabalho;
  lendo: string;
  entrada: RefObject<HTMLInputElement | null>;
  importar: (fs: File[]) => void;
  resolver: (nome: string, decisao: string) => void;
  digitar: () => void;
  recomecar: () => void;
  pncp: Pncp;
}) {
  const [arrastando, setArrastando] = useState(false);
  const { arquivos, itens, pendentes, total } = t;
  const comecou = arquivos.length > 0;
  const temEdital = arquivos.some((a) => a.tipo === 'edital');
  const semItens = comecou && !itens.length && !pendentes.length && !lendo;
  const noPncp = pncp.consulta.estado;
  const escolher = () => entrada.current?.click();
  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setArrastando(false);
    importar([...(e.dataTransfer.files || [])]);
  };
  return (
    <section className={`${card} mt-6`} aria-labelledby="t-arquivos">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="t-arquivos" className="text-lg font-bold text-[#0F2053]">
          1. Solte o termo de referência e o edital
        </h2>
        {(comecou || itens.length > 0) && (
          <button type="button" onClick={recomecar} className={`${secundario} text-sm py-2`}>
            Começar de novo
          </button>
        )}
      </div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={soltar}
        className={`mt-4 rounded-2xl border-2 border-dashed text-center ${comecou ? 'p-4' : 'p-5 sm:p-7'} ${arrastando ? 'border-[#0478CA] bg-sky-50' : 'border-slate-300 bg-slate-50'}`}
      >
        {!comecou && <Icon name="doc" className="w-9 h-9 mx-auto mb-2 text-[#0478CA]" />}
        <p className="text-base text-slate-700">
          {comecou ? 'Tem mais um arquivo deste pregão? Arraste aqui ou ' : 'Arraste os arquivos aqui ou '}
          <button type="button" onClick={escolher} className={linkBotao}>
            escolha no computador
          </button>
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {comecou
            ? 'Edital, termo ou planilha de itens do portal: o site junta tudo, sem repetir item.'
            : 'Pode soltar os dois juntos, e também a planilha de itens do portal. PDF, Word (.docx), Excel (.xlsx, .csv) ou o .zip do portal.'}
        </p>
        <input
          ref={entrada}
          type="file"
          multiple
          accept={ACEITA}
          className="sr-only"
          aria-label="Arquivos do pregão: termo de referência, edital ou planilha do portal"
          onChange={(e) => importar([...(e.target.files || [])])}
        />
      </div>

      <div aria-live="polite">
        {lendo && <p className="mt-3 text-[15px] text-slate-600 animate-pulse break-words">{lendo}…</p>}
        {comecou && (
          <ul className="mt-3 space-y-2">
            {arquivos.map((a) => (
              <li key={a.nome} className="flex items-start gap-3 p-3 rounded-xl border border-slate-200">
                <Icon
                  name={a.itens || a.preencheu.length ? 'check' : 'doc'}
                  className={`w-5 h-5 mt-0.5 shrink-0 ${a.itens || a.preencheu.length ? 'text-emerald-600' : 'text-slate-400'}`}
                />
                <div className="min-w-0">
                  <p className="text-[15px] text-slate-800 break-words">
                    <strong>{a.nome}</strong>{' '}
                    <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold align-middle whitespace-nowrap">
                      {TIPOS[a.tipo]}
                    </span>
                  </p>
                  <p className="text-sm text-slate-600">
                    {oQueTrouxe(
                      a,
                      pendentes.some((p) => p.lido.nome === a.nome),
                    )}
                  </p>
                  {!itens.length &&
                    a.avisos.map((x) => (
                      <p key={x} className="mt-1 text-sm text-amber-900">
                        {x}
                      </p>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {itens.length > 0 && total && !pendentes.length && (
          <p
            className={`mt-2 p-3 rounded-xl border text-[15px] ${total.bate ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}
          >
            {total.bate ? (
              <>
                <Icon name="check" className="inline w-5 h-5 -mt-0.5 mr-1" />
                <strong>Lista completa:</strong> {itens.length === 1 ? 'o valor do item' : `a soma dos ${itensDe(itens.length)}`} é igual ao{' '}
                {total.fonte === 'pncp' ? 'valor publicado no PNCP' : 'total do documento'}, {moeda(total.declarado)}.
              </>
            ) : (
              <>
                A soma dos itens dá <strong>{moeda(total.soma)}</strong>, e o total {total.fonte === 'pncp' ? 'publicado no PNCP' : 'que o documento informa'} é{' '}
                <strong>{moeda(total.declarado)}</strong>. Confira se falta algum item ou se há valor diferente.{' '}
                {t.compra && (
                  <button type="button" onClick={pncp.comparar} disabled={noPncp === 'itens'} className={linkBotao}>
                    {noPncp === 'itens' ? 'Buscando…' : 'Ver a lista do PNCP'}
                  </button>
                )}
              </>
            )}
          </p>
        )}
      </div>

      {pendentes[0] && <Pendente t={t} p={pendentes[0]} resolver={resolver} />}

      {semItens && (noPncp === 'buscando' || noPncp === 'itens') && (
        <p className="mt-3 p-3 rounded-xl bg-sky-50 border border-sky-200 text-[15px] text-slate-700 animate-pulse" aria-live="polite">
          {temEdital ? 'O edital não traz a tabela de itens.' : 'Não achei a tabela de itens no arquivo.'} Procurando a lista no PNCP…
        </p>
      )}
      {semItens && noPncp !== 'buscando' && noPncp !== 'itens' && (
        <div className="mt-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
          <p className="font-bold">{temEdital ? 'O edital não traz a tabela de itens. Falta o termo de referência.' : 'Não achei a tabela de itens.'}</p>
          <p className="mt-1 text-sm">
            {temEdital
              ? 'Os dados do pregão já entraram no passo 2. O termo costuma vir num arquivo separado, junto do edital no portal ou no PNCP: solte ele aqui também.'
              : 'Acontece quando o termo vem num arquivo separado ou o PDF é escaneado (imagem). Preencha o órgão e o número no passo 2, que o site procura os itens no PNCP. Também dá para soltar outro arquivo ou digitar os itens.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {noPncp === 'falhou' && (
              <button type="button" onClick={pncp.procurar} className={`${primario} text-sm py-2`}>
                Procurar os itens no PNCP
              </button>
            )}
            <button type="button" onClick={escolher} className={`${secundario} text-sm py-2`}>
              {temEdital ? 'Adicionar o termo' : 'Escolher outro arquivo'}
            </button>
            <button type="button" onClick={digitar} className={`${secundario} text-sm py-2`}>
              Digitar os itens
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** "165 itens (páginas 22 a 50 de 96) · preencheu o órgão, o número e a data" */
function oQueTrouxe(a: Trabalho['arquivos'][number], esperando: boolean) {
  if (a.tipo === 'pncp') {
    if (a.acao === 'valores') return `completou ${itensDe(a.itens)} que ${a.itens === 1 ? 'veio' : 'vieram'} sem o valor de referência ou a quantidade`;
    if (a.acao === 'escolhida') return `${itensDe(a.itens)}, no lugar da lista do arquivo`;
    return `${itensDe(a.itens)}. Se você soltar o termo de referência, vale a lista dele.`;
  }
  const partes: string[] = [];
  if (a.itens) {
    const onde = a.onde ? ` (${a.onde})` : '';
    const acao = esperando
      ? ', esperando você decidir'
      : a.acao === 'completou'
        ? ', os mesmos da lista: completei o que faltava'
        : a.acao === 'somou'
          ? ', somados à lista'
          : a.acao === 'manteve'
            ? ', que não entraram na lista'
            : '';
    partes.push(`${itensDe(a.itens)}${onde}${acao}`);
  } else partes.push(`sem tabela de itens${a.onde ? ` (${a.onde})` : ''}`);
  if (a.preencheu.length) partes.push(`preencheu ${lista(a.preencheu.map((c) => NOMES[c]))}`);
  return partes.join(' · ');
}

/** O arquivo parece ser de outro pregão, ou traz outra lista de itens: a pessoa decide. */
function Pendente({ t, p, resolver }: { t: Trabalho; p: Trabalho['pendentes'][number]; resolver: (nome: string, decisao: string) => void }) {
  const { nome, itens, dados, tipo } = p.lido;
  const outro = p.motivo === 'outro';
  const pncp = tipo === 'pncp';
  const opcoes: [string, string][] = outro
    ? [
        ['novo', 'Começar uma planilha nova com ele'],
        ['juntar', 'É o mesmo pregão: juntar'],
        ['ignorar', 'Ignorar o arquivo'],
      ]
    : [
        ['trocar', `Usar ${itens.length === 1 ? 'o item' : `os ${itensDe(itens.length)}`} do ${pncp ? 'PNCP' : 'arquivo'}`],
        ...(pncp ? [] : ([['somar', 'Somar os dois']] as [string, string][])),
        ['manter', 'Ficar com os que já estão'],
        ...(pncp ? [] : ([['novo', 'É outro pregão: planilha nova']] as [string, string][])),
      ];
  const soma = (xs: ItemTermo[]) => moeda(xs.reduce((s, i) => s + (i.valorUnit || 0) * (i.quantidade || 0), 0));
  return (
    <div role="alertdialog" aria-label="Decidir o que fazer com o arquivo" className="mt-3 p-4 rounded-xl bg-sky-50 border-2 border-[#0478CA] text-slate-800">
      <p className="font-bold text-[#0F2053] break-words">
        {outro ? `“${nome}” parece ser de outro pregão.` : pncp ? 'Qual lista você quer usar?' : `“${nome}” traz uma lista de itens diferente.`}
      </p>
      <p className="mt-1 text-[15px]">
        {outro ? (
          <>
            Ele é: <strong>{qualPregao(dados)}</strong>. Aqui está: <strong>{qualPregao(t.dados)}</strong>.
          </>
        ) : (
          <>
            A lista daqui tem {itensDe(t.itens.length)} ({soma(t.itens)}); a do {pncp ? 'PNCP' : 'arquivo'}, {itensDe(itens.length)} ({soma(itens)}).
            {!pncp && ' O que você quer fazer?'}
          </>
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {opcoes.map(([id, rotulo], k) => (
          <button key={id} type="button" onClick={() => resolver(nome, id)} className={`${k ? secundario : primario} text-sm py-2`}>
            {rotulo}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- passo 2: dados do pregão

interface Consulta {
  /** 'itens': achou a licitação e está buscando a lista de itens; 'escolher': há mais de uma possível */
  estado: '' | 'buscando' | 'itens' | 'escolher' | 'nada' | 'falhou';
  sugestoes: Compra[];
}
export type Pncp = ReturnType<typeof usePncp>;
const CNPJS = orgaosCnpj as Record<string, string>;

/**
 * Procura a licitação no PNCP pelo órgão e pelo que os arquivos disserem (número, processo, valor) e traz o que falta: o ID do
 * portal, a data e a hora, os itens e os valores de referência. A resposta de um pedido antigo é descartada.
 */
export function usePncp(t: Trabalho, mudar: Mudar, receberItens: (itens: ItemTermo[], comparar: boolean) => void) {
  // cada pedido de busca; quem volta de outra área com o trabalho pela metade já começa procurando
  const [vez, setVez] = useState(() => (t.arquivos.length && !t.compra && !t.criado ? 1 : 0));
  const [consulta, setConsulta] = useState<Consulta>({ estado: '', sugestoes: [] });
  const atual = useRef(t);
  atual.current = t;
  const pedido = useRef(0);
  const mostrar = (estado: Consulta['estado'], sugestoes: Compra[] = []) => setConsulta({ estado, sugestoes });

  /** Faz a consulta; se outra começou no meio, esta para. */
  const consultar = async (estado: Consulta['estado'], f: (vale: () => boolean) => Promise<void>) => {
    const este = ++pedido.current;
    const vale = () => este === pedido.current;
    mostrar(estado);
    try {
      await f(vale);
    } catch {
      if (vale()) mostrar('falhou');
    }
  };
  const trazerItens = async (compra: Compra, vale: () => boolean, comparar = false) => {
    mostrar('itens');
    const itens = await itensDaCompra(compra);
    if (!vale()) return;
    receberItens(itens, comparar);
    mostrar('');
  };
  const usar = async (compra: Compra, como: string, vale: () => boolean) => {
    const junto = juntarCompra(atual.current, compra, como);
    mudar((x) => juntarCompra(x, compra, como) as Trabalho);
    if (precisaDoPncp(junto)) await trazerItens(compra, vale);
    else mostrar('');
  };

  useEffect(() => {
    if (!vez) return;
    const d = t.dados;
    const cnpj = d.cnpj || CNPJS[slug(d.orgao)] || '';
    const escolhida = t.compra?.como === 'escolhida' ? t.compra : null;
    if (escolhida ? !precisaDoPncp(t) : !cnpj && !d.orgao && !d.gov) return mostrar('');
    const comValor = t.itens.length > 0 && t.itens.every((i) => i.valorUnit != null && i.quantidade != null);
    const soma = comValor ? t.itens.reduce((s, i) => s + (i.valorUnit || 0) * (i.quantidade || 0), 0) : 0;
    consultar('buscando', async (vale) => {
      if (escolhida) return trazerItens(escolhida, vale);
      const r = await procurarNoPncp({ ...d, cnpj }, { itens: t.itens, totais: [soma, ...t.declarados].filter(Boolean), fora: t.recusadas });
      if (!vale()) return;
      if (r.compra) return usar(r.compra, r.como, vale);
      // a que estava na tela não é a do arquivo que chegou depois
      if (atual.current.compra) mudar((x) => tirarCompra(x) as Trabalho);
      mostrar(r.sugestoes.length ? 'escolher' : 'nada', r.sugestoes);
    });
    // só quando alguém pede: o trabalho muda a cada tecla
  }, [vez]);
  useEffect(() => () => void pedido.current++, []);

  const procurar = () => setVez((n) => n + 1);
  return {
    consulta,
    procurar,
    /** "É esta": a pessoa apontou a licitação na lista */
    escolher: (c: Compra) =>
      consultar('buscando', async (vale) => {
        const compra = await detalheDaCompra(c);
        if (vale()) await usar(compra, 'escolhida', vale);
      }),
    /** "Não é este": tira o que veio dela e procura outra */
    recusar: () => {
      mudar((x) => recusarCompra(x) as Trabalho);
      procurar();
    },
    /** a soma não bate: mostra a lista do PNCP ao lado da que está na tela */
    comparar: () => {
      const c = atual.current.compra;
      if (c) consultar('itens', (vale) => trazerItens(c, vale, true));
    },
    parar: () => {
      pedido.current++;
      mostrar('');
    },
  };
}

export function DadosDoPregao({
  t,
  mudar,
  pncp,
  adicionarEdital,
  nome,
  nomeSugerido,
}: {
  t: Trabalho;
  mudar: Mudar;
  pncp: Pncp;
  adicionarEdital: () => void;
  nome: string;
  nomeSugerido: string;
}) {
  const [editandoNome, setEditandoNome] = useState(false);
  const { dados, fonte, arquivos } = t;
  const falta = faltando(dados) as Campo[];
  const temEdital = arquivos.some((a) => a.tipo === 'edital');
  const digitar = (k: keyof DadosPregao) => (v: string) => mudar((x) => mudarDado(x, k, v) as Trabalho);
  // digitou o órgão ou o número: já dá para procurar o resto
  const mexeu = useRef(false);
  const saiu = () => {
    if (mexeu.current && dados.orgao && (dados.pregao || dados.processo) && (!dados.idPortal || fonte.idPortal === 'pncp')) pncp.procurar();
    mexeu.current = false;
  };
  const noPortal = linkNoPortal(dados.idPortal, dados.portal) || t.compra?.link;
  const usarODoOutro = (k: Campo) => mudar((x) => usarOutro(x, k) as Trabalho);
  return (
    <section className={`${card} mt-5`} aria-labelledby="t-dados">
      <h2 id="t-dados" className="text-lg font-bold text-[#0F2053]">
        2. Confira os dados do pregão
      </h2>
      <p className="mt-1 text-sm text-slate-500">O site preenche e mostra de onde veio cada um. Só o número é obrigatório: ele vai no nome da planilha.</p>

      {falta.length > 0 && pncp.consulta.estado !== 'buscando' && (
        <div className="mt-3 p-3 sm:p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px]">
            <strong>{falta.length === 4 ? 'Estes campos se preenchem sozinhos.' : `Falta ${lista(falta.map((c) => NOMES[c]))}.`}</strong>{' '}
            {temEdital
              ? 'O edital não diz: se souber, preencha aqui embaixo.'
              : falta.length === 4
                ? 'Adicione o edital, ou preencha aqui embaixo.'
                : 'O edital traz isso: adicione o arquivo, ou preencha aqui embaixo.'}
          </p>
          {!temEdital && (
            <button type="button" onClick={adicionarEdital} className={`${primario} text-sm py-2 shrink-0`}>
              <Icon name="doc" className="w-4 h-4" />
              Adicionar o edital
            </button>
          )}
        </div>
      )}
      <NoPncp t={t} pncp={pncp} />

      <div className="mt-4 grid gap-x-3 gap-y-4 sm:grid-cols-2 lg:grid-cols-4" onChange={() => (mexeu.current = true)}>
        <Rotulo texto="Órgão" fonte={fonte.orgao} className="lg:col-span-2" outro={<Diferenca t={t} campo="orgao" usar={usarODoOutro} />}>
          <input
            className={campo}
            value={dados.orgao}
            onChange={(e) => digitar('orgao')(e.target.value)}
            onBlur={saiu}
            placeholder="Prefeitura Municipal de …"
          />
        </Rotulo>
        <div>
          <Rotulo texto="Número" obrigatorio fonte={fonte.pregao} outro={<Diferenca t={t} campo="pregao" usar={usarODoOutro} />}>
            <span className="flex gap-1.5">
              <select
                aria-label="Modalidade"
                className={`${campo} !w-[9.6rem] shrink-0 !px-2`}
                value={dados.modalidade || 'Pregão'}
                onChange={(e) => digitar('modalidade')(e.target.value)}
              >
                {MODALIDADES.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <input
                id="campo-pregao"
                className={`${campo} min-w-0 ${!dados.pregao && t.itens.length ? 'border-amber-400 bg-amber-50' : ''}`}
                value={dados.pregao}
                onChange={(e) => digitar('pregao')(e.target.value)}
                onBlur={saiu}
                placeholder="18/2026"
                aria-label="Número do pregão"
                aria-required="true"
              />
            </span>
          </Rotulo>
        </div>
        <Rotulo texto="Processo" fonte={fonte.processo} outro={<Diferenca t={t} campo="processo" usar={usarODoOutro} />}>
          <input className={campo} value={dados.processo} onChange={(e) => digitar('processo')(e.target.value)} onBlur={saiu} placeholder="45/2026" />
        </Rotulo>
        <Rotulo
          texto={semDisputa(dados.modalidade) ? 'Data e hora (se houver)' : 'Data e hora da disputa'}
          fonte={fonte.data}
          outro={<Diferenca t={t} campo="data" usar={usarODoOutro} />}
        >
          <span className="flex gap-1.5">
            <input
              type="date"
              aria-label="Data da disputa"
              className={`${campo} min-w-0`}
              value={dados.data}
              onChange={(e) => digitar('data')(e.target.value)}
            />
            <input
              type="time"
              aria-label="Hora da disputa"
              className={`${campo} !w-[7rem] shrink-0 !px-2`}
              value={dados.hora}
              onChange={(e) => digitar('hora')(e.target.value)}
            />
          </span>
        </Rotulo>
        <Rotulo
          texto={`ID no portal${dados.portal ? ` (${dados.portal})` : ''}`}
          fonte={fonte.idPortal}
          outro={
            <>
              <Diferenca t={t} campo="idPortal" usar={usarODoOutro} />
              {noPortal && (
                <a href={noPortal} target="_blank" rel="noopener noreferrer" className="block mt-1 text-xs font-bold text-[#0369B3] underline">
                  Abrir no portal
                </a>
              )}
            </>
          }
        >
          <input
            className={campo}
            inputMode="numeric"
            value={dados.idPortal}
            onChange={(e) => digitar('idPortal')(e.target.value.replace(/\D/g, '').slice(0, 8))}
            placeholder={!dados.portal || /^(AMM|Licitar)/.test(dados.portal) ? '123456' : 'opcional'}
          />
        </Rotulo>
        <div className="sm:col-span-2 text-[15px] text-slate-700 self-center">
          {editandoNome ? (
            <label className="block text-sm font-bold text-slate-700">
              Nome da planilha
              <input
                className={`${campo} mt-1 font-normal`}
                value={t.nomeLivre ?? nomeSugerido}
                onChange={(e) => mudar((x) => ({ ...x, nomeLivre: e.target.value }))}
                placeholder="Pregão 18-2026 - Rodeiro"
                autoFocus
              />
              <span className="mt-1 flex gap-3 text-xs font-bold">
                <button type="button" onClick={() => setEditandoNome(false)} className={linkBotao}>
                  Pronto
                </button>
                {t.nomeLivre != null && (
                  <button
                    type="button"
                    onClick={() => {
                      mudar((x) => ({ ...x, nomeLivre: null }));
                      setEditandoNome(false);
                    }}
                    className={linkBotao}
                  >
                    Voltar ao nome automático
                  </button>
                )}
              </span>
            </label>
          ) : (
            <p>
              A planilha vai se chamar <strong className="text-[#0F2053]">{nome || 'Pregão (falta o número) - órgão'}</strong>{' '}
              <button type="button" onClick={() => setEditandoNome(true)} className={`${linkBotao} text-sm`}>
                alterar
              </button>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

const COMO: Record<string, string> = {
  gov: 'É o número do Compras.gov.br que está no documento.',
  valor: 'O valor total é igual ao da sua lista.',
  processo: 'É o mesmo número de processo.',
};
/** "Pregão 18/2026" (há órgão que publica só o número do processo) */
const nomeDaCompra = (c: Compra) => (c.pregao || !c.processo ? `${c.modalidade} ${c.pregao}`.trim() : `${c.modalidade}, processo ${c.processo}`);
const prazoDaCompra = (c: Compra) => (c.data && !semDisputa(c.modalidade) ? `propostas até ${quando(c.data, c.hora)}` : '');

/** O que o PNCP respondeu: a licitação certa, as que podem ser (a pessoa escolhe) ou nada. */
function NoPncp({ t, pncp }: { t: Trabalho; pncp: Pncp }) {
  const { compra: c, dados } = t;
  const { estado, sugestoes } = pncp.consulta;
  const buscando = estado === 'buscando' || estado === 'itens';
  if (c)
    return (
      <p className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-950" aria-live="polite">
        <Icon name="check" className="inline w-4 h-4 -mt-0.5 mr-1" />
        No PNCP: <strong>{nomeDaCompra(c)}</strong>
        {prazoDaCompra(c) && `, ${prazoDaCompra(c)}`}. {COMO[c.como || '']}{' '}
        <a href={linkNoPncp(c)} target="_blank" rel="noopener noreferrer" className="font-bold underline">
          Ver no PNCP
        </a>
        {' · '}
        <button type="button" onClick={pncp.recusar} className="font-bold underline cursor-pointer">
          Não é este
        </button>
        {buscando && <span className="block mt-1 animate-pulse">{estado === 'itens' ? 'Buscando os itens publicados…' : 'Conferindo no PNCP…'}</span>}
        {estado === 'falhou' && (
          <span className="block mt-1">
            O PNCP parou de responder antes de mandar os itens.{' '}
            <button type="button" onClick={pncp.procurar} className="font-bold underline cursor-pointer">
              Tentar de novo
            </button>
          </span>
        )}
      </p>
    );
  if (buscando)
    return (
      <p className="mt-3 p-3 rounded-xl bg-sky-50 border border-sky-200 text-sm text-slate-700 animate-pulse" aria-live="polite">
        Procurando a licitação no PNCP para completar o que falta… Pode ir conferindo o resto.
      </p>
    );
  if (estado === 'escolher')
    return (
      <div className="mt-3 p-3 sm:p-4 rounded-xl bg-sky-50 border border-sky-200 text-slate-800" aria-live="polite">
        <p className="text-[15px]">
          <strong>É {sugestoes.length === 1 ? 'esta' : 'uma destas'}?</strong>{' '}
          {dados.pregao
            ? `Não achei o número ${dados.pregao} no PNCP, mas há órgão que publica com outro número:`
            : `O arquivo não diz o número. No PNCP, ${orgaoCurto(dados.orgao) || 'o órgão'} tem:`}
        </p>
        <ul className="mt-2 divide-y divide-sky-100">
          {sugestoes.map((s) => (
            <li key={`${s.ano}/${s.seq}`} className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="min-w-0 flex-1 basis-72 text-sm">
                <strong>{nomeDaCompra(s)}</strong>
                {[
                  prazoDaCompra(s),
                  s.valores[0] ? `${moeda(s.valores[0])}${s.peloValor ? ' (igual ao da sua lista)' : ''}` : '',
                  s.objeto.length > 130 ? `${s.objeto.slice(0, 130)}…` : s.objeto,
                ]
                  .filter(Boolean)
                  .map((x) => ` · ${x}`)}
              </p>
              <button type="button" onClick={() => pncp.escolher(s)} className={`${secundario} text-sm py-1.5 shrink-0`}>
                É esta
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  // com tudo preenchido pelos arquivos, o PNCP não faz falta
  if (!estado || (dados.idPortal && !faltando(dados).length && !precisaDoPncp(t))) return null;
  return (
    <p className="mt-3 text-sm text-slate-600" aria-live="polite">
      {estado === 'falhou' ? 'O PNCP não respondeu agora. ' : 'Não achei esta licitação no PNCP (pode ainda não ter sido publicada). '}
      <button type="button" onClick={pncp.procurar} className={linkBotao}>
        Procurar de novo
      </button>
    </p>
  );
}

/** Dois arquivos dizem coisas diferentes: mostra o outro valor, para trocar com um clique. */
function Diferenca({ t, campo: k, usar }: { t: Trabalho; campo: Campo; usar: (k: Campo) => void }) {
  const o = diferenca(t, k);
  if (!o) return null;
  const valor = k === 'data' ? quando(o.valor, o.junto) : k === 'pregao' && o.junto ? `${o.junto} ${o.valor}` : o.valor;
  const onde = o.fonte === 'pncp' ? 'No PNCP' : o.fonte === 'voce' || !o.fonte ? 'Antes' : o.fonte === 'planilha' ? 'Na planilha' : `No ${o.fonte}`;
  // a data mais adiante no PNCP: a disputa foi adiada depois do edital
  const adiada = k === 'data' && t.fonte.data === 'pncp' && o.fonte !== 'voce';
  return (
    <span className="block mt-1 text-xs text-amber-900">
      {onde}: <strong>{valor}</strong>
      {adiada && ' (mudou no PNCP)'}{' '}
      <button type="button" onClick={() => usar(k)} className={linkBotao}>
        usar
      </button>
    </span>
  );
}

function Rotulo({
  texto,
  obrigatorio,
  fonte,
  className = '',
  outro,
  children,
}: {
  texto: string;
  obrigatorio?: boolean;
  fonte?: Fonte;
  className?: string;
  /** embaixo do campo: a diferença entre os arquivos, o link do portal (fora do rótulo, para o clique não ir para o campo) */
  outro?: ReactNode;
  children: ReactNode;
}) {
  const selo = fonte ? DE_ONDE[fonte] : '';
  return (
    <div className={className}>
      <label className="block text-sm font-bold text-slate-700">
        <span className="flex items-center gap-1.5 flex-wrap">
          {texto}
          {obrigatorio && <span className="text-red-700">*</span>}
          {selo && <Selo>{selo}</Selo>}
        </span>
        <span className="mt-1 block font-normal">{children}</span>
      </label>
      {outro}
    </div>
  );
}
