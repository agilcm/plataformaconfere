// Planilha de custos (/privado/#planilha-de-custos): recebe o termo de referência, o edital e a planilha de itens do portal
// (PDF, Word ou Excel; juntos ou um de cada vez), junta num pregão só (montagem.js) e gera a planilha de cotação no molde da
// Ágil (link do produto, valor de compra e as contas), com o número do pregão no nome. Os passos 1 e 2 estão em
// PlanilhaCustosDados.tsx. O que já foi pesquisado entra sozinho, pela pesquisa mais recente, com o login do Privado
// (OndeComprar.tsx, usePesquisas); com o Google conectado, entra também o que mudou nas planilhas depois da lista publicada.
// A planilha vai para o Google Drive (PLANILHAS PARA LICITAÇÕES › cloud, pelo login Google de quem tem acesso à pasta) ou sai
// em Excel; o que falta preencher sai em amarelo. Os arquivos são lidos no navegador. Quando o pregão é ganho e o pedido
// chega, o link salvo aparece no pedido, em Licitações Ágil.
// O trabalho em andamento fica guardado na aba (sessionStorage): dá para abrir outra área e voltar.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ContaGoogle, useLoginGoogle } from '../components/ContaGoogle.tsx';
import { Container, Icon } from '../components/ui.tsx';
import { PASTA_COTACOES_NOME, PASTA_PLANILHAS_ID } from '../data/privadoConfig.ts';
import { guardarParticipacao } from '../lib/meusEditais.ts';
import { ROUTES } from '../lib/routes.ts';
import type { Pesquisa } from '../lib/privado/cotacao.ts';
import { conectado, enviarComoPlanilhaGoogle, pastaFilha, type ErroDrive } from '../lib/privado/drive.ts';
import { linkNaConta } from '../lib/privado/googleToken.js';
import { abrirZip, lerTermo, type ItemTermo } from '../lib/privado/lerTermo.ts';
import {
  LISTA_DO_PNCP,
  TRABALHO_NOVO,
  apagarItem,
  compararComPncp,
  juntarItensDoPncp,
  mudarItem,
  novoItem,
  receberArquivo,
  resolverPendente,
} from '../lib/privado/montagem.js';
import { buscaDoProduto, contaDaCompra, indexarPesquisas, lojaDoLink, pesquisaDoItem, quandoPesquisou } from '../lib/privado/ondeComprar.js';
import { editalDaPlanilha } from '../lib/privado/participacoes.js';
import { CELULA_DA_TAXA, criarPlanilhaCustos, nomePlanilha } from '../lib/privado/planilhaCustos.js';
import { dataBR } from '../lib/privado/relatorios.js';
import { avisosDosItens, numBr } from '../lib/privado/termoItens.js';
import { semDisputa } from '../lib/privado/dadosPregao.js';
import { usePesquisas } from './OndeComprar.tsx';
import { useEquipeDoLogin } from './prospeccaoUi.tsx';
import { conferirTaxas, porcentagem, TAXAS_PADRAO, type Taxas } from '../lib/privado/taxas.js';
import { Arquivos, DadosDoPregao, card, moeda, primario, secundario, usePncp, type Linha, type Trabalho } from './PlanilhaCustosDados.tsx';
import Porcentagens, { irParaTaxa, PorcentagensEmLinha } from './Porcentagens.tsx';

type Filtro = 'todos' | 'falta' | 'pesquisado' | 'parecido' | 'lucro' | 'semqtd';

const numTexto = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }));
const valorTexto = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
// célula da tabela com cara de texto: a borda aparece ao passar o mouse e ao editar
const celula =
  'w-full px-2 py-1 rounded-md border border-transparent hover:border-slate-200 focus:border-[#0478CA] focus:bg-white outline-none text-sm bg-transparent';
const NOVO = TRABALHO_NOVO as Trabalho;
const GUARDA = 'agilcm:planilha-de-custos-2';

const situacao = (it: Linha): 'pesquisado' | 'parecido' | 'falta' => (it.base ? 'pesquisado' : it.parecidas.length ? 'parecido' : 'falta');
/** Pesquisa de mais de seis meses: o link ajuda, mas o preço deve ter mudado */
const antiga = (q: Pesquisa) => !!q.data && Date.now() - Date.parse(q.data) > 183 * 864e5;
const conferir = (q: Pesquisa) => (antiga(q) ? 'pesquisa antiga: confira o preço' : q.ate ? 'a planilha não diz a data: confira o preço' : '');
/** Vendendo pelo valor de referência, quanto sobra com a compra pesquisada, depois das despesas e do imposto desta planilha */
const margemNaReferencia = (it: Linha, taxas: Taxas) => contaDaCompra(it.valorUnit, it.base?.compra, taxas)?.margem ?? null;
/** Sobra pelo menos o lucro que a pessoa quer (a folga é do arredondamento da conta) */
const daOLucro = (margem: number | null, taxas: Taxas) => margem != null && margem >= taxas.lucro / 100 - 1e-9;

/** A pesquisa mais recente de cada item: a mesma descrição entra na planilha, a parecida fica para a pessoa decidir. */
const comPesquisas = (lista: Linha[], indice: any[]): Linha[] =>
  lista.map((it) => {
    if (it.decidido) return it;
    const r = pesquisaDoItem(it.descricao, indice, it.unidade) as { usar: Pesquisa | null; igual: boolean; parecidas: Pesquisa[] };
    return { ...it, base: r.usar, igual: r.igual, parecidas: r.parecidas };
  });

/** O que a licitação da planilha tem de data. A que já passou não é "a concorrer"; credenciamento não tem dia de disputa. */
function situacaoDaData(dados: Trabalho['dados']): 'tem' | 'falta' | 'passou' | 'sem-disputa' {
  if (semDisputa(dados.modalidade)) return 'sem-disputa';
  if (!/^20\d{2}-/.test(dados.data)) return 'falta';
  return dados.data < new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) ? 'passou' : 'tem';
}
/** Para onde a licitação foi, para a pessoa saber */
function NaLista({ dados }: { dados: Trabalho['dados'] }) {
  const situacao = situacaoDaData(dados);
  const dia = `${dataBR(dados.data)}${dados.hora ? ` às ${dados.hora}` : ''}`;
  if (situacao === 'passou') return <>A disputa foi em {dia}: por já ter passado, não entrou em A concorrer.</>;
  const lista = (
    <a href={`${ROUTES.privado}#a-concorrer`} className="font-bold underline">
      A concorrer
    </a>
  );
  if (situacao === 'tem')
    return (
      <>
        Esta licitação já está em {lista} e na{' '}
        <a href={`${ROUTES.privado}#agenda`} className="font-bold underline">
          Agenda
        </a>
        : disputa em <strong>{dia}</strong>. Nos dias úteis, o Telegram avisa de manhã, na véspera e no dia.
      </>
    );
  if (situacao === 'falta') return <>Esta licitação já está em {lista}. Falta a data da disputa: preencha no passo 2 (ou lá) e ela entra na Agenda sozinha.</>;
  return <>Este credenciamento já está em {lista}, com o link da planilha.</>;
}

/** Trabalho guardado na aba (volta quando a pessoa abre outra área e retorna). */
function guardado(): Trabalho {
  try {
    return { ...NOVO, ...JSON.parse(sessionStorage.getItem(GUARDA) || 'null') };
  } catch {
    return NOVO;
  }
}

export default function PlanilhaCustosArea() {
  const entrada = useRef<HTMLInputElement>(null);
  const [trab, setTrab] = useState<Trabalho>(guardado);
  const { arquivos, itens, dados, criado, nomeLivre } = trab;
  const trocarItens = (f: (xs: Linha[]) => Linha[]) => setTrab((t) => ({ ...t, itens: f(t.itens) }));
  const [lendo, setLendo] = useState('');
  const [erro, setErro] = useState('');
  const [erroArquivo, setErroArquivo] = useState('');
  const [notaArquivo, setNotaArquivo] = useState('');
  const [ocupado, setOcupado] = useState('');
  const google = useLoginGoogle();
  // trocou de conta: o aviso da anterior não vale mais
  useEffect(() => setErro(''), [google.conta]);
  const pesquisas = usePesquisas();
  const temPesquisas = pesquisas.pronto && pesquisas.abas.length > 0;
  // a leitura dos arquivos demora: na hora de procurar, vale a lista que já tiver aberto enquanto isso
  const agora = useRef({ pesquisas, temPesquisas });
  agora.current = { pesquisas, temPesquisas };
  const [aviso, setAviso] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  /** baixou em Excel este pregão: mostra para onde a licitação foi */
  const [excel, setExcel] = useState(false);
  const conferidas = useMemo(() => conferirTaxas(trab.taxas), [trab.taxas]);
  // enquanto falta acertar uma porcentagem, as contas da lista ficam no padrão (e a planilha não é criada)
  const taxas: Taxas = conferidas.taxas || TAXAS_PADRAO;

  const nomeSugerido = nomePlanilha(dados);
  const nome = (nomeLivre ?? nomeSugerido).trim();
  const total = useMemo(() => itens.reduce((s, it) => s + (it.valorUnit != null && it.quantidade != null ? it.valorUnit * it.quantidade : 0), 0), [itens]);
  const avisos = useMemo(() => (itens.length ? avisosDosItens(itens) : []), [itens]);
  const lotes = useMemo(() => new Set(itens.map((i) => i.lote).filter(Boolean)).size, [itens]);
  const comMarca = useMemo(() => itens.some((i) => i.marcaRef), [itens]);
  const colunas = 7 + Number(temPesquisas) + Number(lotes > 0) + Number(comMarca);
  const contagem = useMemo(
    () => ({
      todos: itens.length,
      pesquisado: itens.filter((i) => situacao(i) === 'pesquisado').length,
      parecido: itens.filter((i) => situacao(i) === 'parecido').length,
      falta: itens.filter((i) => situacao(i) === 'falta').length,
      lucro: itens.filter((i) => daOLucro(margemNaReferencia(i, taxas), taxas)).length,
      semqtd: itens.filter((i) => i.quantidade == null).length,
      link: itens.filter((i) => i.base?.link).length,
      valor: itens.filter((i) => i.base?.compra != null).length,
    }),
    [itens, taxas],
  );
  const visiveis = useMemo(
    () =>
      itens.filter(
        (i) =>
          filtro === 'todos' ||
          (filtro === 'semqtd'
            ? i.quantidade == null
            : filtro === 'lucro'
              ? daOLucro(margemNaReferencia(i, taxas), taxas)
              : temPesquisas && situacao(i) === filtro),
      ),
    [itens, filtro, temPesquisas, taxas],
  );
  const etapa = criado ? 3 : itens.length ? 2 : 1;

  // guarda o trabalho na aba e avisa antes de fechar com a planilha ainda não criada
  useEffect(() => {
    try {
      if (!itens.length && !arquivos.length) sessionStorage.removeItem(GUARDA);
      else sessionStorage.setItem(GUARDA, JSON.stringify(trab));
    } catch {
      /* sem espaço na aba: segue sem guardar */
    }
  }, [trab]);
  useEffect(() => {
    if (!itens.length || criado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [itens.length, criado]);

  // a licitação entra em A concorrer (e, com data, na Agenda e no Telegram) quando a planilha é criada. Preencheu ou mudou a data
  // depois, ou o PNCP achou a licitação: a lista acompanha. `criado.agenda` diz o que já foi para lá, para não repetir ao voltar.
  useEquipeDoLogin();
  const aConcorrer = situacaoDaData(dados) !== 'passou';
  const paraAgenda = criado && aConcorrer ? editalDaPlanilha(trab, criado.link) : null;
  const marca = paraAgenda ? [paraAgenda.id, paraAgenda.propostasAte, paraAgenda.planilha].join('|') : '';
  useEffect(() => {
    if (!marca || marca === criado?.agenda) return;
    // espera a pessoa terminar de digitar a data
    const t = setTimeout(() => {
      guardarParticipacao(paraAgenda);
      setTrab((x) => (x.criado ? { ...x, criado: { ...x.criado, agenda: marca } } : x));
    }, 700);
    return () => clearTimeout(t);
  }, [marca, criado?.agenda]);

  // a lista do que já foi pesquisado abriu, ou mudou (leu o Drive): procura de novo nos itens que a pessoa não decidiu
  useEffect(() => {
    if (temPesquisas) trocarItens((xs) => (xs.length ? comPesquisas(xs, pesquisas.indice()) : xs));
  }, [temPesquisas, pesquisas.indice]);

  /** Lê no Google (já conectado) o que mudou nas planilhas e devolve a lista com as pesquisas em dia. */
  const lerDoGoogle = async (lista: Linha[]): Promise<Linha[]> => comPesquisas(lista, indexarPesquisas(await pesquisas.atualizar(false, true)));

  /** Linha que acabou de chegar de um arquivo: já procura o que foi pesquisado antes. */
  const comPrecos = (t: Trabalho): Trabalho => {
    const novos = t.itens.map((i) => (i.parecidas ? i : { ...i, base: null, parecidas: [] }));
    return { ...t, itens: agora.current.temPesquisas ? comPesquisas(novos, agora.current.pesquisas.indice()) : novos };
  };

  // os itens publicados no PNCP: entram quando os arquivos não trazem a tabela ou os valores
  const receberItens = (doPncp: ItemTermo[], comparar: boolean) =>
    setTrab((t) => comPrecos((comparar ? compararComPncp(t, doPncp) : juntarItensDoPncp(t, doPncp)) as Trabalho));
  const pncp = usePncp(trab, setTrab, receberItens);

  // "Começar de novo" no meio da leitura: o que ainda estava sendo lido não entra no pregão seguinte
  const leitura = useRef(0);
  const importar = async (soltos: File[]) => {
    if (!soltos.length || lendo) return;
    const esta = ++leitura.current;
    setErroArquivo('');
    setNotaArquivo('');
    setAviso('');
    setFiltro('todos');
    const falhas: string[] = [];
    const fs: File[] = [];
    const antigos: string[] = [];
    for (const f of soltos) {
      if (!/\.zip$/i.test(f.name)) {
        fs.push(f);
        continue;
      }
      setLendo(`Abrindo ${f.name}`);
      try {
        const z = await abrirZip(f);
        fs.push(...z.arquivos);
        antigos.push(...z.antigos);
        if (!z.arquivos.length) falhas.push(`${f.name}: não achei PDF, Word (.docx) ou Excel dentro do .zip.`);
      } catch (e) {
        falhas.push(`${f.name}: ${(e as Error).message}`);
      }
      if (esta !== leitura.current) return;
    }
    for (const [k, f] of fs.entries()) {
      const qual = fs.length > 1 ? `Arquivo ${k + 1} de ${fs.length}, ${f.name}` : f.name;
      setLendo(qual);
      try {
        const lido = await lerTermo(f, (etapa) => esta === leitura.current && setLendo(`${qual}: ${etapa.charAt(0).toLowerCase()}${etapa.slice(1)}`));
        if (esta !== leitura.current) return;
        setTrab((t) => comPrecos(receberArquivo(t, lido) as Trabalho));
      } catch (e) {
        if (esta !== leitura.current) return;
        falhas.push(`${f.name}: ${(e as Error).message || 'não consegui ler o arquivo.'}`);
      }
    }
    setLendo('');
    setErroArquivo(falhas.join('\n'));
    if (antigos.length)
      setNotaArquivo(
        `Do .zip, não dá para ler ${antigos.map((n) => `“${n}”`).join(' e ')}, em formato antigo do Word ou do Excel. Se faltar algum dado, abra no computador, salve como .docx ou .xlsx e solte aqui.`,
      );
    // o mesmo arquivo pode ser escolhido de novo
    if (entrada.current) entrada.current.value = '';
    pncp.procurar();
    // Google já conectado: lê também o que mudou nas planilhas desde a última leitura (sem janela de login)
    if (conectado()) agora.current.pesquisas.atualizar(false, true).catch(() => {});
  };

  const resolver = (nomeArquivo: string, decisao: string) => {
    if (decisao === 'novo' && itens.length && !criado && !window.confirm('A planilha deste pregão ainda não foi criada. Começar a nova mesmo assim?')) return;
    setTrab((t) => comPrecos(resolverPendente(t, nomeArquivo, decisao) as Trabalho));
    if (nomeArquivo !== LISTA_DO_PNCP && decisao !== 'ignorar') pncp.procurar();
  };

  const recomecar = () => {
    leitura.current++;
    setLendo('');
    setTrab(NOVO);
    setExcel(false);
    pncp.parar();
    setErro('');
    setErroArquivo('');
    setNotaArquivo('');
    setAviso('');
    setFiltro('todos');
    if (entrada.current) entrada.current.value = '';
  };

  const proximo = () => {
    recomecar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => entrada.current?.click(), 300);
  };

  const mudar = (id: number, c: keyof Linha, valor: string) =>
    setTrab((t) => mudarItem(t, id, c, c === 'quantidade' || c === 'valorUnit' ? numBr(valor) : valor) as Trabalho);
  const remover = (id: number) => setTrab((t) => apagarItem(t, id) as Trabalho);
  const adicionar = () => {
    setFiltro('todos');
    setTrab((t) => comPrecos(novoItem(t) as Trabalho));
  };

  const linhasDaPlanilha = (lista: Linha[] = itens) => {
    // disputa por lote: a coluna A é o lote, como na planilha do portal, e o número do item vai numa coluna a mais
    const porLote = new Set(lista.map((it) => it.lote)).size > 1;
    return lista.map((it) => ({
      numero: (porLote && it.lote) || it.numero,
      itemDoLote: porLote ? it.numero : '',
      produto:
        porLote && it.lote ? it.loteNome || `Lote ${it.lote}` : it.lote ? `Lote ${it.lote}${it.loteNome ? ` - ${it.loteNome}` : ''}` : `Lote ${it.numero}`,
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
  };

  const pronto = () => {
    if (!itens.length) {
      setAviso('Importe o termo (ou adicione os itens) antes de criar a planilha.');
      return false;
    }
    if (trab.pendentes.length) {
      setAviso('Antes de criar, decida o que fazer com o arquivo do passo 1.');
      document.getElementById('t-arquivos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return false;
    }
    if (!dados.pregao.trim()) {
      setAviso('Falta o número do pregão (no passo 2): ele vai no nome da planilha.');
      document.getElementById('campo-pregao')?.focus();
      return false;
    }
    setAviso('');
    // o que falta acertar está escrito em vermelho embaixo dos campos
    if (conferidas.erro) {
      irParaTaxa(conferidas.campo);
      return false;
    }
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
    const bytes = criarPlanilhaCustos({ ...dados, itens: linhasDaPlanilha(lista), destacarVazios: true, taxas }) as Uint8Array;
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    // sem acento no nome do arquivo baixado (alguns navegadores trocam o nome por "download"); no Drive o nome fica com acento
    a.download = `${(nome || 'planilha-de-custos').normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (aConcorrer) guardarParticipacao(editalDaPlanilha({ ...trab, itens: lista }));
    setExcel(true);
  };

  const criarGoogle = async () => {
    if (!pronto()) return;
    if (criado && !window.confirm(`A planilha "${criado.nome}" já foi criada. Criar outra cópia?`)) return;
    setErro('');
    setOcupado('Entrando no Google');
    let conta = google.conta;
    try {
      conta = await google.entrar();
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
      const bytes = criarPlanilhaCustos({ ...dados, itens: linhasDaPlanilha(lista), destacarVazios: true, taxas }) as Uint8Array;
      const f = await enviarComoPlanilhaGoogle({
        nome,
        pai: pasta.id,
        bytes,
        propriedades: {
          agilcm_tipo: 'planilha-de-custos',
          agilcm_pregao: dados.pregao.trim().slice(0, 30),
          agilcm_modalidade: dados.modalidade || 'Pregão',
          agilcm_processo: dados.processo.trim().slice(0, 30),
          agilcm_id: dados.idPortal.trim(),
          agilcm_orgao: dados.orgao.trim().slice(0, 90),
        },
        descricao: `Planilha de custos: ${dados.modalidade || 'Pregão'} ${dados.pregao.trim()}${dados.orgao ? ` · ${dados.orgao.trim()}` : ''}, gerada no site a partir do termo de referência.`,
      });
      const link = linkNaConta(f.webViewLink || `https://docs.google.com/spreadsheets/d/${f.id}/edit`, conta);
      setTrab((t) => ({ ...t, criado: { nome, link } }));
      setTimeout(() => document.getElementById('t-gerar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      setErro(
        (e as ErroDrive).status === 404
          ? `A conta ${conta} não enxerga a pasta PLANILHAS PARA LICITAÇÕES. Clique em “usar outra”, logo abaixo do botão, e escolha a conta das planilhas.`
          : `Não consegui criar a planilha no Google Drive: ${(e as Error).message}`,
      );
    } finally {
      setOcupado('');
    }
  };

  const usar = (id: number, q: Pesquisa) =>
    trocarItens((xs) =>
      xs.map((x) =>
        x.id === id ? { ...x, base: q, igual: false, decidido: true, parecidas: [...(x.base ? [x.base] : []), ...x.parecidas.filter((y) => y !== q)] } : x,
      ),
    );
  const naoUsar = (id: number) =>
    trocarItens((xs) => xs.map((x) => (x.id === id && x.base ? { ...x, base: null, igual: false, decidido: true, parecidas: [x.base, ...x.parecidas] } : x)));
  /** Corrigiu (ou digitou) a descrição: procura de novo só naquele item */
  const procurarDeNovo = (id: number) => {
    if (temPesquisas) trocarItens((xs) => xs.map((x) => (x.id === id ? comPesquisas([x], pesquisas.indice())[0] : x)));
  };

  const filtros: [Filtro, string, number, boolean][] = [
    ['todos', 'Todos', contagem.todos, true],
    ['falta', 'Falta pesquisar', contagem.falta, temPesquisas],
    ['pesquisado', 'Já pesquisados', contagem.pesquisado, temPesquisas],
    ['lucro', `Dão ${porcentagem(taxas.lucro)} ou mais na referência`, contagem.lucro, contagem.lucro > 0],
    ['parecido', 'Parecidos', contagem.parecido, temPesquisas && contagem.parecido > 0],
    ['semqtd', 'Sem quantidade', contagem.semqtd, contagem.semqtd > 0],
  ];

  return (
    <div className={`py-8 sm:py-12 ${itens.length ? 'pb-40 sm:pb-28' : ''}`}>
      <Container className="!max-w-[90rem]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Planilha de custos</h1>
            <p className="mt-1 text-[15px] text-slate-600">Do termo e do edital à planilha do pregão, já com o que você pesquisou antes.</p>
          </div>
          <a href="#duvidas" className="text-sm font-bold text-[#0369B3] underline mt-2">
            Dúvidas?
          </a>
        </div>

        <Passos etapa={etapa} />

        <Arquivos t={trab} lendo={lendo} entrada={entrada} importar={importar} resolver={resolver} digitar={adicionar} recomecar={recomecar} pncp={pncp} />
        {erroArquivo && (
          <p role="alert" className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[15px] whitespace-pre-line">
            {erroArquivo}
          </p>
        )}
        {notaArquivo && <p className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-sm">{notaArquivo}</p>}

        <DadosDoPregao t={trab} mudar={setTrab} pncp={pncp} adicionarEdital={() => entrada.current?.click()} nome={nome} nomeSugerido={nomeSugerido} />

        {/* 3. itens */}
        {itens.length > 0 && (
          <section className={`${card} mt-5`} aria-labelledby="t-itens">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="t-itens" className="text-lg font-bold text-[#0F2053]">
                3. Confira os itens
              </h2>
              <p className="text-[15px] text-slate-700">
                {itens.length.toLocaleString('pt-BR')} {itens.length === 1 ? 'item' : 'itens'}
                {lotes > 1 ? ` em ${lotes} lotes` : ''} · valor de referência <strong className="text-[#0F2053]">{moeda(total)}</strong>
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
                  {visiveis.map((it, k) => (
                    <Fragment key={it.id}>
                      {lotes > 1 && it.lote !== visiveis[k - 1]?.lote && (
                        <tr className="bg-sky-50/70 border-b border-slate-200">
                          <td colSpan={colunas} className="py-1.5 px-2 font-bold text-[#0F2053]">
                            {it.lote ? `Lote ${it.lote}` : 'Sem lote'}
                            {it.loteNome ? ` · ${it.loteNome}` : ''}
                          </td>
                        </tr>
                      )}
                      <tr className="border-b border-slate-100 align-top hover:bg-slate-50/60">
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
                          <JaPesquisado it={it} taxas={taxas} usar={(q) => usar(it.id, q)} naoUsar={() => naoUsar(it.id)} mostrar={temPesquisas} />
                        </td>
                        <td className="py-1 pr-2">
                          <input aria-label="Unidade" className={celula} value={it.unidade} onChange={(e) => mudar(it.id, 'unidade', e.target.value)} />
                        </td>
                        <td className="py-1 pr-2">
                          <input
                            key={`q${it.quantidade}`}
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
                            key={`v${it.valorUnit}`}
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
                    </Fragment>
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
                planilha, <span className="px-1.5 rounded bg-[#FFF2CC] text-slate-800 whitespace-nowrap">o amarelo</span> é o que falta pesquisar: Marca,
                referencia (o link do produto) e VALOR DE COMPRA. As contas de custo, lucro, imposto e lance já vêm prontas, com as porcentagens abaixo.
              </p>
              <Porcentagens valor={trab.taxas} mudar={(v) => setTrab((t) => ({ ...t, taxas: v }))} />
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={criarGoogle} disabled={!!ocupado || !itens.length} className={primario}>
                  <Icon name="sheet" className="w-5 h-5" />
                  Criar Planilha Google
                </button>
                <button type="button" onClick={baixarExcel} disabled={!!ocupado || !itens.length} className={secundario}>
                  Baixar em Excel
                </button>
              </div>
              {excel && (
                <p role="status" className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-[15px]">
                  <Icon name="calendar" className="inline w-5 h-5 -mt-0.5 mr-1" />
                  <NaLista dados={dados} />
                </p>
              )}
              <p className="mt-2 text-sm text-slate-600">
                <ContaGoogle google={google} desligado={!!ocupado} />
                {google.conta && ' · se uma janelinha do Google abrir, deixe: ela fecha sozinha.'}
              </p>
            </>
          ) : (
            <div className="mt-3 p-4 sm:p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950" aria-live="polite">
              <p className="text-base font-bold">
                <Icon name="check" className="inline w-5 h-5 -mt-0.5 mr-1" />
                Planilha criada: {criado.nome}
              </p>
              <p className="mt-1 text-[15px]">
                <Icon name="calendar" className="inline w-5 h-5 -mt-0.5 mr-1" />
                <NaLista dados={dados} />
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
                  As contas saíram com custo de {porcentagem(taxas.despesas)}, lucro de {porcentagem(taxas.lucro)} e imposto de {porcentagem(taxas.imposto)}.
                  Para mudar, troque os números das células {CELULA_DA_TAXA.despesas}, {CELULA_DA_TAXA.lucro} e {CELULA_DA_TAXA.imposto} da própria planilha, à
                  direita: tudo se refaz sozinho.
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
                  Próximo pregão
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
            <div className="text-sm min-w-0">
              <p className="text-slate-700" aria-live="polite">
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
              {!criado && !ocupado && <PorcentagensEmLinha taxas={conferidas.taxas} />}
            </div>
            <div className="flex gap-2 shrink-0">
              {criado ? (
                <>
                  <a href={criado.link} target="_blank" rel="noopener noreferrer" className={`${primario} py-2`}>
                    Abrir a planilha
                  </a>
                  <button type="button" onClick={proximo} className={`${secundario} py-2`}>
                    Próximo pregão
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
    ['Solte os arquivos', 'Termo e edital juntos. PDF, Word, Excel ou .zip.'],
    ['Confira', 'Os dados e os itens já vêm preenchidos, com o que você pesquisou antes.'],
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
function JaPesquisado({ it, taxas, usar, naoUsar, mostrar }: { it: Linha; taxas: Taxas; usar: (q: Pesquisa) => void; naoUsar: () => void; mostrar: boolean }) {
  const [todas, setTodas] = useState(false);
  const q = it.base;
  const margem = margemNaReferencia(it, taxas);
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
        <p className={daOLucro(margem, taxas) ? 'font-bold text-emerald-800' : margem >= 0 ? 'text-amber-900' : 'text-red-700'}>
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
      'Quais arquivos posso soltar?',
      <>
        O termo de referência, o edital e a planilha de itens baixada do portal, juntos ou um de cada vez. O site junta tudo num pregão só, sem repetir item: do
        edital vêm os dados do pregão, do termo vêm os itens e da planilha do portal vêm os lotes e o ID. Se o edital já traz o termo dentro, basta ele.
        Funciona PDF com texto (o que dá para selecionar com o mouse), Word .docx, Excel .xlsx ou .csv e o .zip que alguns portais dão. PDF escaneado (imagem)
        não dá para ler: preencha o órgão e o número no passo 2, que os itens vêm do PNCP. Arquivo .doc ou .xls antigo: salve como .docx ou .xlsx.
      </>,
    ],
    [
      'De onde vêm o número, a data e o ID do portal?',
      <>
        Do edital. O ID, e o que mais faltar, o site busca no PNCP pelo órgão, pelo número, pelo processo ou pelo valor total; se tiver mais de uma licitação
        possível, mostra a lista para você escolher. Cada campo diz de onde veio. Se dois arquivos discordam, aparecem os dois valores e você clica em “usar”.
        Quando a disputa foi adiada, vale a data nova do PNCP. O que você digita o site não troca.
      </>,
    ],
    [
      'E se ele não achar os itens, ou achar errado?',
      <>
        O passo 1 diz se a soma dos itens bate com o total do documento ou com o valor publicado no PNCP: se bate, a lista está completa. Quando o edital vem
        sem a tabela, ou sem os valores de referência, o site usa os itens que o órgão publicou no PNCP; se depois você soltar o termo, vale a lista dele. Para
        corrigir, clique no texto da tabela do passo 3 e digite, use o × para apagar uma linha e “Adicionar item” para o que faltou.
      </>,
    ],
    [
      'E quando a licitação é por lote?',
      <>
        A planilha sai como a do portal: na primeira coluna, o número do lote; na segunda, o nome dele. O número do item dentro do lote fica numa coluna no fim
        da planilha.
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
        No Google Drive, em PLANILHAS PARA LICITAÇÕES › {PASTA_COTACOES_NOME}, com o nome “Pregão 18-2026 - Cidade” (ou Dispensa, Credenciamento, conforme o
        edital). Se preferir, “Baixar em Excel” salva no computador do mesmo jeito.
      </>,
    ],
    [
      'Posso mudar as porcentagens de custo, lucro e imposto?',
      <>
        Pode, no passo 4, antes de criar. Elas já vêm com o seu padrão (custo {porcentagem(TAXAS_PADRAO.despesas)}, lucro {porcentagem(TAXAS_PADRAO.lucro)} e
        imposto {porcentagem(TAXAS_PADRAO.imposto)}) e a mudança vale só para aquela planilha: a próxima começa do padrão de novo. Com a planilha já criada,
        troque os números das células {CELULA_DA_TAXA.despesas} (custo), {CELULA_DA_TAXA.lucro} (lucro) e {CELULA_DA_TAXA.imposto} (imposto), à direita da
        tabela, sem o sinal de %: os preços, o lance e o lucro se refazem sozinhos.
      </>,
    ],
    [
      'Onde fica a licitação depois que eu crio a planilha?',
      <>
        Ela entra sozinha em{' '}
        <a href={`${ROUTES.privado}#a-concorrer`} className="font-bold underline">
          Licitações Ágil › Pregões › A concorrer
        </a>
        , com o link da planilha e o do portal, e, se já tem a data da disputa, também na{' '}
        <a href={`${ROUTES.privado}#agenda`} className="font-bold underline">
          Agenda
        </a>
        . Nos dias úteis, o Telegram avisa de manhã, na véspera e no dia. Se a licitação está no PNCP, o site também acompanha por lá, algumas vezes por dia:
        nova data, suspensão, documento novo e resultado. Depois da disputa, diga lá se ganhou ou não. O chat do pregoeiro só aparece no portal.
      </>,
    ],
    [
      'Por que às vezes abre uma janelinha do Google?',
      <>
        Para criar a planilha no seu Drive e ler as cotações que mudaram. Só na primeira vez o Google pede a conta e a permissão. Depois, mais ou menos a cada
        hora de uso, ele confere o acesso numa janelinha que abre e fecha sozinha: não precisa digitar nada. O acesso fica guardado cifrado neste navegador, só
        abre com o login do Privado e é apagado no Sair.
      </>,
    ],
    [
      'O Google voltou a pedir a permissão. E agora?',
      <>
        Se for uma vez por semana, o acesso do site está em “modo de teste” no Google, que esquece a permissão a cada 7 dias. Para resolver de vez, entre em
        console.cloud.google.com › Google Auth Platform › Público-alvo, com a conta que criou o acesso, e clique em “Publicar app”. Se o botão estiver apagado,
        faltam duas coisas: em Branding, os endereços do site, da política de privacidade (/privacidade/) e dos termos de uso (/termos/), sem logotipo; em
        Clientes, apagar os endereços que começam com http://, deixando só os https://. Se aparecer “Falta configurar o login do Google”, é outro navegador ou
        os dados dele foram limpos: informe o Client ID em Licitações Ágil › Licitações, em "Ver a organização da pasta" (uma vez por navegador).
      </>,
    ],
    [
      'E quando eu ganhar e a prefeitura pedir, meses depois?',
      <>
        Abra o pedido em Licitações Ágil › Pedidos: ao lado de cada item está o link que você salvou na planilha daquele pregão, a marca, quanto custava, até
        quanto dá para pagar para ter o lucro daquela planilha e a lista de compras para copiar. Por isso vale colar o link na coluna “referencia” na hora da
        pesquisa. Se o anúncio tiver saído do ar, “Procurar outro” abre a busca do mesmo produto.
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
