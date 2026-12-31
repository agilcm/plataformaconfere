// Pago ou não pago nas telas da Licitações Ágil: o selo de cada nota e de cada pedido, a lista de quem cobrar no Painel, a
// importação do extrato do Conta Azul e o relatório de quem paga em dia. As contas são de src/lib/privado/pagamentos.js; o que a
// equipe marca (nota paga, cobrança feita, extrato importado) vai para a planilha dela (src/lib/meusEditais.ts) e vale para todos.
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../components/ui.tsx';
import { deBase64, paraBase64 } from '../lib/cofre.js';
import { guardarExtrato, marcarCobranca, marcarNotaCobrada, marcarNotaPaga, usePagamentosDaEquipe, type PagamentosDaEquipe } from '../lib/meusEditais.ts';
import { lerXlsxAbas } from '../lib/planilhaLeitura.js';
import { cobrancasDoGrupo, comoCobrou, ultimaCobranca } from '../lib/privado/cobrancas.js';
import { abrirJson, chaveDaSessao, fecharJson } from '../lib/privado/cofreDaSessao.ts';
import { nomeDoPedido } from '../lib/privado/nomePedido.js';
import {
  abrirParciais,
  DIAS_PARA_PAGAR,
  juntarArquivos,
  lerExtrato,
  lerValor,
  montarPagamentos,
  notasDoExtrato,
  novidades,
  prazoDePagamento,
  situacaoDaNota,
  situacaoDoPedido,
  soOQueMudou,
  textoDaCobranca,
} from '../lib/privado/pagamentos.js';
import { comOQueAEquipeDisse } from '../lib/privado/pagamentosDaEquipe.js';
import { dataBR } from '../lib/privado/relatorios.js';
import { baixarXlsx } from '../lib/xlsx.js';
import { ArquivoDaNota } from './ArquivoDoPedido.tsx';

interface Pagamento {
  numero: number;
  situacao: 'pago' | 'aberto' | 'parte' | 'perda';
  valor: number;
  recebido: number;
  falta?: number;
  pagoEm: string;
  vencimento: string;
  emitida: string;
  cnpj: string;
  cliente: string;
  em: string;
  aMao?: boolean;
}
interface VendaSemNota {
  venda: number;
  valor: number;
  vencimento: string;
  emitida: string;
  cnpj: string;
  cliente: string;
}
/** O extrato publicado (prospeccao/pagamentos.bin) ou importado no site */
export interface PagamentosDados {
  versao: number;
  em: string;
  notas: Pagamento[];
  semNota: VendaSemNota[];
}
export interface Pagamentos {
  em: string;
  notas: Map<number, Pagamento>;
  semNota: VendaSemNota[];
}
interface NotaMinima {
  numero: number;
  emissao: string | null;
  orgao: string;
  cnpj: string;
  municipio: string;
  total: number;
  /** a DANFE, publicada cifrada (ArquivoDoPedido.tsx) */
  pdf?: string;
}
interface PedidoMinimo {
  id: string;
  documento: { tipo: string; numero: string; parte?: number };
  empenho: string[];
  email?: { conversa: string } | null;
}
export interface SituacaoPagamento {
  id: 'pago' | 'aberto' | 'parte' | 'perda' | 'sem';
  texto: string;
  detalhe: string;
  atrasada: boolean;
  dias: number | null;
  falta: number;
  /** pago parcialmente: quanto já entrou */
  recebido?: number;
  /** emitida depois do último extrato, que por isso não fala dela */
  depoisDoExtrato?: boolean;
  pagoEm: string;
  vencimento: string;
  aMao: boolean;
  /** a cobrança mais nova (de um pedido, a mais nova entre as notas dele) */
  cobranca?: CobrancaDaNota | null;
}
/** Uma cobrança feita: o e-mail que a Ágil mandou ou a marca da equipe no site */
export interface CobrancaDaNota {
  em: string;
  dia: string;
  email: boolean;
  link: string;
  /** o dia em que o órgão respondeu ao e-mail */
  resposta: string;
  por: string;
  marca: '' | 'nota' | 'orgao';
}
export type CobrancasPorNota = Map<number, CobrancaDaNota[]>;
/** Os e-mails de cobrança lidos do Gmail (prospeccao/cobrancas.bin, de scripts/cobrancas.mjs) */
export interface CobrancasDados {
  versao: number;
  lidoAte: string;
  /** quando o leitor de e-mails passa sozinho: "nos dias úteis, às 6h, 12h e 17h" */
  rotina?: string;
  cobrancas: { id: string; em: string; notas: number[]; conversa?: string; refs?: string[]; orgao?: string; todas?: boolean; resposta?: string }[];
}
/** O e-mail de cobrança que não deu em nenhuma nota em aberto (pagas: as que ele cobrou depois de pagas) */
export interface CobrancaSolta {
  dia: string;
  link: string;
  orgao: string;
  pagas: number[];
}
interface LinhaAReceber {
  numero: number;
  nota: NotaMinima;
  pedido: PedidoMinimo | null;
  cnpj: string;
  orgao: string;
  valor: number;
  emissao: string;
  dias: number;
  atrasada: boolean;
  porque: string;
  /** entrega em partes: as outras notas do pedido, já pagas */
  irmas: number[];
  recado: { data: string; link: string } | null;
}
interface GrupoACobrar {
  cnpj: string;
  orgao: string;
  valor: number;
  dias: number;
  atrasadas: number;
  costuma: { dias: number; notas: number } | null;
  notas: LinhaAReceber[];
}
export interface AReceberDados {
  total: number;
  notas: number;
  valorCobrar: number;
  cobrar: GrupoACobrar[];
  entrega: LinhaAReceber[];
  conferir: LinhaAReceber[];
  semNota: (VendaSemNota & { orgao: string; pedido: PedidoMinimo | null })[];
}

const cartao = 'p-4 sm:p-5 rounded-2xl bg-white border border-slate-200';
const botao = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[15px] font-bold cursor-pointer disabled:opacity-60';
const elo = 'font-bold text-[#0369B3] underline underline-offset-4 cursor-pointer';
const seletor = 'px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-700 focus:outline-none focus:border-[#0478CA] max-w-[16rem]';
const moeda = (v: number | null | undefined) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hojeBrasilia = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + (f(x) || 0), 0);

// ---------------------------------------------------------------- os dados

/** Quanto entrou em cada "pago parcialmente" que esta página já abriu ou guardou: o texto cifrado → o valor */
const ENTROU = new Map<string, number>();

/** Junta o extrato publicado, o que a equipe importou no site e as notas marcadas à mão */
export function usePagamentos<N extends NotaMinima>(base: { dados: PagamentosDados | null; estado: string }, lidas: N[]) {
  const daEquipe = usePagamentosDaEquipe();
  const [importado, setImportado] = useState<PagamentosDados | null>(null);
  const cofre = daEquipe.extrato?.cofre || '';
  useEffect(() => {
    let vivo = true;
    (async () => {
      // a chave da sessão pode chegar só depois que a primeira lista abre
      const chave = cofre ? await chaveDaSessao() : null;
      const d = chave ? await abrirJson<PagamentosDados>(deBase64(cofre), chave) : null;
      if (vivo) setImportado(d);
    })();
    return () => {
      vivo = false;
    };
  }, [cofre, base.estado]);
  // quanto entrou das notas pagas em parte, que a planilha da equipe guarda cifrado
  const [abertas, setAbertas] = useState(0);
  useEffect(() => {
    const fechadas = new Map([...daEquipe.notas].filter(([, m]) => m.cofre && !ENTROU.has(m.cofre)));
    if (!fechadas.size) return;
    let vivo = true;
    (async () => {
      const chave = await chaveDaSessao();
      if (!chave) return;
      const lidas = await abrirParciais(fechadas, (c: string) => abrirJson<{ recebido: number }>(deBase64(c), chave));
      for (const m of lidas.values() as Iterable<{ cofre: string; recebido?: number }>) if (m.recebido) ENTROU.set(m.cofre, m.recebido);
      if (vivo) setAbertas((n) => n + 1);
    })();
    return () => {
      vivo = false;
    };
  }, [daEquipe.notas, base.estado]);
  const marcas = useMemo(
    () => new Map([...daEquipe.notas].map(([k, m]) => [k, m.cofre && ENTROU.has(m.cofre) ? { ...m, recebido: ENTROU.get(m.cofre) } : m])),
    [daEquipe.notas, abertas],
  );
  const pagamentos = useMemo(() => montarPagamentos([base.dados, importado], marcas) as unknown as Pagamentos, [base.dados, importado, marcas]);
  // com o que a equipe disse de cada nota: cancelada, ou o empenho escrito à mão
  const notas = useMemo(
    () => comOQueAEquipeDisse([...lidas, ...(notasDoExtrato(pagamentos, lidas) as unknown as N[])], daEquipe) as N[],
    [pagamentos, lidas, daEquipe],
  );
  return { pagamentos, notas, daEquipe };
}

interface Contexto {
  pagamentos: Pagamentos | null;
  notas: Map<number, NotaMinima>;
  cobradas: CobrancasPorNota;
  hoje: string;
}
const PagamentosContexto = createContext<Contexto>({ pagamentos: null, notas: new Map(), cobradas: new Map(), hoje: '' });
/** Deixa o pagamento de cada nota à mão em qualquer tela da central */
export function ComPagamentos({
  pagamentos,
  notas,
  cobradas,
  children,
}: {
  pagamentos: Pagamentos;
  notas: NotaMinima[];
  cobradas: CobrancasPorNota;
  children: ReactNode;
}) {
  const valor = useMemo(() => ({ pagamentos, notas: new Map(notas.map((n) => [n.numero, n])), cobradas, hoje: hojeBrasilia() }), [pagamentos, notas, cobradas]);
  return <PagamentosContexto.Provider value={valor}>{children}</PagamentosContexto.Provider>;
}
/** Funções para perguntar o pagamento de uma nota ou de um pedido (pelas notas dele), com a última cobrança; null enquanto não há extrato */
export function useSituacaoPagamento() {
  const c = useContext(PagamentosContexto);
  return useMemo(() => {
    const comCobranca = (s: SituacaoPagamento | null, numeros: number[]) =>
      s && { ...s, cobranca: ultimaCobranca(numeros, c.cobradas) as CobrancaDaNota | null };
    return {
      temExtrato: !!c.pagamentos?.em,
      daNota: (numero: number) => comCobranca(situacaoDaNota(c.notas.get(numero), c.pagamentos as never, c.hoje) as SituacaoPagamento | null, [numero]),
      doPedido: (numeros: number[] = []) => comCobranca(situacaoDoPedido(numeros, c.notas, c.pagamentos as never, c.hoje) as SituacaoPagamento | null, numeros),
      cobrancasDe: (numero: number) => c.cobradas.get(numero) || [],
      nota: (numero: number) => c.notas.get(numero) || null,
    };
  }, [c]);
}

// ---------------------------------------------------------------- selo e filtro

const COR: Record<SituacaoPagamento['id'], string> = {
  pago: 'bg-emerald-50 text-emerald-800',
  aberto: 'bg-red-100 text-red-800',
  parte: 'bg-amber-100 text-amber-900',
  perda: 'bg-slate-200 text-slate-700',
  sem: 'bg-slate-100 text-slate-600',
};
/** "e-mail cobrando em 10/11/2026", que abre a conversa no Gmail, ou "cobrado em 10/11/2026", quando a equipe marcou no site */
function QuandoCobrou({ c, className = '' }: { c: CobrancaDaNota; className?: string }) {
  const texto = (
    <>
      {comoCobrou(c)} <span className="whitespace-nowrap">em {dataBR(c.dia)}</span>
    </>
  );
  if (!c.link) return <span className={`text-slate-700 ${className}`}>{texto}</span>;
  return (
    <a
      href={c.link}
      target="_blank"
      rel="noopener noreferrer"
      title={`Abrir a conversa no Gmail${c.resposta ? ` (o órgão respondeu em ${dataBR(c.resposta)})` : ''}`}
      className={`font-semibold text-[#0369B3] underline underline-offset-2 ${className}`}
    >
      {texto}
    </a>
  );
}

/** Pago, Não pago, Pago parcialmente, Perda ou Sem lançamento, com a data ou há quantos dias; embaixo, quando foi cobrada */
export function SeloPago({ s, vazio = '—', abrir }: { s: SituacaoPagamento | null; vazio?: string; /** clicar no selo abre a nota */ abrir?: () => void }) {
  if (!s) return <span className="text-slate-400">{vazio}</span>;
  // até 30 dias da nota ainda é o prazo comum: amarelo
  const cor = s.id === 'aberto' && !s.atrasada ? COR.parte : COR[s.id];
  const selo = `inline-block rounded-full px-2 py-0.5 text-xs font-bold ${cor}`;
  return (
    <span className="block whitespace-nowrap" title={s.id === 'sem' ? 'A nota não aparece no extrato do Conta Azul: cancelada, ou faltou lançar' : undefined}>
      {abrir ? (
        <button type="button" onClick={abrir} title="Abrir a nota" className={`${selo} cursor-pointer hover:underline underline-offset-2`}>
          {s.texto}
        </button>
      ) : (
        <span className={selo}>{s.texto}</span>
      )}
      {s.detalhe && s.id !== 'sem' && s.id !== 'perda' && <span className="block mt-0.5 text-xs text-slate-600 tabular-nums">{s.detalhe}</span>}
      {s.cobranca && <QuandoCobrou c={s.cobranca} className="block mt-0.5 max-w-[7.5rem] whitespace-normal text-xs leading-snug" />}
    </span>
  );
}

/** Na nota aberta: cada cobrança feita, com a resposta do órgão, e a marca de que cobrou hoje */
export function CobrancasDaNota({ n }: { n: { numero: number; orgao: string; municipio?: string } }) {
  const { daNota, cobrancasDe } = useSituacaoPagamento();
  const s = daNota(n.numero);
  const feitas = cobrancasDe(n.numero);
  // em aberto ou fora do extrato; paga e perda não se cobram
  const cobrar = !!s && (s.falta > 0 || s.id === 'sem') && !feitas.some((c) => c.dia === hojeBrasilia());
  if (!feitas.length && !cobrar) return null;
  return (
    <div className="py-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-slate-700">
      {feitas.length > 0 && (
        <ul>
          {feitas.map((c) => (
            <li key={`${c.dia}${c.link}`}>
              <QuandoCobrou c={c} className="first-letter:uppercase inline-block" />
              {c.por && ` por ${c.por}`}
              {c.resposta && ` · o órgão respondeu em ${dataBR(c.resposta)}`}
              {c.marca === 'nota' && (
                <>
                  {' · '}
                  <button type="button" onClick={() => marcarNotaCobrada(n, false)} className={elo}>
                    Desfazer
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {cobrar && (
        <button type="button" onClick={() => marcarNotaCobrada(n)} className={elo}>
          Cobrei hoje
        </button>
      )}
    </div>
  );
}

/** Na nota em aberto: o órgão pagou só uma parte. Quanto entrou vai cifrado para a planilha da equipe */
export function PagouParte({
  n,
  s,
  className = elo,
}: {
  n: { numero: number; orgao: string; municipio?: string; total: number };
  s: SituacaoPagamento;
  /** a aparência do botão */
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState('');
  const [dia, setDia] = useState(hojeBrasilia());
  const [erro, setErro] = useState('');
  const id = useId();
  const total = s.id === 'parte' ? s.falta + (s.recebido || 0) : s.falta || n.total;
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className={className}>
        {s.id === 'parte' ? 'Mudar quanto entrou' : 'Pago parcialmente'}
      </button>
    );
  const salvar = async () => {
    const recebido = lerValor(valor);
    if (!recebido) return setErro('Escreva quanto entrou, como 500,00.');
    if (!dia) return setErro('Escolha o dia em que entrou.');
    // entrou tudo: está paga
    if (recebido >= total - 0.005) return marcarNotaPaga(n, dia);
    const chave = await chaveDaSessao();
    if (!chave) return setErro('Entre no Privado de novo para guardar.');
    const cofre = paraBase64(await fecharJson({ recebido }, chave));
    ENTROU.set(cofre, recebido);
    marcarNotaPaga(n, dia, cofre);
    setAberto(false);
    setErro('');
  };
  const campo = 'px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums focus:outline-none focus:border-[#0478CA]';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
      className="basis-full flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-white p-3"
    >
      <label htmlFor={`${id}v`} className="font-semibold text-[#0F2053]">
        Quanto já entrou dos {moeda(total)}?
      </label>
      <input
        id={`${id}v`}
        value={valor}
        onChange={(e) => {
          setValor(e.target.value);
          setErro('');
        }}
        inputMode="decimal"
        placeholder="500,00"
        autoComplete="off"
        autoFocus
        className={`${campo} w-32`}
      />
      <label htmlFor={`${id}d`}>em</label>
      <input id={`${id}d`} type="date" value={dia} max={hojeBrasilia()} onChange={(e) => setDia(e.target.value)} className={campo} />
      <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-[#0478CA] hover:bg-[#03609F] text-white font-bold cursor-pointer">
        Salvar
      </button>
      <button type="button" onClick={() => setAberto(false)} className={elo}>
        Fechar
      </button>
      {erro && (
        <span role="alert" className="basis-full text-sm font-semibold text-red-700">
          {erro}
        </span>
      )}
    </form>
  );
}

const FILTROS: [string, string][] = [
  ['aberto', 'Não pago'],
  ['atrasada', `Não pago há mais de ${DIAS_PARA_PAGAR} dias`],
  ['cobrada', 'Não pago, já cobrado'],
  ['sem-cobrar', 'Não pago, sem cobrança'],
  ['parte', 'Pago parcialmente'],
  ['pago', 'Pago'],
  ['perda', 'Perda'],
  ['sem', 'Sem lançamento'],
];
/** O pagamento passa no filtro? "Não pago" inclui a parte que falta de uma nota paga em parte */
export function passaNoFiltro(s: SituacaoPagamento | null, filtro: string) {
  if (!filtro || !s) return !filtro;
  if (filtro === 'aberto') return s.falta > 0;
  if (filtro === 'atrasada') return s.falta > 0 && s.atrasada;
  if (filtro === 'cobrada') return s.falta > 0 && !!s.cobranca;
  if (filtro === 'sem-cobrar') return s.falta > 0 && !s.cobranca;
  return s.id === filtro;
}

export function FiltroPago({ valor, mudar, situacoes }: { valor: string; mudar: (v: string) => void; situacoes: (SituacaoPagamento | null)[] }) {
  return (
    <label>
      <span className="sr-only">Pago ou não pago</span>
      <select value={valor} onChange={(e) => mudar(e.target.value)} className={seletor}>
        <option value="">Pago e não pago</option>
        {FILTROS.map(([id, nome]) => (
          <option key={id} value={id}>
            {nome} ({situacoes.filter((s) => passaNoFiltro(s, id)).length})
          </option>
        ))}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------- importar o extrato

/** Lê o extrato do Conta Azul no próprio navegador e guarda, cifrado, para a equipe toda */
function ImportarExtrato({ pagamentos, base }: { pagamentos: Pagamentos; base: PagamentosDados | null }) {
  const [estado, setEstado] = useState<{ tipo: 'lendo' | 'ok' | 'erro'; texto: string } | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const ler = async (arquivos: File[]) => {
    if (!arquivos.length) return;
    setEstado({ tipo: 'lendo', texto: 'Lendo o extrato…' });
    try {
      const lidos = [];
      for (const a of arquivos) {
        const abas = await lerXlsxAbas(new Uint8Array(await a.arrayBuffer())).catch(() => []);
        const l = lerExtrato(abas);
        if (!l) throw new Error(`"${a.name}" não é o extrato financeiro do Conta Azul. Exporte o extrato em Excel e tente de novo.`);
        lidos.push(l);
      }
      const novo = juntarArquivos(lidos, new Date().toISOString()) as PagamentosDados;
      if (!novo.notas.length) throw new Error('Não achei nenhuma nota neste extrato.');
      const n = novidades(novo, pagamentos as never);
      const chave = await chaveDaSessao();
      if (!chave) throw new Error('Entre no Privado de novo para guardar o extrato.');
      // para a planilha da equipe vai só o que muda em relação ao extrato publicado
      const guardar = soOQueMudou(novo, montarPagamentos([base]) as never);
      guardarExtrato(novo.em, paraBase64(await fecharJson(guardar, chave)), `${novo.notas.length} notas`);
      setEstado({
        tipo: 'ok',
        texto: [
          `Extrato lido: ${plural(n.lidas, 'nota', 'notas')}.`,
          n.pagas.length
            ? `${plural(n.pagas.length, 'nota que estava em aberto foi paga', 'notas que estavam em aberto foram pagas')} (${moeda(n.valorPago)}).`
            : 'Nenhuma nota em aberto foi paga desde o anterior.',
          n.novas.length ? `${plural(n.novas.length, 'nota nova', 'notas novas')}: ${n.novas.join(', ')}.` : '',
          n.faltaram.length
            ? `Este arquivo não fala de ${plural(n.faltaram.length, 'nota que estava em aberto', 'notas que estavam em aberto')}: exporte também o que já foi recebido.`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      });
    } catch (e) {
      setEstado({ tipo: 'erro', texto: e instanceof Error && e.message ? e.message : 'Não deu para ler este arquivo.' });
    } finally {
      if (campo.current) campo.current.value = '';
    }
  };
  return (
    <div className="max-w-full">
      <label
        className={`${botao} border-2 border-[#0F2053] text-[#0F2053] hover:bg-[#0F2053] hover:text-white focus-within:ring-2 focus-within:ring-[#0478CA] ${estado?.tipo === 'lendo' ? 'opacity-60' : ''}`}
      >
        <Icon name="sheet" className="w-5 h-5" />
        {pagamentos.em ? 'Atualizar com o extrato' : 'Importar o extrato'}
        <input
          ref={campo}
          type="file"
          multiple
          accept=".xls,.xlsx"
          className="sr-only"
          disabled={estado?.tipo === 'lendo'}
          onChange={(e) => ler([...(e.target.files || [])])}
        />
      </label>
      {estado && (
        <p role="status" className={`mt-2 max-w-xl text-[15px] ${estado.tipo === 'erro' ? 'font-semibold text-red-800' : 'text-slate-700'}`}>
          {estado.texto}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Painel: a receber

const lista = (n: number[]) => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} e ${n.at(-1)}`);
/** "nota 40" ou "notas 40 e 51" */
const quais = (n: number[]) => `${n.length === 1 ? 'nota' : 'notas'} ${lista(n)}`;

/** O texto da cobrança de um órgão, para copiar ou abrir no Gmail, e a marca de quando foi cobrado */
function Cobranca({ g }: { g: GrupoACobrar }) {
  const inicial = useMemo(() => textoDaCobranca(g as never, nomeDoPedido as never) as string, [g]);
  const [texto, setTexto] = useState(inicial);
  const [aviso, setAviso] = useState('');
  const id = useId();
  useEffect(() => setTexto(inicial), [inicial]);
  const conversa = [...g.notas].reverse().find((l) => l.pedido?.email?.conversa)?.pedido?.email?.conversa;
  const assunto = `Notas fiscais em aberto: ${lista(g.notas.map((l) => l.numero))}`;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso('Texto copiado: é só colar no e-mail.');
    } catch {
      setAviso('O navegador não deixou copiar. Selecione o texto e copie.');
    }
  };
  return (
    <div className="mt-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
      <label htmlFor={id} className="block text-sm font-semibold text-slate-700">
        Texto da cobrança (leia e mude o que quiser)
      </label>
      <textarea
        id={id}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={Math.min(30, texto.split('\n').length + 2)}
        className="mt-1 w-full p-3 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-800"
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={copiar} className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
          Copiar o texto
        </button>
        <a
          href={`https://mail.google.com/mail/?view=cm&fs=1&authuser=contato@agilcm.com.br&su=${encodeURIComponent(assunto)}&body=${encodeURIComponent(texto)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={elo}
        >
          Abrir um e-mail novo
        </a>
        {conversa && (
          <a href={`https://mail.google.com/mail/u/0/#all/${conversa}`} target="_blank" rel="noopener noreferrer" className={elo}>
            Último e-mail deste órgão
          </a>
        )}
        <button
          type="button"
          onClick={() =>
            marcarCobranca(
              g,
              g.notas.map((l) => l.numero),
            )
          }
          className={elo}
        >
          Marcar que cobrei hoje
        </button>
      </div>
      {aviso && (
        <p role="status" className="mt-2 text-[15px] text-slate-700">
          {aviso}
        </p>
      )}
    </div>
  );
}

function Grupo({
  g,
  cobradas,
  marcado,
  verPedido,
  verNota,
  pagar,
}: {
  g: GrupoACobrar;
  cobradas: CobrancasPorNota;
  /** a equipe marcou no site que cobrou este órgão */
  marcado: boolean;
  verPedido: (id: string) => void;
  verNota: (numero: number) => void;
  pagar: (l: LinhaAReceber) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [escrever, setEscrever] = useState(false);
  // a cobrança vale para as notas dela: nota nova depois ainda não foi cobrada
  const { feitas, faltam } = useMemo(
    () =>
      cobrancasDoGrupo(
        g.notas.map((l) => l.numero),
        cobradas,
      ) as { feitas: (CobrancaDaNota & { notas: number[] })[]; faltam: number[] },
    [g, cobradas],
  );
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="min-w-[15rem] flex-1">
          <button
            type="button"
            onClick={() => setAberto((v) => !v)}
            aria-expanded={aberto}
            className="text-left text-[16px] font-bold text-[#0F2053] cursor-pointer hover:text-[#0369B3]"
          >
            <span aria-hidden="true" className="inline-block w-4 text-slate-400">
              {aberto ? '▾' : '▸'}
            </span>
            {g.orgao}
          </button>
          <span className="block pl-4 text-sm text-slate-600">
            {plural(g.notas.length, 'nota', 'notas')} ·{' '}
            <strong className={g.atrasadas ? 'text-red-700' : 'text-amber-900'}>
              {g.notas.length === 1 ? 'há' : 'a mais antiga há'} {plural(g.dias, 'dia', 'dias')}
            </strong>
            {g.costuma && <> · costuma pagar {g.costuma.dias ? `em ${plural(g.costuma.dias, 'dia', 'dias')}` : 'no mesmo dia'}</>}
          </span>
          {feitas.length > 0 && (
            <span className="block pl-4 text-sm text-slate-700">
              {feitas.map((c) => (
                <span key={`${c.dia}${c.link}`} className="block">
                  <QuandoCobrou c={c} className="first-letter:uppercase inline-block" />
                  {c.por && ` por ${c.por}`}
                  {g.notas.length > 1 && `: ${c.notas.length === g.notas.length ? 'todas as notas' : quais(c.notas)}`}
                  {c.resposta && ` · respondeu em ${dataBR(c.resposta)}`}
                </span>
              ))}
              {faltam.length > 0 && <span className="block">Ainda sem cobrança: {quais(faltam)}</span>}
              {marcado && (
                <button type="button" onClick={() => marcarCobranca(g, [])} className={elo}>
                  Desfazer a marca
                </button>
              )}
            </span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <strong className="text-lg tabular-nums text-[#0F2053]">{moeda(g.valor)}</strong>
          <button type="button" onClick={() => setEscrever((v) => !v)} aria-expanded={escrever} className={`text-sm ${elo}`}>
            {escrever ? 'Fechar a cobrança' : 'Escrever a cobrança'}
          </button>
        </span>
      </div>
      {escrever && <Cobranca g={g} />}
      {aberto && (
        <ul className="mt-2 ml-4 divide-y divide-slate-100 border-t border-slate-100">
          {g.notas.map((l) => (
            <LinhaDaNota key={l.numero} l={l} verPedido={verPedido} verNota={verNota} pagar={pagar} />
          ))}
        </ul>
      )}
    </li>
  );
}

function LinhaDaNota({
  l,
  verPedido,
  verNota,
  pagar,
  comOrgao,
}: {
  l: LinhaAReceber;
  verPedido: (id: string) => void;
  verNota: (numero: number) => void;
  pagar: (l: LinhaAReceber) => void;
  comOrgao?: boolean;
}) {
  const { cobrancasDe, daNota } = useSituacaoPagamento();
  const cobranca = cobrancasDe(l.numero)[0];
  const s = daNota(l.numero);
  const aNota = { numero: l.numero, orgao: l.orgao, municipio: l.nota.municipio };
  return (
    <li className="py-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-[15px]">
      <span className="min-w-[14rem] flex-1">
        <button type="button" onClick={() => verNota(l.numero)} title="Abrir a nota" className={elo}>
          Nota {l.numero}
        </button>{' '}
        <ArquivoDaNota n={l.nota} className="align-middle" />
        {l.pedido && (
          <>
            {' · '}
            <button type="button" onClick={() => verPedido(l.pedido!.id)} className={elo}>
              {nomeDoPedido(l.pedido)}
            </button>
          </>
        )}
        {comOrgao && ` · ${l.orgao}`}
        <span className="block text-sm text-slate-600">
          emitida em {dataBR(l.emissao)}, {l.dias ? `há ${plural(l.dias, 'dia', 'dias')}` : 'hoje'}
          {s?.id === 'parte' && !!s.recebido && (
            <>
              {' · '}
              <strong className="text-amber-900">
                pago parcialmente: entraram {moeda(s.recebido)}
                {s.pagoEm ? ` em ${dataBR(s.pagoEm)}` : ''}
              </strong>
            </>
          )}
          {cobranca && (
            <>
              {' · '}
              <QuandoCobrou c={cobranca} />
              {cobranca.marca === 'nota' && (
                <>
                  {' · '}
                  <button type="button" onClick={() => marcarNotaCobrada(aNota, false)} className={elo}>
                    Desfazer
                  </button>
                </>
              )}
            </>
          )}
        </span>
        {l.porque && (
          <span className="block text-sm text-slate-700">
            {l.recado && <strong>{dataBR(l.recado.data)}: </strong>}
            {l.porque.charAt(0).toUpperCase() + l.porque.slice(1)}
            {l.recado || l.porque.endsWith('.') ? '' : '.'}
          </span>
        )}
      </span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="tabular-nums font-bold text-[#0F2053]">{moeda(l.valor)}</span>
        {cobranca?.dia !== hojeBrasilia() && (
          <button type="button" onClick={() => marcarNotaCobrada(aNota)} className={`text-sm whitespace-nowrap ${elo}`}>
            Cobrei hoje
          </button>
        )}
        <button type="button" onClick={() => pagar(l)} className={`text-sm whitespace-nowrap ${elo}`}>
          Marcar como paga
        </button>
        {s && s.falta > 0 && (
          <PagouParte
            n={{ numero: l.numero, orgao: l.orgao, municipio: l.nota.municipio, total: l.nota.total }}
            s={s}
            className={`text-sm whitespace-nowrap ${elo}`}
          />
        )}
      </div>
    </li>
  );
}

/** O que está em aberto mas não é só cobrar: uma linha com o total, que abre a lista */
function Dobra({ titulo, valor, texto, children }: { titulo: string; valor: number; texto: string; children: ReactNode }) {
  const [aberta, setAberta] = useState(false);
  return (
    <div className="mt-3 p-4 rounded-2xl bg-amber-50 border border-amber-200">
      <button type="button" onClick={() => setAberta((v) => !v)} aria-expanded={aberta} className="w-full text-left cursor-pointer">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
          <strong className="text-[15px] text-amber-950">
            <span aria-hidden="true" className="inline-block w-4 text-amber-700">
              {aberta ? '▾' : '▸'}
            </span>
            {titulo}
          </strong>
          <strong className="tabular-nums text-amber-950">{moeda(valor)}</strong>
        </span>
        <span className="block pl-4 text-sm text-amber-950">{texto}</span>
      </button>
      {aberta && <ul className="mt-2 ml-4 divide-y divide-amber-200/70">{children}</ul>}
    </div>
  );
}

/** Painel: quanto falta receber, de quem cobrar e o que resolver antes */
export function AReceber({
  r,
  pagamentos,
  base,
  semLancamento,
  cobradas,
  marcas,
  emails,
  soltas,
  verPedido,
  verNota,
  verNotas,
}: {
  r: AReceberDados;
  pagamentos: Pagamentos;
  base: PagamentosDados | null;
  /** notas que valem e não estão no extrato; porque vazio: a central não achou explicação */
  semLancamento: { nota: NotaMinima; porque: string }[];
  cobradas: CobrancasPorNota;
  /** o que a equipe marcou no site, por CNPJ */
  marcas: PagamentosDaEquipe['cobrancas'];
  /** os e-mails de cobrança lidos: até que dia, ou a rotina do leitor */
  emails: CobrancasDados | null;
  soltas: CobrancaSolta[];
  verPedido: (id: string) => void;
  verNota: (numero: number) => void;
  verNotas: (filtro: string) => void;
}) {
  const [paga, setPaga] = useState<LinhaAReceber | null>(null);
  const semExplicacao = semLancamento.filter((x) => !x.porque);
  const paraTras = r.cobrar.flatMap((g) => g.notas).filter((l) => l.irmas.length);
  const pagar = (l: LinhaAReceber) => {
    marcarNotaPaga({ numero: l.numero, orgao: l.orgao, municipio: l.nota.municipio }, hojeBrasilia());
    setPaga(l);
  };
  return (
    <div className={cartao} id="a-receber">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-xl font-bold font-display text-[#0F2053]">
            A receber{' '}
            {pagamentos.em && (
              <span className="font-semibold text-slate-500">
                · {moeda(r.total)} em {plural(r.notas, 'nota', 'notas')}
              </span>
            )}
          </h2>
          <p className="mt-1 text-[15px] text-slate-600">
            {pagamentos.em
              ? `Pelo extrato do Conta Azul de ${dataBR(pagamentos.em)}. Entrou um pagamento? Marque a nota como paga, ou como “Pago parcialmente” se veio só uma parte, ou traga o extrato novo (o recebido e o em aberto juntos).`
              : 'Exporte o extrato financeiro do Conta Azul em Excel e traga para cá: a central mostra o que foi pago e quem cobrar.'}
          </p>
        </div>
        <ImportarExtrato pagamentos={pagamentos} base={base} />
      </div>
      {paga && (
        <p role="status" className="mt-3 text-[15px] text-slate-700">
          Nota {paga.numero} ({moeda(paga.valor)}) marcada como paga hoje. Dê baixa também no Conta Azul.{' '}
          <button
            type="button"
            onClick={() => {
              marcarNotaPaga({ numero: paga.numero, orgao: paga.orgao }, '');
              setPaga(null);
            }}
            className={elo}
          >
            Desfazer
          </button>
        </p>
      )}
      {r.cobrar.length > 0 && (
        <>
          <h3 className="mt-4 font-bold text-[#0F2053]">
            Para cobrar <span className="font-semibold text-slate-500">· {moeda(r.valorCobrar)}</span>
          </h3>
          {emails && (
            <p className="text-sm text-slate-600">
              {emails.rotina
                ? `Mandou e-mail cobrando? O leitor de e-mails anota sozinho, ${emails.rotina}. Foi por telefone ou WhatsApp?`
                : `E-mails de cobrança lidos até ${dataBR(emails.lidoAte)}. Cobrou depois, ou por telefone?`}{' '}
              Marque “Cobrei hoje” na nota: a data aparece para a equipe toda.
            </p>
          )}
          {paraTras.length > 0 && (
            <p className="mt-2 text-[15px] text-slate-800">
              <strong className="text-[#0F2053]">
                {paraTras.length === 1 ? 'Uma ficou para trás' : `${paraTras.length} ficaram para trás`} ({moeda(soma(paraTras, (l) => l.valor))})
              </strong>
              : o pedido foi entregue em partes e as outras notas dele já foram pagas. {paraTras.length === 1 ? 'É a nota' : 'São as notas'}{' '}
              {paraTras.map((l, i) => (
                <span key={l.numero}>
                  {i > 0 && (i === paraTras.length - 1 ? ' e ' : ', ')}
                  <button type="button" onClick={() => verNota(l.numero)} title="Abrir a nota" className={elo}>
                    {l.numero}
                  </button>
                </span>
              ))}
              .
            </p>
          )}
          <ul className="divide-y divide-slate-100">
            {r.cobrar.map((g) => (
              <Grupo key={g.cnpj} g={g} cobradas={cobradas} marcado={marcas.has(g.cnpj)} verPedido={verPedido} verNota={verNota} pagar={pagar} />
            ))}
          </ul>
        </>
      )}
      {pagamentos.em && !r.notas && <p className="mt-3 font-semibold text-emerald-700">Tudo recebido.</p>}
      {soltas.length > 0 && (
        <ul className="mt-3 text-[15px] text-slate-700">
          {soltas.map((c) => (
            <li key={`${c.dia}${c.link}`}>
              {c.link ? (
                <a href={c.link} target="_blank" rel="noopener noreferrer" className={elo}>
                  E-mail cobrando em {dataBR(c.dia)}
                </a>
              ) : (
                `E-mail cobrando em ${dataBR(c.dia)}`
              )}
              {c.orgao && ` (${c.orgao})`}:{' '}
              {c.pagas.length
                ? `${quais(c.pagas)} já ${c.pagas.length === 1 ? 'estava paga' : 'estavam pagas'}.`
                : 'não achei de qual nota em aberto ele fala. Veja o e-mail e marque “Cobrei hoje” na nota certa.'}
            </li>
          ))}
        </ul>
      )}
      {r.entrega.length > 0 && (
        <Dobra
          titulo={`Resolver a entrega antes de cobrar · ${plural(r.entrega.length, 'nota', 'notas')}`}
          valor={soma(r.entrega, (l) => l.valor)}
          texto="O órgão reclamou da entrega depois da nota: resolva com ele primeiro."
        >
          {r.entrega.map((l) => (
            <LinhaDaNota key={l.numero} l={l} verPedido={verPedido} verNota={verNota} pagar={pagar} comOrgao />
          ))}
        </Dobra>
      )}
      {r.conferir.length > 0 && (
        <Dobra
          titulo={`Conferir antes de cobrar · ${plural(r.conferir.length, 'nota', 'notas')}`}
          valor={soma(r.conferir, (l) => l.valor)}
          texto="O pedido foi cancelado ou já está em outra nota: talvez nem seja para receber."
        >
          {r.conferir.map((l) => (
            <LinhaDaNota key={l.numero} l={l} verPedido={verPedido} verNota={verNota} pagar={pagar} comOrgao />
          ))}
        </Dobra>
      )}
      {r.semNota.length > 0 && (
        <p className="mt-3 text-[15px] text-slate-700">
          {r.semNota.map((v) => (
            <span key={v.venda} className="block">
              <strong className="text-[#0F2053]">
                Venda {v.venda} do Conta Azul está sem nota ({moeda(v.valor)}, {v.orgao}).
              </strong>{' '}
              {v.pedido ? (
                <>
                  É o valor da{' '}
                  <button type="button" onClick={() => verPedido(v.pedido!.id)} className={elo}>
                    {nomeDoPedido(v.pedido)}
                  </button>
                  , que também está sem nota: falta emitir?
                </>
              ) : (
                'Falta emitir?'
              )}
            </span>
          ))}
        </p>
      )}
      {semExplicacao.length > 0 && (
        <p className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-[15px] text-slate-800">
          <strong className="text-red-800">
            {plural(semExplicacao.length, 'nota não está', 'notas não estão')} no extrato, nem{' '}
            {semExplicacao.length === 1 ? 'paga nem em aberto' : 'pagas nem em aberto'} ({moeda(soma(semExplicacao, (x) => x.nota.total))})
          </strong>
          : {lista(semExplicacao.map((x) => x.nota.numero))}. Pode ter faltado lançar no Conta Azul, e cobrar.{' '}
          <button type="button" onClick={() => verNotas('sem')} className={elo}>
            Conferir
          </button>
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Relatórios: quem paga em dia

/** Por órgão: quanto faturou, quanto entrou, quanto falta, e em quantos dias ele costuma pagar */
export function QuemPaga({
  notas,
  pagamentos,
  valem,
  nomes,
}: {
  notas: NotaMinima[];
  pagamentos: Pagamentos;
  valem: (n: NotaMinima) => boolean;
  nomes: Map<string, string>;
}) {
  const [ano, setAno] = useState('');
  const anos = useMemo(() => [...new Set(notas.map((n) => String(n.emissao || '').slice(0, 4)).filter(Boolean))].sort().reverse(), [notas]);
  const linhas = useMemo(() => {
    const hoje = hojeBrasilia();
    const doAno = notas.filter((n) => valem(n) && (!ano || String(n.emissao || '').startsWith(ano)));
    const prazo = prazoDePagamento(doAno, pagamentos as never) as Map<string, { dias: number; notas: number }>;
    const por = new Map<
      string,
      { orgao: string; notas: number; faturado: number; recebido: number; falta: number; perda: number; sem: number; dias: number }
    >();
    for (const n of doAno) {
      const k = n.cnpj.replace(/\D/g, '');
      const s = situacaoDaNota(n, pagamentos as never, hoje) as SituacaoPagamento | null;
      const x = por.get(k) || { orgao: nomes.get(k) || n.orgao, notas: 0, faturado: 0, recebido: 0, falta: 0, perda: 0, sem: 0, dias: 0 };
      x.notas++;
      x.faturado += n.total;
      if (s?.id === 'pago' || s?.id === 'parte') x.recebido += n.total - s.falta;
      if (s?.id === 'perda') x.perda += n.total;
      if (s?.id === 'sem') x.sem += n.total;
      if (s?.falta) Object.assign(x, { falta: x.falta + s.falta, dias: Math.max(x.dias, s.dias ?? 0) });
      por.set(k, x);
    }
    return [...por].map(([cnpj, x]) => ({ cnpj, ...x, prazo: prazo.get(cnpj) || null })).sort((a, b) => b.falta - a.falta || b.faturado - a.faturado);
  }, [notas, pagamentos, valem, nomes, ano]);
  if (!pagamentos.em) return null;
  const total = (k: 'notas' | 'faturado' | 'recebido' | 'falta' | 'perda' | 'sem') => soma(linhas, (l) => l[k]);
  const excel = () =>
    baixarXlsx(`quem-paga-${ano || 'todos-os-anos'}.xlsx`, [
      {
        nome: 'Quem paga',
        colunas: [
          { titulo: 'Órgão', largura: 46 },
          { titulo: 'CNPJ', largura: 20 },
          { titulo: 'Notas', largura: 9 },
          { titulo: 'Faturado', largura: 16, tipo: 'moeda' },
          { titulo: 'Recebido', largura: 16, tipo: 'moeda' },
          { titulo: 'Falta receber', largura: 16, tipo: 'moeda' },
          { titulo: 'Perda', largura: 14, tipo: 'moeda' },
          { titulo: 'Sem lançamento no Conta Azul', largura: 28, tipo: 'moeda' },
          { titulo: 'Costuma pagar em (dias)', largura: 24 },
          { titulo: 'Mais antiga em aberto (dias)', largura: 28 },
        ],
        linhas: linhas.map((l) => [l.orgao, l.cnpj, l.notas, l.faturado, l.recebido, l.falta, l.perda, l.sem, l.prazo?.dias ?? '', l.falta ? l.dias : '']),
      },
    ] as never);
  return (
    <section aria-label="Quem paga em dia" className={`${cartao} mb-6`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-xl font-bold font-display text-[#0F2053]">Quem paga em dia</h2>
          <p className="mt-1 text-[15px] text-slate-600">
            Por órgão, pelo extrato do Conta Azul de {dataBR(pagamentos.em)}. "Costuma pagar em" é a mediana de dias entre a nota e o recebimento, nos órgãos
            com três notas pagas ou mais.
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-3">
          <label>
            <span className="sr-only">Ano da nota</span>
            <select value={ano} onChange={(e) => setAno(e.target.value)} className={seletor}>
              <option value="">Todos os anos</option>
              {anos.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={excel} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}>
            Baixar em Excel
          </button>
        </span>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[62rem] text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-3 font-semibold">Órgão</th>
              <th className="py-2 pr-3 font-semibold text-right">Notas</th>
              <th className="py-2 pr-3 font-semibold text-right">Faturado</th>
              <th className="py-2 pr-3 font-semibold text-right">Recebido</th>
              <th className="py-2 pr-3 font-semibold text-right">Falta receber</th>
              <th className="py-2 pr-3 font-semibold text-right">Perda</th>
              <th className="py-2 pr-3 font-semibold text-right" title="Notas emitidas que não aparecem no extrato: canceladas, ou faltou lançar no Conta Azul">
                Sem lançamento
              </th>
              <th className="py-2 font-semibold text-right">Costuma pagar em</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.cnpj} className="border-b border-slate-100 align-top">
                <td className="py-2 pr-3 min-w-[14rem]">{l.orgao}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{l.notas}</td>
                <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(l.faturado)}</td>
                <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(l.recebido)}</td>
                <td className={`py-2 pr-3 text-right tabular-nums whitespace-nowrap ${l.falta ? 'font-bold text-red-700' : 'text-slate-400'}`}>
                  {l.falta ? moeda(l.falta) : '—'}
                  {l.falta > 0 && <span className="block text-xs font-normal text-slate-600">{`há ${plural(l.dias, 'dia', 'dias')}`}</span>}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{l.perda ? moeda(l.perda) : <span className="text-slate-400">—</span>}</td>
                <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{l.sem ? moeda(l.sem) : <span className="text-slate-400">—</span>}</td>
                <td className="py-2 text-right tabular-nums whitespace-nowrap">
                  {l.prazo ? (
                    <strong className={l.prazo.dias > DIAS_PARA_PAGAR ? 'text-amber-900' : 'text-emerald-800'}>
                      {l.prazo.dias ? plural(l.prazo.dias, 'dia', 'dias') : 'no mesmo dia'}
                    </strong>
                  ) : (
                    <span className="text-slate-400">poucas notas</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold text-[#0F2053]">
              <td className="py-2 pr-3">{plural(linhas.length, 'órgão', 'órgãos')}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{total('notas')}</td>
              <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(total('faturado'))}</td>
              <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(total('recebido'))}</td>
              <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(total('falta'))}</td>
              <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(total('perda'))}</td>
              <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{moeda(total('sem'))}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
