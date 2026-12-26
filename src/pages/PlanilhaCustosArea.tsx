// Planilha de custos (/privado/#planilha-de-custos): importa o termo de referência (PDF, Word ou Excel), mostra os
// itens para conferir e gera a planilha de cotação no molde da Ágil (link do produto, valor de compra e as contas),
// com o número do pregão no nome. O que já foi pesquisado entra sozinho, pela pesquisa mais recente, com o login do
// Privado (OndeComprar.tsx, usePesquisas); com o Google conectado, entra também o que mudou nas planilhas depois da
// lista publicada. A planilha vai para o Google Drive (PLANILHAS PARA LICITAÇÕES › cloud, pelo login Google de quem tem
// acesso à pasta) ou sai em Excel; o que falta preencher sai em amarelo. O termo é lido no navegador. Quando o pregão é
// ganho e o pedido chega, o link salvo aparece no pedido, em Licitações Ágil.
// O trabalho em andamento fica guardado na aba (sessionStorage): dá para abrir outra área e voltar.
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Container, Icon } from '../components/ui.tsx';
import { PASTA_COTACOES_NOME, PASTA_PLANILHAS_ID } from '../data/privadoConfig.ts';
import { ROUTES } from '../lib/routes.ts';
import type { Pesquisa } from '../lib/privado/cotacao.ts';
import { conectado, enviarComoPlanilhaGoogle, pastaFilha } from '../lib/privado/drive.ts';
import { garantirGoogle } from '../lib/privado/googleLogin.ts';
import { lerTermo, type DadosPregao, type ItemTermo } from '../lib/privado/lerTermo.ts';
import { buscaDoProduto, contaDaCompra, indexarPesquisas, lojaDoLink, pesquisaDoItem, quandoPesquisou } from '../lib/privado/ondeComprar.js';
import { criarPlanilhaCustos, nomePlanilha } from '../lib/privado/planilhaCustos.js';
import { dataBR } from '../lib/privado/relatorios.js';
import { avisosDosItens, numBr } from '../lib/privado/termoItens.js';
import { usePesquisas } from './OndeComprar.tsx';

interface Linha extends ItemTermo {
  id: number;
  /** pesquisa que entra na planilha (link, marca e valor de compra) */
  base: Pesquisa | null;
  /** a pesquisa é da mesma descrição (senão, de uma quase igual ou da que a pessoa escolheu) */
  igual?: boolean;
  /** outras pesquisas do mesmo item ou de um parecido, para a pessoa decidir */
  parecidas: Pesquisa[];
  /** a pessoa escolheu ("usar este", "não usar"): a busca automática não mexe mais */
  decidido?: boolean;
}

type Filtro = 'todos' | 'falta' | 'pesquisado' | 'parecido' | 'lucro' | 'semqtd';
type Dados = DadosPregao & { idPortal: string };
type Campo = keyof Dados;

const moeda = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const numTexto = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }));
const valorTexto = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const botao = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const primario = `${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`;
const secundario = `${botao} border-2 border-slate-200 bg-white text-[#0F2053] hover:border-[#0478CA]`;
const card = 'p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm';
const campo = 'w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-[#0478CA] outline-none text-[15px] bg-white';
// célula da tabela com cara de texto: a borda aparece ao passar o mouse e ao editar
const celula =
  'w-full px-2 py-1 rounded-md border border-transparent hover:border-slate-200 focus:border-[#0478CA] focus:bg-white outline-none text-sm bg-transparent';
const VAZIO: Dados = { orgao: '', pregao: '', processo: '', data: '', idPortal: '' };
const GUARDA = 'agilcm:planilha-de-custos';

let proximoId = 1;
const comId = (it: ItemTermo): Linha => ({ ...it, id: proximoId++, base: null, parecidas: [] });
const situacao = (it: Linha): 'pesquisado' | 'parecido' | 'falta' => (it.base ? 'pesquisado' : it.parecidas.length ? 'parecido' : 'falta');
/** Planilha de itens exportada do portal ("123456_1700000000.xlsx"): o número da frente é o ID do pregão lá */
const idDoArquivo = (nome: string) => nome.match(/^(\d{5,6})_\d{9,}/)?.[1] || '';
/** Pesquisa de mais de seis meses: o link ajuda, mas o preço deve ter mudado */
const antiga = (q: Pesquisa) => !!q.data && Date.now() - Date.parse(q.data) > 183 * 864e5;
const conferir = (q: Pesquisa) => (antiga(q) ? 'pesquisa antiga: confira o preço' : q.ate ? 'a planilha não diz a data: confira o preço' : '');
/** Vendendo pelo valor de referência, quanto sobra com a compra pesquisada (20% de despesas e 6% de imposto) */
const margemNaReferencia = (it: Linha) => contaDaCompra(it.valorUnit, it.base?.compra)?.margem ?? null;

/** A pesquisa mais recente de cada item: a mesma descrição entra na planilha, a parecida fica para a pessoa decidir. */
const comPesquisas = (lista: Linha[], indice: any[]): Linha[] =>
  lista.map((it) => {
    if (it.decidido) return it;
    const r = pesquisaDoItem(it.descricao, indice, it.unidade) as { usar: Pesquisa | null; igual: boolean; parecidas: Pesquisa[] };
    return { ...it, base: r.usar, igual: r.igual, parecidas: r.parecidas };
  });

/** Trabalho guardado na aba (volta quando a pessoa abre outra área e retorna). */
function guardado(): any {
  try {
    const g = JSON.parse(sessionStorage.getItem(GUARDA) || 'null');
    if (g?.itens?.length) {
      proximoId = Math.max(proximoId, ...g.itens.map((i: Linha) => i.id + 1));
      g.itens = g.itens.map((i: Linha) => ({ ...i, parecidas: i.parecidas || [] }));
    }
    return g;
  } catch {
    return null;
  }
}

export default function PlanilhaCustosArea() {
  const g = useMemo(guardado, []);
  const entrada = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<string>(g?.arquivo || '');
  const [lendo, setLendo] = useState('');
  const [erro, setErro] = useState('');
  const [lido, setLido] = useState<{ origem: string; onde: string; achados: number } | null>(g?.lido || null);
  const [avisosLeitura, setAvisosLeitura] = useState<string[]>(g?.avisosLeitura || []);
  const [itens, setItens] = useState<Linha[]>(g?.itens || []);
  const [dados, setDados] = useState<Dados>({ ...VAZIO, ...g?.dados });
  const [doTermo, setDoTermo] = useState<Partial<Record<Campo, boolean>>>(g?.doTermo || {});
  const [nomeLivre, setNomeLivre] = useState<string | null>(g?.nomeLivre ?? null);
  const [editandoNome, setEditandoNome] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const pesquisas = usePesquisas();
  const temPesquisas = pesquisas.pronto && pesquisas.abas.length > 0;
  // a leitura do termo demora: na hora de procurar, vale a lista que já tiver aberto enquanto isso
  const agora = useRef({ pesquisas, temPesquisas });
  agora.current = { pesquisas, temPesquisas };
  const [criado, setCriado] = useState<{ nome: string; link: string } | null>(g?.criado || null);
  const [aviso, setAviso] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');

  const nomeSugerido = nomePlanilha(dados);
  const nome = (nomeLivre ?? nomeSugerido).trim();
  const total = useMemo(() => itens.reduce((s, it) => s + (it.valorUnit != null && it.quantidade != null ? it.valorUnit * it.quantidade : 0), 0), [itens]);
  const avisos = useMemo(() => (itens.length ? avisosDosItens(itens) : []), [itens]);
  const lotes = useMemo(() => new Set(itens.map((i) => i.lote).filter(Boolean)).size, [itens]);
  const comMarca = useMemo(() => itens.some((i) => i.marcaRef), [itens]);
  const contagem = useMemo(
    () => ({
      todos: itens.length,
      pesquisado: itens.filter((i) => situacao(i) === 'pesquisado').length,
      parecido: itens.filter((i) => situacao(i) === 'parecido').length,
      falta: itens.filter((i) => situacao(i) === 'falta').length,
      lucro: itens.filter((i) => (margemNaReferencia(i) ?? -1) >= 0.1).length,
      semqtd: itens.filter((i) => i.quantidade == null).length,
      link: itens.filter((i) => i.base?.link).length,
      valor: itens.filter((i) => i.base?.compra != null).length,
    }),
    [itens],
  );
  const visiveis = useMemo(
    () =>
      itens.filter(
        (i) =>
          filtro === 'todos' ||
          (filtro === 'semqtd' ? i.quantidade == null : filtro === 'lucro' ? (margemNaReferencia(i) ?? -1) >= 0.1 : temPesquisas && situacao(i) === filtro),
      ),
    [itens, filtro, temPesquisas],
  );
  const etapa = criado ? 3 : itens.length ? 2 : 1;

  // guarda o trabalho na aba e avisa antes de fechar com a planilha ainda não criada
  useEffect(() => {
    try {
      if (!itens.length && !arquivo) sessionStorage.removeItem(GUARDA);
      else sessionStorage.setItem(GUARDA, JSON.stringify({ arquivo, lido, avisosLeitura, itens, dados, doTermo, nomeLivre, criado }));
    } catch {
      /* sem espaço na aba: segue sem guardar */
    }
  }, [arquivo, lido, avisosLeitura, itens, dados, doTermo, nomeLivre, criado]);
  useEffect(() => {
    if (!itens.length || criado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [itens.length, criado]);

  // a lista do que já foi pesquisado abriu, ou mudou (leu o Drive): procura de novo nos itens que a pessoa não decidiu
  useEffect(() => {
    if (temPesquisas) setItens((xs) => (xs.length ? comPesquisas(xs, pesquisas.indice()) : xs));
  }, [temPesquisas, pesquisas.indice]);

  /** Lê no Google o que mudou nas planilhas e devolve a lista com as pesquisas em dia. */
  const lerDoGoogle = async (lista: Linha[]): Promise<Linha[]> => comPesquisas(lista, indexarPesquisas(await pesquisas.atualizar()));

  const importar = async (f: File) => {
    setErro('');
    setAviso('');
    setCriado(null);
    setFiltro('todos');
    setArquivo(f.name);
    setLendo('Abrindo o arquivo');
    try {
      const r = await lerTermo(f, setLendo);
      const lista = r.itens.map(comId);
      setItens(agora.current.temPesquisas ? comPesquisas(lista, agora.current.pesquisas.indice()) : lista);
      setAvisosLeitura(r.avisos.filter((a) => /escaneado/.test(a)));
      setLido({ origem: r.origem, onde: r.onde, achados: r.itens.length });
      // o que veio do termo preenche o que ainda está vazio (e fica marcado "do termo" para conferir)
      const veio: Partial<Record<Campo, boolean>> = {};
      const novos = { ...dados };
      const achados: Dados = { ...r.dados, idPortal: idDoArquivo(f.name) };
      for (const k of Object.keys(VAZIO) as Campo[])
        if (!novos[k] && achados[k]) {
          novos[k] = achados[k];
          veio[k] = true;
        }
      setDados(novos);
      setDoTermo(veio);
      setLendo('');
      // Google já conectado nesta aba: lê também o que mudou nas planilhas desde a última leitura (sem janela de login)
      if (lista.length && conectado()) agora.current.pesquisas.atualizar().catch(() => {});
    } catch (e) {
      setErro((e as Error).message || 'Não consegui ler o arquivo.');
      setItens([]);
      setLido(null);
    } finally {
      setLendo('');
    }
  };

  const recomecar = () => {
    setArquivo('');
    setItens([]);
    setLido(null);
    setAvisosLeitura([]);
    setDados(VAZIO);
    setDoTermo({});
    setNomeLivre(null);
    setEditandoNome(false);
    setCriado(null);
    setErro('');
    setAviso('');
    setFiltro('todos');
    if (entrada.current) entrada.current.value = '';
  };

  const proximo = () => {
    recomecar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => entrada.current?.click(), 300);
  };

  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setArrastando(false);
    const f = e.dataTransfer.files?.[0];
    if (f) importar(f);
  };

  const mudarDado = (k: Campo, v: string) => {
    setDados({ ...dados, [k]: v });
    setDoTermo({ ...doTermo, [k]: false });
  };
  const mudar = (id: number, c: keyof Linha, valor: string) =>
    setItens((xs) =>
      xs.map((it) => {
        if (it.id !== id) return it;
        if (c === 'quantidade' || c === 'valorUnit') return { ...it, [c]: numBr(valor) };
        return { ...it, [c]: valor };
      }),
    );
  const remover = (id: number) => setItens((xs) => xs.filter((it) => it.id !== id));
  const adicionar = () => {
    const ult = itens[itens.length - 1];
    const n = ult && /^\d+$/.test(ult.numero) ? String(Number(ult.numero) + 1) : String(itens.length + 1);
    setFiltro('todos');
    setItens((xs) => [
      ...xs,
      comId({
        lote: ult?.lote || '',
        loteNome: ult?.loteNome || '',
        numero: n,
        descricao: '',
        unidade: 'UN',
        quantidade: null,
        valorUnit: null,
        valorTotal: null,
        marcaRef: '',
        codigo: '',
      }),
    ]);
  };

  const linhasDaPlanilha = (lista: Linha[] = itens) =>
    lista.map((it) => ({
      numero: it.numero,
      produto: it.lote ? `Lote ${it.lote}${it.loteNome ? ` - ${it.loteNome}` : ''}` : `Lote ${it.numero}`,
      especificacao: it.descricao,
      descricao: it.descricao,
      quantidade: it.quantidade,
      unidade: it.unidade,
      valorTermo: it.valorUnit,
      lanceInicial: true,
      marcaRef: it.marcaRef,
      codigo: it.codigo,
      base: it.base,
    }));

  const pronto = () => {
    if (!itens.length) {
      setAviso('Importe o termo (ou adicione os itens) antes de criar a planilha.');
      return false;
    }
    if (!dados.pregao.trim()) {
      setAviso('Falta o número do pregão (no passo 2): ele vai no nome da planilha.');
      document.getElementById('campo-pregao')?.focus();
      return false;
    }
    setAviso('');
    return true;
  };

  const baixarExcel = async () => {
    if (!pronto()) return;
    let lista = itens;
    if (conectado()) {
      setOcupado('Conferindo o que mudou nas suas planilhas');
      try {
        lista = await lerDoGoogle(itens);
      } catch {
        /* segue com o que já tinha sido lido */
      } finally {
        setOcupado('');
      }
    }
    const bytes = criarPlanilhaCustos({ ...dados, itens: linhasDaPlanilha(lista), destacarVazios: true }) as Uint8Array;
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    // sem acento no nome do arquivo baixado (alguns navegadores trocam o nome por "download"); no Drive o nome fica com acento
    a.download = `${(nome || 'planilha-de-custos').normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const criarGoogle = async () => {
    if (!pronto()) return;
    if (criado && !window.confirm(`A planilha "${criado.nome}" já foi criada. Criar outra cópia?`)) return;
    setErro('');
    setOcupado('Entrando no Google');
    try {
      await garantirGoogle();
      // o que foi pesquisado depois da última leitura entra agora, no mesmo clique
      setOcupado('Conferindo o que mudou nas suas planilhas');
      let lista = itens;
      try {
        lista = await lerDoGoogle(itens);
      } catch {
        /* segue com o que já tinha sido lido */
      }
      setOcupado(`Abrindo a pasta "${PASTA_COTACOES_NOME}"`);
      const pasta = await pastaFilha(PASTA_COTACOES_NOME, PASTA_PLANILHAS_ID);
      setOcupado('Criando a planilha no Google Drive');
      const bytes = criarPlanilhaCustos({ ...dados, itens: linhasDaPlanilha(lista), destacarVazios: true }) as Uint8Array;
      const f = await enviarComoPlanilhaGoogle({
        nome,
        pai: pasta.id,
        bytes,
        propriedades: {
          agilcm_tipo: 'planilha-de-custos',
          agilcm_pregao: dados.pregao.trim().slice(0, 30),
          agilcm_processo: dados.processo.trim().slice(0, 30),
          agilcm_id: dados.idPortal.trim(),
          agilcm_orgao: dados.orgao.trim().slice(0, 90),
        },
        descricao: `Planilha de custos do Pregão ${dados.pregao.trim()}${dados.orgao ? ` · ${dados.orgao.trim()}` : ''}, gerada no site a partir do termo de referência.`,
      });
      setCriado({ nome, link: f.webViewLink || `https://docs.google.com/spreadsheets/d/${f.id}/edit` });
      setTimeout(() => document.getElementById('t-gerar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      setErro(`Não consegui criar a planilha no Google Drive: ${(e as Error).message}`);
    } finally {
      setOcupado('');
    }
  };

  const usar = (id: number, q: Pesquisa) =>
    setItens((xs) =>
      xs.map((x) =>
        x.id === id ? { ...x, base: q, igual: false, decidido: true, parecidas: [...(x.base ? [x.base] : []), ...x.parecidas.filter((y) => y !== q)] } : x,
      ),
    );
  const naoUsar = (id: number) =>
    setItens((xs) => xs.map((x) => (x.id === id && x.base ? { ...x, base: null, igual: false, decidido: true, parecidas: [x.base, ...x.parecidas] } : x)));
  /** Corrigiu (ou digitou) a descrição: procura de novo só naquele item */
  const procurarDeNovo = (id: number) => {
    if (temPesquisas) setItens((xs) => xs.map((x) => (x.id === id ? comPesquisas([x], pesquisas.indice())[0] : x)));
  };

  const filtros: [Filtro, string, number, boolean][] = [
    ['todos', 'Todos', contagem.todos, true],
    ['falta', 'Falta pesquisar', contagem.falta, temPesquisas],
    ['pesquisado', 'Já pesquisados', contagem.pesquisado, temPesquisas],
    ['lucro', 'Dão 10% ou mais na referência', contagem.lucro, contagem.lucro > 0],
    ['parecido', 'Parecidos', contagem.parecido, temPesquisas && contagem.parecido > 0],
    ['semqtd', 'Sem quantidade', contagem.semqtd, contagem.semqtd > 0],
  ];

  return (
    <div className={`py-8 sm:py-12 ${itens.length ? 'pb-28' : ''}`}>
      <Container className="!max-w-[90rem]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Planilha de custos</h1>
            <p className="mt-1 text-[15px] text-slate-600">Do termo de referência à planilha do pregão, já com o que você pesquisou antes.</p>
          </div>
          <a href="#duvidas" className="text-sm font-bold text-[#0369B3] underline mt-2">
            Dúvidas?
          </a>
        </div>

        <Passos etapa={etapa} />

        {/* 1. termo */}
        <section className={`${card} mt-6`} aria-labelledby="t-termo">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="t-termo" className="text-lg font-bold text-[#0F2053]">
              1. Importe o termo de referência
            </h2>
            {(arquivo || itens.length > 0) && (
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
            className={`mt-4 p-5 sm:p-7 rounded-2xl border-2 border-dashed text-center ${arrastando ? 'border-[#0478CA] bg-sky-50' : 'border-slate-300 bg-slate-50'}`}
          >
            <Icon name="doc" className="w-9 h-9 mx-auto text-[#0478CA]" />
            <p className="mt-2 text-base text-slate-700">
              Arraste o arquivo aqui ou{' '}
              <button type="button" onClick={() => entrada.current?.click()} className="font-bold text-[#0369B3] underline cursor-pointer">
                escolha no computador
              </button>
            </p>
            <p className="mt-1 text-sm text-slate-500">PDF, Word (.docx) ou Excel (.xlsx, .csv). Pode ser o edital inteiro, com o termo anexo.</p>
            <input
              ref={entrada}
              type="file"
              accept=".pdf,.docx,.xlsx,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              aria-label="Arquivo do termo de referência"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importar(f);
              }}
            />
          </div>
          {lendo && (
            <p className="mt-3 text-[15px] text-slate-600 animate-pulse" aria-live="polite">
              {lendo}…
            </p>
          )}
          {lido && !lendo && (
            <div className="mt-3 text-[15px]" aria-live="polite">
              {lido.achados ? (
                <p className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                  <Icon name="check" className="inline w-5 h-5 -mt-0.5 mr-1" />
                  <strong>{arquivo}</strong>: achei <strong>{lido.achados.toLocaleString('pt-BR')}</strong> {lido.achados === 1 ? 'item' : 'itens'}
                  {lotes > 1 ? ` em ${lotes} lotes` : ''} ({[lido.origem, lido.onde].filter(Boolean).join(', ')}). Confira os passos 2 e 3.
                </p>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <p className="font-bold">Não achei a tabela de itens em {arquivo}.</p>
                  <p className="mt-1 text-sm">
                    Acontece quando o termo vem num anexo separado do edital ou a tabela está como imagem (escaneada). Tente o arquivo do termo de referência
                    (no portal ou no PNCP) ou a planilha de itens do sistema em Excel. Se preferir, digite os itens.
                  </p>
                  <button type="button" onClick={adicionar} className={`${secundario} mt-3 text-sm py-2`}>
                    Digitar os itens
                  </button>
                </div>
              )}
              {avisosLeitura.map((a) => (
                <p key={a} className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
                  {a}
                </p>
              ))}
            </div>
          )}
        </section>

        {/* 2. dados do pregão */}
        <section className={`${card} mt-5`} aria-labelledby="t-dados">
          <h2 id="t-dados" className="text-lg font-bold text-[#0F2053]">
            2. Confira os dados do pregão
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            O que veio do termo está marcado <MarcaTermo />. Só o número do pregão é obrigatório.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Rotulo texto="Órgão" doTermo={doTermo.orgao} className="lg:col-span-2">
              <input className={campo} value={dados.orgao} onChange={(e) => mudarDado('orgao', e.target.value)} placeholder="Prefeitura Municipal de …" />
            </Rotulo>
            <Rotulo texto="Nº do pregão" obrigatorio doTermo={doTermo.pregao}>
              <input
                id="campo-pregao"
                className={`${campo} ${!dados.pregao && itens.length ? 'border-amber-400 bg-amber-50' : ''}`}
                value={dados.pregao}
                onChange={(e) => mudarDado('pregao', e.target.value)}
                placeholder="18/2026"
                aria-required="true"
              />
            </Rotulo>
            <Rotulo texto="Processo" doTermo={doTermo.processo}>
              <input className={campo} value={dados.processo} onChange={(e) => mudarDado('processo', e.target.value)} placeholder="45/2026" />
            </Rotulo>
            <Rotulo texto="Data da disputa" doTermo={doTermo.data}>
              <input type="date" className={campo} value={dados.data} onChange={(e) => mudarDado('data', e.target.value)} />
            </Rotulo>
            <Rotulo texto="ID no portal (se tiver)" doTermo={doTermo.idPortal}>
              <input
                className={campo}
                inputMode="numeric"
                value={dados.idPortal}
                onChange={(e) => mudarDado('idPortal', e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="123456"
              />
            </Rotulo>
            <div className="sm:col-span-2 text-[15px] text-slate-700 self-end pb-2">
              {editandoNome ? (
                <label className="block text-sm font-bold text-slate-700">
                  Nome da planilha
                  <input
                    className={`${campo} mt-1 font-normal`}
                    value={nomeLivre ?? nomeSugerido}
                    onChange={(e) => setNomeLivre(e.target.value)}
                    placeholder="Pregão 18-2026 - Rodeiro"
                    autoFocus
                  />
                  <span className="mt-1 flex gap-3 text-xs font-bold">
                    <button type="button" onClick={() => setEditandoNome(false)} className="text-[#0369B3] underline cursor-pointer">
                      Pronto
                    </button>
                    {nomeLivre != null && (
                      <button
                        type="button"
                        onClick={() => {
                          setNomeLivre(null);
                          setEditandoNome(false);
                        }}
                        className="text-[#0369B3] underline cursor-pointer"
                      >
                        Voltar ao nome automático
                      </button>
                    )}
                  </span>
                </label>
              ) : (
                <p>
                  A planilha vai se chamar <strong className="text-[#0F2053]">{nome || 'Pregão (falta o número) - órgão'}</strong>{' '}
                  <button type="button" onClick={() => setEditandoNome(true)} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
                    alterar
                  </button>
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 3. itens */}
        {itens.length > 0 && (
          <section className={`${card} mt-5`} aria-labelledby="t-itens">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="t-itens" className="text-lg font-bold text-[#0F2053]">
                3. Confira os itens
              </h2>
              <p className="text-[15px] text-slate-700">
                {itens.length.toLocaleString('pt-BR')} {itens.length === 1 ? 'item' : 'itens'} · estimado no termo{' '}
                <strong className="text-[#0F2053]">{moeda(total)}</strong>
              </p>
            </div>

            {/* o que já foi pesquisado */}
            {pesquisas.ocupado || !pesquisas.pronto ? (
              <p className="mt-3 p-3 rounded-xl bg-sky-50 border border-sky-200 text-sm text-slate-700 animate-pulse" aria-live="polite">
                {pesquisas.ocupado || 'Abrindo o que você já pesquisou'}…
              </p>
            ) : temPesquisas ? (
              <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900" aria-live="polite">
                <p>
                  <Icon name="check" className="inline w-4 h-4 -mt-0.5 mr-1" />
                  {contagem.pesquisado ? (
                    <>
                      <strong>
                        {contagem.pesquisado.toLocaleString('pt-BR')} de {itens.length.toLocaleString('pt-BR')}
                      </strong>{' '}
                      {itens.length === 1 ? 'item' : 'itens'} {contagem.pesquisado === 1 ? 'já vai preenchido' : 'já vão preenchidos'} com o que você pesquisou
                      antes: {contagem.link.toLocaleString('pt-BR')} com link e {contagem.valor.toLocaleString('pt-BR')} com valor de compra.
                    </>
                  ) : (
                    <>Nenhum destes itens é igual ao que você já pesquisou.</>
                  )}
                  {contagem.parecido > 0 && (
                    <>
                      {' '}
                      <strong>{contagem.parecido.toLocaleString('pt-BR')}</strong> {contagem.parecido === 1 ? 'tem um parecido' : 'têm um parecido'}: clique em
                      “usar este” se servir.
                    </>
                  )}
                  {contagem.falta + contagem.parecido > 0 && <> O que faltar sai em amarelo na planilha.</>}
                </p>
                <p className="mt-1 text-[13px] text-emerald-800">
                  Procurei em {pesquisas.abas.length.toLocaleString('pt-BR')} pregões que você já pesquisou
                  {pesquisas.lidasEm && ` (planilhas lidas em ${dataBR(pesquisas.lidasEm, true)})`}.{' '}
                  <button type="button" onClick={() => pesquisas.atualizar(true).catch(() => {})} className="font-bold underline cursor-pointer">
                    Ler agora o que mudou
                  </button>
                </p>
              </div>
            ) : (
              <div className="mt-3 p-3 rounded-xl bg-sky-50 border border-sky-200 text-sm text-slate-700 flex flex-wrap items-center gap-3 justify-between">
                <p>
                  <strong>Já pesquisou algum destes itens?</strong> O site procura nas suas planilhas de cotação e já preenche link, marca e valor de compra.
                  Isso acontece sozinho quando você cria a planilha.
                </p>
                <button type="button" onClick={() => pesquisas.atualizar(true).catch(() => {})} className={`${secundario} text-sm py-2 shrink-0`}>
                  <Icon name="search" className="w-4 h-4" />
                  Ver agora o que já pesquisei
                </button>
              </div>
            )}
            {pesquisas.erro && !pesquisas.ocupado && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                Não consegui ler as planilhas no Google: {pesquisas.erro}
              </p>
            )}
            {avisos.length > 0 && (
              <ul className="mt-3 space-y-1">
                {avisos.map((a) => (
                  <li key={a} className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                    {a}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Mostrar">
              {filtros
                .filter(([, , , mostra]) => mostra)
                .map(([id, rotulo, n]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={filtro === id}
                    onClick={() => setFiltro(id)}
                    className={`px-3 py-1.5 rounded-full text-sm font-bold border cursor-pointer ${
                      filtro === id ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-[#0478CA]'
                    }`}
                  >
                    {rotulo} <span className="tabular-nums opacity-80">{n.toLocaleString('pt-BR')}</span>
                  </button>
                ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">Para corrigir, clique no texto e digite. O × apaga a linha.</p>

            {/* relative: o texto só para leitor de tela (sr-only) não vaza da rolagem e alarga a página no celular */}
            <div className="mt-2 overflow-x-auto relative">
              <table className="w-full min-w-[1000px] text-sm border-collapse">
                <thead>
                  <tr className="text-left text-slate-600 border-b-2 border-slate-200">
                    {temPesquisas && <th className="py-2 pr-2 w-28">Situação</th>}
                    {lotes > 0 && <th className="py-2 pr-2 w-14">Lote</th>}
                    <th className="py-2 pr-2 w-14">Item</th>
                    <th className="py-2 pr-2">Descrição</th>
                    <th className="py-2 pr-2 w-24">Unid.</th>
                    <th className="py-2 pr-2 w-24">Qtd.</th>
                    <th className="py-2 pr-2 w-28">Valor ref. (un.)</th>
                    <th className="py-2 pr-2 w-28 text-right">Total</th>
                    {comMarca && <th className="py-2 pr-2 w-36">Marca de ref.</th>}
                    <th className="py-2 w-10">
                      <span className="sr-only">Apagar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((it) => (
                    <tr key={it.id} className="border-b border-slate-100 align-top hover:bg-slate-50/60">
                      {temPesquisas && (
                        <td className="py-2 pr-2">
                          <Situacao s={situacao(it)} />
                        </td>
                      )}
                      {lotes > 0 && (
                        <td className="py-1 pr-2">
                          <input
                            aria-label={`Lote do item ${it.numero}`}
                            className={celula}
                            value={it.lote}
                            onChange={(e) => mudar(it.id, 'lote', e.target.value)}
                          />
                        </td>
                      )}
                      <td className="py-1 pr-2">
                        <input
                          aria-label="Número do item"
                          className={`${celula} font-bold`}
                          value={it.numero}
                          onChange={(e) => mudar(it.id, 'numero', e.target.value)}
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <textarea
                          aria-label={`Descrição do item ${it.numero}`}
                          className={`${celula} resize-y min-h-[1.9rem] leading-snug`}
                          rows={it.descricao.length > 220 ? 4 : it.descricao.length > 150 ? 3 : it.descricao.length > 75 ? 2 : 1}
                          value={it.descricao}
                          onChange={(e) => mudar(it.id, 'descricao', e.target.value)}
                          onBlur={() => procurarDeNovo(it.id)}
                          placeholder="Descrição do item"
                        />
                        <JaPesquisado it={it} usar={(q) => usar(it.id, q)} naoUsar={() => naoUsar(it.id)} mostrar={temPesquisas} />
                      </td>
                      <td className="py-1 pr-2">
                        <input aria-label="Unidade" className={celula} value={it.unidade} onChange={(e) => mudar(it.id, 'unidade', e.target.value)} />
                      </td>
                      <td className="py-1 pr-2">
                        <input
                          aria-label="Quantidade"
                          inputMode="decimal"
                          className={`${celula} tabular-nums ${it.quantidade == null ? '!border-amber-400 !bg-amber-50' : ''}`}
                          defaultValue={numTexto(it.quantidade)}
                          onBlur={(e) => mudar(it.id, 'quantidade', e.target.value)}
                          placeholder="?"
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <input
                          aria-label="Valor de referência unitário"
                          inputMode="decimal"
                          className={`${celula} tabular-nums`}
                          defaultValue={valorTexto(it.valorUnit)}
                          onBlur={(e) => mudar(it.id, 'valorUnit', e.target.value)}
                          placeholder="—"
                        />
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-slate-700">
                        {it.valorUnit != null && it.quantidade != null ? moeda(it.valorUnit * it.quantidade) : '—'}
                      </td>
                      {comMarca && (
                        <td className="py-1 pr-2">
                          <input
                            aria-label="Marca de referência"
                            className={celula}
                            value={it.marcaRef}
                            onChange={(e) => mudar(it.id, 'marcaRef', e.target.value)}
                          />
                        </td>
                      )}
                      <td className="py-1 text-center">
                        <button
                          type="button"
                          onClick={() => remover(it.id)}
                          aria-label={`Apagar o item ${it.numero}`}
                          title="Apagar esta linha"
                          className="w-8 h-8 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer text-lg leading-none"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visiveis.length && <p className="py-6 text-center text-sm text-slate-500">Nenhum item neste filtro.</p>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={adicionar} className={`${secundario} text-sm py-2`}>
                Adicionar item
              </button>
            </div>
          </section>
        )}

        {/* 4. criar */}
        <section className={`${card} mt-5 scroll-mt-24`} aria-labelledby="t-gerar-titulo" id="t-gerar">
          <h2 className="text-lg font-bold text-[#0F2053]" id="t-gerar-titulo">
            4. Crie a planilha
          </h2>
          {!criado ? (
            <>
              <p className="mt-1 text-[15px] text-slate-600 max-w-4xl">
                Ela vai para o Google Drive, em <strong>PLANILHAS PARA LICITAÇÕES › {PASTA_COTACOES_NOME}</strong>, no mesmo modelo das suas cotações. Na
                planilha, <span className="px-1.5 rounded bg-[#FFF2CC] text-slate-800">o amarelo</span> é o que falta pesquisar: Marca, referencia (o link do
                produto) e VALOR DE COMPRA. As contas de despesas, imposto, lance e lucro já vêm prontas.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={criarGoogle} disabled={!!ocupado || !itens.length} className={primario}>
                  <Icon name="sheet" className="w-5 h-5" />
                  Criar Planilha Google
                </button>
                <button type="button" onClick={baixarExcel} disabled={!!ocupado || !itens.length} className={secundario}>
                  Baixar em Excel
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">Na primeira vez no dia, o Google abre uma janela para escolher a conta (a mesma das planilhas).</p>
            </>
          ) : (
            <div className="mt-3 p-4 sm:p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950" aria-live="polite">
              <p className="text-base font-bold">
                <Icon name="check" className="inline w-5 h-5 -mt-0.5 mr-1" />
                Planilha criada: {criado.nome}
              </p>
              <ol className="mt-3 space-y-2 text-[15px] list-decimal pl-5">
                <li>
                  <a href={criado.link} target="_blank" rel="noopener noreferrer" className="font-bold underline">
                    Abra a planilha no Google Planilhas
                  </a>
                  .
                </li>
                <li>
                  Pesquise só o que está em amarelo
                  {itens.length > contagem.pesquisado && temPesquisas
                    ? ` (${(itens.length - contagem.pesquisado).toLocaleString('pt-BR')} ${itens.length - contagem.pesquisado === 1 ? 'item' : 'itens'})`
                    : ''}
                  : Marca, referencia (cole o link do produto) e VALOR DE COMPRA.
                </li>
                <li>
                  Ganhou e o pedido chegou, mesmo meses depois? O link que você salvou aparece ao lado de cada item, em{' '}
                  <a href={`${ROUTES.privado}#licitacoes-agil`} className="font-bold underline">
                    Licitações Ágil › Pedidos
                  </a>
                  .
                </li>
              </ol>
              <div className="mt-4 flex flex-wrap gap-2">
                <a href={criado.link} target="_blank" rel="noopener noreferrer" className={primario}>
                  <Icon name="sheet" className="w-5 h-5" />
                  Abrir a planilha
                </a>
                <button type="button" onClick={proximo} className={secundario}>
                  Importar o próximo termo
                </button>
              </div>
              <p className="mt-3 text-xs text-emerald-900">Daqui o site não mexe mais nessa planilha, para não apagar o que você digitar.</p>
            </div>
          )}
          {aviso && (
            <p role="alert" className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[15px]">
              {aviso}
            </p>
          )}
          {erro && (
            <div role="alert" className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[15px]">
              <p>{erro}</p>
              {/login do Google|Client ID/i.test(erro) && (
                <p className="mt-1 text-sm">
                  Enquanto isso, use <strong>Baixar em Excel</strong> e, no Google Drive, clique em Novo › Upload de arquivo e abra com Planilhas Google.
                </p>
              )}
            </div>
          )}
        </section>

        <Duvidas />
      </Container>

      {/* barra fixa: o botão de criar sempre à mão, sem rolar a tabela inteira */}
      {itens.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,32,83,0.08)]">
          <Container className="!max-w-[90rem] py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-700 min-w-0" aria-live="polite">
              {ocupado ? (
                <span className="animate-pulse">{ocupado}…</span>
              ) : criado ? (
                <>
                  <strong className="text-emerald-800">Planilha criada</strong> · {criado.nome}
                </>
              ) : (
                <>
                  <strong className="text-[#0F2053]">{nome || 'Falta o número do pregão'}</strong>
                  <span className="hidden sm:inline">
                    {' '}
                    · {itens.length.toLocaleString('pt-BR')} {itens.length === 1 ? 'item' : 'itens'}
                    {contagem.pesquisado ? ` · ${contagem.pesquisado.toLocaleString('pt-BR')} já pesquisados` : ''}
                  </span>
                </>
              )}
            </p>
            <div className="flex gap-2 shrink-0">
              {criado ? (
                <>
                  <a href={criado.link} target="_blank" rel="noopener noreferrer" className={`${primario} py-2`}>
                    Abrir a planilha
                  </a>
                  <button type="button" onClick={proximo} className={`${secundario} py-2`}>
                    Próximo termo
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={criarGoogle} disabled={!!ocupado} className={`${primario} py-2`}>
                    <Icon name="sheet" className="w-5 h-5" />
                    Criar Planilha Google
                  </button>
                  <span className="hidden sm:inline-flex">
                    <button type="button" onClick={baixarExcel} disabled={!!ocupado} className={`${secundario} py-2`}>
                      Excel
                    </button>
                  </span>
                </>
              )}
            </div>
          </Container>
        </div>
      )}
    </div>
  );
}

/** Os três passos, com o de agora em destaque. */
function Passos({ etapa }: { etapa: number }) {
  const passos: [string, string][] = [
    ['Importe o termo', 'PDF, Word ou Excel. Pode ser o edital inteiro.'],
    ['Confira', 'Pregão e itens. O que você já pesquisou entra sozinho.'],
    ['Crie a planilha', 'No Google Drive, com o nome do pregão. Pesquise só o amarelo.'],
  ];
  return (
    <ol className="mt-5 grid gap-2 sm:grid-cols-3" aria-label="Passo a passo">
      {passos.map(([titulo, dica], i) => {
        const n = i + 1;
        const feito = n < etapa || (n === 3 && etapa === 3);
        const agora = n === etapa && !feito;
        return (
          <li
            key={titulo}
            aria-current={agora ? 'step' : undefined}
            className={`flex items-start gap-3 p-3 rounded-2xl border-2 ${
              agora ? 'border-[#0478CA] bg-white' : feito ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white/60'
            }`}
          >
            <span
              className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-bold ${
                feito ? 'bg-emerald-600 text-white' : agora ? 'bg-[#0478CA] text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {feito ? <Icon name="check" className="w-4 h-4" /> : n}
            </span>
            <span>
              <span className={`block font-bold ${agora ? 'text-[#0F2053]' : 'text-slate-700'}`}>{titulo}</span>
              <span className="block text-sm text-slate-500">{dica}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const MarcaTermo = () => <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold align-middle">do termo</span>;

function Rotulo({
  texto,
  obrigatorio,
  doTermo,
  className = '',
  children,
}: {
  texto: string;
  obrigatorio?: boolean;
  doTermo?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`block text-sm font-bold text-slate-700 ${className}`}>
      <span className="flex items-center gap-1.5">
        {texto}
        {obrigatorio && <span className="text-red-700">*</span>}
        {doTermo && <MarcaTermo />}
      </span>
      <span className="mt-1 block font-normal">{children}</span>
    </label>
  );
}

function Situacao({ s }: { s: 'pesquisado' | 'parecido' | 'falta' }) {
  const [rotulo, cor] =
    s === 'pesquisado'
      ? ['Já pesquisado', 'bg-emerald-100 text-emerald-800']
      : s === 'parecido'
        ? ['Parecido', 'bg-amber-100 text-amber-900']
        : ['Falta pesquisar', 'bg-[#FFF2CC] text-slate-800'];
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${cor}`}>{rotulo}</span>;
}

/** Embaixo da descrição: a pesquisa que vai na planilha, as parecidas para escolher ou, sem nada, a busca na internet. */
function JaPesquisado({ it, usar, naoUsar, mostrar }: { it: Linha; usar: (q: Pesquisa) => void; naoUsar: () => void; mostrar: boolean }) {
  const [todas, setTodas] = useState(false);
  const q = it.base;
  const margem = margemNaReferencia(it);
  const origem = (x: Pesquisa) => `${x.arquivo.replace(/\.xlsx?$/i, '')}${x.data ? `, ${quandoPesquisou(x)}` : ''}`;
  const lista = todas ? it.parecidas : it.parecidas.slice(0, 1);
  if (!q && !it.parecidas.length)
    return mostrar && it.descricao.trim().length > 3 ? (
      <p className="mt-0.5 px-2 text-xs">
        <a
          href={buscaDoProduto({ descricao: it.descricao, marca: it.marcaRef })}
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-[#0369B3] underline"
        >
          Procurar na internet
        </a>
      </p>
    ) : null;
  return (
    <div className="mt-0.5 px-2 text-xs space-y-0.5">
      {q && (
        <p className="text-emerald-800">
          Você já pesquisou{it.igual ? ' (mesma descrição)' : ''}: <strong>{q.compra != null ? moeda(q.compra) : 'sem valor de compra'}</strong>
          {q.marca ? ` · ${q.marca}` : ''} ·{' '}
          {q.link ? (
            <a href={q.link} target="_blank" rel="noopener noreferrer" className="font-bold underline">
              {lojaDoLink(q.link)}
            </a>
          ) : (
            q.referencia || 'sem link'
          )}{' '}
          · {origem(q)}{' '}
          <button type="button" onClick={naoUsar} className="font-bold underline cursor-pointer">
            não usar
          </button>
        </p>
      )}
      {q && margem != null && (
        <p className={margem >= 0.1 ? 'font-bold text-emerald-800' : margem >= 0 ? 'text-amber-900' : 'text-red-700'}>
          {margem >= 0
            ? `Vendendo pela referência (${moeda(it.valorUnit)}), sobram ${(Math.round(margem * 1000) / 10).toLocaleString('pt-BR')}%`
            : `Pela referência (${moeda(it.valorUnit)}) dá prejuízo com essa compra`}
          {conferir(q) && <span className="font-normal text-amber-900"> · {conferir(q)}</span>}
        </p>
      )}
      {!q &&
        lista.map((x) => (
          <p key={`${x.arquivo}${x.aba}${x.linha}`} className="text-amber-900">
            Parecido no que você já pesquisou: “{x.descricao.slice(0, 90)}
            {x.descricao.length > 90 ? '…' : ''}” · {x.compra != null ? `${moeda(x.compra)}${x.un ? `/${x.un}` : ''}` : 'sem valor'} · {origem(x)}{' '}
            <button type="button" onClick={() => usar(x)} className="font-bold text-[#0369B3] underline cursor-pointer">
              usar este
            </button>
          </p>
        ))}
      {!q && it.parecidas.length > 1 && (
        <button type="button" onClick={() => setTodas(!todas)} className="font-bold text-[#0369B3] underline cursor-pointer">
          {todas ? 'mostrar só o primeiro' : `ver mais ${it.parecidas.length - 1}`}
        </button>
      )}
    </div>
  );
}

/** Dúvidas frequentes, no pé da página. */
function Duvidas() {
  const itens: [string, ReactNode][] = [
    [
      'Quais arquivos funcionam?',
      <>
        PDF com texto (o que dá para selecionar com o mouse), Word .docx e Excel .xlsx ou .csv. Pode ser o edital inteiro: o site acha a tabela de itens do
        termo e ignora a tabela repetida do modelo de proposta. PDF escaneado (imagem) não dá para ler. Arquivo .doc ou .xls antigo: salve como .docx ou .xlsx.
      </>,
    ],
    [
      'E se ele não achar os itens, ou achar errado?',
      <>
        Corrija direto na tabela do passo 3: clique no texto e digite, use o × para apagar uma linha e “Adicionar item” para o que faltou. Quando o termo vem
        num anexo separado, importe esse anexo (fica no portal da licitação ou no PNCP).
      </>,
    ],
    [
      'Como ele sabe o que eu já pesquisei?',
      <>
        Ele guarda o que está nas suas planilhas de cotação (link, fornecedor, marca e valor de compra de cada item, com a data da disputa) e procura cada item
        do termo ali. A mesma descrição entra sozinha, pela pesquisa mais recente. Quando é só parecida, ou está em outra unidade, aparece para você decidir
        (“usar este”). A tela mostra quando as planilhas foram lidas; para incluir o que você pesquisou depois disso, clique em “Ler agora o que mudou”.
      </>,
    ],
    [
      'Onde a planilha fica e qual o nome?',
      <>
        No Google Drive, em PLANILHAS PARA LICITAÇÕES › {PASTA_COTACOES_NOME}, com o nome “Pregão 18-2026 - Cidade”. Se preferir, “Baixar em Excel” salva no
        computador do mesmo jeito.
      </>,
    ],
    [
      'Por que o Google pede para entrar?',
      <>
        Para criar a planilha no seu Drive e ler as cotações que mudaram. É a sua conta do Google, na janela do próprio Google. O que o site lê das planilhas
        fica cifrado e só abre com o login do Privado. Se aparecer “Falta configurar o login do Google”, informe o Client ID em Licitações Ágil › aba Drive (uma
        vez por navegador).
      </>,
    ],
    [
      'E quando eu ganhar e a prefeitura pedir, meses depois?',
      <>
        Abra o pedido em Licitações Ágil › Pedidos: ao lado de cada item está o link que você salvou na planilha daquele pregão, a marca, quanto custava, até
        quanto dá para pagar com 10% de lucro e a lista de compras para copiar. Por isso vale colar o link na coluna “referencia” na hora da pesquisa. Se o
        anúncio tiver saído do ar, “Procurar outro” abre a busca do mesmo produto.
      </>,
    ],
  ];
  return (
    <section id="duvidas" className={`${card} mt-5 scroll-mt-24`} aria-labelledby="t-duvidas">
      <h2 id="t-duvidas" className="text-lg font-bold text-[#0F2053]">
        Dúvidas frequentes
      </h2>
      <div className="mt-3 divide-y divide-slate-100">
        {itens.map(([p, r]) => (
          <details key={p} className="group py-2">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-3 py-1.5 font-bold text-slate-800">
              {p}
              <span className="text-slate-400 group-open:rotate-45 transition-transform text-xl leading-none" aria-hidden="true">
                +
              </span>
            </summary>
            <p className="pb-2 text-[15px] text-slate-600 max-w-4xl">{r}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
