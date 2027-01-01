// Licitações Ágil: a plataforma de controle das licitações da AGIL (área da equipe, atrás do login do Privado).
//   Painel         o que fazer agora: prazos dos portais, pedidos para entregar, notas a corrigir, atas vencendo e os
//                  e-mails a verificar (monitor de e-mail)
//   Pregões        o que vem antes de ganhar, num submenu com três telas:
//     A concorrer    as licitações em que a Ágil vai entrar: cada planilha de custos criada, com a data, o que fazer e o
//                    resultado (AConcorrer.tsx, src/lib/privado/concorrer.js)
//     Em disputa     as licitações em andamento nos portais (AMM Licita e Licitar Digital), pelos e-mails que eles mandam
//                    (src/lib/privado/portal.js)
//     Antes do lance preço de referência (o que ganhou o mesmo item na Zona da Mata, prospeccao/precos.bin), o que já foi
//                    pesquisado nas planilhas de cotação e o checklist "Vale a pena participar?" (distância, frete, prazo,
//                    amostra, ME/EPP, histórico e em quantos dias o órgão paga)
//   Agenda         o que tem data: prazos e disputas dos portais, entregas de pedidos e atas que vencem
//                  (src/lib/privado/agenda.js; aviso na véspera pelo Telegram, scripts/avisos-licitacoes.mjs)
//   Licitações     um processo ganho por linha: HOMOLOGADO ou EM PROCESSO; no fim, a organização da pasta do Drive
//                  "Licitacoes - Agil" (os arquivos da VER e as pastas sem termo)
//   Atas e saldos  avisos (ata vencendo, ata parada, pedido atrasado), saldo das atas valendo e o que cada órgão pede
//                  na nota
//   Itens          um item ganho por linha, com PEDIDO, Falta Pedir e SITUAÇÃO (src/lib/privado/central.js) e onde comprar
//   Pedidos        os pedidos lidos do e-mail (AF, OF, OC, solicitação de empenho), ligados ao processo e à nota, com o que
//                  falta faturar e o que o órgão cobrou depois; aberto, mostra onde comprar cada item: o link salvo antes da
//                  licitação (OndeComprar.tsx). O que não tem nota há meses, ou só tem de uma parte, fica em "A conferir"
//   Notas          as notas fiscais emitidas, ligadas ao processo e conferidas com o empenho
//   Relatórios     preço inicial (estimado pelo órgão) x valor ganho: desconto por órgão, edital, tipo de produto e item,
//                  com Excel e versão para imprimir (RelatoriosLicitacoes.tsx, src/lib/privado/descontos.js)
// Os processos vêm de privado/leitura.json, que o GitHub Actions grava várias vezes por dia lendo a pasta pelo link público
// (scripts/privado-dados.mjs). Só os termos (documentos públicos) passam por lá; notas e pedidos vão cifrados.
import { Fragment, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { ContaGoogle, useLoginGoogle } from '../components/ContaGoogle.tsx';
import { Icon } from '../components/ui.tsx';
import { PASTA_LICITACOES_ID } from '../data/privadoConfig.ts';
import { baixarHistorico, salvarHistorico } from '../lib/historicoVitorias.js';
import { lerClientId, receberClientId, salvarClientId } from '../lib/privado/googleLogin.ts';
import type { Leitura as LeituraDrive } from '../lib/privado/organizar.ts';
import {
  avisosDaCentral,
  conferirEmpenhos,
  DIAS_PEDIDO_ANTIGO,
  ESTADOS_PREGAO,
  montarCentral,
  pedidosCobrados,
  pedidosParaEntregar,
  recadosDosPedidos,
  situacaoNaTela,
  SITUACOES_EMPENHO,
  SITUACOES_ITEM,
} from '../lib/privado/central.js';
import { cobrancasPorNota, ligarCobrancas } from '../lib/privado/cobrancas.js';
import { comoOF, nomeDoPedido } from '../lib/privado/nomePedido.js';
import { completarRef } from '../lib/privado/notas.js';
import { aReceber, DIAS_PARA_PAGAR, impedeCobrar, pagamentosPorProcesso, pagasPeloPregao, prazoDePagamento, semLancamento } from '../lib/privado/pagamentos.js';
import { lerEmpenhoEscrito } from '../lib/privado/pagamentosDaEquipe.js';
import { rotuloProcesso } from '../lib/privado/plano.js';
import { EVENTOS_PORTAL, montarDisputas, semHora } from '../lib/privado/portal.js';
import { montarAgenda } from '../lib/privado/agenda.js';
import { montarPendencias, pendenciasAbertas } from '../lib/privado/pendencias.js';
import { participacoes } from '../lib/privado/participacoes.js';
import {
  atualizarMeuEdital,
  equipe,
  escreverEmpenho,
  type Etapa,
  ETAPAS,
  marcarNotaCancelada,
  marcarNotaConcluida,
  marcarNotaPaga,
  type PedidoResolvido,
  resolverPedido,
  useFunil,
  useMeusEditais,
  usePedidosResolvidos,
  usePendenciasFeitas,
  useSincronizacao,
} from '../lib/meusEditais.ts';
import { comoFoiResolvido, DESFEITO, juntarResolvidos, RESOLVIDO_COMO } from '../lib/privado/pedidosResolvidos.js';
import { FALTAS, NOTA_FORA, referenciaDaNota, statusDaNota } from '../lib/privado/statusNota.js';
import { distanciaKm } from '../lib/filtrosEditais.js';
import { consertarAcentos } from '../lib/privado/texto.js';
import { COMPANY_PROFILE } from '../data/servicesData.ts';
import { REPRESENTANTE } from '../data/representante.ts';
import { dataBR, textoVigencia, vigencia } from '../lib/privado/relatorios.js';
import { ROUTES } from '../lib/routes.ts';
import { baixarXlsx } from '../lib/xlsx.js';
import { Cadeado, useClientesCifrados, useEquipeDoLogin, type EstadoCofre } from './prospeccaoUi.tsx';
import { Pendencias, type Anotada, type Pendencia as LinhaPendente, type PendenciasDados } from './Pendencias.tsx';
import { AConcorrer, gruposDe } from './AConcorrer.tsx';
import { ArquivoDaNota, ArquivoDoPedido } from './ArquivoDoPedido.tsx';
import RelatoriosLicitacoes from './RelatoriosLicitacoes.tsx';
import { ComprasDoPedido, FonteDasPesquisas, JaPesquisei, LinkSalvo, usePesquisas, type LinhaCompra, type PesquisasDaAgil } from './OndeComprar.tsx';
import {
  AReceber,
  type AReceberDados,
  type CobrancasDados,
  CobrancasDaNota,
  type CobrancaSolta,
  type CobrancasPorNota,
  ComPagamentos,
  FiltroPago,
  type Pagamentos,
  type PagamentosDados,
  PagouParte,
  passaNoFiltro,
  QuemPaga,
  SeloPago,
  usePagamentos,
  useSituacaoPagamento,
} from './Pagamentos.tsx';
import type { Pesquisa } from '../lib/privado/cotacao.ts';
import { comprasDoPedido, contaDaCompra, lojaDoLink, ondeComprar, quandoPesquisou } from '../lib/privado/ondeComprar.js';
import { chaveDoItem, desconto, lucroPrevisto, porcento } from '../lib/privado/descontos.js';
import { porcentagem, TAXAS_PADRAO, type Taxas } from '../lib/privado/taxas.js';

type Situacao = 'homologado' | 'em-processo';
interface Item {
  lote?: string | number | null;
  descricao: string;
  quantidade: number | null;
  medida?: string;
  unitario: number | null;
  /** preço unitário estimado pelo órgão (PNCP), quando achado */
  estimado?: number | null;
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
  /** a soma dos estimados do PNCP bate com o estimado do termo */
  estimadosConferidos?: boolean;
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
  /** "e-mail": lida do XML da NF-e que chegou por e-mail (scripts/notas.mjs) */
  origem?: string;
  /** cancelada pelo evento de cancelamento da NF-e que chegou por e-mail, ou marcada pela equipe */
  cancelado?: boolean;
  canceladaPelaEquipe?: { em: string; por: string };
  /** a equipe deu por concluída mesmo faltando alguma coisa */
  concluidaPelaEquipe?: { em: string; por: string };
  /** a DANFE, publicada cifrada (ArquivoDoPedido.tsx) */
  pdf?: string;
  /** o empenho que a equipe escreveu à mão, quando o e-mail não diz qual é */
  empenhoEscrito?: string;
  empenhoPor?: string;
  /** só o extrato do Conta Azul conhece (pagamentos.js): sem os itens nem a chave */
  doExtrato?: boolean;
}
/** Quantas notas vieram do XML da NF-e no e-mail (as outras são do relatório de NF-e) */
const notasDoEmail = (ns: Nota[]) => ns.filter((n) => n.origem === 'e-mail').length;
interface NotasDados {
  versao: number;
  atualizadoEm: string;
  fonte: string;
  faltando: number[];
  notas: Nota[];
}
interface Pedido {
  id: string;
  orgao: string;
  cnpj: string;
  cidade: string;
  /** parte: a segunda autorização (terceira...) do mesmo empenho */
  documento: { tipo: string; nome: string; numero: string; parte?: number };
  data: string;
  processo: string;
  modalidade: string;
  ata: string;
  empenho: string[];
  solicitacao: string;
  refs: string[];
  vigencia: { inicio: string; fim: string } | null;
  setor: string;
  prazo: { texto: string; ate: string };
  entrega: string;
  itens: { descricao: string; un: string; quantidade: number; unitario: number; total: number; marca?: string }[];
  total: number;
  exigencias: string[];
  conferir?: boolean;
  cancelado?: boolean;
  email?: { conversa: string; data: string; assunto: string; arquivo: string };
  /** o PDF, publicado cifrado (ArquivoDoPedido.tsx) */
  pdf?: string;
}
interface PedidosDados {
  versao: number;
  atualizadoEm: string;
  pedidos: Pedido[];
  /** situação que o Allan pediu por fora do site (pedidosResolvidos.js) */
  resolvidos?: { id: string; como: string; em?: string; por?: string }[];
  lotes?: number;
}
type SituacaoItemId = 'a-pedir' | 'parcial' | 'esgotado' | 'vencida' | 'acima' | 'aguardando';
interface Ligacao {
  tipo: 'nota' | 'pedido';
  numero?: number;
  id?: string;
  doc?: string;
  data: string;
  quantidade: number;
  total: number;
  pedido?: string;
  coberta?: boolean;
  situacao?: string;
  pelaNota?: boolean;
}
interface LinhaCentral {
  pedido: number;
  faturado: number;
  emAberto: number;
  ligacoes: Ligacao[];
  ganho: number;
  falta: number;
  saldo: number;
  situacao: { id: SituacaoItemId; texto: string; pct: number; vencendo?: boolean };
}
type EstadoPregaoId = 'valido' | 'verificar' | 'analise' | 'pediu-tudo' | 'vencido';
/** Situação do pregão (como na planilha de controle) e por quê */
interface EstadoPregao {
  id: EstadoPregaoId;
  texto: string;
  motivos: string[];
}
interface ProcessoCentral {
  /** está na planilha de controle (conferido pelo Allan) */
  conferido: boolean;
  /** o número que a planilha usa (às vezes o do pregão ou da dispensa) */
  numeroPlanilha: string;
  dataPregao: string;
  estado: EstadoPregao;
  /** itens sem nada a pedir */
  completos: number;
  v: { base: string | null; validoAte: string | null; dias: number | null; situacao: string; prorrogada?: boolean; pedido?: boolean };
  itens: LinhaCentral[];
  ganho: number;
  pedidoValor: number;
  faturado: number;
  saldo: number;
  emAbertoValor: number;
  pct: number;
  ultima: string;
  diasSemPedido: number | null;
  acima: number;
}
interface Central {
  processos: Map<string, ProcessoCentral>;
  notas: Map<
    number,
    {
      processos: string[];
      ligados: number;
      itens: number;
      semProcesso: boolean;
      porCidade: boolean;
      pedido: string;
      repetidaDe: number | null;
      modo: string;
      /** valida, cancelada, inutilizada, anulada, duplicada, perda, dispensa ou repetida */
      estado?: string;
      estadoTexto?: string;
      /** a planilha de controle cobre a nota */
      planilha?: boolean;
      /** nota a mais de um pedido que já está todo em outra */
      aMais?: string;
      /** associação, caixa escolar: pediu direto, sem empenho nem licitação */
      avulso?: boolean;
      /** venda por dispensa: a planilha diz, ou o processo (ou o pedido) dela é uma */
      dispensa?: boolean;
    }
  >;
  pedidos: Map<
    string,
    {
      processos: string[];
      ligados: number;
      /** de que item ganho é cada linha ("processo#posição") e o fator de unidade (caixa → unidade) */
      itens: ({ chave: string; k: number } | null)[];
      notas: number[];
      /** conferir: sem nota há mais de seis meses; substituido: o mesmo pedido em outro documento (`outro`) */
      situacao: 'aberto' | 'atrasado' | 'parcial' | 'conferir' | 'faturado' | 'resolvido' | 'substituido' | 'cancelado';
      /** faturado em parte: o valor que falta e, quando a conta fecha, os itens */
      falta?: number;
      itensFaltando?: { descricao: string; un: string; quantidade: number; total: number }[];
      /** chegou há mais de seis meses */
      antigo?: boolean;
      /** o prazo passou e falta entregar; atrasou: e as notas lidas já passaram do prazo (senão a nota pode ter saído depois) */
      prazoPassou?: boolean;
      atrasou?: boolean;
      outro?: string;
      /** notas que citam este pedido depois de ele já estar todo faturado */
      aMais?: number[];
      resolvido?: PedidoResolvido;
      prazo?: string;
      alemDasNotas?: boolean;
      dias?: number | null;
      /** a nota não cita o pedido: ligou pelo mesmo órgão e o mesmo valor (pelosItens: e os mesmos itens) */
      pelaSoma?: boolean;
      pelosItens?: boolean;
    }
  >;
  repetidas: Map<number, number>;
  /** até quando as notas são conhecidas (última nota, ou o extrato do Conta Azul): depois, pedido sem nota não quer dizer atraso */
  notasAte: string;
}
interface AvisoCentral {
  nivel: 'alto' | 'medio' | 'info';
  tipo: string;
  processo?: string;
  pedido?: string;
  texto: string;
  valor?: number;
}
interface Cofre<T> {
  dados: T | null;
  estado: EstadoCofre;
}
/** Planilha de controle do Allan (só da equipe): pregões conferidos, itens, situação e processo de cada nota */
interface ControleDados {
  versao: number;
  salvaEm?: string;
  ultimaNota?: number;
  licitacoes: { processo: string; orgao: string; cnpj: string; valor: number | null }[];
  itens: unknown[];
  notas: { numero: number; status: string; processo: string; emissao: string | null; total: number | null; orgao: string; cnpj: string }[];
  itensNota: unknown[];
}
/** Empenhos, AF, OF, OC e solicitações que chegaram por e-mail (o histórico; os novos vêm nos pedidos) */
interface EmpenhosDados {
  versao: number;
  atualizadoEm: string;
  documentos: {
    orgao: string;
    cnpj: string;
    cidade: string;
    data: string;
    tipo: string;
    numero: string;
    empenho: string[];
    solicitacao: string;
    total: number | null;
  }[];
}
/** Alerta do monitor de e-mail (AMM Licita, Licitar Digital, prefeituras, empenho, nota) */
interface Alerta {
  id: string;
  data: string;
  tipo: 'empenho' | 'licitacao' | 'nota' | 'orgao';
  acao: 'a-resolver' | 'a-verificar';
  origem: string;
  orgao: string;
  assunto: string;
  resumo: string;
  conversa: string;
  link?: string;
  /** o pedido que o e-mail virou, quando o PDF foi lido */
  pedido?: string;
  /** avisos dos portais (AMM Licita, Licitar Digital): o que o código leu do e-mail */
  portal?: string;
  idPortal?: string;
  processo?: string;
  pregao?: string;
  evento?: string;
  prazo?: string;
  sessao?: string;
  lotes?: string[];
}
interface Disputa {
  chave: string;
  idPortal: string;
  portal: string;
  processo: string;
  pregao: string;
  orgao: string;
  eventos: Alerta[];
  ultimo: Alerta;
  prazo: string;
  sessao: string;
  /** a data da sessão é a da volta de um processo suspenso */
  volta: boolean;
  /** chave da licitação ganha (pasta do Drive), quando o processo já virou ata */
  ganho: string;
  dias: number;
  situacao: 'prazo' | 'sessao' | 'andamento' | 'ganhou' | 'encerrado' | 'parado';
  link: string;
}
interface CustoItem {
  chave: string;
  custo: number;
  fornecedor?: string;
  data?: string;
  /** a planilha não diz a data da pesquisa: `data` é a última alteração dela */
  ate?: boolean;
  /** custo estimado: a compra pesquisada antes da licitação (o custo soma as despesas e o imposto da planilha de custos) */
  compra?: number;
  /** as porcentagens da planilha daquele pregão, quando não são as de sempre */
  taxas?: Taxas;
}
interface CustosDados {
  versao: number;
  atualizadoEm: string;
  itens: CustoItem[];
}
type MapaCustos = Map<string, CustoItem>;
/** Item ganho (chaveDoItem) → o que foi pesquisado para ele antes da licitação: link, fornecedor, marca, valor de compra */
type MapaCompras = Map<string, Pesquisa>;
/** Pedido → o que comprar, linha por linha */
type ComprasPorPedido = Map<string, LinhaCompra[]>;
interface PrecosDados {
  versao: number;
  atualizadoEm: string;
  desde: string;
  ate: string;
  abrangencia: string;
  /** [órgão, município, data, portal, id, modalidade] */
  licitacoes: [string, string, string, string, string, string][];
  /** [razão social, cidade, porte] */
  empresas: [string, string, string][];
  /** [licitação, descrição, valor unitário, quantidade, vencedora, participantes] */
  itens: [number, string, number, number | null, number, number | null][];
}
interface AlertasDados {
  versao: number;
  atualizadoEm: string;
  alertas: Alerta[];
}
/** O empenho citado na nota x o que chegou por e-mail (central.js, conferirEmpenhos). `certo`: o que o e-mail prova quando ela trocou o número */
interface ConferenciaDaNota {
  situacao: string;
  /** documento: o pedido de onde veio o empenho ou, quando ele não traz empenho, o número que vale ("SF 123/2025") */
  itens: {
    citado: string;
    situacao: string;
    sugestao: string;
    certo?: string;
    erro?: string;
    cancelado?: boolean;
    documento?: string;
    nomeDocumento?: string;
  }[];
  carta: boolean;
}
type Conferencia = Map<number, ConferenciaDaNota>;
/** Nota que vale e não está no extrato do Conta Azul (pagamentos.js, semLancamento): porque vazio é para conferir */
interface ForaDoExtrato {
  nota: Nota;
  porque: string;
  tipo: 'refeita' | 'cancelado' | '';
}
/** As listas cifradas da central (notas, pedidos, planilha de controle e empenhos do e-mail) abrem juntas, com o login do Privado */
/** licitação → quanto entrou e quanto falta receber das notas dela */
type Recebidos = Map<string, { recebido: number; falta: number; perda: number; notasEmAberto: number; dias: number }>;

interface Listas {
  notas: Cofre<NotasDados>;
  pedidos: Cofre<PedidosDados>;
  controle: Cofre<ControleDados>;
  empenhos: Cofre<EmpenhosDados>;
  alertas: Cofre<AlertasDados>;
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

const COR_ESTADO: Record<EstadoPregaoId, string> = {
  valido: 'bg-emerald-100 text-emerald-800',
  verificar: 'bg-amber-100 text-amber-900',
  analise: 'bg-sky-100 text-sky-900',
  'pediu-tudo': 'bg-slate-200 text-slate-700',
  vencido: 'bg-red-50 text-red-800',
};
function EstadoSelo({ e }: { e: EstadoPregao }) {
  return <span className={`inline-block rounded-full font-bold whitespace-nowrap px-2.5 py-1 text-xs ${COR_ESTADO[e.id]}`}>{e.texto.toUpperCase()}</span>;
}

/** Filtro da situação do pregão: válido, passível de verificar, em análise, pediu tudo, vencido */
function FiltroEstado({ valor, mudar, contagem }: { valor: '' | EstadoPregaoId; mudar: (v: '' | EstadoPregaoId) => void; contagem: Record<string, number> }) {
  return (
    <div role="group" aria-label="Situação do pregão" className="flex flex-wrap gap-2">
      {([['', 'Todos'], ...ESTADOS_PREGAO] as [string, string][]).map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={valor === v}
          onClick={() => mudar(v as '' | EstadoPregaoId)}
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

/** Quanto do pregão já foi entregue (pelas notas e pedidos) */
function Entregue({ c }: { c: ProcessoCentral | null | undefined }) {
  if (!c || !c.itens.length) return <span className="text-slate-400">—</span>;
  if (c.completos >= c.itens.length) return <span className="font-semibold text-emerald-700">Tudo entregue</span>;
  return (
    <span className="block">
      <span className="tabular-nums">
        {c.completos} de {c.itens.length} itens
      </span>
      <span className="block text-xs text-slate-500">falta {moeda(c.saldo)}</span>
    </span>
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

/** Colunas de pagamento: o primeiro clique mostra quem deve (há mais tempo ou o maior valor) */
const DO_MAIOR = new Set(['pago', 'recebido', 'falta']);
function useOrdem(inicial: string, dirInicial: Direcao = 'desc') {
  const [ordem, setOrdem] = useState<{ col: string; dir: Direcao }>({ col: inicial, dir: dirInicial });
  const ordenar = (col: string) =>
    setOrdem((o) => (o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: DO_MAIOR.has(col) ? 'desc' : 'asc' }));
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

type Aba = 'painel' | 'concorrer' | 'agenda' | 'disputa' | 'lance' | 'inicial' | 'acompanhamento' | 'itens' | 'pedidos' | 'notas' | 'relatorios';
/** O submenu Pregões: tudo o que vem antes de ganhar */
type AbaPregoes = Extract<Aba, 'concorrer' | 'disputa' | 'lance'>;
const PREGOES: [AbaPregoes, string, string, string][] = [
  ['concorrer', 'A concorrer', 'flag', 'Onde vamos entrar: a data, a proposta e o resultado'],
  ['disputa', 'Em disputa', 'gavel', 'O que a AMM Licita e a Licitar Digital avisaram'],
  ['lance', 'Antes do lance', 'calc', 'Preço de referência, o que já pesquisei e se vale a pena'],
];
const ehPregoes = (a: Aba): a is AbaPregoes => PREGOES.some(([id]) => id === a);
/** Cada tela tem o seu endereço (/privado/#agenda, #pregoes, #a-concorrer...); #licitacoes-agil abre no Painel */
const ABA_DO_ENDERECO: Record<string, Aba> = {
  '#agenda': 'agenda',
  '#pregoes': 'concorrer',
  '#a-concorrer': 'concorrer',
  '#em-disputa': 'disputa',
  '#antes-do-lance': 'lance',
  '#pedidos': 'pedidos',
};
const abaDoEndereco = (): Aba => ABA_DO_ENDERECO[window.location.hash] || 'painel';

export default function LicitacoesAgil() {
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aba, setAba] = useState<Aba>(abaDoEndereco);
  // "Pregões" volta na última tela que estava aberta nele
  const [dePregoes, setDePregoes] = useState<AbaPregoes>('concorrer');
  if (ehPregoes(aba) && aba !== dePregoes) setDePregoes(aba);
  useEffect(() => {
    const aoMudar = () => setAba(abaDoEndereco());
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);
  const [processoItens, setProcessoItens] = useState('');
  const [verReler, setVerReler] = useState(false);
  const [pedidoAberto, setPedidoAberto] = useState('');
  const [filtroPedidos, setFiltroPedidos] = useState('');
  const cofreNotas = useClientesCifrados<NotasDados>('notas');
  const cofrePedidos = useClientesCifrados<PedidosDados>('pedidos');
  const cofreControle = useClientesCifrados<ControleDados>('controle');
  const cofreEmpenhos = useClientesCifrados<EmpenhosDados>('empenhos');
  const cofreAlertas = useClientesCifrados<AlertasDados>('alertas');
  const cofrePrecos = useClientesCifrados<PrecosDados>('precos');
  const cofreCustos = useClientesCifrados<CustosDados>('custos');
  const cofrePagamentos = useClientesCifrados<PagamentosDados>('pagamentos');
  const cofreCobrancas = useClientesCifrados<CobrancasDados>('cobrancas');
  const cofrePendencias = useClientesCifrados<PendenciasDados>('pendencias');
  const digitados: MapaCustos = useMemo(() => new Map((cofreCustos.dados?.itens || []).map((c) => [c.chave, c])), [cofreCustos.dados]);
  const pesquisas = usePesquisas();
  const listas: Listas = {
    notas: cofreNotas,
    pedidos: cofrePedidos,
    controle: cofreControle,
    empenhos: cofreEmpenhos,
    alertas: cofreAlertas,
  };
  const { vistos, marcarVisto } = useVistos();

  const carregar = async () => {
    setErro('');
    setCarregando(true);
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}privado/leitura.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      const l = (await r.json()) as Leitura;
      for (const p of l.resultado.processos) {
        p.objeto = consertarAcentos(p.objeto);
        for (const it of p.itens) it.descricao = consertarAcentos(it.descricao);
      }
      setLeitura(l);
      salvarHistorico(l.resultado.processos, (p: Processo) => vigencia(p).situacao);
    } catch {
      setErro('A leitura da pasta ainda não foi publicada. Ela é feita sozinha várias vezes por dia; para não esperar, use "Reler a pasta agora".');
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
  const notasLidas = useMemo(() => (cofreNotas.dados?.notas || []).map((n) => completarRef(n) as Nota), [cofreNotas.dados]);
  // pago ou não pago: o extrato do Conta Azul, que também traz as notas que a central ainda não leu
  const { pagamentos, notas, daEquipe } = usePagamentos<Nota>(cofrePagamentos, notasLidas);
  const pedidos = useMemo(() => cofrePedidos.dados?.pedidos || [], [cofrePedidos.dados]);
  const marcados = usePedidosResolvidos();
  const resolvidos = useMemo(() => juntarResolvidos(cofrePedidos.dados?.resolvidos, marcados), [cofrePedidos.dados, marcados]);
  const central = useMemo(
    () =>
      cofreNotas.dados ? (montarCentral(processos, notas, pedidos, undefined, cofreControle.dados, resolvidos, pagamentos.em) as unknown as Central) : null,
    [processos, notas, pedidos, cofreNotas.dados, cofreControle.dados, resolvidos, pagamentos.em],
  );
  // onde comprar cada item ganho (a pesquisa de antes da licitação) e, por ela, o custo dos que ninguém digitou
  const compras = useMemo(() => ondeComprar(processos, pesquisas.abas) as MapaCompras, [processos, pesquisas.abas]);
  const custos = useMemo(() => custosComPesquisa(processos, digitados, compras), [processos, digitados, compras]);
  const comprasPorPedido: ComprasPorPedido = useMemo(() => {
    const porChave = new Map(processos.map((p) => [p.chave, p]));
    return new Map(pedidos.map((pd) => [pd.id, comprasDoPedido(pd, central?.pedidos.get(pd.id)?.itens, porChave, compras) as LinhaCompra[]]));
  }, [processos, pedidos, central, compras]);
  const avisos = useMemo(() => (central ? (avisosDaCentral(processos, central, notas, pedidos) as AvisoCentral[]) : []), [central, processos, notas, pedidos]);
  // empenho citado em cada nota x o que chegou por e-mail (histórico + pedidos novos)
  const conferencia = useMemo(() => {
    if (!cofreNotas.dados) return null;
    const dosPedidos = pedidos.map((pd) => ({
      orgao: pd.orgao,
      cnpj: pd.cnpj,
      cidade: pd.cidade,
      data: (pd.email?.data || pd.data || '').slice(0, 10),
      tipo: pd.documento?.tipo || '',
      numero: pd.documento?.numero || '',
      empenho: pd.empenho || [],
      solicitacao: pd.solicitacao || '',
      refs: pd.refs || [],
      total: pd.total,
      cancelado: !!pd.cancelado,
    }));
    const porId = new Map(pedidos.map((pd) => [pd.id, pd]));
    const pedidoDaNota = new Map(notas.map((n) => [n.numero, porId.get(central?.notas.get(n.numero)?.pedido || central?.notas.get(n.numero)?.aMais || '')]));
    // a nota que veio só do extrato não diz o que ela cita: entra só com o pedido já ligado a ela, ou com o empenho escrito à mão
    return conferirEmpenhos(
      notas.filter((n) => !n.doExtrato || n.empenhoEscrito || pedidoDaNota.get(n.numero)),
      [...(cofreEmpenhos.dados?.documentos || []), ...dosPedidos],
      processos,
      cofreControle.dados,
      pedidoDaNota,
      new Set([...(central?.notas || [])].filter(([, i]) => i.dispensa).map(([k]) => k)),
      pagasPeloPregao(notas, central, pagamentos),
    ) as Conferencia;
  }, [cofreNotas.dados, notas, pedidos, processos, central, cofreEmpenhos.dados, cofreControle.dados, pagamentos]);
  const alertas = useMemo(() => cofreAlertas.dados?.alertas || [], [cofreAlertas.dados]);
  // quando cada nota foi cobrada: os e-mails, levados às notas que estavam em aberto, e o que a equipe marcou
  const { cobradas, soltas } = useMemo(() => {
    const l = ligarCobrancas(cofreCobrancas.dados?.cobrancas, { notas, pedidos, central, pagamentos, alertas });
    const recente = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    return {
      cobradas: cobrancasPorNota(l.ligadas, daEquipe) as CobrancasPorNota,
      soltas: (central ? l.soltas : []).filter((c) => c.dia >= recente) as CobrancaSolta[],
    };
  }, [cofreCobrancas.dados, notas, pedidos, central, pagamentos, alertas, daEquipe]);
  // nota que cita um empenho com um dígito trocado: o pedido provavelmente já foi faturado (a nota é que precisa de correção)
  const provaveis = useMemo(() => notasProvaveis(conferencia), [conferencia]);
  const recados = useMemo(() => recadosDosPedidos(pedidos, alertas, central, notas) as Recados, [pedidos, alertas, central, notas]);
  const resolver = useMemo(
    () => montarAResolver(pedidos, central, alertas, vistos, provaveis, recados),
    [pedidos, central, alertas, vistos, provaveis, recados],
  );
  const receber = useMemo(
    () => aReceber({ notas, pedidos, processos, central, pagamentos, recados } as never) as unknown as AReceberDados,
    [notas, pedidos, processos, central, pagamentos, recados],
  );
  const foraDoExtrato = useMemo(() => semLancamento(notas, central, pagamentos as never, pedidos) as ForaDoExtrato[], [notas, central, pagamentos, pedidos]);
  const recebidos = useMemo(() => pagamentosPorProcesso(notas, central, pagamentos as never) as Recebidos, [notas, central, pagamentos]);
  const notaVale = useCallback((n: { numero: number }) => !NOTA_FORA.has(central?.notas.get(n.numero)?.estado || ''), [central]);
  const nomesDosOrgaos = useMemo(
    () =>
      new Map(
        [...processos.map((p) => [p.cnpjOrgao, p.orgao]), ...pedidos.map((pd) => [pd.cnpj, pd.orgao])].map(([c, o]) => [
          String(c || '').replace(/\D/g, ''),
          o || '',
        ]),
      ),
    [processos, pedidos],
  );
  const [filtroPagoNotas, setFiltroPagoNotas] = useState('');
  const [notaParaAbrir, setNotaParaAbrir] = useState<number | null>(null);
  const [statusNotas, setStatusNotas] = useState<StatusFiltro>('');
  const verNotas = (filtro: string, status: StatusFiltro = '') => {
    setNotaParaAbrir(null);
    setFiltroPagoNotas(filtro);
    setStatusNotas(status);
    setAba('notas');
  };
  const verNota = (numero: number) => {
    setFiltroPagoNotas('');
    setStatusNotas('');
    setNotaParaAbrir(numero);
    setAba('notas');
  };
  const disputas = useMemo(() => montarDisputas(alertas, processos) as Disputa[], [alertas, processos]);
  const avisosVisiveis = useMemo(() => {
    const porId = new Map(pedidos.map((pd) => [pd.id, pd]));
    return avisos.filter((a) => !a.pedido || !porId.has(a.pedido) || !notaProvavelDe(porId.get(a.pedido) as Pedido, provaveis));
  }, [avisos, pedidos, provaveis]);
  const resumo = useMemo(
    () => resumoDoPainel(processos, central, notas, conferencia, pagamentos, foraDoExtrato),
    [processos, central, notas, conferencia, pagamentos, foraDoExtrato],
  );
  // reequilíbrio só com custo digitado: o pesquisado é o preço de antes da licitação, não prova aumento
  const reequilibrio = useMemo(() => itensParaReequilibrio(processos, central, digitados), [processos, central, digitados]);
  const pedidosAbertos = resolver.abertos.length;
  // as licitações em que a Ágil vai entrar (planilha de custos criada, ou marcadas em Meus editais)
  useEquipeDoLogin();
  const meus = useMeusEditais();
  // pendências anotadas (scripts/pendencias.mjs), sem as que a equipe já deu por feitas
  const feitas = usePendenciasFeitas();
  const anotadas = useMemo(() => cofrePendencias.dados?.pendencias || [], [cofrePendencias.dados]);
  const pendentes = useMemo(
    () => pendenciasAbertas(anotadas, feitas, central ? new Set(resolver.abertos.map((pd) => pd.id)) : null) as Anotada[],
    [anotadas, feitas, central, resolver],
  );
  const agenda = useMemo(
    () =>
      montarAgenda({
        disputas,
        pedidos: pedidos.filter((pd) => !notaProvavelDe(pd, provaveis)),
        central,
        processos,
        participacoes: participacoes(meus),
        pendencias: pendentes,
      }) as ItemAgenda[],
    [disputas, pedidos, provaveis, central, processos, meus, pendentes],
  );
  const concorrer = useMemo(() => gruposDe(meus, disputas), [meus, disputas]);
  const agendaSemana = agenda.filter((e) => e.atrasado || e.semNota || (e.dia >= hojeBrasilia() && new Date(e.data).getTime() - Date.now() < 7 * 864e5)).length;
  const urgentes = avisosVisiveis.filter((a) => a.nivel === 'alto').length;
  const prazosAbertos = disputas.filter((d) => d.situacao === 'prazo').length;
  const disputasAtivas = disputas.filter((d) => d.situacao === 'prazo' || d.situacao === 'sessao' || d.situacao === 'andamento').length;
  const verItens = (chave: string) => {
    setProcessoItens(chave);
    setAba('itens');
  };
  const verPedido = (id: string) => {
    setFiltroPedidos('');
    setPedidoAberto(id);
    setAba('pedidos');
  };
  const verPedidosDe = (situacao: string) => {
    setPedidoAberto('');
    setFiltroPedidos(situacao);
    setAba('pedidos');
  };

  const contaPregoes: Record<AbaPregoes, number | null> = {
    concorrer: concorrer.concorrer.length + concorrer.resultado.length || null,
    disputa: disputasAtivas || null,
    lance: null,
  };
  const abas: [Aba | 'pregoes', string, string, string | number | null][] = [
    ['painel', 'Painel', 'chart', prazosAbertos + resolver.abertos.length + resolver.empenhos.length + resolver.novos || null],
    ['pregoes', 'Pregões', 'gavel', (contaPregoes.concorrer || 0) + (contaPregoes.disputa || 0) || null],
    ['agenda', 'Agenda', 'calendar', agendaSemana || null],
    ['inicial', 'Licitações', 'doc', numeros.licitacoes],
    ['acompanhamento', 'Atas e saldos', 'bank', urgentes || null],
    ['itens', 'Itens', 'box', numeros.itens],
    ['pedidos', 'Pedidos', 'clock', pedidosAbertos || null],
    ['notas', 'Notas', 'receipt', resumo.notasCorrigir || null],
    ['relatorios', 'Relatórios', 'desconto', null],
  ];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Licitações Ágil</h1>
          <p className="mt-1 text-[15px] text-slate-600">
            Controle das licitações: disputas, atas, pedidos e notas
            {leitura && (
              <>
                {' '}
                · pasta{' '}
                <a href={leitura.raiz.webViewLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0369B3] underline">
                  {leitura.raiz.name}
                </a>{' '}
                lida em {dataBR(leitura.atualizadoEm, true)} · relida sozinha várias vezes por dia
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={carregar} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}>
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => setVerReler(!verReler)}
            aria-expanded={verReler}
            aria-controls="como-reler"
            className={`${botao} border-2 border-slate-200 text-slate-700 hover:border-[#0478CA]`}
          >
            Reler a pasta agora
          </button>
        </div>
      </div>
      {verReler && (
        <div id="como-reler" className="mt-4 p-4 sm:p-5 rounded-2xl bg-white border-2 border-[#0478CA]/30 text-[15px] text-slate-700 max-w-3xl">
          <p className="font-bold text-[#0F2053]">Quem relê a pasta é o GitHub: o site não consegue pedir sozinho</p>
          <p className="mt-1">
            A pasta é relida sozinha várias vezes por dia, sem hora exata (depende da fila do GitHub), e também sempre que o monitor de e-mail grava algo. Só
            precisa pedir agora se você acabou de pôr arquivos novos na pasta e não quer esperar algumas horas:
          </p>
          <ol className="mt-2 list-decimal pl-5 space-y-1">
            <li>
              Clique em <strong>Abrir o GitHub</strong> (se ele pedir, entre com a conta da Ágil).
            </li>
            <li>
              Lá, à direita, clique em <strong>Run workflow</strong> e depois no botão verde <strong>Run workflow</strong>.
            </li>
            <li>
              Espere de 5 a 10 minutos e clique em <strong>Atualizar</strong> aqui.
            </li>
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={RELER_AGORA} target="_blank" rel="noopener noreferrer" className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
              Abrir o GitHub
            </a>
            <button type="button" onClick={() => setVerReler(false)} className={`${botao} border-2 border-slate-200 text-slate-700 hover:border-[#0478CA]`}>
              Fechar
            </button>
          </div>
        </div>
      )}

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
          {/* uma linha só: ícones na tela larga, e rola para o lado no celular */}
          <div
            role="tablist"
            aria-label="Telas da central"
            className="mt-6 flex flex-nowrap gap-0.5 p-1 rounded-2xl bg-slate-200/60 overflow-x-auto overscroll-x-contain"
          >
            {abas.map(([id, label, icone, n]) => {
              const aberta = id === 'pregoes' ? ehPregoes(aba) : aba === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`aba-${id}`}
                  aria-selected={aberta}
                  aria-controls={`painel-${id === 'pregoes' ? dePregoes : id}`}
                  onClick={(e) => {
                    setAba(id === 'pregoes' ? dePregoes : id);
                    e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  }}
                  className={`flex-[1_0_auto] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[15px] font-bold cursor-pointer whitespace-nowrap ${
                    aberta ? 'bg-white text-[#0F2053] shadow-sm' : 'text-slate-600 hover:text-[#0F2053]'
                  }`}
                >
                  <Icon name={icone} className="hidden min-[1400px]:block w-4 h-4 shrink-0" />
                  {label}
                  {n != null && (
                    <span
                      className={`px-1.5 py-px rounded-full text-[11px] leading-4 tabular-nums ${
                        (id === 'painel' && (prazosAbertos || resolver.abertos.some((pd) => central?.pedidos.get(pd.id)?.situacao === 'atrasado'))) ||
                        (id === 'pregoes' && prazosAbertos) ||
                        id === 'acompanhamento'
                          ? 'bg-red-100 text-red-800'
                          : ['painel', 'pregoes', 'agenda', 'pedidos', 'notas'].includes(id)
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {typeof n === 'number' ? n.toLocaleString('pt-BR') : n}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {ehPregoes(aba) && (
            <div role="tablist" aria-label="Pregões" className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
              {PREGOES.map(([id, nome, icone, texto]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`aba-${id}`}
                  aria-selected={aba === id}
                  aria-controls={`painel-${id}`}
                  onClick={() => setAba(id)}
                  className={`px-2 py-2.5 sm:px-4 sm:py-3 rounded-2xl border-2 text-center sm:text-left cursor-pointer ${
                    aba === id ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-200 text-[#0F2053] hover:border-[#0478CA]'
                  }`}
                >
                  <span className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 text-[15px] sm:text-base font-bold">
                    <Icon name={icone} className="hidden sm:block w-5 h-5 shrink-0" />
                    {nome}
                    {contaPregoes[id] != null && (
                      <span
                        className={`px-1.5 py-px rounded-full text-xs tabular-nums ${aba === id ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'}`}
                      >
                        {contaPregoes[id]}
                      </span>
                    )}
                  </span>
                  <span className={`hidden sm:block mt-0.5 text-sm ${aba === id ? 'text-white/80' : 'text-slate-600'}`}>{texto}</span>
                </button>
              ))}
            </div>
          )}

          <ComPagamentos pagamentos={pagamentos} notas={notas} cobradas={cobradas}>
            <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`} className="mt-4">
              {aba === 'painel' && (
                <Painel
                  resumo={resumo}
                  reequilibrio={reequilibrio}
                  disputas={disputas}
                  concorrer={concorrer}
                  proximas={agenda.filter((e) => e.participacao && e.dia >= hojeBrasilia())}
                  recados={recados}
                  verPedidosDe={verPedidosDe}
                  resolver={resolver}
                  listas={listas}
                  central={central}
                  comprar={comprasPorPedido}
                  irPara={setAba}
                  verPedido={verPedido}
                  verItens={verItens}
                  marcarVisto={marcarVisto}
                  receber={receber}
                  verNotas={verNotas}
                  blocoPendencias={
                    central && (
                      <BlocoPendencias
                        agenda={agenda}
                        anotadas={anotadas}
                        pendentes={pendentes}
                        feitas={feitas}
                        resolver={resolver}
                        receber={receber}
                        notas={notas}
                        pedidos={pedidos}
                        central={central}
                        conferencia={conferencia}
                        foraDoExtrato={foraDoExtrato}
                        verPedido={verPedido}
                        verPedidosDe={verPedidosDe}
                        verItens={verItens}
                        verNotas={verNotas}
                        irPara={setAba}
                      />
                    )
                  }
                  blocoReceber={
                    central && (
                      <AReceber
                        r={receber}
                        pagamentos={pagamentos}
                        base={cofrePagamentos.dados}
                        semLancamento={foraDoExtrato}
                        cobradas={cobradas}
                        marcas={daEquipe.cobrancas}
                        emails={cofreCobrancas.dados}
                        soltas={soltas}
                        verPedido={verPedido}
                        verNota={verNota}
                        verNotas={verNotas}
                      />
                    )
                  }
                />
              )}
              {aba === 'concorrer' && <AConcorrer grupos={concorrer} meus={meus} abas={pesquisas.abas} />}
              {aba === 'agenda' && (
                <Agenda
                  agenda={agenda}
                  notasAte={central?.notasAte || ''}
                  semData={concorrer.concorrer.filter((l) => l.passo.id === 'sem-data').length}
                  verPedido={verPedido}
                  verItens={verItens}
                  irPara={setAba}
                />
              )}
              {aba === 'disputa' && <EmDisputa disputas={disputas} listas={listas} verItens={verItens} />}
              {aba === 'lance' && (
                <AntesDoLance precos={cofrePrecos} processos={processos} notas={notas} central={central} pesquisas={pesquisas} pagamentos={pagamentos} />
              )}
              {aba === 'inicial' && (
                <>
                  <Inicial processos={processos} verItens={verItens} central={central} custos={custos} recebidos={recebidos} />
                  <OrganizarPasta leitura={leitura} recarregar={carregar} />
                </>
              )}
              {aba === 'acompanhamento' && (
                <Acompanhamento
                  processos={processos}
                  central={central}
                  avisos={avisosVisiveis}
                  abertos={resolver.abertos}
                  custos={custos}
                  listas={listas}
                  pedidos={pedidos}
                  recebidos={recebidos}
                  verItens={verItens}
                  verPedido={verPedido}
                />
              )}
              {aba === 'itens' && (
                <ItensGanhos
                  processos={processos}
                  processo={processoItens}
                  limparProcesso={() => setProcessoItens('')}
                  central={central}
                  listas={listas}
                  custos={custos}
                  compras={compras}
                  pesquisas={pesquisas}
                />
              )}
              {aba === 'pedidos' && (
                <Pedidos
                  pedidos={pedidos}
                  central={central}
                  provaveis={provaveis}
                  listas={listas}
                  processos={processos}
                  recados={recados}
                  situacao={filtroPedidos}
                  setSituacao={setFiltroPedidos}
                  aberto={pedidoAberto}
                  abrir={setPedidoAberto}
                  verItens={verItens}
                  verNota={verNota}
                  comprar={comprasPorPedido}
                  pesquisas={pesquisas}
                />
              )}
              {aba === 'notas' && (
                <NotasEmitidas
                  notas={notas}
                  pedidos={pedidos}
                  listas={listas}
                  central={central}
                  processos={processos}
                  conferencia={conferencia}
                  foraDoExtrato={foraDoExtrato}
                  receber={receber}
                  pago={filtroPagoNotas}
                  setPago={setFiltroPagoNotas}
                  statusInicial={statusNotas}
                  verPedido={verPedido}
                  abrirNota={notaParaAbrir}
                  aberta={() => setNotaParaAbrir(null)}
                />
              )}
              {aba === 'relatorios' && (
                <>
                  {central && <QuemPaga notas={notas} pagamentos={pagamentos} valem={notaVale} nomes={nomesDosOrgaos} />}
                  <RelatoriosLicitacoes processos={processos} verItens={verItens} custos={custos} />
                </>
              )}
            </div>
          </ComPagamentos>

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

function Inicial({
  processos,
  verItens,
  central,
  custos,
  recebidos,
}: {
  processos: Processo[];
  verItens: (chave: string) => void;
  central: Central | null;
  custos: MapaCustos;
  recebidos: Recebidos;
}) {
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<'' | Situacao>('');
  const [estado, setEstado] = useState<'' | EstadoPregaoId>('');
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
  const contagemEstado = useMemo(() => {
    const n: Record<string, number> = { todos: base.length };
    for (const p of base) {
      const id = central?.processos.get(p.chave)?.estado.id;
      if (id) n[id] = (n[id] || 0) + 1;
    }
    return n;
  }, [base, central]);
  const lista = useMemo(() => {
    const cDe = (p: Processo) => central?.processos.get(p.chave);
    const valor: Record<string, (p: Processo) => string | number | null> = {
      processo: (p) => `${p.processo.ano}-${pad3(String(p.processo.numero)).padStart(8, '0')}`,
      id: (p) => (p.amm ? Number(p.amm) : null),
      pregao: (p) => cDe(p)?.dataPregao || p.dataPregao,
      // o que falta receber primeiro; depois, o que já entrou
      recebido: (p) => (recebidos.get(p.chave)?.falta ? 1e9 + recebidos.get(p.chave)!.falta : (recebidos.get(p.chave)?.recebido ?? null)),
      entregue: (p) => {
        const c = cDe(p);
        return c && c.itens.length ? c.completos / c.itens.length : null;
      },
      estado: (p) => {
        const c = cDe(p);
        return c ? ESTADOS_PREGAO.findIndex(([id]) => id === c.estado.id) : null;
      },
      termo: (p) => dataDoTermo(p),
      orgao: (p) => p.orgao,
      cnpj: (p) => p.cnpjOrgao,
      valor: (p) => p.estimadoAgil,
      contrato: (p) => p.valorAgil,
      situacao: (p) => p.situacao,
    };
    const f = valor[ordem.col] || valor.termo;
    return base
      .filter((p) => (!situacao || p.situacao === situacao) && (!estado || cDe(p)?.estado.id === estado))
      .sort((a, b) => comparar(f(a), f(b), ordem.dir) || a.orgao.localeCompare(b.orgao, 'pt-BR'));
  }, [base, situacao, estado, ordem, central, recebidos]);

  const numeros = {
    homologados: processos.filter((p) => p.situacao === 'homologado').length,
    emProcesso: processos.filter((p) => p.situacao === 'em-processo').length,
    contratado: soma(processos, (p) => p.valorAgil),
    itens: processos.reduce((s, p) => s + p.itens.length, 0),
    orgaos: new Set(processos.map((p) => p.orgao)).size,
  };
  return (
    <section aria-label="Licitações ganhas">
      <div className="mb-4 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {(
          [
            ['Licitações ganhas', processos.length.toLocaleString('pt-BR'), ''],
            ['Homologadas', numeros.homologados.toLocaleString('pt-BR'), ''],
            ['Em processo', numeros.emProcesso.toLocaleString('pt-BR'), ''],
            ['Ganho (homologado)', moeda(numeros.contratado), 'col-span-2 md:col-span-1'],
            ['Itens ganhos', numeros.itens.toLocaleString('pt-BR'), ''],
            ['Órgãos', numeros.orgaos.toLocaleString('pt-BR'), ''],
          ] as const
        ).map(([k, v, extra]) => (
          <div key={k} className={`p-4 rounded-2xl bg-white border border-slate-200 ${extra}`}>
            <p className="text-sm text-slate-500">{k}</p>
            <p className="mt-1 text-lg sm:text-xl font-bold tabular-nums text-[#0F2053] sm:whitespace-nowrap">{v}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {central ? (
          <FiltroEstado valor={estado} mudar={setEstado} contagem={contagemEstado} />
        ) : (
          <FiltroSituacao valor={situacao} mudar={setSituacao} contagem={contagem} />
        )}
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        <Opcoes valor={ano} mudar={setAno} rotulo="Ano do processo" todos="Todos os anos" opcoes={anos} />
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por órgão, processo, ID, CNPJ ou objeto" />
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full min-w-[74rem] text-sm">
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
              <Cabecalho id="termo" ordem={ordem} ordenar={ordenar} largura="min-w-[7.5rem]" dica="Data do termo de homologação ou, sem ele, de adjudicação">
                Data do termo
              </Cabecalho>
              <Cabecalho id="orgao" ordem={ordem} ordenar={ordenar}>
                Organização e CNPJ
              </Cabecalho>
              <Cabecalho
                id="valor"
                ordem={ordem}
                ordenar={ordenar}
                direita
                dica="Preço inicial: o valor estimado (de referência) dos lotes que a Ágil ganhou, como está no termo"
              >
                Preço inicial (estimado)
              </Cabecalho>
              <Cabecalho
                id="contrato"
                ordem={ordem}
                ordenar={ordenar}
                direita
                dica="Valor homologado para a Ágil: a soma do que ela ganhou no processo (é o valor do contrato ou da ata). Embaixo, o desconto sobre o preço inicial (quanto menor, melhor a margem)"
              >
                Ganho (homologado)
              </Cabecalho>
              <Cabecalho id="entregue" ordem={ordem} ordenar={ordenar} dica="Itens sem nada a pedir (pelas notas e pedidos) e o que ainda falta pedir">
                Entregue
              </Cabecalho>
              {recebidos.size > 0 && (
                <Cabecalho
                  id="recebido"
                  ordem={ordem}
                  ordenar={ordenar}
                  direita
                  dica="Das notas desta licitação, quanto já entrou e quanto falta receber (extrato do Conta Azul)"
                >
                  Recebido
                </Cabecalho>
              )}
              <Cabecalho
                id={central ? 'estado' : 'situacao'}
                ordem={ordem}
                ordenar={ordenar}
                dica="Válido: com saldo e valendo · Passível de verificar: algo a conferir (item acima do ganho, ou um ano do pregão já passou e a ata ainda vale) · Em análise: sem homologação · Pediu tudo · Vencido"
              >
                Situação
              </Cabecalho>
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => {
              const abrir = aberto === p.chave;
              const c = central?.processos.get(p.chave);
              return (
                <Fragment key={p.chave}>
                  <tr className={`border-b border-slate-100 align-top ${abrir ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'}`}>
                    <td className="px-2 py-3 whitespace-nowrap">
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
                    <td className="px-2 py-3 tabular-nums whitespace-nowrap">
                      {p.amm ? (
                        <a href={p.linkAmm} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0369B3] underline">
                          {p.amm}
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-2 py-3 tabular-nums whitespace-nowrap">
                      <DiaEHora iso={p.dataPregao || c?.dataPregao || ''} />
                    </td>
                    <td className="px-2 py-3 tabular-nums whitespace-nowrap">
                      {dataBR(dataDoTermo(p) || '') || <span className="text-slate-400">—</span>}
                      <span className="block text-xs text-slate-500">{p.dataHomologacao ? 'homologação' : p.dataAdjudicacao ? 'adjudicação' : ''}</span>
                    </td>
                    <td className="px-2 py-3 min-w-[11rem]">
                      {p.orgao}
                      <span className="block text-xs text-slate-500 tabular-nums">{p.cnpjOrgao || '—'}</span>
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">{moeda(p.estimadoAgil)}</td>
                    <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap font-bold text-[#0F2053]">
                      {moeda(p.valorAgil)}
                      <DescontoPequeno d={desconto(p.estimadoAgil, p.valorAgil)} />
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap">
                      <Entregue c={c} />
                    </td>
                    {recebidos.size > 0 && (
                      <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                        <Recebido r={recebidos.get(p.chave)} />
                      </td>
                    )}
                    <td className="px-2 py-3 min-w-[9.5rem]">
                      {c ? (
                        <>
                          <EstadoSelo e={c.estado} />
                          {c.estado.motivos[0] && <span className="block mt-1 text-xs text-slate-600">{c.estado.motivos[0]}</span>}
                          <span className={`block mt-0.5 text-xs ${c.conferido ? 'text-emerald-700' : 'text-amber-800'}`}>
                            {c.conferido ? '✓ conferido na planilha' : 'fora da planilha de controle'}
                          </span>
                        </>
                      ) : (
                        <SituacaoSelo s={p.situacao} />
                      )}
                    </td>
                  </tr>
                  {abrir && (
                    <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                      <td colSpan={recebidos.size > 0 ? 10 : 9} className="px-4 pb-4 pt-1">
                        <Detalhe
                          p={p}
                          verItens={() => verItens(p.chave)}
                          c={central?.processos.get(p.chave) || null}
                          custos={custos}
                          recebido={recebidos.get(p.chave)}
                        />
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
                <td className="p-3" colSpan={5}>
                  {lista.length} {lista.length === 1 ? 'licitação' : 'licitações'}
                </td>
                <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista, (p) => p.estimadoAgil))}</td>
                <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                  {moeda(soma(lista, (p) => p.valorAgil))}
                  <DescontoPequeno
                    d={desconto(
                      soma(
                        lista.filter((p) => p.estimadoAgil && p.valorAgil != null),
                        (p) => p.estimadoAgil,
                      ),
                      soma(
                        lista.filter((p) => p.estimadoAgil && p.valorAgil != null),
                        (p) => p.valorAgil,
                      ),
                    )}
                  />
                </td>
                <td />
                {recebidos.size > 0 && (
                  <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                    {moeda(soma(lista, (p) => recebidos.get(p.chave)?.recebido))}
                    {soma(lista, (p) => recebidos.get(p.chave)?.falta) > 0 && (
                      <span className="block text-xs text-red-700">falta {moeda(soma(lista, (p) => recebidos.get(p.chave)?.falta))}</span>
                    )}
                  </td>
                )}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
        {!lista.length && <p className="p-6 text-center text-slate-600">Nenhuma licitação com esse filtro.</p>}
      </div>
      <p className="mt-2 text-sm text-slate-500">
        Clique no número do processo para ver o objeto, os documentos e os links do portal. A validade conta um ano da homologação (ou a vigência que veio no
        pedido do órgão); quando um ano da data do pregão, como na planilha de controle, já passou e a ata ainda vale, o pregão fica como passível de verificar.
      </p>
    </section>
  );
}

/** A data e, embaixo, a hora (se houver) */
function DiaEHora({ iso }: { iso: string }) {
  const [dia, hora] = dataBR(iso, true).split(' ');
  if (!dia) return <span className="text-slate-400">—</span>;
  return (
    <>
      {dia}
      {hora && <span className="block text-xs text-slate-500">às {hora}</span>}
    </>
  );
}

/** Quanto entrou das notas de uma licitação e, em vermelho, o que falta */
function Recebido({ r }: { r?: { recebido: number; falta: number; dias: number } }) {
  if (!r || (!r.recebido && !r.falta)) return <span className="text-slate-400">—</span>;
  return (
    <>
      {r.recebido ? moeda(r.recebido) : <span className="text-slate-500">nada ainda</span>}
      {r.falta > 0 && (
        <span className="block text-xs font-bold text-red-700">
          falta {moeda(r.falta)}
          <span className="block font-normal text-slate-600">
            há {r.dias} {r.dias === 1 ? 'dia' : 'dias'}
          </span>
        </span>
      )}
    </>
  );
}

function Detalhe({
  p,
  verItens,
  c,
  custos,
  recebido,
}: {
  p: Processo;
  verItens: () => void;
  c: ProcessoCentral | null;
  custos: MapaCustos;
  recebido?: { recebido: number; falta: number; perda: number; notasEmAberto: number; dias: number };
}) {
  const m = custos.size ? lucroPrevisto(p, custos) : null;
  const v = c?.v || vigencia(p);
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
            p.situacao === 'homologado' &&
              (c?.v.prorrogada
                ? `Prorrogada até ${dataBR(c.v.validoAte || '')}`
                : c?.v.pedido
                  ? `Válida até ${dataBR(c.v.validoAte || '')} (vigência do pedido)`
                  : textoVigencia(v)),
            `${p.itens.length} ${p.itens.length === 1 ? 'item' : 'itens'}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          {p.conferido === false && (
            <strong className="block text-amber-800">A soma dos itens ({moeda(p.somaItens)}) não bate com o total do termo: confira.</strong>
          )}
        </p>
        {p.estimadoAgil != null && p.valorAgil != null && p.estimadoAgil > 0 && (
          <p className="mt-1 text-sm text-slate-700">
            Preço inicial (estimado) {moeda(p.estimadoAgil)} → ganho <strong>{moeda(p.valorAgil)}</strong>
            {(() => {
              const d = desconto(p.estimadoAgil, p.valorAgil);
              return d == null ? null : d < 0 ? (
                <strong className="text-red-700">: {porcento(-d)} acima do estimado</strong>
              ) : (
                <>
                  : <strong>{porcento(d)}</strong> abaixo do estimado ({moeda(Math.round((p.estimadoAgil - p.valorAgil) * 100) / 100)})
                </>
              );
            })()}
          </p>
        )}
        {m && (
          <p className="mt-1 text-sm text-slate-700">
            {m.comCusto ? (
              <>
                Lucro previsto: <MargemDoProcesso m={m} />{' '}
                <span className="text-slate-500">
                  (preço da ata − custo, × quantidade ganha
                  {m.estimados > 0 && `; ${m.estimados === m.comCusto ? 'custo estimado' : `${m.estimados} com custo estimado`}: ${COMO_ESTIMA}`})
                </span>
              </>
            ) : (
              <span className="text-slate-500">Os itens deste pregão não têm custo digitado nem valor de compra pesquisado.</span>
            )}
          </p>
        )}
        {c && (
          <p className="mt-1 text-sm text-slate-700">
            <strong>{c.estado.texto}</strong>
            {c.estado.motivos.length > 0 && <>: {c.estado.motivos.join('; ')}</>}
            {' · '}
            {c.conferido
              ? `conferido na planilha de controle${c.numeroPlanilha && !rotuloProcesso(p.processo).includes(c.numeroPlanilha.split('/')[0].padStart(3, '0')) ? ` (lá como ${c.numeroPlanilha})` : ''}`
              : 'não está na planilha de controle'}
            {c.dataPregao && ` · pregão em ${dataBR(c.dataPregao)}`}
          </p>
        )}
        {c && p.situacao === 'homologado' && (
          <div className="mt-2 max-w-xl">
            <BarraPct pct={c.pct} />
            <p className="mt-1 text-sm text-slate-700">
              Pedido <strong>{moeda(c.pedidoValor)}</strong> de {moeda(c.ganho)} ({c.pct}%) · falta pedir <strong>{moeda(c.saldo)}</strong>
              {c.ultima && <> · último pedido ou nota em {dataBR(c.ultima)}</>}
              {c.acima > 0 && (
                <strong className="text-red-700">
                  {' '}
                  · {c.acima} {c.acima === 1 ? 'item acima' : 'itens acima'} do ganho
                </strong>
              )}
            </p>
          </div>
        )}
        {recebido && (recebido.recebido > 0 || recebido.falta > 0 || recebido.perda > 0) && (
          <p className="mt-1 text-sm text-slate-700">
            Recebido <strong>{moeda(recebido.recebido)}</strong>
            {recebido.falta > 0 && (
              <strong className="text-red-700">
                {' '}
                · falta receber {moeda(recebido.falta)} em {recebido.notasEmAberto} {recebido.notasEmAberto === 1 ? 'nota' : 'notas'}, a mais antiga há{' '}
                {recebido.dias} {recebido.dias === 1 ? 'dia' : 'dias'}
              </strong>
            )}
            {recebido.perda > 0 && <> · perda {moeda(recebido.perda)}</>}
          </p>
        )}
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

function ItensGanhos({
  processos,
  processo,
  limparProcesso,
  central,
  listas,
  custos,
  compras,
  pesquisas,
}: {
  processos: Processo[];
  processo: string;
  limparProcesso: () => void;
  central: Central | null;
  listas: Listas;
  custos: MapaCustos;
  compras: MapaCompras;
  pesquisas: PesquisasDaAgil;
}) {
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<'' | Situacao>('');
  const [estadoP, setEstadoP] = useState<'' | EstadoPregaoId>('');
  const [orgao, setOrgao] = useState('');
  const [doItem, setDoItem] = useState('');
  const [onde, setOnde] = useState<'' | OndeId>('');
  const [aberto, setAberto] = useState('');
  const [limite, setLimite] = useState(POR_PAGINA);
  const { ordem, ordenar } = useOrdem('pregao');

  const linhas = useMemo(
    () => processos.flatMap((p) => p.itens.map((it, i) => ({ p, it, k: `${p.chave}#${i}`, c: central?.processos.get(p.chave)?.itens[i] || null }))),
    [processos, central],
  );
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
  const porOnde = useMemo(() => {
    const n: Record<string, number> = {};
    for (const { p, it } of base) {
      const id = ondeId(compras.get(chaveDoItem(p, it)));
      n[id] = (n[id] || 0) + 1;
    }
    return n;
  }, [base, compras]);
  const porSituacaoItem = useMemo(() => {
    const n: Record<string, number> = {};
    for (const { c } of base) if (c) n[c.situacao.id] = (n[c.situacao.id] || 0) + 1;
    return n;
  }, [base]);
  const porEstado = useMemo(() => {
    const n: Record<string, number> = { todos: base.length };
    for (const { p } of base) {
      const id = central?.processos.get(p.chave)?.estado.id;
      if (id) n[id] = (n[id] || 0) + 1;
    }
    return n;
  }, [base, central]);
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
      pedido: ({ c }) => c?.pedido ?? null,
      falta: ({ c }) => c?.falta ?? null,
      situacaoItem: ({ c }) => (c ? `${SITUACOES_ITEM.findIndex(([id]) => id === c.situacao.id)}-${String(100 - c.situacao.pct).padStart(3, '0')}` : null),
    };
    const f = valor[ordem.col] || valor.pregao;
    return base
      .filter(
        ({ p, it, c }) =>
          (!situacao || p.situacao === situacao) &&
          (!estadoP || central?.processos.get(p.chave)?.estado.id === estadoP) &&
          (!doItem || c?.situacao.id === doItem) &&
          (!onde || ondeId(compras.get(chaveDoItem(p, it))) === onde),
      )
      .sort((a, b) => comparar(f(a), f(b), ordem.dir) || a.k.localeCompare(b.k));
  }, [base, situacao, estadoP, doItem, onde, compras, ordem, central]);
  useEffect(() => setLimite(POR_PAGINA), [busca, situacao, estadoP, orgao, processo, doItem, onde]);
  const travado = !central && (listas.notas.estado === 'bloqueado' || listas.notas.estado === 'senha');

  return (
    <section aria-label="Itens ganhos">
      <div className="flex flex-wrap items-center gap-3">
        {central ? (
          <FiltroEstado valor={estadoP} mudar={setEstadoP} contagem={porEstado} />
        ) : (
          <FiltroSituacao valor={situacao} mudar={setSituacao} contagem={contagem} />
        )}
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        {central && (
          <label>
            <span className="sr-only">Situação do item</span>
            <select value={doItem} onChange={(e) => setDoItem(e.target.value)} className={seletor}>
              <option value="">Toda situação do item</option>
              {SITUACOES_ITEM.filter(([id]) => porSituacaoItem[id]).map(([id, nome]) => (
                <option key={id} value={id}>
                  {nome} · {porSituacaoItem[id]}
                </option>
              ))}
            </select>
          </label>
        )}
        {compras.size > 0 && (
          <label>
            <span className="sr-only">Onde comprar</span>
            <select value={onde} onChange={(e) => setOnde(e.target.value as typeof onde)} className={seletor}>
              <option value="">Onde comprar: todos</option>
              {ONDE.filter(([id]) => porOnde[id]).map(([id, nome]) => (
                <option key={id} value={id}>
                  {nome} · {porOnde[id]}
                </option>
              ))}
            </select>
          </label>
        )}
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por item, marca, órgão ou processo" />
      </div>
      <FonteDasPesquisas p={pesquisas} />
      {travado && (
        <div className="mt-4">
          <Cadeado estado={listas.notas.estado} oQue="PEDIDO, Falta Pedir e SITUAÇÃO (saem das notas e dos pedidos)" />
        </div>
      )}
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
              <Cabecalho
                id="pedido"
                ordem={ordem}
                ordenar={ordenar}
                direita
                justo
                dica="Quantidade já pedida: pedidos lidos do e-mail mais as notas sem pedido lido"
              >
                PEDIDO
              </Cabecalho>
              <Cabecalho id="falta" ordem={ordem} ordenar={ordenar} direita justo dica="Quantidade ganha menos a pedida (e o saldo em reais)">
                Falta Pedir
              </Cabecalho>
              <Cabecalho id="situacaoItem" ordem={ordem} ordenar={ordenar} justo>
                SITUAÇÃO
              </Cabecalho>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, limite).map(({ p, it, k, c }) => (
              <Fragment key={k}>
                <tr className={`border-b border-slate-100 align-top ${aberto === k ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'}`}>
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
                    {it.lote != null && it.lote !== '' && <span className="block text-xs font-semibold text-slate-500">Lote {it.lote}</span>}
                    <TextoCurto texto={it.descricao} />
                    {(it.marca || it.modelo) && (
                      <span className="block text-slate-500">
                        {[it.marca && `Marca: ${it.marca}`, it.modelo && `Modelo: ${it.modelo}`].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {it.conferir && <span className="block text-amber-800 font-semibold">Quantidade × unitário não bate com o total</span>}
                    {compras.has(chaveDoItem(p, it)) && <LinkSalvo q={compras.get(chaveDoItem(p, it))!} />}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                    {qtd(it.quantidade)} {it.medida}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                    {moeda(it.unitario)}
                    {it.estimado != null && it.unitario != null && (
                      <span className="block text-xs text-slate-500" title="Preço unitário estimado pelo órgão (PNCP) e o desconto da Ágil sobre ele">
                        inicial {moeda(it.estimado)}
                        <span className="block">{textoDesconto(desconto(it.estimado, it.unitario))}</span>
                      </span>
                    )}
                    <CustoDoItem custo={custos.get(chaveDoItem(p, it))} unitario={it.unitario} />
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap font-semibold">{moeda(it.subtotal)}</td>
                  <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                    {c ? (
                      c.ligacoes.length ? (
                        <button
                          type="button"
                          onClick={() => setAberto(aberto === k ? '' : k)}
                          aria-expanded={aberto === k}
                          title="Ver os pedidos e as notas deste item"
                          className="font-semibold text-[#0369B3] underline decoration-dotted underline-offset-4 cursor-pointer"
                        >
                          {qtd(c.pedido)}
                        </button>
                      ) : (
                        <span className="text-slate-500">0</span>
                      )
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums whitespace-nowrap">
                    {c ? (
                      <>
                        {qtd(c.falta)}
                        {c.saldo > 0.009 && <span className="block text-xs text-slate-500">{moeda(c.saldo)}</span>}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-2 py-3 min-w-[7.5rem]">{c ? <SituacaoItemSelo s={c.situacao} /> : <span className="text-slate-400">—</span>}</td>
                </tr>
                {aberto === k && c && (
                  <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                    <td colSpan={11} className="px-4 pb-3 pt-1">
                      <Ligacoes c={c} medida={it.medida} />
                    </td>
                  </tr>
                )}
              </Fragment>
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
      <p className="mt-2 text-sm text-slate-500">
        PEDIDO soma os pedidos lidos do e-mail e as notas emitidas sem pedido lido, ligados ao item pelo órgão, pelo preço e pela descrição. Falta Pedir é a
        quantidade ganha menos a pedida. Clique no número do PEDIDO para ver de onde ele veio. &quot;Comprar&quot; é o link que você salvou na planilha de
        cotação daquele pregão; &quot;custo est.&quot; é a estimativa por ele: {COMO_ESTIMA}.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- Notas emitidas

/** Tudo o que a nota diz, com o empenho como está escrito nela, e o que o e-mail mostrou: para a busca e para a nota aberta */
const citadoNaNota = (n: Nota) => [referenciaDaNota(n).texto, n.ref?.empenho?.length ? `Empenho ${n.ref.empenho.join(', ')}` : ''].filter(Boolean).join(' · ');
const empenhosDaNota = (c?: ConferenciaDaNota) =>
  (c?.itens || []).map((i) => `${i.certo || ''} ${i.documento ? `${i.documento} ${comoOF(i.documento)}` : ''}`).join(' ');

/** Conferência do empenho: as que pedem correção na nota */
const EMPENHO_A_CORRIGIR = new Set(['cancelado', 'outro-campo', 'processo', 'outro-orgao', 'ano', 'perto']);
/** As que só se resolvem com o documento do órgão na mão */
const EMPENHO_A_CONFERIR = new Set([...EMPENHO_A_CORRIGIR, 'sem-empenho', 'nao-achado']);
/** O empenho da nota: o número que vale (clicar baixa o PDF) e, embaixo, de onde ele veio. Sem empenho no documento, o número da OF */
function EmpenhoDaNota({
  c,
  dispensa,
  semReferencia,
  arquivo,
}: {
  c?: ConferenciaDaNota;
  dispensa: boolean;
  /** a nota não cita processo, pregão nem ordem */
  semReferencia: boolean;
  /** o pedido com o PDF daquele número */
  arquivo: (numero: string) => Pedido | undefined;
}) {
  const semEmpenho = c?.situacao === 'avulso' ? 'Pedido avulso' : c?.situacao === 'dispensa' || (!c && dispensa) ? 'Dispensa' : '';
  if (semEmpenho) return <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">{semEmpenho}</span>;
  if (!c) return <span className="text-slate-400">—</span>;
  // de outro órgão: em branco, até alguém conferir com o documento
  if (c.situacao === 'outro-orgao') return <span className="text-xs text-slate-500">a conferir</span>;
  if (c.situacao === 'pelo-pregao') {
    const escrito = c.itens.filter((i) => i.situacao === 'nao-achado').map((i) => i.citado);
    return (
      <span className="block">
        {escrito.length > 0 && <strong className="block text-[15px] text-[#0F2053] tabular-nums whitespace-nowrap">{escrito.join(', ')}</strong>}
        <span className="block text-xs text-emerald-800">✓ itens, preço e destinatário do pregão</span>
        <span className="block text-xs text-slate-600">
          {escrito.length ? 'não achei este nº no e-mail' : semReferencia ? 'a nota não cita o pregão' : 'a nota só cita o pregão'}
        </span>
      </span>
    );
  }
  return (
    <span className="block">
      {c.itens.map((i, k) => {
        const numero = i.certo || (i.situacao === 'so-ordem' ? comoOF(i.documento || '') : i.situacao === 'processo' ? '' : i.citado);
        const naNota = i.citado && i.certo && i.situacao !== 'a-mao' ? `a nota diz ${i.citado} (${i.erro})` : '';
        const doDocumento = i.situacao === 'so-ordem' && i.citado && !(i.documento || '').endsWith(i.citado) ? `a nota diz ${i.citado}` : '';
        // o certo já está escrito na nota, e este sobrou
        if (i.certo && c.itens.some((o) => o !== i && o.situacao === 'confere' && o.citado === i.certo))
          return (
            <span key={k} className="block text-xs text-slate-600">
              a nota diz também {i.citado} ({i.erro})
            </span>
          );
        return (
          <span key={k} className="block [&+&]:mt-1.5">
            {numero && (
              <strong className="block text-[15px] text-[#0F2053] tabular-nums whitespace-nowrap">
                <ArquivoDoPedido pd={arquivo(numero)}>{numero}</ArquivoDoPedido>
              </strong>
            )}
            {i.cancelado ? (
              <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-900">cancelado pelo órgão</span>
            ) : i.situacao === 'a-mao' ? (
              <span className="block text-xs text-slate-600">escrito pela equipe</span>
            ) : i.situacao === 'pelo-pedido' ? (
              <span className="block text-xs text-emerald-800">✓ da {comoOF(i.documento || '')}, no e-mail</span>
            ) : i.situacao === 'confere' || i.certo ? (
              <span className="block text-xs text-emerald-800">✓ confere com o e-mail</span>
            ) : i.situacao === 'so-ordem' ? (
              <span className="block text-xs text-slate-600">
                {i.nomeDocumento ? `${i.nomeDocumento.toLowerCase()}, sem empenho` : 'a nota não diz o empenho'}
              </span>
            ) : i.situacao === 'sem-empenho' ? (
              <>
                <span className="inline-block rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-800">Sem empenho</span>
                <span className="block mt-0.5 text-xs text-slate-600">{i.sugestao ? `pode ser ${i.sugestao}, pelo valor` : 'não achei no e-mail'}</span>
              </>
            ) : i.situacao === 'nao-achado' || i.situacao === 'sem-email' ? (
              <span className="block text-xs text-slate-600">{i.situacao === 'sem-email' ? 'o órgão não manda por e-mail' : 'não achei no e-mail'}</span>
            ) : (
              <span className="block text-xs font-semibold text-amber-900">
                {i.situacao === 'processo'
                  ? `a nota diz ${i.citado}, que é o nº do processo${i.sugestao ? `; pode ser ${i.sugestao}, pelo valor` : ''}`
                  : `no e-mail: ${i.sugestao}`}
              </span>
            )}
            {(naNota || doDocumento) && <span className="block text-xs text-slate-600">{naNota || doDocumento}</span>}
          </span>
        );
      })}
      {c.carta && EMPENHO_A_CONFERIR.has(c.situacao) && <span className="block text-xs text-sky-800">tem carta de correção: veja se ela corrigiu</span>}
    </span>
  );
}

/** Na nota aberta: o empenho escrito à mão e a marca de cancelada, que valem para a equipe toda */
function AcertosDaNota({ n, c }: { n: Nota; c?: ConferenciaDaNota }) {
  const [texto, setTexto] = useState(n.empenhoEscrito || '');
  const [erro, setErro] = useState('');
  const id = useId();
  useEffect(() => setTexto(n.empenhoEscrito || ''), [n.empenhoEscrito]);
  const elo = 'font-bold text-[#0369B3] underline cursor-pointer';
  const salvar = () => {
    const lido = lerEmpenhoEscrito(texto, n.emissao || '');
    if (!lido) return setErro('Escreva o número e o ano, como 123/2026.');
    setErro('');
    setTexto(lido);
    escreverEmpenho(n, lido);
  };
  return (
    <div className="py-2 text-[15px] text-slate-700">
      {citadoNaNota(n) && (
        <p className="mb-1.5">
          <strong className="text-[#0F2053]">Escrito na nota:</strong> {citadoNaNota(n)}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          salvar();
        }}
        className="flex flex-wrap items-center gap-x-3 gap-y-2"
      >
        <label htmlFor={id} className="font-semibold text-[#0F2053]">
          {c && EMPENHO_A_CONFERIR.has(c.situacao) ? 'Achou o empenho? Escreva aqui:' : 'Empenho certo, se for outro:'}
        </label>
        <input
          id={id}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="123/2026"
          autoComplete="off"
          className="w-36 px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums focus:outline-none focus:border-[#0478CA]"
        />
        <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-[#0478CA] hover:bg-[#03609F] text-white font-bold cursor-pointer">
          Salvar
        </button>
        {n.empenhoEscrito && (
          <button type="button" onClick={() => escreverEmpenho(n, '')} className={elo}>
            Apagar o que foi escrito{n.empenhoPor ? ` por ${n.empenhoPor}` : ''}
          </button>
        )}
        {n.canceladaPelaEquipe ? (
          <span>
            Cancelada, marcada{n.canceladaPelaEquipe.por ? ` por ${n.canceladaPelaEquipe.por}` : ' à mão'} em {dataBR(n.canceladaPelaEquipe.em)}{' '}
            <button type="button" onClick={() => marcarNotaCancelada(n, false)} className={elo}>
              Desfazer
            </button>
          </span>
        ) : (
          !n.cancelado && (
            <button type="button" onClick={() => marcarNotaCancelada(n)} className={elo}>
              Marcar a nota como cancelada
            </button>
          )
        )}
      </form>
      {erro && (
        <p role="alert" className="mt-1 text-sm font-semibold text-red-700">
          {erro}
        </p>
      )}
    </div>
  );
}

/** Na nota aberta: quando foi paga (e em quantos dias) ou há quanto tempo espera, e os botões de quem recebeu */
function PagamentoDaNota({ n, pedido, verPedido }: { n: Nota; pedido: string; verPedido: (id: string) => void }) {
  const { daNota } = useSituacaoPagamento();
  const s = daNota(n.numero);
  if (!s && !pedido && !n.pdf) return null;
  const elo = 'font-bold text-[#0369B3] underline cursor-pointer';
  const botaoPagou =
    'px-3.5 py-1.5 rounded-full border-2 border-[#0478CA] bg-white text-[15px] font-bold text-[#0369B3] hover:bg-[#0478CA] hover:text-white cursor-pointer';
  const levou = s?.id === 'pago' && s.pagoEm && n.emissao ? Math.round((Date.parse(s.pagoEm) - Date.parse(n.emissao.slice(0, 10))) / 864e5) : null;
  return (
    <div className="py-2 text-[15px] text-slate-700">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {s && (
          <span>
            <strong className={s.id === 'pago' ? 'text-emerald-800' : s.falta ? 'text-red-700' : 'text-[#0F2053]'}>{s.texto}</strong>
            {s.id === 'parte' && !!s.recebido && `: entraram ${moeda(s.recebido)}${s.pagoEm ? ` em ${dataBR(s.pagoEm)}` : ''},`}
            {s.detalhe && ` ${s.detalhe}`}
            {levou != null && levou >= 0 && `, ${levou === 0 ? 'no dia da nota' : `${levou} ${levou === 1 ? 'dia' : 'dias'} depois da nota`}`}
            {s.falta > 0 && s.vencimento && ` · vencimento no Conta Azul: ${dataBR(s.vencimento)}`}
            {s.depoisDoExtrato && ' · emitida depois do último extrato do Conta Azul'}
          </span>
        )}
        {s?.aMao && (
          <button type="button" onClick={() => marcarNotaPaga(n, '')} className={elo}>
            Desfazer a marca
          </button>
        )}
        {pedido && (
          <button type="button" onClick={() => verPedido(pedido)} className={elo}>
            Ver o pedido
          </button>
        )}
        <ArquivoDaNota n={n} className="font-bold">
          Baixar a nota em PDF
        </ArquivoDaNota>
      </p>
      {s && s.falta > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="O órgão pagou?">
          <span className="font-semibold text-[#0F2053]">O órgão pagou?</span>
          <button type="button" onClick={() => marcarNotaPaga(n, hojeBrasilia())} className={botaoPagou}>
            Marcar como paga hoje
          </button>
          <PagouParte n={n} s={s} className={botaoPagou} />
        </div>
      )}
    </div>
  );
}

type StatusDaNota = NonNullable<ReturnType<typeof statusDaNota>>;
type StatusFiltro = '' | 'pendente' | 'receber' | 'concluida' | 'fora';
/** O status de cada nota: concluída (paga, com situação, processo, empenho e referência), a receber ou pendente; null sem o extrato */
function useStatusDasNotas({
  notas,
  pedidos,
  central,
  conferencia,
  foraDoExtrato,
  receber,
}: {
  notas: Nota[];
  pedidos: Pedido[];
  central: Central | null;
  conferencia: Conferencia | null;
  foraDoExtrato: ForaDoExtrato[];
  receber: AReceberDados;
}) {
  const { temExtrato, daNota } = useSituacaoPagamento();
  return useMemo(() => {
    const porId = new Map(pedidos.map((pd) => [pd.id, pd]));
    const explicacao = new Map(foraDoExtrato.map((x) => [x.nota.numero, x]));
    const impedida = impedeCobrar(receber as never);
    return new Map(
      notas.map((n) => {
        const info = central?.notas.get(n.numero);
        return [
          n.numero,
          temExtrato
            ? statusDaNota({
                nota: n,
                info,
                empenho: conferencia?.get(n.numero),
                pagamento: daNota(n.numero),
                pedido: porId.get(info?.pedido || info?.aMais || ''),
                fora: explicacao.get(n.numero),
                impede: impedida.get(n.numero),
              })
            : null,
        ];
      }),
    );
  }, [notas, pedidos, temExtrato, central, conferencia, daNota, foraDoExtrato, receber]);
}
/** Na nota aberta: o que falta para ela ficar concluída (ou por que já está), e a marca de quem já conferiu */
function PendenciasDaNota({ n, st, c, ficou = '' }: { n: Nota; st: StatusDaNota | null; c?: ConferenciaDaNota; ficou?: string }) {
  const elo = 'font-bold text-[#0369B3] underline cursor-pointer';
  const pronta = st?.porque
    ? `Não há o que receber: ${st.porque}, e ela não está no extrato do Conta Azul.`
    : st?.id === 'concluida' && c?.situacao === 'pelo-pregao'
      ? 'Já foi paga, e os itens, os preços e o destinatário são os do pregão. O empenho dela não veio por e-mail; se achar, escreva abaixo.'
      : '';
  if (pronta)
    return (
      <p className="my-2 max-w-3xl rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[15px] text-emerald-950">
        <strong>Concluído.</strong> {pronta}
      </p>
    );
  if (!st?.faltam.length) return null;
  if (st.id === 'receber')
    return (
      <p className="my-2 max-w-3xl rounded-xl border border-sky-200 bg-sky-50 p-3 text-[15px] text-sky-950">
        <strong>A receber.</strong> Está tudo certo com a nota, só falta o pagamento: {st.faltam[0].texto}.
        {ficou && ` ${ficou.charAt(0).toUpperCase()}${ficou.slice(1)}. Vale cobrar.`}
      </p>
    );
  return (
    <div
      className={`my-2 max-w-3xl rounded-xl border p-3 text-[15px] ${st.aMao ? 'border-slate-200 bg-white text-slate-700' : 'border-amber-200 bg-amber-50 text-amber-950'}`}
    >
      <strong>
        {st.aMao ? `Concluído manualmente em ${dataBR(st.aMao.em)}${st.aMao.por ? ` por ${st.aMao.por}` : ''}. Faltava:` : 'Pendente. O que falta:'}
      </strong>
      <ul className="mt-1 list-disc pl-5">
        {st.faltam.map((f) => (
          <li key={f.id}>
            <span className="font-semibold">{FALTAS.find(([id]) => id === f.id)?.[1]}</span>: {f.texto}
            {f.id === 'validade' && '. Se não vale mais, clique abaixo em “Marcar a nota como cancelada”.'}
          </li>
        ))}
      </ul>
      {/* enquanto o órgão deve, ela não está concluída: o que fazer está logo abaixo (paga hoje, pago parcialmente) */}
      {(st.aMao || !st.aReceber) && (
        <button type="button" onClick={() => marcarNotaConcluida(n, !st.aMao)} className={`mt-1.5 ${elo}`}>
          {st.aMao ? 'Desfazer' : 'Marcar como concluído mesmo assim'}
        </button>
      )}
    </div>
  );
}

function NotasEmitidas({
  notas,
  pedidos,
  listas,
  central,
  processos,
  conferencia,
  foraDoExtrato,
  receber,
  pago,
  setPago,
  statusInicial,
  verPedido,
  abrirNota,
  aberta: jaAbriu,
}: {
  /** as lidas e as que só o extrato do Conta Azul conhece */
  notas: Nota[];
  pedidos: Pedido[];
  listas: Listas;
  central: Central | null;
  processos: Processo[];
  conferencia: Conferencia | null;
  /** as que valem e não estão no extrato, com a explicação que a central achou */
  foraDoExtrato: ForaDoExtrato[];
  /** o que falta receber: diz em quais notas há algo a resolver antes de cobrar */
  receber: AReceberDados;
  pago: string;
  setPago: (v: string) => void;
  /** o filtro de status com que a aba abre (o Painel leva às pendentes) */
  statusInicial: StatusFiltro;
  verPedido: (id: string) => void;
  /** a nota em que clicaram no Painel ou no pedido: abre já nela */
  abrirNota: number | null;
  aberta: () => void;
}) {
  const { temExtrato, daNota } = useSituacaoPagamento();
  const explicacao = useMemo(() => new Map(foraDoExtrato.map((x) => [x.nota.numero, x])), [foraDoExtrato]);
  const ficouParaTras = useMemo(() => new Map(receber.cobrar.flatMap((g) => g.notas).map((l) => [l.numero, l.porque])), [receber]);
  const { dados, estado } = listas.notas;
  const controle = listas.controle.dados;
  const porChave = useMemo(() => new Map(processos.map((p) => [p.chave, p])), [processos]);
  const [ligacao, setLigacao] = useState('');
  const [situacaoNota, setSituacaoNota] = useState('');
  const [empenho, setEmpenho] = useState('');
  const [busca, setBusca] = useState('');
  const [orgao, setOrgao] = useState('');
  const [ano, setAno] = useState('');
  const [aberta, setAberta] = useState<number | null>(abrirNota);
  const pronta = listas.notas.estado === 'ok';
  useEffect(() => {
    if (!abrirNota || !pronta) return;
    setAberta(abrirNota);
    document.getElementById(`nota-${abrirNota}`)?.scrollIntoView({ block: 'center' });
    jaAbriu();
  }, [abrirNota, pronta, jaAbriu]);
  const [status, setStatus] = useState<StatusFiltro>(statusInicial);
  const [falta, setFalta] = useState('');
  const { ordem, ordenar } = useOrdem('emissao');
  // o pedido de cada nota, e o pedido com o PDF de cada empenho do órgão
  const { pedidoDaNota, arquivoDe } = useMemo(() => {
    const porId = new Map(pedidos.map((pd) => [pd.id, pd]));
    const cnpj = (x: string) => String(x || '').replace(/\D/g, '');
    const doEmpenho = new Map(pedidos.filter((pd) => pd.pdf).flatMap((pd) => pd.empenho.map((e) => [`${cnpj(pd.cnpj)}|${semZeros(e)}`, pd] as const)));
    const pedidoDaNota = (n: Nota) => {
      const info = central?.notas.get(n.numero);
      return porId.get(info?.pedido || info?.aMais || '');
    };
    const arquivoDe = (n: Nota) => (numero: string) => {
      const ligado = pedidoDaNota(n);
      const numeros = numero.split(', ').map(semZeros);
      if (ligado?.pdf && (ligado.empenho.some((e) => numeros.includes(semZeros(e))) || comoOF(nomeDoPedido(ligado)) === numero)) return ligado;
      return doEmpenho.get(`${cnpj(n.cnpj)}|${numeros[0]}`);
    };
    return { pedidoDaNota, arquivoDe };
  }, [pedidos, central]);
  const statusDe = useStatusDasNotas({ notas, pedidos, central, conferencia, foraDoExtrato, receber });
  const doStatus = (n: Nota) => statusDe.get(n.numero)?.id || 'fora';
  // o empenho que ainda pede conferência: o da nota concluída (perda, refeita, conferida pela equipe) não pede mais
  const aConferir = useCallback(
    (k: number) => EMPENHO_A_CONFERIR.has(conferencia?.get(k)?.situacao || '') && statusDe.get(k)?.id !== 'concluida',
    [conferencia, statusDe],
  );
  const contaStatus = (id: string) => notas.filter((n) => doStatus(n) === id).length;
  const orgaos = useMemo(() => [...new Set(notas.map((n) => n.orgao))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [notas]);
  const anos = useMemo(() => [...new Set(notas.map((n) => (n.emissao || '').slice(0, 4)).filter(Boolean))].sort().reverse(), [notas]);
  const lista = useMemo(() => {
    const valor: Record<string, (n: Nota) => string | number | null> = {
      numero: (n) => n.numero,
      emissao: (n) => `${n.emissao || ''}#${String(n.numero).padStart(6, '0')}`,
      cnpj: (n) => n.cnpj,
      orgao: (n) => n.orgao,
      total: (n) => n.total,
      // não pago primeiro, do que espera há mais tempo; depois o pago, do mais recente
      pago: (n) => {
        const s = daNota(n.numero);
        return !s ? null : s.falta ? 1e6 + (s.dias ?? 0) : s.id === 'pago' ? Number(s.pagoEm.replace(/-/g, '')) / 100 : 0;
      },
    };
    const f = valor[ordem.col] || valor.emissao;
    return notas
      .filter(
        (n) =>
          (!orgao || n.orgao === orgao) &&
          (!ano || (n.emissao || '').startsWith(ano)) &&
          (!pago || (passaNoFiltro(daNota(n.numero), pago) && (pago !== 'sem' || central?.notas.get(n.numero)?.estado === 'valida'))) &&
          (!status || doStatus(n) === status) &&
          (!falta || status !== 'pendente' || !!statusDe.get(n.numero)?.faltam.some((f) => f.id === falta)) &&
          (!ligacao ||
            (ligacao === 'com' && !!central?.notas.get(n.numero)?.processos.length) ||
            (ligacao === 'sem' && !!central?.notas.get(n.numero)?.semProcesso) ||
            (ligacao === 'avulso' && !!central?.notas.get(n.numero)?.avulso) ||
            (ligacao === 'repetida' && !!central?.notas.get(n.numero)?.repetidaDe)) &&
          (!situacaoNota ||
            (situacaoNota === 'valem' && !NOTA_FORA.has(central?.notas.get(n.numero)?.estado || '')) ||
            (situacaoNota === 'fora' && NOTA_FORA.has(central?.notas.get(n.numero)?.estado || '')) ||
            (situacaoNota === 'dispensa' && central?.notas.get(n.numero)?.estado === 'dispensa') ||
            (situacaoNota === 'correcao' && central?.notas.get(n.numero)?.estadoTexto === 'Carta de correção')) &&
          (!empenho || (empenho === 'conferir' && aConferir(n.numero)) || conferencia?.get(n.numero)?.situacao === empenho) &&
          contem(
            `${n.numero} ${n.orgao} ${n.cnpj} ${n.municipio} ${citadoNaNota(n)} ${referenciaDaNota(n, pedidoDaNota(n)).texto} ${empenhosDaNota(conferencia?.get(n.numero))} ${n.itens.map((i) => i.descricao).join(' ')}`,
            busca,
          ),
      )
      .sort((a, b) => comparar(f(a), f(b), ordem.dir));
  }, [notas, orgao, ano, busca, ordem, status, falta, statusDe, pedidoDaNota, ligacao, situacaoNota, empenho, central, conferencia, pago, daNota, aConferir]);
  const pagamentosDaTela = useMemo(
    () => notas.map((n) => daNota(n.numero)).filter((s, i) => s && (s.id !== 'sem' || central?.notas.get(notas[i].numero)?.estado === 'valida')),
    [notas, daNota, central],
  );
  const porEmpenho = useMemo(() => {
    const n: Record<string, number> = {};
    for (const [k, c] of conferencia || []) {
      n[c.situacao] = (n[c.situacao] || 0) + 1;
      if (aConferir(k)) n.conferir = (n.conferir || 0) + 1;
    }
    return n;
  }, [conferencia, aConferir]);
  // a sequência de números: relatório + planilha (inutilizadas e as que não aparecem em lugar nenhum)
  const sequencia = useMemo(() => {
    const noRelatorio = new Set(notas.map((n) => n.numero));
    const daPlanilha = new Map((controle?.notas || []).map((n) => [n.numero, n]));
    const maior = Math.max(0, ...noRelatorio, ...daPlanilha.keys());
    const inutilizadas: number[] = [];
    const soPlanilha: number[] = [];
    const sumidas: number[] = [];
    for (let k = 1; k <= maior; k++) {
      if (noRelatorio.has(k)) continue;
      const c = (controle?.notas || []).filter((n) => n.numero === k);
      if (c.some((n) => /inutiliz/i.test(n.status)) && !c.some((n) => /autoriz/i.test(n.status))) inutilizadas.push(k);
      else if (c.length) soPlanilha.push(k);
      else sumidas.push(k);
    }
    return { maior, inutilizadas, soPlanilha, sumidas };
  }, [notas, controle]);
  const contam = (n: Nota) => !NOTA_FORA.has(central?.notas.get(n.numero)?.estado || '');

  if (estado === 'bloqueado' || estado === 'senha') return <Cadeado estado={estado} oQue="A lista de notas emitidas" />;
  if (estado === 'abrindo') return <p className={`${cartao} text-slate-600 animate-pulse`}>Abrindo as notas…</p>;
  if (estado === 'sem')
    return (
      <p className={`${cartao} text-[15px] text-slate-700`}>
        As notas emitidas ainda não foram publicadas no site. Elas vão cifradas, só a equipe abre, e aparecem aqui na próxima atualização.
      </p>
    );
  if (estado === 'erro' || !dados)
    return <p className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800">Não consegui abrir as notas agora. Tente de novo.</p>;

  return (
    <section aria-label="Notas emitidas">
      {temExtrato && central && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Status da nota" className="flex flex-wrap gap-2">
            {(
              [
                ['', 'Todas'],
                ['pendente', 'Pendentes'],
                ['receber', 'A receber'],
                ['concluida', 'Concluídas'],
                ['fora', 'Canceladas e anuladas'],
              ] as const
            ).map(([v, nome]) => (
              <button
                key={v}
                type="button"
                aria-pressed={status === v}
                onClick={() => setStatus(v)}
                className={`px-3.5 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
                  status === v ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0478CA]'
                }`}
              >
                {nome} <span className={status === v ? 'text-white/75' : 'text-slate-500'}>· {v ? contaStatus(v) : notas.length}</span>
              </button>
            ))}
          </div>
          {status === 'pendente' && (
            <label>
              <span className="sr-only">O que falta na nota</span>
              <select value={falta} onChange={(e) => setFalta(e.target.value)} className={seletor}>
                <option value="">Falta qualquer coisa</option>
                {FALTAS.map(([id, nome]) => {
                  const n = [...statusDe.values()].filter((x) => x?.id === 'pendente' && x.faltam.some((f) => f.id === id)).length;
                  return n ? (
                    <option key={id} value={id}>
                      Falta {nome} · {n}
                    </option>
                  ) : null;
                })}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        <Opcoes valor={ano} mudar={setAno} rotulo="Ano de emissão" todos="Todos os anos" opcoes={anos} />
        {central && (
          <label>
            <span className="sr-only">Ligação com os processos</span>
            <select value={ligacao} onChange={(e) => setLigacao(e.target.value)} className={seletor}>
              <option value="">Com e sem processo</option>
              <option value="com">Ligadas a um processo</option>
              <option value="sem">Sem processo na pasta</option>
              <option value="avulso">Pedidos avulsos</option>
              <option value="repetida">Repetidas (conferir)</option>
            </select>
          </label>
        )}
        {central && controle && (
          <label>
            <span className="sr-only">Situação da nota</span>
            <select value={situacaoNota} onChange={(e) => setSituacaoNota(e.target.value)} className={seletor}>
              <option value="">Toda situação da nota</option>
              <option value="valem">Valem (autorizadas e dispensas)</option>
              <option value="fora">Canceladas, anuladas, duplicadas e perdas</option>
              <option value="dispensa">Dispensa</option>
              <option value="correcao">Com carta de correção</option>
            </select>
          </label>
        )}
        {conferencia && (
          <label>
            <span className="sr-only">Empenho na nota</span>
            <select value={empenho} onChange={(e) => setEmpenho(e.target.value)} className={seletor}>
              <option value="">Todo empenho</option>
              <option value="conferir">Para conferir · {porEmpenho.conferir || 0}</option>
              {SITUACOES_EMPENHO.filter(([id]) => porEmpenho[id]).map(([id, nome]) => (
                <option key={id} value={id}>
                  {nome} · {porEmpenho[id]}
                </option>
              ))}
            </select>
          </label>
        )}
        {temExtrato && <FiltroPago valor={pago} mudar={setPago} situacoes={pagamentosDaTela} />}
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por número, órgão, CNPJ, empenho, processo ou produto" />
      </div>
      {temExtrato && central && (
        <p className="mt-3 text-[15px] text-slate-700">
          <strong className="text-[#0F2053]">Concluído</strong> é a nota paga, com situação, processo, empenho e referência. A paga que só cita o pregão também,
          se os itens, os preços e o destinatário baterem; e a perda, a dispensa e a refeita em outra. <strong className="text-[#0F2053]">A receber</strong> só
          espera o órgão pagar. <strong className="text-[#0F2053]">Pendente</strong> tem algo a resolver: clique no status para ver o quê. Entrou dinheiro (tudo
          ou só uma parte)? Clique em “marcar pagamento”. O número do empenho e a setinha da nota baixam o PDF.
        </p>
      )}
      <p className="mt-2 text-sm text-slate-600">
        {notas.length} notas · {dados.fonte}
        {notasDoEmail(notas) > 0 && <> e {notasDoEmail(notas)} pelo e-mail (XML da NF-e)</>} · atualizado em {dataBR(dados.atualizadoEm)}
        {notas.some((n) => n.doExtrato) && <> · {notas.filter((n) => n.doExtrato).length} só pelo extrato do Conta Azul, sem os itens</>}
        {controle ? (
          <>
            {' '}
            · sequência de 1 a {sequencia.maior}: situação, processo e itens até a nota {controle.ultimaNota || 293} pela planilha de controle
            {controle.salvaEm ? ` (salva em ${dataBR(controle.salvaEm)})` : ''}
            {sequencia.inutilizadas.length > 0 && <> · inutilizadas: {sequencia.inutilizadas.join(', ')}</>}
            {sequencia.soPlanilha.length > 0 && <> · só na planilha (antes do relatório): {sequencia.soPlanilha.join(', ')}</>}
            {sequencia.sumidas.length > 0 && (
              <>
                {' '}
                · <strong className="text-amber-800">Não estão no relatório nem na planilha: {sequencia.sumidas.join(', ')}</strong>
              </>
            )}
          </>
        ) : null}
        {!controle && dados.faltando?.length > 0 && (
          <>
            {' '}
            · <strong className="text-amber-800">Números que não estão no relatório: {dados.faltando.join(', ')}</strong> (canceladas, inutilizadas ou fora do
            período? Vale conferir.)
          </>
        )}
      </p>

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full min-w-[70rem] text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200 bg-slate-50/70">
              <Cabecalho justo largura="min-w-[4.75rem]" id="numero" ordem={ordem} ordenar={ordenar}>
                Nº da nota
              </Cabecalho>
              {temExtrato && (
                <th
                  scope="col"
                  className="px-2 py-3 font-semibold align-bottom"
                  title="Concluído: paga e conferida, ou sem nada a receber. A receber: só falta o órgão pagar. Pendente: tem algo a resolver"
                >
                  Status
                </th>
              )}
              <Cabecalho justo id="emissao" ordem={ordem} ordenar={ordenar}>
                Data de emissão
              </Cabecalho>
              <Cabecalho justo id="cnpj" ordem={ordem} ordenar={ordenar}>
                CNPJ
              </Cabecalho>
              <Cabecalho justo id="orgao" ordem={ordem} ordenar={ordenar}>
                Órgão
              </Cabecalho>
              <Cabecalho justo id="total" ordem={ordem} ordenar={ordenar} direita>
                Valor total
              </Cabecalho>
              {temExtrato && (
                <Cabecalho
                  justo
                  id="pago"
                  ordem={ordem}
                  ordenar={ordenar}
                  dica="Pelo extrato do Conta Azul. Clique para ver primeiro quem está devendo há mais tempo"
                >
                  Pago?
                </Cabecalho>
              )}
              <th scope="col" className="px-2 py-3 font-semibold align-bottom">
                Situação
              </th>
              <th scope="col" className="px-2 py-3 font-semibold align-bottom">
                Processo
              </th>
              <th
                scope="col"
                className="px-2 py-3 font-semibold align-bottom"
                title="O empenho de cada nota, conferido com os pedidos que chegaram por e-mail. Quando o documento do órgão não traz empenho, vale o número da OF"
              >
                Empenho
              </th>
              <th
                scope="col"
                className="px-2 py-3 font-semibold align-bottom"
                title="O processo, o pregão e a ordem escritos na nota ou, quando ela não diz, os do pedido ligado a ela"
              >
                Referência
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.map((n) => {
              const abrir = aberta === n.numero;
              const info = central?.notas.get(n.numero);
              const fora = NOTA_FORA.has(info?.estado || '');
              const st = statusDe.get(n.numero) || null;
              const ref = referenciaDaNota(n, pedidoDaNota(n));
              const alternar = () => setAberta(abrir ? null : n.numero);
              return (
                <Fragment key={`${n.serie}-${n.numero}`}>
                  <tr
                    id={`nota-${n.numero}`}
                    className={`border-b border-slate-100 align-top ${abrir ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'} ${fora ? 'text-slate-500' : ''}`}
                  >
                    <td className="px-2 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={alternar}
                        aria-expanded={abrir}
                        className="font-bold text-[#0F2053] tabular-nums cursor-pointer hover:text-[#0369B3]"
                      >
                        <span aria-hidden="true" className="inline-block w-4 text-slate-400">
                          {abrir ? '▾' : '▸'}
                        </span>
                        {n.numero}
                      </button>{' '}
                      <ArquivoDaNota n={n} className="align-middle" />
                    </td>
                    {temExtrato && (
                      <td className="px-2 py-3 min-w-[5.75rem]">
                        {st ? (
                          <>
                            <button
                              type="button"
                              onClick={alternar}
                              title="Abrir a nota"
                              className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold cursor-pointer hover:underline underline-offset-2 ${
                                st.id === 'concluida'
                                  ? 'bg-emerald-600 text-white'
                                  : st.id === 'receber'
                                    ? 'bg-sky-100 text-sky-900'
                                    : 'bg-amber-200 text-amber-950'
                              }`}
                            >
                              {st.id === 'concluida' ? 'Concluído' : st.id === 'receber' ? 'A receber' : 'Pendente'}
                            </button>
                            {st.id === 'pendente' && (
                              <span className="block mt-0.5 text-xs text-slate-600">
                                falta {st.faltam.map((f) => FALTAS.find(([id]) => id === f.id)?.[1]).join(', ')}
                              </span>
                            )}
                            {(st.aMao || st.isenta) && (
                              <span className="block mt-0.5 text-xs text-slate-600">
                                {st.isenta === 'refeita'
                                  ? 'refeita em outra nota'
                                  : st.isenta === 'cancelado'
                                    ? 'pedido cancelado'
                                    : st.isenta || 'manualmente'}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-2 py-3 tabular-nums whitespace-nowrap">{dataBR(n.emissao || '')}</td>
                    <td className="px-2 py-3 text-xs leading-5 tabular-nums whitespace-nowrap">{n.cnpj}</td>
                    <td className="px-2 py-3 min-w-[9.5rem]">
                      {n.orgao}
                      <span className="block text-xs text-slate-500">{n.municipio}</span>
                    </td>
                    <td className={`px-2 py-3 text-right tabular-nums whitespace-nowrap font-bold ${fora ? 'line-through text-slate-400' : 'text-[#0F2053]'}`}>
                      {moeda(n.total)}
                    </td>
                    {temExtrato && (
                      <td className="px-2 py-3">
                        {fora && daNota(n.numero)?.id === 'sem' ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <>
                            <SeloPago s={daNota(n.numero)} abrir={alternar} />
                            {!!daNota(n.numero)?.falta && (
                              <button
                                type="button"
                                onClick={() => setAberta(n.numero)}
                                title="Abrir a nota para dizer se foi paga inteira ou parcialmente"
                                className="mt-0.5 block text-left text-xs font-bold text-[#0369B3] underline underline-offset-2 cursor-pointer"
                              >
                                marcar pagamento
                              </button>
                            )}
                            {explicacao.has(n.numero) && (
                              <span
                                className={`block mt-0.5 text-xs max-w-[7.5rem] ${explicacao.get(n.numero)?.porque ? 'text-slate-600' : 'font-bold text-red-700'}`}
                              >
                                {explicacao.get(n.numero)?.porque || 'confira: pode ter ficado sem cobrar'}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                    )}
                    <td className="px-2 py-3 max-w-[6.5rem]">
                      {info?.estadoTexto ? (
                        <span
                          className={`inline-block rounded-xl px-2 py-0.5 text-xs font-bold ${
                            fora
                              ? 'bg-red-50 text-red-800'
                              : info.estado === 'dispensa'
                                ? 'bg-slate-100 text-slate-700'
                                : info.estadoTexto === 'Carta de correção'
                                  ? 'bg-sky-50 text-sky-900'
                                  : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {info.estadoTexto}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-2 py-3 min-w-[5.5rem]">
                      <ProcessoDaNota info={info} porChave={porChave} />
                    </td>
                    <td className="px-2 py-3 min-w-[9.25rem]">
                      <EmpenhoDaNota c={conferencia?.get(n.numero)} dispensa={!!info?.dispensa} semReferencia={!ref.tem} arquivo={arquivoDe(n)} />
                    </td>
                    <td className="px-2 py-3 text-slate-600 min-w-[8rem]">
                      {ref.texto || <span className="text-slate-400">—</span>}
                      {ref.doPedido && <span className="block text-xs text-slate-500">do pedido, a nota não diz</span>}
                    </td>
                  </tr>
                  {abrir && (
                    <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                      <td colSpan={temExtrato ? 11 : 9} className="px-4 pb-4 pt-1">
                        {/* no celular a tabela rola para o lado; a nota aberta fica na largura da tela */}
                        <div className="sticky left-4 w-[min(100%,calc(100vw-4rem))]">
                          <PendenciasDaNota n={n} st={st} c={conferencia?.get(n.numero)} ficou={ficouParaTras.get(n.numero)} />
                          <PagamentoDaNota n={n} pedido={info?.pedido || info?.aMais || ''} verPedido={verPedido} />
                          <CobrancasDaNota n={n} />
                          <AcertosDaNota n={n} c={conferencia?.get(n.numero)} />
                          {n.doExtrato && (
                            <p className="py-2 text-slate-700">
                              Esta nota veio do extrato do Conta Azul: a central ainda não leu os itens dela (chegam pelo relatório de NF-e ou pelo XML no
                              e-mail).
                            </p>
                          )}
                          <table className={n.itens.length ? 'w-full text-sm' : 'hidden'}>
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
                          {n.chave && (
                            <p className="mt-2 text-xs text-slate-500">
                              {n.natureza} · chave {n.chave}
                              {n.obs && <> · {n.obs}</>}
                            </p>
                          )}
                        </div>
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
                <td className="p-3" colSpan={temExtrato ? 5 : 4}>
                  {lista.length} {lista.length === 1 ? 'nota' : 'notas'}
                  {lista.some((n) => !contam(n)) && (
                    <span className="block text-xs font-normal text-slate-500">o total não soma as canceladas, anuladas, duplicadas e perdas</span>
                  )}
                </td>
                <td className="p-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista.filter(contam), (n) => n.total))}</td>
                {temExtrato && (
                  <td className="p-3 tabular-nums whitespace-nowrap">
                    {(() => {
                      const falta = soma(lista, (n) => daNota(n.numero)?.falta);
                      return falta ? <span className="text-red-700">falta {moeda(falta)}</span> : null;
                    })()}
                  </td>
                )}
                <td colSpan={4} />
              </tr>
            </tfoot>
          )}
        </table>
        {!lista.length && <p className="p-6 text-center text-slate-600">Nenhuma nota com esse filtro.</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Central: peças comuns

/** A exigência sem os números de um pedido: "Na nota: processo 426/2025, Pregão 52/2025 e nº da OF 50756" → "Na nota: processo, pregão e nº da OF" */
function geral(e: string) {
  if (!/^Na nota: /.test(e)) return e;
  return e.replace(/\b(processo|preg[ãa]o|ata|empenho)\s+[\d./-]+/gi, (_, w: string) => w.toLowerCase()).replace(/(nº\s+d[ao]\s+\S+)\s+[\d./-]+/gi, '$1');
}

const CORES_ITEM: Record<SituacaoItemId, string> = {
  'a-pedir': 'bg-sky-100 text-sky-900',
  parcial: 'bg-indigo-100 text-indigo-900',
  esgotado: 'bg-emerald-100 text-emerald-800',
  vencida: 'bg-slate-200 text-slate-700',
  acima: 'bg-red-100 text-red-800',
  aguardando: 'bg-amber-100 text-amber-900',
};

function SituacaoItemSelo({ s }: { s: LinhaCentral['situacao'] }) {
  return (
    <span className={`inline-block px-2 py-0.5 rounded-lg text-xs font-bold leading-snug ${CORES_ITEM[s.id]} ${s.vencendo ? 'ring-2 ring-amber-400' : ''}`}>
      {s.texto}
    </span>
  );
}

/** "25,3% abaixo" do preço inicial (ou "acima", quando ganhou acima do estimado) */
const textoDesconto = (d: number | null) => (d == null ? '' : d < 0 ? `${porcento(-d)} acima` : `${porcento(d)} abaixo`);

/** Desconto sobre o preço inicial, pequeno, embaixo de um valor */
function DescontoPequeno({ d }: { d: number | null }) {
  if (d == null) return null;
  return (
    <span className={`block text-xs font-semibold ${d < 0 ? 'text-red-700' : 'text-slate-500'}`} title="Desconto sobre o preço inicial (estimado)">
      {d < 0 ? `${porcento(-d)} acima do estimado` : `${porcento(d)} abaixo do estimado`}
    </span>
  );
}

function BarraPct({ pct }: { pct: number }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <span className="block h-2 rounded-full bg-slate-200 overflow-hidden" role="img" aria-label={`${v}% pedido`}>
      <span className={`block h-full rounded-full ${v >= 100 ? 'bg-emerald-500' : 'bg-[#0478CA]'}`} style={{ width: `${v}%` }} />
    </span>
  );
}

/** De onde veio o PEDIDO de um item: os pedidos lidos e as notas */
function Ligacoes({ c, medida }: { c: LinhaCentral; medida?: string }) {
  const { daNota, nota } = useSituacaoPagamento();
  const pagamento = (numero?: number) => {
    const s = numero ? daNota(numero) : null;
    return s ? (
      <strong className={s.id === 'pago' ? 'text-emerald-800' : s.falta ? 'text-red-700' : 'text-slate-600'}>
        {' '}
        · {`${s.texto} ${s.detalhe}`.trim().toLowerCase()}
      </strong>
    ) : null;
  };
  return (
    <div className="text-sm">
      <p className="font-semibold text-[#0F2053]">
        Ganho {qtd(c.ganho)} {medida} · pedido {qtd(c.pedido)} · entregue em nota {qtd(c.faturado)}
        {c.emAberto > 0 && <> · em aberto {qtd(c.emAberto)}</>}
      </p>
      <ul className="mt-1 space-y-0.5">
        {c.ligacoes.map((l, i) => (
          <li key={i} className="tabular-nums text-slate-700">
            {dataBR(l.data)} ·{' '}
            {l.tipo === 'pedido' ? (
              <>
                <strong>{l.doc}</strong> (pedido
                {l.situacao === 'faturado'
                  ? ', já com nota'
                  : l.situacao === 'atrasado'
                    ? ', atrasado'
                    : l.situacao === 'cancelado'
                      ? ', cancelado'
                      : ', em aberto'}
                )
              </>
            ) : (
              <>
                <ArquivoDaNota n={nota(l.numero!)} className="font-bold" semPdf={<strong>Nota {l.numero}</strong>}>
                  Nota {l.numero}
                </ArquivoDaNota>
                {l.coberta ? ' (do pedido acima: não soma de novo)' : l.pelaNota ? ' (ligada pelo valor total da nota)' : ''}
              </>
            )}{' '}
            · {qtd(l.quantidade)} {medida} · {moeda(l.total)}
            {l.tipo === 'nota' && pagamento(l.numero)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProcessoDaNota({ info, porChave }: { info?: Central['notas'] extends Map<number, infer V> ? V : never; porChave: Map<string, Processo> }) {
  if (!info) return <span className="text-slate-400">—</span>;
  if (info.estado && NOTA_FORA.has(info.estado)) return <span className="text-slate-500">Não conta ({info.estadoTexto?.toLowerCase()})</span>;
  if (info.estado === 'dispensa') return <span className="text-slate-600">Dispensa (sem processo)</span>;
  if (info.repetidaDe) return <span className="text-amber-800 font-semibold">Igual à nota {info.repetidaDe}: conferir se foi cancelada</span>;
  if (info.avulso) return <span className="text-slate-600">Sem licitação</span>;
  if (info.semProcesso) return <span className="text-slate-500">Sem processo na pasta</span>;
  return (
    <span className="block">
      {info.processos.map((k) => {
        const p = porChave.get(k);
        return (
          <span key={k} className="block">
            <strong className="text-[#0F2053] tabular-nums">{p ? rotuloProcesso(p.processo) : k}</strong>
          </span>
        );
      })}
      {info.ligados < info.itens && (
        <span className="block text-xs text-slate-500">
          {info.ligados} de {info.itens} itens ligados
        </span>
      )}
    </span>
  );
}

/** Quando as listas da central estão trancadas (o login abre sozinho; aqui é só a reserva) */
function ListasTrancadas({ listas, oQue }: { listas: Listas; oQue: string }) {
  const { estado } = listas.notas;
  if (estado === 'bloqueado' || estado === 'senha') return <Cadeado estado={estado} oQue={oQue} />;
  if (estado === 'abrindo') return <p className={`${cartao} text-slate-600 animate-pulse`}>Abrindo as notas e os pedidos…</p>;
  if (estado === 'sem')
    return (
      <p className={`${cartao} text-[15px] text-slate-700`}>
        As notas emitidas ainda não foram publicadas no site. Sem elas não dá para calcular o acompanhamento.
      </p>
    );
  return <p className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800">Não consegui abrir as notas agora. Tente de novo.</p>;
}

// ---------------------------------------------------------------- Acompanhamento

const NIVEIS: Record<AvisoCentral['nivel'], [string, string]> = {
  alto: ['Urgente', 'border-red-500 bg-red-50/60'],
  medio: ['Atenção', 'border-amber-400 bg-amber-50/60'],
  info: ['Para saber', 'border-slate-300 bg-white'],
};

function Acompanhamento({
  processos,
  central,
  avisos,
  abertos,
  custos,
  listas,
  pedidos,
  recebidos,
  verItens,
  verPedido,
}: {
  processos: Processo[];
  central: Central | null;
  avisos: AvisoCentral[];
  /** pedidos sem nota (os mesmos do painel) */
  abertos: Pedido[];
  custos: MapaCustos;
  listas: Listas;
  pedidos: Pedido[];
  recebidos: Recebidos;
  verItens: (chave: string) => void;
  verPedido: (id: string) => void;
}) {
  const [todos, setTodos] = useState(false);
  const { ordem, ordenar } = useOrdem('validade', 'asc');
  const valendo = useMemo(
    () =>
      central
        ? processos
            .map((p) => ({ p, c: central.processos.get(p.chave) as ProcessoCentral }))
            .filter(({ p, c }) => p.situacao === 'homologado' && c && c.v.situacao !== 'vencido' && c.v.situacao !== 'sem-data')
        : [],
    [central, processos],
  );
  const lista = useMemo(() => {
    type L = (typeof valendo)[number];
    const valor: Record<string, (l: L) => string | number | null> = {
      processo: ({ p }) => `${p.processo.ano}-${pad3(String(p.processo.numero)).padStart(8, '0')}`,
      orgao: ({ p }) => p.orgao,
      validade: ({ c }) => c.v.validoAte,
      ganho: ({ c }) => c.ganho,
      pct: ({ c }) => c.pct,
      saldo: ({ c }) => c.saldo,
      falta: ({ p }) => recebidos.get(p.chave)?.falta ?? 0,
      ultima: ({ c }) => c.ultima,
    };
    const f = valor[ordem.col] || valor.validade;
    return [...valendo].sort((a, b) => comparar(f(a), f(b), ordem.dir));
  }, [valendo, ordem, recebidos]);
  const exigencias = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const pd of pedidos) {
      if (!pd.exigencias?.length) continue;
      const k = pd.orgao || pd.cnpj;
      const s = m.get(k) || new Set<string>();
      // a regra do órgão, sem os números de cada pedido ("processo 426/2025, Pregão 52/2025 e nº da OF 50756")
      pd.exigencias.forEach((e) => s.add(geral(e)));
      m.set(k, s);
    }
    // "Incluir na nota: a, b" e "Incluir na nota: a, b, c" viram uma linha só, com tudo
    const juntar = (lista: string[]) => {
      const pedir = lista.filter((e) => e.startsWith('Incluir na nota: '));
      if (pedir.length < 2) return lista;
      const todos = [...new Set(pedir.flatMap((e) => e.slice('Incluir na nota: '.length).split(', ')))];
      // "secretaria" e "secretaria de educação": fica o geral (a secretaria muda de um pedido para outro)
      const campos = todos.filter((c) => !todos.some((o) => o !== c && c.startsWith(`${o} `)));
      return [`Incluir na nota: ${campos.join(', ')}`, ...lista.filter((e) => !e.startsWith('Incluir na nota: '))];
    };
    return [...m].map(([o, s]) => [o, juntar([...s])] as const).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [pedidos]);

  if (!central) return <ListasTrancadas listas={listas} oQue="O acompanhamento (sai das notas e dos pedidos)" />;
  const todasValendo = valendo.reduce((s, { c }) => s + c.ganho, 0);
  const pedidoValendo = valendo.reduce((s, { c }) => s + c.pedidoValor, 0);
  const saldoValendo = valendo.reduce((s, { c }) => s + c.saldo, 0);
  const venceuSemPedir = processos.reduce((s, p) => {
    const c = central.processos.get(p.chave);
    return c && c.v.situacao === 'vencido' ? s + c.saldo : s;
  }, 0);
  const mostrar = todos ? avisos : avisos.slice(0, 12);

  return (
    <section aria-label="Acompanhamento" className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {(
          [
            ['Atas valendo', `${valendo.length} · ${moeda(todasValendo)}`, ''],
            ['Já pedido nelas', `${moeda(pedidoValendo)} (${todasValendo > 0 ? Math.round((pedidoValendo / todasValendo) * 100) : 0}%)`, ''],
            ['Falta pedir nelas', moeda(saldoValendo), 'text-[#0369B3]'],
            ['Pedidos sem nota', `${abertos.length} · ${moeda(abertos.reduce((s, pd) => s + (pd.total || 0), 0))}`, abertos.length ? 'text-amber-800' : ''],
            ['Venceu sem pedir', moeda(venceuSemPedir), 'text-slate-600'],
          ] as const
        ).map(([k, v, cor]) => (
          <div key={k} className="p-4 rounded-2xl bg-white border border-slate-200">
            <p className="text-sm text-slate-500">{k}</p>
            <p className={`mt-1 text-lg xl:text-xl font-bold tabular-nums sm:whitespace-nowrap ${cor || 'text-[#0F2053]'}`}>{v}</p>
          </div>
        ))}
      </div>

      <div>
        <h2 className="text-lg font-bold text-[#0F2053]">Avisos</h2>
        {!avisos.length && <p className={`${cartao} mt-2 text-slate-600`}>Nada pedindo atenção agora.</p>}
        <ul className="mt-2 space-y-2">
          {mostrar.map((a, i) => (
            <li key={i} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 rounded-xl border-l-4 border border-slate-200 ${NIVEIS[a.nivel][1]}`}>
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500 w-20 shrink-0">{NIVEIS[a.nivel][0]}</span>
              <span className="flex-1 min-w-[14rem] text-[15px] text-slate-800">{a.texto}</span>
              {a.valor ? <span className="tabular-nums font-semibold text-[#0F2053]">{moeda(a.valor)}</span> : null}
              {a.processo && (
                <button type="button" onClick={() => verItens(a.processo as string)} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
                  Ver os itens
                </button>
              )}
              {a.pedido && (
                <button type="button" onClick={() => verPedido(a.pedido as string)} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
                  Ver o pedido
                </button>
              )}
            </li>
          ))}
        </ul>
        {avisos.length > 12 && (
          <button
            type="button"
            onClick={() => setTodos((v) => !v)}
            className={`${botao} mt-2 !py-2 border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
          >
            {todos ? 'Mostrar só os 12 primeiros' : `Mostrar os ${avisos.length} avisos`}
          </button>
        )}
      </div>

      <div>
        <h2 className="text-lg font-bold text-[#0F2053]">Atas valendo</h2>
        {/* relative: segura o texto de leitor de tela da última coluna, que sem isso alargava a página no celular */}
        <div className="relative mt-2 overflow-x-auto rounded-2xl bg-white border border-slate-200">
          <table className="w-full min-w-[66rem] text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200 bg-slate-50/70">
                <Cabecalho id="processo" ordem={ordem} ordenar={ordenar}>
                  Processo
                </Cabecalho>
                <Cabecalho id="orgao" ordem={ordem} ordenar={ordenar}>
                  Órgão
                </Cabecalho>
                <Cabecalho id="validade" ordem={ordem} ordenar={ordenar}>
                  Validade
                </Cabecalho>
                <Cabecalho id="ganho" ordem={ordem} ordenar={ordenar} direita>
                  Ganho
                </Cabecalho>
                <Cabecalho id="pct" ordem={ordem} ordenar={ordenar}>
                  Pedido
                </Cabecalho>
                <Cabecalho id="saldo" ordem={ordem} ordenar={ordenar} direita>
                  Falta pedir
                </Cabecalho>
                {recebidos.size > 0 && (
                  <Cabecalho id="falta" ordem={ordem} ordenar={ordenar} direita dica="Das notas desta ata, o que ainda não foi pago (extrato do Conta Azul)">
                    Falta receber
                  </Cabecalho>
                )}
                <Cabecalho id="ultima" ordem={ordem} ordenar={ordenar}>
                  Último movimento
                </Cabecalho>
                {custos.size > 0 && (
                  <th
                    scope="col"
                    className="p-3 text-right"
                    title={`Lucro previsto: (preço da ata − custo) × quantidade ganha, nos itens com custo digitado ou estimado (${COMO_ESTIMA})`}
                  >
                    Margem
                  </th>
                )}
                <th scope="col" className="p-3">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.map(({ p, c }) => (
                <tr key={p.chave} className="border-b border-slate-100 align-top hover:bg-slate-50">
                  <td className="p-3 font-bold text-[#0F2053] tabular-nums whitespace-nowrap">{rotuloProcesso(p.processo)}</td>
                  <td className="p-3 min-w-[12rem]">{p.orgao}</td>
                  <td className={`p-3 tabular-nums whitespace-nowrap ${c.v.situacao === 'vencendo' ? 'text-amber-800 font-bold' : ''}`}>
                    {dataBR(c.v.validoAte || '')}
                    <span className="block text-xs text-slate-500">
                      {c.v.dias} {c.v.dias === 1 ? 'dia' : 'dias'}
                      {c.v.prorrogada ? ' · prorrogada' : ''}
                    </span>
                  </td>
                  <td className="p-3 text-right tabular-nums whitespace-nowrap">{moeda(c.ganho)}</td>
                  <td className="p-3 min-w-[10rem]">
                    <BarraPct pct={c.pct} />
                    <span className="block mt-1 text-xs tabular-nums text-slate-600">
                      {moeda(c.pedidoValor)} · {c.pct}%
                    </span>
                  </td>
                  <td className="p-3 text-right tabular-nums whitespace-nowrap font-semibold text-[#0369B3]">{moeda(c.saldo)}</td>
                  {recebidos.size > 0 && (
                    <td className="p-3 text-right tabular-nums whitespace-nowrap">
                      {recebidos.get(p.chave)?.falta ? (
                        <>
                          <strong className="text-red-700">{moeda(recebidos.get(p.chave)!.falta)}</strong>
                          <span className="block text-xs text-slate-600">
                            há {recebidos.get(p.chave)!.dias} {recebidos.get(p.chave)!.dias === 1 ? 'dia' : 'dias'}
                          </span>
                        </>
                      ) : recebidos.get(p.chave)?.recebido ? (
                        <span className="text-emerald-800">tudo pago</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  )}
                  <td className="p-3 tabular-nums whitespace-nowrap">
                    {c.ultima ? dataBR(c.ultima) : <span className="text-slate-400">nenhum</span>}
                    {c.diasSemPedido != null && <span className="block text-xs text-slate-500">há {c.diasSemPedido} dias</span>}
                  </td>
                  {custos.size > 0 && (
                    <td className="p-3 text-right tabular-nums whitespace-nowrap">
                      <MargemDoProcesso m={lucroPrevisto(p, custos)} />
                    </td>
                  )}
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => verItens(p.chave)}
                      className="text-sm font-bold text-[#0369B3] underline cursor-pointer whitespace-nowrap"
                    >
                      Itens
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!lista.length && <p className="p-6 text-center text-slate-600">Nenhuma ata valendo.</p>}
        </div>
      </div>

      <div>
        <h2 className="text-lg font-bold text-[#0F2053]">O que cada órgão pede na nota</h2>
        {exigencias.length ? (
          <ul className="mt-2 grid gap-2 md:grid-cols-2">
            {exigencias.map(([orgao, lista]) => (
              <li key={orgao} className={cartao}>
                <p className="font-bold text-[#0F2053]">{orgao}</p>
                <ul className="mt-1 list-disc pl-5 text-[15px] text-slate-700 space-y-0.5">
                  {[...lista].map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`${cartao} mt-2 text-slate-600`}>Aparece aqui quando os pedidos do e-mail forem lidos.</p>
        )}
      </div>

      <p className="text-sm text-slate-500">
        Como a central calcula: cada item de nota e de pedido é ligado ao item ganho pelo órgão (CNPJ ou cidade), pelo preço (inclusive caixa e fardo), pela
        descrição e pelo processo citado. Notas iguais com o mesmo empenho contam uma vez só. A validade é de um ano a partir da homologação ou, quando o pedido
        traz a "Vigência Final", a data dele (mais de 60 dias além de um ano conta como prorrogada).
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- Painel

interface NotaProvavel {
  nota: number;
  citado: string;
}
const semZeros = (e: string) => String(e || '').replace(/^0+(?=\d)/, '');
/** Empenho → nota que o cita com um dígito trocado (a conferência marca "perto"): o pedido deve ter sido faturado */
function notasProvaveis(conferencia: Conferencia | null): Map<string, NotaProvavel> {
  const m = new Map<string, NotaProvavel>();
  for (const [nota, c] of conferencia || [])
    for (const it of c.itens)
      // só a nota que cita um número trocado: a que não cita nenhum já está ligada ao pedido dela
      if (it.citado && it.situacao !== 'a-mao' && (it.certo || it.situacao === 'perto'))
        for (const e of (it.certo || it.sugestao).split(', ').filter(Boolean)) if (!m.has(semZeros(e))) m.set(semZeros(e), { nota, citado: it.citado });
  return m;
}
const notaProvavelDe = (pd: Pedido, provaveis: Map<string, NotaProvavel>) =>
  (pd.empenho || []).map((e) => provaveis.get(semZeros(e))).find(Boolean) as NotaProvavel | undefined;

interface ResumoPainel {
  atasValendo: number;
  ganhoValendo: number;
  saldoValendo: number;
  vencendo: { p: Processo; c: ProcessoCentral }[];
  ano: number;
  faturadoAno: number;
  recebidoAno: number;
  notasAte: string;
  notasCorrigir: number;
}
function resumoDoPainel(
  processos: Processo[],
  central: Central | null,
  notas: Nota[],
  conferencia: Conferencia | null,
  pagamentos: Pagamentos,
  foraDoExtrato: ForaDoExtrato[],
): ResumoPainel {
  // refeita ou de pedido cancelado: não há o que corrigir nela
  const semEfeito = new Set(foraDoExtrato.filter((x) => x.tipo).map((x) => x.nota.numero));
  const valendo = central
    ? processos
        .map((p) => ({ p, c: central.processos.get(p.chave) as ProcessoCentral }))
        .filter(({ p, c }) => p.situacao === 'homologado' && c && c.v.situacao !== 'vencido' && c.v.situacao !== 'sem-data')
    : [];
  const ano = new Date().getFullYear();
  const contam = notas.filter((n) => !NOTA_FORA.has(central?.notas.get(n.numero)?.estado || ''));
  const doAno = contam.filter((n) => String(n.emissao || '').slice(0, 4) === String(ano));
  return {
    atasValendo: valendo.length,
    ganhoValendo: soma(valendo, ({ c }) => c.ganho),
    saldoValendo: soma(valendo, ({ c }) => c.saldo),
    vencendo: valendo.filter(({ c }) => c.v.situacao === 'vencendo' && c.saldo > 0.009).sort((a, b) => (a.c.v.dias ?? 0) - (b.c.v.dias ?? 0)),
    ano,
    faturadoAno: soma(doAno, (n) => n.total),
    // das notas do ano, o que já entrou
    recebidoAno: soma(doAno, (n) => pagamentos.notas.get(n.numero)?.recebido),
    notasAte: contam.reduce((m, n) => (String(n.emissao || '').slice(0, 10) > m ? String(n.emissao).slice(0, 10) : m), ''),
    notasCorrigir: [...(conferencia || [])].filter(([k, c]) => EMPENHO_A_CORRIGIR.has(c.situacao) && !semEfeito.has(k)).length,
  };
}

const dataHora = (iso: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
/** "Disputa em 11/02, 08:15" ou, no processo suspenso, "Volta em 09/02" */
const quandoSera = (d: Disputa) => `${d.volta ? 'Volta' : 'Disputa'} em ${semHora(d.sessao) ? dataBR(d.sessao).slice(0, 5) : dataHora(d.sessao)}`;
const quantoFalta = (iso: string) => {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} dias`;
};
const linkDoEmail = (a: Alerta) => a.link || (a.conversa ? `https://mail.google.com/mail/u/0/#all/${a.conversa}` : '');

function Painel({
  resumo,
  reequilibrio,
  disputas,
  concorrer,
  proximas,
  recados,
  verPedidosDe,
  resolver,
  listas,
  central,
  comprar,
  irPara,
  verPedido,
  verItens,
  marcarVisto,
  receber,
  verNotas,
  blocoPendencias,
  blocoReceber,
}: {
  resumo: ResumoPainel;
  reequilibrio: Reequilibrio[];
  disputas: Disputa[];
  concorrer: ReturnType<typeof gruposDe>;
  /** as disputas em que a Ágil vai entrar, da mais próxima para a mais distante */
  proximas: ItemAgenda[];
  recados: Recados;
  verPedidosDe: (situacao: string) => void;
  resolver: AResolverDados;
  listas: Listas;
  central: Central | null;
  comprar: ComprasPorPedido;
  irPara: (a: Aba) => void;
  verPedido: (id: string) => void;
  verItens: (chave: string) => void;
  marcarVisto: (id: string, sim?: boolean) => void;
  receber: AReceberDados;
  verNotas: (filtro: string) => void;
  blocoPendencias: ReactNode;
  blocoReceber: ReactNode;
}) {
  const { temExtrato, daNota } = useSituacaoPagamento();
  const prazos = disputas.filter((d) => d.situacao === 'prazo');
  const marcadas = disputas.filter((d) => d.situacao === 'sessao');
  // novidade nas disputas dos últimos 15 dias (sem prazo aberto)
  const novidades = disputas.filter((d) => d.situacao === 'andamento' && d.dias <= 15).slice(0, 5);
  const aVir = concorrer.concorrer.length;
  // o mesmo recado do órgão para várias ordens vira uma linha só
  const cobrancas = [
    ...resolver.cobrados
      .reduce((m, pd) => {
        const k = `${pd.orgao}|${recados.get(pd.id)![0].texto}`;
        return m.set(k, [...(m.get(k) || []), pd]);
      }, new Map<string, Pedido[]>())
      .values(),
  ];
  const cartoes: [string, string, string, Aba | 'a-receber', string][] = [
    [
      'A concorrer',
      `${aVir}`,
      concorrer.resultado.length
        ? `${concorrer.resultado.length} ${concorrer.resultado.length === 1 ? 'espera' : 'esperam'} o resultado`
        : proximas.length
          ? `a próxima: ${diaDaAgenda(proximas[0].dia).toLowerCase()}`
          : 'planilhas de custo criadas',
      'concorrer',
      concorrer.resultado.length ? 'text-amber-800' : 'text-[#0369B3]',
    ],
    [
      'Prazos nos portais',
      prazos.length ? `${prazos.length} aberto${prazos.length > 1 ? 's' : ''}` : 'Nenhum aberto',
      prazos.length
        ? `o próximo vence em ${quantoFalta(prazos.map((d) => d.prazo).sort()[0])}`
        : marcadas.length
          ? `${marcadas.length} ${marcadas.length === 1 ? 'disputa marcada' : 'disputas marcadas'}`
          : 'pelos e-mails dos portais',
      'disputa',
      prazos.length ? 'text-red-700' : 'text-[#0F2053]',
    ],
    [
      'Pedidos para entregar',
      `${resolver.abertos.length + resolver.empenhos.length}`,
      `${moeda(resolver.valor)} no total${resolver.atrasados ? ` · ${resolver.atrasados} ${resolver.atrasados === 1 ? 'atrasado' : 'atrasados'}` : ''}`,
      'pedidos',
      resolver.atrasados ? 'text-red-700' : resolver.abertos.length ? 'text-amber-800' : 'text-[#0F2053]',
    ],
    [
      'A receber',
      temExtrato ? moeda(receber.total) : '—',
      temExtrato ? `${receber.notas} ${receber.notas === 1 ? 'nota' : 'notas'} · ${moeda(receber.valorCobrar)} para cobrar` : 'importe o extrato do Conta Azul',
      'a-receber',
      receber.valorCobrar ? 'text-red-700' : 'text-[#0F2053]',
    ],
    ['Notas a corrigir', `${resumo.notasCorrigir}`, 'empenho errado ou cancelado', 'notas', resumo.notasCorrigir ? 'text-amber-800' : 'text-[#0F2053]'],
    ['Falta pedir nas atas', moeda(resumo.saldoValendo), `${resumo.atasValendo} atas valendo`, 'acompanhamento', 'text-[#0369B3]'],
    [
      'Atas vencendo com saldo',
      `${resumo.vencendo.length}`,
      resumo.vencendo.length ? moeda(soma(resumo.vencendo, ({ c }) => c.saldo)) : 'nenhuma nos próximos dias',
      'acompanhamento',
      resumo.vencendo.length ? 'text-red-700' : 'text-[#0F2053]',
    ],
    [
      `Faturado em ${resumo.ano}`,
      moeda(resumo.faturadoAno),
      resumo.notasAte ? `${temExtrato ? `recebido ${moeda(resumo.recebidoAno)} · ` : ''}notas até ${dataBR(resumo.notasAte)}` : 'sem notas lidas',
      'notas',
      'text-[#0F2053]',
    ],
  ];
  return (
    <section aria-label="Painel" className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cartoes.map(([titulo, valor, sub, aba, cor]) => (
          <button
            key={titulo}
            type="button"
            onClick={() => (aba === 'a-receber' ? document.getElementById('a-receber')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : irPara(aba))}
            className="text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-[#0478CA] cursor-pointer"
          >
            <span className="block text-sm text-slate-500">{titulo}</span>
            <span className={`mt-1 block text-lg sm:text-xl font-bold tabular-nums sm:whitespace-nowrap ${cor}`}>{valor}</span>
            <span className="mt-0.5 block text-xs text-slate-500">{sub}</span>
          </button>
        ))}
      </div>

      {blocoPendencias}

      {resolver.cobrados.length > 0 && (
        <div className={`${cartao} border-red-300`} id="cobrados-pelo-orgao">
          <h2 className="text-xl font-bold font-display text-red-800">
            O órgão está cobrando a entrega <span className="font-semibold text-slate-500">· {resolver.cobrados.length}</span>
          </h2>
          <p className="mt-1 text-[15px] text-slate-600">
            Pedidos em que o órgão escreveu depois de mandar: cobrança de entrega, notificação ou material trocado. Resolveu? Clique no pedido e diga como
            ficou.
          </p>
          <ul className="mt-2 divide-y divide-slate-100">
            {cobrancas.map((grupo) => {
              const [ultimo, ...antes] = recados.get(grupo[0].id)!;
              const notas = [...new Set(grupo.flatMap((pd) => central?.pedidos.get(pd.id)?.notas || []))].sort((a, b) => a - b);
              return (
                <li key={grupo[0].id} className="py-3">
                  <strong className="block text-[15px] text-[#0F2053]">
                    {grupo.map((pd, i) => (
                      <Fragment key={pd.id}>
                        {i > 0 && (i === grupo.length - 1 ? ' e ' : ', ')}
                        <button type="button" onClick={() => verPedido(pd.id)} className="font-bold text-[#0369B3] underline cursor-pointer">
                          {nomeDoPedido(pd)}
                        </button>
                      </Fragment>
                    ))}{' '}
                    · {grupo[0].orgao} · {moeda(soma(grupo, (pd) => pd.total))}
                  </strong>
                  <span className="block text-[15px] text-slate-800">
                    <strong className="text-red-800">{dataBR(ultimo.data)}:</strong> {ultimo.texto}{' '}
                    {ultimo.link && (
                      <a href={ultimo.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline whitespace-nowrap">
                        Abrir o e-mail
                      </a>
                    )}
                  </span>
                  <span className="block text-sm text-slate-600">
                    {notas.length > 0 &&
                      `${notas.length === 1 ? 'A nota' : 'As notas'} ${notas.join(', ')} já ${notas.length === 1 ? 'saiu' : 'saíram'}${ultimo.depoisDaNota ? ', mas a cobrança veio depois' : ''}. `}
                    {temExtrato && notas.length > 0 && (
                      <strong className={notas.every((k) => daNota(k)?.id === 'pago') ? 'text-emerald-800' : 'text-red-700'}>
                        {notas.every((k) => daNota(k)?.id === 'pago') ? 'Já pago. ' : 'Não pago. '}
                      </strong>
                    )}
                    {antes.length > 0 && `Escreveu também em ${antes.map((r) => dataBR(r.data)).join(' e ')}.`}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {blocoReceber}

      {proximas.length > 0 && (
        <div className={cartao}>
          <h2 className="text-xl font-bold font-display text-[#0F2053]">Próximas disputas</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {proximas.slice(0, 5).map((e) => (
              <li key={e.chave} className="py-2.5 flex flex-wrap items-start justify-between gap-3">
                <span className="min-w-[16rem] flex-1 text-[15px]">
                  <strong className="text-[#0F2053]">
                    {diaDaAgenda(e.dia)}
                    {horaDaAgenda(e) && ` às ${horaDaAgenda(e)}`}
                  </strong>{' '}
                  · {e.titulo} · {e.orgao}
                </span>
                {e.planilha && (
                  <a href={e.planilha} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-[#0369B3] underline">
                    Abrir a planilha
                  </a>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            <button type="button" onClick={() => irPara('concorrer')} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
              Ver as licitações a concorrer{proximas.length > 5 ? ` (mais ${proximas.length - 5})` : ''}
            </button>
            <button type="button" onClick={() => irPara('agenda')} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
              Ver a agenda
            </button>
          </p>
        </div>
      )}

      {listas.alertas.estado === 'ok' && (prazos.length > 0 || marcadas.length > 0 || novidades.length > 0) && (
        <div className={cartao}>
          <h2 className="text-xl font-bold font-display text-[#0F2053]">Disputas: prazos e novidades</h2>
          <p className="mt-1 text-[15px] text-slate-600">O que os portais (AMM Licita e Licitar Digital) avisaram por e-mail nas licitações em andamento.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {[...prazos, ...marcadas, ...novidades].map((d) => (
              <li key={d.chave} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <span className="min-w-[16rem] flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    {d.situacao === 'prazo' ? (
                      <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-red-100 text-red-800">
                        Prazo até {dataHora(d.prazo)} · faltam {quantoFalta(d.prazo)}
                      </span>
                    ) : d.situacao === 'sessao' ? (
                      <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-900">{quandoSera(d)}</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-900">Novidade</span>
                    )}
                    <strong className="text-[15px] text-[#0F2053]">
                      {d.orgao || 'Órgão não informado'} · {d.processo ? `processo ${d.processo}` : `id ${d.idPortal}`}
                    </strong>
                  </span>
                  <span className="mt-0.5 block text-sm text-slate-700">
                    {dataBR(d.ultimo.data, true)} · {d.ultimo.resumo}
                  </span>
                </span>
                <span className="flex gap-3 text-sm">
                  {d.link && (
                    <a href={d.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                      Abrir no portal
                    </a>
                  )}
                  {linkDoEmail(d.ultimo) && (
                    <a href={linkDoEmail(d.ultimo)} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                      Abrir o e-mail
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => irPara('disputa')} className="mt-2 text-sm font-bold text-[#0369B3] underline cursor-pointer">
            Ver todas as disputas
          </button>
        </div>
      )}

      {reequilibrio.length > 0 && (
        <div className={`${cartao} border-red-300`}>
          <h2 className="text-xl font-bold font-display text-[#0F2053]">Custo acima do preço da ata</h2>
          <p className="mt-1 text-[15px] text-slate-600">
            Nestes itens o custo que está na planilha de custos já passou do preço registrado. Dá para pedir ao órgão o reequilíbrio econômico-financeiro: a
            carta sai pronta, é só conferir, assinar e juntar as notas de compra e as cotações.
          </p>
          <ul className="mt-3 divide-y divide-slate-100">
            {reequilibrio.map((r) => (
              <li key={r.p.chave} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <span className="min-w-[16rem] flex-1">
                  <strong className="text-[15px] text-[#0F2053]">
                    {r.p.orgao} · {rotuloProcesso(r.p.processo)}
                  </strong>
                  {r.itens.map(({ it, custo }) => (
                    <span key={`${it.lote}-${it.descricao}`} className="block text-sm text-slate-700">
                      Lote {it.lote}: {it.descricao.slice(0, 70)}
                      {it.descricao.length > 70 ? '…' : ''} · ata {moeda(it.unitario)} · custo {moeda(custo.custo)} (
                      <strong className="text-red-700">+{porcento((custo.custo - (it.unitario || 0)) / (it.unitario || 1))}</strong>)
                    </span>
                  ))}
                </span>
                <button type="button" onClick={() => abrirCartaReequilibrio(r)} className={`${botao} bg-[#0F2053] text-white hover:bg-[#0478CA]`}>
                  Carta de reequilíbrio
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {resumo.vencendo.length > 0 && (
        <div className={cartao}>
          <h2 className="text-xl font-bold font-display text-[#0F2053]">Atas vencendo com saldo</h2>
          <p className="mt-1 text-[15px] text-slate-600">Ainda dá para pedir: vale ligar para o órgão antes de vencer.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {resumo.vencendo.map(({ p, c }) => (
              <li key={p.chave} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <span>
                  <strong className="text-[15px] text-[#0F2053]">
                    {p.orgao} · {rotuloProcesso(p.processo)}
                  </strong>
                  <span className="block text-sm text-slate-600">
                    vence em {c.v.dias} {c.v.dias === 1 ? 'dia' : 'dias'} ({dataBR(c.v.validoAte || '')}) · falta pedir {moeda(c.saldo)}
                  </span>
                </span>
                <button type="button" onClick={() => verItens(p.chave)} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
                  Ver os itens
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AResolver r={resolver} listas={listas} central={central} comprar={comprar} verPedido={verPedido} verPedidosDe={verPedidosDe} marcarVisto={marcarVisto} />
    </section>
  );
}

// ---------------------------------------------------------------- Pendências da semana e do mês

/** Junta o que a central já conta (entregas, cobranças do órgão, notas) com a agenda, a prospecção e as pendências anotadas */
function BlocoPendencias({
  agenda,
  anotadas,
  pendentes,
  feitas,
  resolver,
  receber,
  notas,
  pedidos,
  central,
  conferencia,
  foraDoExtrato,
  verPedido,
  verPedidosDe,
  verItens,
  verNotas,
  irPara,
}: {
  agenda: ItemAgenda[];
  /** todas as anotadas e as que ainda esperam alguém */
  anotadas: Anotada[];
  pendentes: Anotada[];
  feitas: ReturnType<typeof usePendenciasFeitas>;
  resolver: AResolverDados;
  receber: AReceberDados;
  notas: Nota[];
  pedidos: Pedido[];
  central: Central;
  conferencia: Conferencia | null;
  foraDoExtrato: ForaDoExtrato[];
  verPedido: (id: string) => void;
  verPedidosDe: (situacao: string) => void;
  verItens: (chave: string) => void;
  verNotas: (filtro: string, status?: StatusFiltro) => void;
  irPara: (a: Aba) => void;
}) {
  const funil = useFunil();
  const status = useStatusDasNotas({ notas, pedidos, central, conferencia, foraDoExtrato, receber });
  const hoje = hojeBrasilia();
  const lista = useMemo(() => {
    const falta = (pd: Pedido) => central.pedidos.get(pd.id)?.falta ?? pd.total;
    const quantos = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
    const nomes = (l: { orgao: string }[]) => [...new Set(l.map((x) => x.orgao))].join(', ');
    // cobrar é a nota que passou do prazo: a que saiu ontem ainda não
    const atrasadas = receber.cobrar.flatMap((g) => g.notas).filter((l) => l.atrasada);
    const devedores = new Set(atrasadas.map((l) => l.cnpj)).size;
    // o que o órgão escreveu e uma pendência anotada já trata não aparece duas vezes
    const tratados = new Set(pendentes.flatMap((p) => p.sobre || []));
    const cobrados = resolver.cobrados.filter((pd) => !tratados.has(pd.id));
    const notasPendentes = [...status.values()].filter((s) => s?.id === 'pendente').length;
    const emails = resolver.verificar.filter((a) => !resolver.vistos.has(a.id)).length;
    const contas = [
      resolver.empenhos.length > 0 && {
        id: 'empenhos',
        quando: 'ja',
        titulo: `Abrir ${quantos(resolver.empenhos.length, 'empenho que chegou', 'empenhos que chegaram')} e ainda não ${resolver.empenhos.length === 1 ? 'virou pedido' : 'viraram pedidos'}`,
        abrir: 'resolver',
      },
      cobrados.length > 0 && {
        id: 'cobrados',
        quando: 'ja',
        titulo: `Responder ao órgão em ${quantos(cobrados.length, 'pedido', 'pedidos')}`,
        orgao: nomes(cobrados),
        detalhe: 'ele escreveu cobrando a entrega',
        abrir: 'cobrados',
      },
      atrasadas.length > 0 && {
        id: 'cobrar',
        quando: 'ja',
        titulo: `Cobrar ${quantos(atrasadas.length, 'nota', 'notas')} com mais de ${DIAS_PARA_PAGAR} dias`,
        detalhe: `${quantos(devedores, 'órgão', 'órgãos')}; a mais antiga espera há ${Math.max(...atrasadas.map((l) => l.dias))} dias`,
        valor: soma(atrasadas, (l) => l.valor),
        abrir: 'receber',
      },
      notasPendentes > 0 && {
        id: 'notas',
        quando: 'sem-data',
        titulo: `Acertar ${quantos(notasPendentes, 'nota pendente', 'notas pendentes')}`,
        detalhe: 'falta resolver a entrega, saber se ela vale ou lançar no Conta Azul',
        abrir: 'notas',
      },
      resolver.antigos.length > 0 && {
        id: 'antigos',
        quando: 'sem-data',
        titulo: `Dizer como ${resolver.antigos.length === 1 ? 'ficou 1 pedido antigo' : `ficaram ${resolver.antigos.length} pedidos antigos`} sem nota`,
        orgao: nomes(resolver.antigos),
        valor: soma(resolver.antigos, falta),
        abrir: 'conferir',
      },
      emails > 0 && { id: 'emails', quando: 'sem-data', titulo: `Ver ${quantos(emails, 'e-mail de órgão', 'e-mails de órgãos')}`, abrir: 'resolver' },
    ].filter(Boolean);
    return montarPendencias({ agenda, anotadas: pendentes, abertos: resolver.abertos, falta, contas, funil }, hoje) as LinhaPendente[];
  }, [agenda, pendentes, resolver, receber, status, central, funil, hoje]);
  const rolar = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <Pendencias
      lista={lista}
      anotadas={anotadas}
      feitas={feitas}
      hoje={hoje}
      verPedido={verPedido}
      verItens={verItens}
      irPara={irPara}
      abrir={{
        entregar: () => verPedidosDe('aberto'),
        cobrados: () => rolar('cobrados-pelo-orgao'),
        receber: () => rolar('a-receber'),
        resolver: () => rolar('a-resolver'),
        conferir: () => verPedidosDe('conferir'),
        notas: () => verNotas('', 'pendente'),
        funil: () => window.location.assign(`${ROUTES.consultaCnpj}#problematico`),
      }}
    />
  );
}

// ---------------------------------------------------------------- Agenda

interface ItemAgenda {
  data: string;
  dia: string;
  tipo: 'prazo' | 'disputa' | 'entrega' | 'ata' | 'tarefa';
  titulo: string;
  detalhe: string;
  orgao: string;
  processo: string;
  chave: string;
  link: string;
  atrasado: boolean;
  /** a entrega passou do prazo, mas a nota pode ter saído depois da última que a central leu */
  semNota?: boolean;
  /** licitação em que a Ágil vai entrar: o id em Meus editais, a etapa e o link da planilha de custos */
  participacao?: string;
  etapa?: string;
  planilha?: string;
  /** o portal também avisou esta disputa por e-mail */
  doPortal?: boolean;
}
const TIPO_AGENDA: Record<ItemAgenda['tipo'], [string, string]> = {
  prazo: ['Prazo no portal', 'bg-red-100 text-red-800'],
  disputa: ['Disputa', 'bg-sky-100 text-sky-900'],
  entrega: ['Entrega', 'bg-amber-100 text-amber-900'],
  ata: ['Ata vence', 'bg-violet-100 text-violet-800'],
  tarefa: ['Pendência', 'bg-emerald-100 text-emerald-900'],
};
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const hojeBrasilia = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const amanhaBrasilia = () => new Date(Date.parse(`${hojeBrasilia()}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
/** "Hoje", "Amanhã" ou "quarta, 30/12/2026" */
const diaDaAgenda = (d: string) =>
  d === hojeBrasilia() ? 'Hoje' : d === amanhaBrasilia() ? 'Amanhã' : `${DIAS_SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()]}, ${dataBR(d)}`;
/** Sem hora marcada, '' */
const horaDaAgenda = (e: ItemAgenda) =>
  /T12:00:00-03:00$/.test(e.data) ? '' : new Date(e.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const onde = (link: string) => (/pncp\.gov\.br/.test(link) ? 'Abrir no PNCP' : 'Abrir no portal');

function Agenda({
  agenda,
  notasAte,
  semData,
  verPedido,
  verItens,
  irPara,
}: {
  agenda: ItemAgenda[];
  /** data da última nota lida */
  notasAte: string;
  /** licitações a concorrer que ainda não têm data (não aparecem aqui) */
  semData: number;
  verPedido: (id: string) => void;
  verItens: (chave: string) => void;
  irPara: (a: Aba) => void;
}) {
  const [tipo, setTipo] = useState<'' | ItemAgenda['tipo']>('');
  // a última que saiu da agenda por ter mudado de etapa (dá para desfazer)
  const [saiu, setSaiu] = useState<{ id: string; titulo: string; antes: Etapa; agora: Etapa } | null>(null);
  useSincronizacao();
  const hoje = hojeBrasilia();
  const amanha = amanhaBrasilia();
  const mudarEtapa = (e: ItemAgenda, etapa: Etapa) => {
    atualizarMeuEdital(e.participacao!, { etapa });
    setSaiu(
      etapa === 'participar' || etapa === 'enviada' ? null : { id: e.participacao!, titulo: `${e.titulo}, ${e.orgao}`, antes: e.etapa as Etapa, agora: etapa },
    );
  };
  const lista = agenda.filter((e) => !tipo || e.tipo === tipo);
  const grupos = new Map<string, ItemAgenda[]>();
  for (const e of lista) {
    // entrega atrasada continua até a nota sair; prazo do portal que passou fica 7 dias como "encerrado"
    const k = e.atrasado ? (e.tipo === 'entrega' ? 'atrasado' : 'encerrado') : e.semNota ? 'sem-nota' : e.dia < hoje ? 'passou' : e.dia;
    if (k === 'passou') continue;
    grupos.set(k, [...(grupos.get(k) || []), e]);
  }
  const titulo = (k: string) =>
    k === 'atrasado'
      ? 'Entrega atrasada'
      : k === 'sem-nota'
        ? 'Prazo de entrega vencido, sem nota na central'
        : k === 'encerrado'
          ? 'Prazo encerrado nos últimos 7 dias'
          : diaDaAgenda(k);
  const conta = (e: ItemAgenda) => e.atrasado || !!e.semNota || e.dia >= hoje;
  return (
    <section aria-label="Agenda" className="space-y-4">
      <div className={cartao}>
        <h2 className="text-xl font-bold font-display text-[#0F2053]">Agenda das licitações</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Tudo que tem data: as disputas das{' '}
          <a href={`${ROUTES.privado}#planilha-de-custos`} className="font-bold text-[#0369B3] underline">
            planilhas de custo
          </a>{' '}
          que você criou, os prazos e disputas que os portais avisam por e-mail, as entregas dos pedidos sem nota, as pendências anotadas e as atas que vencem
          com saldo. Nos dias úteis, de manhã, chega no Telegram o que é de hoje e de amanhã (na sexta, até segunda) e, na segunda-feira, as atas que vencem em
          até 60 dias com saldo.
        </p>
        {semData > 0 && (
          <p className="mt-2 text-[15px] text-amber-900">
            {semData === 1 ? '1 licitação a concorrer ainda não tem a data' : `${semData} licitações a concorrer ainda não têm a data`} da disputa e não{' '}
            {semData === 1 ? 'aparece' : 'aparecem'} aqui.{' '}
            <button type="button" onClick={() => irPara('concorrer')} className="font-bold text-[#0369B3] underline cursor-pointer">
              Colocar a data
            </button>
          </p>
        )}
        {!equipe() && agenda.some((e) => e.participacao) && (
          <p className="mt-2 text-sm text-amber-900">
            As disputas das planilhas estão só neste navegador: a planilha da equipe não respondeu. Elas vão para o Telegram quando ela voltar.
          </p>
        )}
        {saiu && (
          <p role="status" className="mt-2 text-[15px] text-slate-700">
            {saiu.titulo}: saiu da agenda ({ETAPAS.find((x) => x.id === saiu.agora)?.nome}).{' '}
            <button
              type="button"
              onClick={() => {
                atualizarMeuEdital(saiu.id, { etapa: saiu.antes });
                setSaiu(null);
              }}
              className="font-bold text-[#0369B3] underline cursor-pointer"
            >
              Desfazer
            </button>
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de compromisso">
        {[['', 'Tudo'] as const, ...Object.entries(TIPO_AGENDA).map(([k, [n]]) => [k, n] as const)].map(([k, rotulo]) => (
          <button
            key={k}
            type="button"
            aria-pressed={tipo === k}
            onClick={() => setTipo(k as typeof tipo)}
            className={`px-3.5 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
              tipo === k ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0F2053]'
            }`}
          >
            {rotulo} · {agenda.filter((e) => (!k || e.tipo === k) && conta(e)).length}
          </button>
        ))}
      </div>
      {!grupos.size && <p className={`${cartao} text-slate-600`}>Nada marcado.</p>}
      {[...grupos]
        .sort(([a], [b]) => (a === 'encerrado' ? 1 : b === 'encerrado' ? -1 : 0))
        .map(([k, itens]) => (
          <div key={k} className={`${cartao} ${k === 'atrasado' ? 'border-red-300' : k === hoje || k === amanha ? 'border-[#0478CA]/40' : ''}`}>
            <h3 className={`text-lg font-bold ${k === 'atrasado' ? 'text-red-700' : k === 'sem-nota' ? 'text-amber-900' : 'text-[#0F2053]'}`}>{titulo(k)}</h3>
            {k === 'sem-nota' && (
              <p className="mt-0.5 text-sm text-slate-600">
                {notasAte ? `As notas conhecidas vão até ${dataBR(notasAte)}: a destes pedidos pode ter saído depois. ` : ''}Já entregou? Abra o pedido e
                marque.
              </p>
            )}
            <ul className="mt-2 divide-y divide-slate-100">
              {itens.map((e) => {
                const [rotulo, cor] = TIPO_AGENDA[e.tipo];
                const h = horaDaAgenda(e);
                return (
                  <li key={`${e.tipo}|${e.data}|${e.chave}|${e.titulo}`} className="py-2.5 flex flex-wrap items-start justify-between gap-3">
                    <span className="min-w-[16rem] flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        {h && <span className="tabular-nums font-bold text-[#0F2053]">{h}</span>}
                        <span className={`px-2 py-0.5 rounded-lg text-xs font-bold ${cor}`}>{rotulo}</span>
                        <strong className="text-[15px] text-[#0F2053]">{e.titulo}</strong>
                        {k === 'atrasado' && <span className="text-xs font-bold text-red-700">desde {dataBR(e.dia)}</span>}
                        {k === 'sem-nota' && <span className="text-xs font-bold text-amber-900">venceu em {dataBR(e.dia)}</span>}
                        {k === 'encerrado' && <span className="text-xs font-bold text-slate-500">encerrou em {dataBR(e.dia)}</span>}
                      </span>
                      <span className="mt-0.5 block text-sm text-slate-700">
                        {e.orgao}
                        {e.processo ? ` · ${e.processo}` : ''}
                        {e.detalhe ? ` · ${e.detalhe}` : ''}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-3 text-sm">
                      {e.planilha && (
                        <a href={e.planilha} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                          Abrir a planilha
                        </a>
                      )}
                      {e.tipo === 'entrega' && (
                        <button type="button" onClick={() => verPedido(e.chave)} className="font-bold text-[#0369B3] underline cursor-pointer">
                          Ver o pedido
                        </button>
                      )}
                      {e.tipo === 'ata' && (
                        <button type="button" onClick={() => verItens(e.chave)} className="font-bold text-[#0369B3] underline cursor-pointer">
                          Ver os itens
                        </button>
                      )}
                      {e.tipo === 'tarefa' && (
                        <>
                          {e.link && (
                            <a href={e.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                              Abrir
                            </a>
                          )}
                          <button type="button" onClick={() => irPara('painel')} className="font-bold text-[#0369B3] underline cursor-pointer">
                            Dar por feita no Painel
                          </button>
                        </>
                      )}
                      {(e.tipo === 'prazo' || e.tipo === 'disputa') && (
                        <>
                          {e.link && (
                            <a href={e.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                              {e.participacao ? onde(e.link) : 'Abrir'}
                            </a>
                          )}
                          {(!e.participacao || e.doPortal) && (
                            <button type="button" onClick={() => irPara('disputa')} className="font-bold text-[#0369B3] underline cursor-pointer">
                              Ver a disputa
                            </button>
                          )}
                        </>
                      )}
                      {e.participacao && (
                        <label>
                          <span className="sr-only">Etapa de {e.titulo}</span>
                          <select
                            value={e.etapa}
                            onChange={(ev) => mudarEtapa(e, ev.target.value as Etapa)}
                            className="px-3 py-1.5 rounded-full border border-slate-300 bg-white font-semibold text-slate-700 cursor-pointer"
                          >
                            {ETAPAS.filter((x) => x.id !== 'interesse' && x.id !== 'analisando').map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.nome}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </section>
  );
}

// ---------------------------------------------------------------- Antes do lance (preço de referência e vale a pena?)

const ASTOLFO_DUTRA = '3104601';
const mediana = (v: number[]) => {
  if (!v.length) return 0;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};
const precoUnit = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 });

function AntesDoLance({
  precos,
  processos,
  notas,
  central,
  pesquisas,
  pagamentos,
}: {
  precos: Cofre<PrecosDados>;
  processos: Processo[];
  notas: Nota[];
  central: Central | null;
  pesquisas: PesquisasDaAgil;
  pagamentos: Pagamentos;
}) {
  const [vista, setVista] = useState<'preco' | 'pesquisei' | 'vale'>('preco');
  return (
    <section aria-label="Antes do lance" className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Ferramenta">
        {(
          [
            ['preco', 'Preço de referência'],
            ['pesquisei', 'O que já pesquisei'],
            ['vale', 'Vale a pena participar?'],
          ] as const
        ).map(([k, rotulo]) => (
          <button
            key={k}
            type="button"
            aria-pressed={vista === k}
            onClick={() => setVista(k)}
            className={`px-4 py-2.5 rounded-xl text-[15px] font-bold border-2 cursor-pointer ${
              vista === k ? 'bg-[#0478CA]/10 border-[#0478CA] text-[#0F2053]' : 'bg-white border-slate-200 text-[#0F2053] hover:border-[#0478CA]'
            }`}
          >
            {rotulo}
          </button>
        ))}
        {/* a pesquisa de mercado do pregão: termo de referência → planilha de custos (área própria do Privado) */}
        <a
          href={`${ROUTES.privado}#planilha-de-custos`}
          className="px-4 py-2.5 rounded-xl text-[15px] font-bold border-2 bg-white border-slate-200 text-[#0F2053] hover:border-[#0478CA] inline-flex items-center gap-2"
        >
          <Icon name="calc" className="w-4 h-4" />
          Planilha de custos do termo
        </a>
      </div>
      {vista === 'preco' && <PrecoReferencia precos={precos} processos={processos} />}
      {vista === 'pesquisei' && <JaPesquisei pesquisas={pesquisas} />}
      {vista === 'vale' && <ValeAPena processos={processos} notas={notas} central={central} pagamentos={pagamentos} />}
    </section>
  );
}

function PrecoReferencia({ precos, processos }: { precos: Cofre<PrecosDados>; processos: Processo[] }) {
  const [busca, setBusca] = useState('');
  const [meses, setMeses] = useState(12);
  const [cidade, setCidade] = useState('');
  const dados = precos.dados;
  const normal = useMemo(() => (dados ? dados.itens.map((it) => semAcento(it[1])) : []), [dados]);
  const palavras = semAcento(busca)
    .split(/[^a-z0-9,.]+/)
    .filter((w) => w.length >= 2);
  const corte = new Date(Date.now() - meses * 30.4 * 864e5).toISOString().slice(0, 10);
  const achados = useMemo(() => {
    if (!dados || !palavras.length) return [];
    const out: { it: PrecosDados['itens'][number]; lic: PrecosDados['licitacoes'][number] }[] = [];
    dados.itens.forEach((it, i) => {
      if (!palavras.every((w) => normal[i].includes(w))) return;
      const lic = dados.licitacoes[it[0]];
      if (!lic || lic[2] < corte || (cidade && lic[1] !== cidade)) return;
      out.push({ it, lic });
    });
    return out.sort((a, b) => b.lic[2].localeCompare(a.lic[2]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, normal, palavras.join(' '), corte, cidade]);
  const valores = achados.map((x) => x.it[2]);
  const cidades = useMemo(() => [...new Set(achados.map((x) => x.lic[1]))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [achados]);
  // o que a própria Ágil ganhou com a mesma descrição
  const meus = useMemo(() => {
    if (!palavras.length) return [];
    return processos
      .flatMap((p) => p.itens.map((it) => ({ p, it })))
      .filter(({ it }) => palavras.every((w) => semAcento(it.descricao).includes(w)))
      .sort((a, b) => String(b.p.dataHomologacao || b.p.dataTermo || '').localeCompare(String(a.p.dataHomologacao || a.p.dataTermo || '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processos, palavras.join(' ')]);
  return (
    <div className="space-y-4">
      <div className={cartao}>
        <h2 className="text-xl font-bold font-display text-[#0F2053]">Preço de referência</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Quanto ganhou o mesmo item nas licitações da Zona da Mata (resultado registrado no PNCP e atas do Portal de Compras Públicas), para não dar lance
          baixo nem alto demais. Escreva as palavras do item, como "arroz 5kg" ou "papel a4".
          {dados && (
            <>
              {' '}
              Base com {dados.itens.length.toLocaleString('pt-BR')} itens ganhos em {dados.licitacoes.length.toLocaleString('pt-BR')} licitações, de{' '}
              {dataBR(dados.desde)} a {dataBR(dados.ate)}.
            </>
          )}
        </p>
      </div>
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="flex-1">
          <Busca valor={busca} mudar={setBusca} rotulo="Palavras do item (ex.: arroz 5kg)" />
        </div>
        <select aria-label="Período" value={meses} onChange={(e) => setMeses(Number(e.target.value))} className={seletor}>
          <option value={12}>Últimos 12 meses</option>
          <option value={6}>Últimos 6 meses</option>
          <option value={3}>Últimos 3 meses</option>
        </select>
        <select aria-label="Cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} className={seletor}>
          <option value="">Todas as cidades</option>
          {cidades.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      {precos.estado === 'sem' && (
        <p className={`${cartao} text-slate-600`}>A base de preços está sendo montada pela atualização completa do PNCP e aparece aqui quando ela terminar.</p>
      )}
      {(precos.estado === 'bloqueado' || precos.estado === 'senha') && <Cadeado estado={precos.estado} oQue="A base de preços" />}
      {palavras.length > 0 && dados && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {(
            [
              ['Vitórias achadas', valores.length.toLocaleString('pt-BR')],
              ['Menor preço', valores.length ? precoUnit(Math.min(...valores)) : '—'],
              ['Mediana', valores.length ? precoUnit(mediana(valores)) : '—'],
              ['Média', valores.length ? precoUnit(valores.reduce((s, v) => s + v, 0) / valores.length) : '—'],
              ['Maior preço', valores.length ? precoUnit(Math.max(...valores)) : '—'],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="p-4 rounded-2xl bg-white border border-slate-200">
              <p className="text-sm text-slate-500">{k}</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-[#0F2053]">{v}</p>
            </div>
          ))}
        </div>
      )}
      {palavras.length > 0 && meus.length > 0 && (
        <div className={cartao}>
          <h3 className="text-lg font-bold text-[#0F2053]">O que a Ágil já ganhou</h3>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {meus.slice(0, 12).map(({ p, it }, i) => (
              <li key={`${p.chave}-${i}`} className="py-2 flex flex-wrap justify-between gap-3">
                <span className="min-w-[16rem] flex-1">
                  <span className="block text-slate-800">{it.descricao}</span>
                  <span className="block text-slate-500">
                    {p.orgao} · {rotuloProcesso(p.processo)} · {dataBR(dataDoTermo(p) || '')}
                  </span>
                </span>
                <span className="tabular-nums font-bold text-[#0F2053] whitespace-nowrap text-right">
                  {precoUnit(it.unitario || 0)} <span className="font-normal text-slate-500">× {qtd(it.quantidade)}</span>
                  {it.estimado != null && it.unitario != null && (
                    <span className="block text-xs font-normal text-slate-500">
                      preço inicial {precoUnit(it.estimado)} · {textoDesconto(desconto(it.estimado, it.unitario))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {palavras.length > 0 && dados && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="p-3">Data</th>
                <th className="p-3">Item</th>
                <th className="p-3 text-right">Preço unitário</th>
                <th className="p-3 text-right">Qtd.</th>
                <th className="p-3">Órgão</th>
                <th className="p-3">Quem ganhou</th>
              </tr>
            </thead>
            <tbody>
              {achados.slice(0, 150).map(({ it, lic }, i) => {
                const emp = dados.empresas[it[4]];
                return (
                  <tr key={i} className="border-t border-slate-100 align-top">
                    <td className="p-3 tabular-nums whitespace-nowrap">{dataBR(lic[2])}</td>
                    <td className="p-3 min-w-[18rem]">{it[1]}</td>
                    <td className="p-3 text-right tabular-nums font-bold text-[#0F2053] whitespace-nowrap">{precoUnit(it[2])}</td>
                    <td className="p-3 text-right tabular-nums">{it[3] != null ? qtd(it[3]) : '—'}</td>
                    <td className="p-3 min-w-[12rem]">
                      {lic[0]}
                      <span className="block text-xs text-slate-500">
                        {lic[1]} · {lic[3]}
                      </span>
                    </td>
                    <td className="p-3 min-w-[12rem]">
                      {emp?.[0] || '—'}
                      <span className="block text-xs text-slate-500">
                        {[emp?.[1], emp?.[2], it[5] ? `${it[5]} na disputa` : ''].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {!achados.length && (
                <tr>
                  <td colSpan={6} className="p-4 text-slate-600">
                    Nenhum item ganho com essas palavras no período. Tente menos palavras ("arroz" em vez de "arroz tipo 1 5kg").
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {achados.length > 150 && <p className="p-3 text-sm text-slate-500">Mostrando os 150 mais recentes de {achados.length.toLocaleString('pt-BR')}.</p>}
        </div>
      )}
    </div>
  );
}

function SimNao({ v, mudar, opcoes }: { v: string; mudar: (x: never) => void; opcoes: [string, string][] }) {
  return (
    <span className="flex flex-wrap gap-2">
      {opcoes.map(([k, r]) => (
        <button
          key={k}
          type="button"
          aria-pressed={v === k}
          onClick={() => mudar(k as never)}
          className={`px-3 py-2 rounded-lg text-sm font-semibold border cursor-pointer ${v === k ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700'}`}
        >
          {r}
        </button>
      ))}
    </span>
  );
}

interface Avaliacao {
  em: string;
  cidade: string;
  valor: number;
  veredito: string;
  margemLiquida: number;
}
const AVALIACOES = 'agilcm:vale-a-pena';
function ValeAPena({ processos, notas, central, pagamentos }: { processos: Processo[]; notas: Nota[]; central: Central | null; pagamentos: Pagamentos }) {
  const [geo, setGeo] = useState<{ coords: Record<string, [number, number]>; cidades: [string, string][] } | null>(null);
  const [cidade, setCidade] = useState('');
  const [valor, setValor] = useState('');
  const [entregas, setEntregas] = useState('4');
  const [porKm, setPorKm] = useState('2,00');
  const [prazo, setPrazo] = useState('');
  const [amostra, setAmostra] = useState<'' | 'sim' | 'nao'>('');
  const [exclusivo, setExclusivo] = useState<'' | 'sim' | 'nao'>('');
  const [margem, setMargem] = useState('15');
  const [paga, setPaga] = useState<'' | 'sim' | 'nao' | 'nao-sei'>('');
  // como os órgãos desta cidade pagaram até hoje (extrato do Conta Azul)
  const pagadores = useMemo(() => {
    if (!cidade || !pagamentos.em) return [];
    const nome = semAcento(cidade.replace(/\s*[-/]\s*MG\s*$/i, ''));
    const daqui = notas.filter((n) => semAcento(String(n.municipio || '').replace(/\s*[-/]\s*[A-Z]{2}\s*$/i, '')) === nome);
    const prazo = prazoDePagamento(daqui, pagamentos as never) as Map<string, { dias: number; notas: number }>;
    return [...prazo].map(([cnpj, x]) => {
      const dele = daqui.filter((n) => n.cnpj.replace(/\D/g, '') === cnpj);
      const abertas = dele.map((n) => pagamentos.notas.get(n.numero)).filter((p) => p && (p.situacao === 'aberto' || p.situacao === 'parte'));
      return {
        orgao: processos.find((p) => String(p.cnpjOrgao || '').replace(/\D/g, '') === cnpj)?.orgao || dele[0].orgao,
        ...x,
        falta: soma(abertas, (p) => p!.falta ?? p!.valor),
      };
    });
  }, [cidade, pagamentos, notas, processos]);
  const [salvas, setSalvas] = useState<Avaliacao[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(AVALIACOES) || '[]') as Avaliacao[];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    import('../data/coordenadasMunicipios.js').then((m) =>
      setGeo({ coords: m.COORDS as unknown as Record<string, [number, number]>, cidades: m.CIDADES_MG as [string, string][] }),
    );
  }, []);
  const num = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.')) || 0;
  const ibge = geo?.cidades.find(([n]) => semAcento(n) === semAcento(cidade))?.[1];
  const reta = geo && ibge ? (distanciaKm(geo.coords[ASTOLFO_DUTRA], geo.coords[ibge]) as number | null) : null;
  const km = reta != null ? Math.round(reta * 1.25) : null;
  const vValor = num(valor);
  const frete = km != null ? km * 2 * Math.max(1, num(entregas)) * num(porKm) : 0;
  const fretePct = vValor > 0 ? (frete / vValor) * 100 : 0;
  const margemLiquida = num(margem) - fretePct;
  // histórico da Ágil com órgãos da cidade
  const daCidade = useMemo(() => {
    if (!cidade) return null;
    const c = semAcento(cidade);
    const ps = processos.filter((p) => semAcento(p.orgao).endsWith(c) || semAcento(p.orgao).includes(` ${c}`));
    const ns = notas.filter((n) => semAcento(n.orgao || '').includes(c));
    const atrasos = ps.reduce((s, p) => s + (central?.processos.get(p.chave)?.acima ? 1 : 0), 0);
    return { licitacoes: ps.length, ganho: soma(ps, (p) => p.valorAgil), notas: ns.length, faturado: soma(ns, (n) => n.total), atrasos };
  }, [cidade, processos, notas, central]);
  const alertas: string[] = [];
  const pontos: string[] = [];
  if (km != null && km > 250) alertas.push(`fica longe: cerca de ${km} km de estrada`);
  if (num(prazo) > 0 && num(prazo) < 5 && km != null && km > 150) alertas.push(`prazo de entrega curto (${num(prazo)} dias) para a distância`);
  if (amostra === 'sim' && km != null && km > 200) alertas.push('pede amostra e fica longe (custo e tempo de levar)');
  if (paga === 'nao') alertas.push('o órgão não costuma pagar em dia');
  if (exclusivo === 'sim') pontos.push('exclusivo para ME/EPP: menos concorrência');
  if (daCidade && daCidade.notas > 0) pontos.push(`a Ágil já forneceu na cidade (${daCidade.notas} notas, ${moeda(daCidade.faturado)})`);
  const veredito =
    !vValor || km == null
      ? ''
      : margemLiquida < 3 || paga === 'nao'
        ? 'Não vale a pena'
        : margemLiquida < 8 || alertas.length
          ? 'Avaliar com cuidado'
          : 'Vale a pena';
  const corVeredito =
    veredito === 'Vale a pena'
      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
      : veredito === 'Avaliar com cuidado'
        ? 'bg-amber-50 border-amber-300 text-amber-900'
        : 'bg-red-50 border-red-300 text-red-900';
  const salvar = () => {
    const nova = [{ em: new Date().toISOString(), cidade, valor: vValor, veredito, margemLiquida: Math.round(margemLiquida * 10) / 10 }, ...salvas].slice(
      0,
      30,
    );
    setSalvas(nova);
    try {
      localStorage.setItem(AVALIACOES, JSON.stringify(nova));
    } catch {
      /* sem armazenamento */
    }
  };
  const campo = 'w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] focus:outline-none focus:border-[#0478CA]';
  return (
    <div className="grid lg:grid-cols-[1fr_22rem] gap-4">
      <div className={`${cartao} space-y-4`}>
        <div>
          <h2 className="text-xl font-bold font-display text-[#0F2053]">Vale a pena participar?</h2>
          <p className="mt-1 text-[15px] text-slate-600">
            Preencha o que o edital diz. A distância é calculada de Astolfo Dutra (linha reta × 1,25, perto do que se roda na estrada) e o frete conta ida e
            volta em cada entrega.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Cidade do órgão</span>
            <input list="cidades-mg" value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Ubá" className={`mt-1 ${campo}`} />
            <datalist id="cidades-mg">
              {geo?.cidades.map(([n]) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            {km != null && <span className="mt-1 block text-sm text-slate-600">≈ {km.toLocaleString('pt-BR')} km de estrada</span>}
          </label>
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Valor que vai disputar (R$)</span>
            <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 25.000" className={`mt-1 ${campo}`} />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Entregas previstas</span>
            <input inputMode="numeric" value={entregas} onChange={(e) => setEntregas(e.target.value)} className={`mt-1 ${campo}`} />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Custo do frete por km rodado (R$)</span>
            <input inputMode="decimal" value={porKm} onChange={(e) => setPorKm(e.target.value)} className={`mt-1 ${campo}`} />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Prazo de entrega (dias)</span>
            <input inputMode="numeric" value={prazo} onChange={(e) => setPrazo(e.target.value)} placeholder="Ex.: 5" className={`mt-1 ${campo}`} />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Margem que você colocaria no preço (%)</span>
            <input inputMode="decimal" value={margem} onChange={(e) => setMargem(e.target.value)} className={`mt-1 ${campo}`} />
          </label>
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <p className="text-sm font-bold text-slate-700 mb-1">Pede amostra?</p>
            <SimNao
              v={amostra}
              mudar={setAmostra}
              opcoes={[
                ['sim', 'Sim'],
                ['nao', 'Não'],
              ]}
            />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-700 mb-1">Exclusivo para ME/EPP?</p>
            <SimNao
              v={exclusivo}
              mudar={setExclusivo}
              opcoes={[
                ['sim', 'Sim'],
                ['nao', 'Não'],
              ]}
            />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-700 mb-1">O órgão paga em dia?</p>
            {pagadores.length > 0 && (
              <p className="mb-2 text-sm text-slate-700">
                {pagadores.map((x) => (
                  <span key={x.orgao} className="block">
                    {x.orgao} costuma pagar em{' '}
                    <strong className={x.dias > 30 ? 'text-amber-900' : 'text-emerald-800'}>
                      {x.dias} {x.dias === 1 ? 'dia' : 'dias'}
                    </strong>{' '}
                    ({x.notas} notas){x.falta > 0 && <strong className="text-red-700">, e deve {moeda(x.falta)}</strong>}
                  </span>
                ))}
              </p>
            )}
            <SimNao
              v={paga}
              mudar={setPaga}
              opcoes={[
                ['sim', 'Sim'],
                ['nao', 'Não'],
                ['nao-sei', 'Não sei'],
              ]}
            />
          </div>
        </div>
      </div>
      <div className="space-y-4">
        <div className={`p-5 rounded-2xl border-2 ${veredito ? corVeredito : 'bg-white border-slate-200 text-slate-600'}`}>
          <p className="text-sm font-bold uppercase tracking-wide opacity-80">Resultado</p>
          <p className="mt-1 text-2xl font-bold font-display">{veredito || 'Preencha a cidade e o valor'}</p>
          {veredito && (
            <ul className="mt-3 space-y-1 text-[15px]">
              <li>
                Frete estimado: <strong>{moeda(frete)}</strong> ({fretePct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do valor)
              </li>
              <li>
                Margem depois do frete: <strong>{margemLiquida.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</strong>
              </li>
              {alertas.map((a) => (
                <li key={a}>⚠️ {a}</li>
              ))}
              {pontos.map((a) => (
                <li key={a}>✅ {a}</li>
              ))}
            </ul>
          )}
          {veredito && (
            <button type="button" onClick={salvar} className={`${botao} mt-4 bg-[#0F2053] text-white hover:bg-[#0478CA]`}>
              Guardar esta avaliação
            </button>
          )}
        </div>
        {daCidade && (daCidade.licitacoes > 0 || daCidade.notas > 0) && (
          <div className={cartao}>
            <p className="text-sm font-bold text-slate-700">Histórico da Ágil em {cidade}</p>
            <p className="mt-1 text-sm text-slate-600">
              {daCidade.licitacoes} licitações ganhas ({moeda(daCidade.ganho)}) · {daCidade.notas} notas emitidas ({moeda(daCidade.faturado)})
            </p>
          </div>
        )}
        {salvas.length > 0 && (
          <div className={cartao}>
            <p className="text-sm font-bold text-slate-700">Avaliações guardadas neste computador</p>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {salvas.map((a) => (
                <li key={a.em} className="py-1.5 flex justify-between gap-2">
                  <span>
                    {dataBR(a.em)} · {a.cidade} · {moeda(a.valor)}
                  </span>
                  <strong>{a.veredito}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Custos, margem e reequilíbrio

/** Como sai o custo de quem não tem custo digitado (as mesmas contas da planilha de cotação) */
const COMO_ESTIMA = `a compra pesquisada antes da licitação + as despesas e o imposto da planilha daquele pregão (no padrão, ${porcentagem(TAXAS_PADRAO.despesas)} e ${porcentagem(TAXAS_PADRAO.imposto)})`;
/** O custo digitado na planilha "Custos dos itens ganhos"; sem ele, o estimado pela compra pesquisada antes da licitação */
function custosComPesquisa(processos: Processo[], digitados: MapaCustos, compras: MapaCompras): MapaCustos {
  const out: MapaCustos = new Map(digitados);
  for (const p of processos)
    for (const it of p.itens) {
      const chave = chaveDoItem(p, it);
      const q = compras.get(chave);
      if (out.has(chave) || q?.compra == null) continue;
      const custo = contaDaCompra(it.unitario, q.compra, q.taxas)?.custo;
      if (custo != null)
        out.set(chave, {
          chave,
          custo: Math.round(custo * 10000) / 10000,
          compra: q.compra,
          taxas: q.taxas,
          data: q.data,
          ate: q.ate,
          fornecedor: q.link ? lojaDoLink(q.link) : q.referencia,
        });
    }
  return out;
}
const ONDE = [
  ['link', 'Com link salvo'],
  ['fornecedor', 'Só fornecedor ou marca'],
  ['nada', 'Sem pesquisa'],
] as const;
type OndeId = (typeof ONDE)[number][0];
const ondeId = (q: Pesquisa | undefined): OndeId => (q?.link ? 'link' : q ? 'fornecedor' : 'nada');
/** Quantos itens do pedido já têm o link salvo */
function ComLink({ linhas }: { linhas?: LinhaCompra[] }) {
  const n = linhas?.filter((l) => l.pesquisa?.link).length || 0;
  if (!linhas?.length || !n) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
      <Icon name="cart" className="w-3.5 h-3.5" />
      {n === linhas.length ? (n === 1 ? 'com link salvo' : 'todos com link salvo') : `${n} de ${linhas.length} com link salvo`}
    </span>
  );
}
function CustoDoItem({ custo, unitario }: { custo?: CustoItem; unitario: number | null }) {
  if (!custo || !unitario) return null;
  const m = (unitario - custo.custo) / unitario;
  const estimado = custo.compra != null;
  const taxas = custo.taxas || TAXAS_PADRAO;
  return (
    <span
      className={`block text-xs ${m < 0 ? 'text-red-700 font-bold' : 'text-slate-500'}`}
      title={
        estimado
          ? `Estimado: compra de ${moeda(custo.compra)}${custo.fornecedor ? ` (${custo.fornecedor})` : ''}, pesquisada${custo.data ? ` ${quandoPesquisou(custo, true)}` : ''}, + ${porcentagem(taxas.despesas)} de despesas + ${porcentagem(taxas.imposto)} de imposto`
          : custo.fornecedor
            ? `Fornecedor: ${custo.fornecedor}`
            : undefined
      }
    >
      custo {estimado ? 'est. ' : ''}
      {moeda(custo.custo)}
      <span className="block">
        {m < 0 ? 'prejuízo' : 'margem'} {porcento(Math.abs(m))}
      </span>
    </span>
  );
}
interface Margem {
  comCusto: number;
  /** quantos dos com custo são estimados pela pesquisa */
  estimados: number;
  itens: number;
  lucro: number;
  ganho: number;
}
function MargemDoProcesso({ m }: { m: Margem }) {
  if (!m.comCusto) return <span className="text-slate-400">sem custo</span>;
  return (
    <>
      <span className={m.lucro < 0 ? 'font-bold text-red-700' : 'font-semibold text-emerald-800'}>{moeda(m.lucro)}</span>
      <span className="block text-xs text-slate-500">
        {m.ganho ? porcento(m.lucro / m.ganho) : ''} · {m.comCusto} de {m.itens} itens
      </span>
    </>
  );
}
interface Reequilibrio {
  p: Processo;
  c: ProcessoCentral;
  itens: { it: Item; custo: CustoItem }[];
}
/** Itens das atas valendo cujo custo passou do preço registrado */
function itensParaReequilibrio(processos: Processo[], central: Central | null, custos: MapaCustos): Reequilibrio[] {
  if (!central || !custos.size) return [];
  const out: Reequilibrio[] = [];
  for (const p of processos) {
    const c = central.processos.get(p.chave);
    if (!c || p.situacao !== 'homologado' || c.v.situacao === 'vencido' || c.v.situacao === 'sem-data') continue;
    const itens = p.itens
      .map((it) => ({ it, custo: custos.get(chaveDoItem(p, it)) as CustoItem }))
      .filter(({ it, custo }) => custo && it.unitario && custo.custo > it.unitario);
    if (itens.length) out.push({ p, c, itens });
  }
  return out;
}
const escHtml = (s: string) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
/** Carta de pedido de reequilíbrio econômico-financeiro, pronta para conferir, imprimir (ou salvar em PDF) e assinar */
function abrirCartaReequilibrio(r: Reequilibrio) {
  const hoje = new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  const edital = r.p.edital ? ` (${editalDe(r.p)})` : '';
  const linhas = r.itens
    .map(({ it, custo }) => {
      const pct = Math.round(((custo.custo - (it.unitario || 0)) / (it.unitario || 1)) * 1000) / 10;
      return `<tr><td>${escHtml(String(it.lote ?? ''))}</td><td>${escHtml(it.descricao)}</td><td>${escHtml(it.medida || '')}</td><td class="n">${moeda(it.unitario)}</td><td class="n">${moeda(custo.custo)}</td><td class="n">+${pct}%</td><td class="n">${moeda(custo.custo)}</td></tr>`;
    })
    .join('');
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Pedido de reequilíbrio - ${escHtml(r.p.orgao)} - ${escHtml(rotuloProcesso(r.p.processo))}</title>
<style>body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.5;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#111}h1{font-size:13pt;text-align:center;margin:1.5rem 0}
table{width:100%;border-collapse:collapse;font-size:10pt;margin:1rem 0}td,th{border:1px solid #888;padding:4px 6px;vertical-align:top}th{background:#eee}.n{text-align:right;white-space:nowrap}
.dica{background:#fff7d6;border:1px solid #e0c060;padding:.6rem .8rem;font-size:10pt;margin-bottom:1.5rem}@media print{.dica,button{display:none}}</style></head><body>
<p class="dica">Confira os valores, ajuste o texto se precisar e imprima (ou salve em PDF). Junte as notas fiscais de compra de antes e de agora e as cotações de fornecedores. <button onclick="print()">Imprimir</button></p>
<p>${escHtml(COMPANY_PROFILE.cityShort)}, ${hoje}.</p>
<p>À<br><strong>${escHtml(r.p.orgao)}</strong><br>Setor de Licitações e Contratos</p>
<p><strong>Assunto:</strong> pedido de reequilíbrio econômico-financeiro da ata de registro de preços do processo ${escHtml(rotuloProcesso(r.p.processo))}${escHtml(edital)}.</p>
<h1>PEDIDO DE REEQUILÍBRIO ECONÔMICO-FINANCEIRO</h1>
<p><strong>AGIL CM SOLUCOES INTEGRADAS LTDA</strong>, inscrita no CNPJ sob o nº ${escHtml(COMPANY_PROFILE.cnpj)}, com sede na ${escHtml(COMPANY_PROFILE.street)}, ${escHtml(COMPANY_PROFILE.district)}, ${escHtml(COMPANY_PROFILE.city)}, CEP ${escHtml(COMPANY_PROFILE.postalCode)}, detentora da ata de registro de preços decorrente do processo ${escHtml(rotuloProcesso(r.p.processo))}${escHtml(edital)}, vem, respeitosamente, com fundamento no art. 124, inciso II, alínea "d", da Lei nº 14.133/2021, requerer o reequilíbrio econômico-financeiro dos itens abaixo.</p>
<p>Depois da apresentação da proposta, o custo de aquisição destes itens subiu de forma imprevisível e alheia à vontade da empresa, a ponto de superar o próprio preço registrado. Mantido o preço atual, o fornecimento passa a ser feito com prejuízo, o que inviabiliza a execução como foi pactuada.</p>
<table><thead><tr><th>Lote</th><th>Item</th><th>Un.</th><th>Preço registrado</th><th>Custo atual de compra</th><th>Variação</th><th>Novo preço pedido</th></tr></thead><tbody>${linhas}</tbody></table>
<p>O "novo preço pedido" acima repete o custo atual de compra; acrescente as despesas, os tributos e a margem que constaram na proposta original antes de enviar.</p>
<p>Para comprovar o aumento, seguem anexas as notas fiscais de compra da época da proposta e as atuais, além de cotações de fornecedores. Enquanto o pedido é analisado, a empresa permanece à disposição para prestar os esclarecimentos que forem necessários.</p>
<p>Nestes termos, pede deferimento.</p>
<p style="margin-top:3rem">______________________________________<br>${escHtml(REPRESENTANTE.nome)}<br>${escHtml(REPRESENTANTE.cargo)}<br>AGIL CM SOLUCOES INTEGRADAS LTDA · CNPJ ${escHtml(COMPANY_PROFILE.cnpj)}</p>
</body></html>`;
  const w = window.open('', '_blank');
  if (!w) return alert('O navegador bloqueou a janela da carta. Libere as janelas deste site e tente de novo.');
  w.document.write(html);
  w.document.close();
}

// ---------------------------------------------------------------- Em disputa (avisos dos portais)

const SITUACAO_DISPUTA: Record<Disputa['situacao'], [string, string]> = {
  prazo: ['Prazo aberto', 'bg-red-100 text-red-800'],
  sessao: ['Disputa marcada', 'bg-sky-100 text-sky-900'],
  andamento: ['Em andamento', 'bg-amber-100 text-amber-900'],
  ganhou: ['Ganhou (virou ata)', 'bg-emerald-100 text-emerald-800'],
  encerrado: ['Finalizado', 'bg-slate-100 text-slate-600'],
  parado: ['Sem aviso há 3 meses', 'bg-slate-100 text-slate-600'],
};

function EmDisputa({ disputas, listas, verItens }: { disputas: Disputa[]; listas: Listas; verItens: (chave: string) => void }) {
  const [filtro, setFiltro] = useState<'' | Disputa['situacao']>('');
  const [aberta, setAberta] = useState('');
  const [busca, setBusca] = useState('');
  if (listas.alertas.estado === 'bloqueado' || listas.alertas.estado === 'senha') return <Cadeado estado={listas.alertas.estado} oQue="As disputas" />;
  const contagem = Object.fromEntries(Object.keys(SITUACAO_DISPUTA).map((k) => [k, disputas.filter((d) => d.situacao === k).length]));
  const lista = disputas.filter(
    (d) =>
      (!filtro || d.situacao === filtro) && contem(`${d.orgao} ${d.processo} ${d.pregao} ${d.idPortal} ${d.eventos.map((e) => e.resumo).join(' ')}`, busca),
  );
  return (
    <section aria-label="Em disputa" className="space-y-4">
      <div className={cartao}>
        <h2 className="text-xl font-bold font-display text-[#0F2053]">Licitações em disputa</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Os portais AMM Licita e Licitar Digital bloqueiam leitura automática do site, então a central acompanha as disputas pelos e-mails que eles mandam:
          prazo de intenção de recurso, documentos complementares, fase de recurso, reabertura, lote fracassado, disputa remarcada. O monitor lê o e-mail às 6h,
          12h e 17h nos dias úteis. Prazos de 30 minutos (intenção de recurso) só dá para cumprir acompanhando a sessão no portal.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Situação da disputa">
        {[['', `Todas · ${disputas.length}`] as const, ...Object.entries(SITUACAO_DISPUTA).map(([k, [n]]) => [k, `${n} · ${contagem[k] || 0}`] as const)].map(
          ([k, rotulo]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filtro === k}
              onClick={() => setFiltro(k as typeof filtro)}
              className={`px-3.5 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
                filtro === k ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0F2053]'
              }`}
            >
              {rotulo}
            </button>
          ),
        )}
      </div>
      <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por órgão, processo, id do portal ou aviso" />
      {listas.alertas.estado === 'sem' && <p className={`${cartao} text-slate-600`}>O monitor ainda não mandou avisos dos portais.</p>}
      {listas.alertas.estado === 'ok' && !lista.length && <p className={`${cartao} text-slate-600`}>Nenhuma disputa com esse filtro.</p>}
      <ul className="space-y-3">
        {lista.map((d) => {
          const [rotulo, cor] = SITUACAO_DISPUTA[d.situacao];
          const abre = aberta === d.chave;
          return (
            <li key={d.chave} className={`${cartao} ${d.situacao === 'prazo' ? 'border-red-300' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-[16rem] flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`px-2 py-0.5 rounded-lg font-bold ${cor}`}>{rotulo}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#0F2053]/10 text-[#0F2053] font-bold">{d.portal || 'Portal'}</span>
                    {d.idPortal && <span className="text-slate-500">id {d.idPortal}</span>}
                  </p>
                  <p className="mt-1.5 text-[15px] font-bold text-[#0F2053]">
                    {d.orgao || 'Órgão não informado'}
                    {d.processo && ` · processo ${d.processo}`}
                    {d.pregao && d.pregao !== d.processo && <span className="font-normal text-slate-600"> (pregão {d.pregao})</span>}
                  </p>
                  <p className="mt-0.5 text-[15px] text-slate-700">
                    <span className="tabular-nums text-slate-500">{dataBR(d.ultimo.data, true)}</span> · {d.ultimo.resumo}
                  </p>
                  {d.prazo && (
                    <p className="mt-1 text-sm font-bold text-red-700">
                      Prazo até {dataHora(d.prazo)} (faltam {quantoFalta(d.prazo)})
                    </p>
                  )}
                  {!d.prazo && d.sessao && <p className="mt-1 text-sm font-bold text-sky-800">{quandoSera(d)}</p>}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {d.link && (
                    <a href={d.link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                      Abrir no portal
                    </a>
                  )}
                  {linkDoEmail(d.ultimo) && (
                    <a href={linkDoEmail(d.ultimo)} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
                      Abrir o e-mail
                    </a>
                  )}
                  {d.ganho && (
                    <button type="button" onClick={() => verItens(d.ganho)} className="font-bold text-[#0369B3] underline cursor-pointer">
                      Ver os itens ganhos
                    </button>
                  )}
                  {d.eventos.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAberta(abre ? '' : d.chave)}
                      aria-expanded={abre}
                      className="font-bold text-[#0369B3] underline cursor-pointer"
                    >
                      {abre ? 'Esconder os avisos' : `Ver os ${d.eventos.length} avisos`}
                    </button>
                  )}
                </div>
              </div>
              {abre && (
                <ol className="mt-3 border-l-2 border-slate-200 pl-4 space-y-2">
                  {d.eventos.map((e) => (
                    <li key={e.id} className="text-sm text-slate-700">
                      <span className="tabular-nums text-slate-500">{dataBR(e.data, true)}</span> ·{' '}
                      <strong>{EVENTOS_PORTAL[e.evento as keyof typeof EVENTOS_PORTAL] || 'Aviso'}</strong>: {e.resumo}
                      {linkDoEmail(e) && (
                        <>
                          {' '}
                          <a href={linkDoEmail(e)} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0369B3] underline">
                            e-mail
                          </a>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- Pedidos

/** As situações da aba Pedidos (situacaoNaTela, em central.js) */
const SITUACAO_PEDIDO: Record<string, [string, string]> = {
  aberto: ['Em aberto', 'bg-sky-100 text-sky-900'],
  atrasado: ['Atrasado', 'bg-red-600 text-white'],
  conferir: ['A conferir', 'bg-amber-100 text-amber-900'],
  faturado: ['Com nota', 'bg-emerald-100 text-emerald-800'],
  resolvido: ['Resolvido', 'bg-emerald-50 text-emerald-900'],
  substituido: ['Virou outro', 'bg-slate-200 text-slate-700'],
  cancelado: ['Cancelado', 'bg-slate-200 text-slate-700'],
};
/** "3 dias", "1 dia" desde a data (AAAA-MM-DD) */
const diasDesde = (d: string) => {
  const n = Math.round((Date.parse(hojeBrasilia()) - Date.parse(d)) / 864e5);
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? 'dia' : 'dias'}`;
};
/** id do pedido → o que o órgão escreveu depois de mandar, do mais novo para o mais velho */
type Recados = Map<string, { data: string; texto: string; link: string; depoisDaNota: boolean }[]>;

// ---------------------------------------------------------------- A resolver (monitor de e-mail)

const VISTOS = 'agilcm:alertas:vistos';
/** Alertas já vistos neste computador */
function useVistos() {
  const [vistos, setVistos] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(VISTOS) || '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const marcarVisto = (id: string, sim = true) =>
    setVistos((v) => {
      const n = new Set(v);
      if (sim) n.add(id);
      else n.delete(id);
      try {
        localStorage.setItem(VISTOS, JSON.stringify([...n]));
      } catch {
        /* sem armazenamento: vale só nesta página */
      }
      return n;
    });
  return { vistos, marcarVisto };
}

/** Dias em que um alerta a verificar fica na lista */
const DIAS_ALERTA_VERIFICAR = 60;
interface AResolverDados {
  /** pedidos (empenho, AF, OF, OC) sem nota ou faturados em parte, os atrasados primeiro: saem sozinhos quando a nota sai */
  abertos: Pedido[];
  atrasados: number;
  /** o que falta faturar dos abertos */
  valor: number;
  /** pedidos em que o órgão escreveu nos últimos dias (cobrança, notificação), mesmo já com nota, se foi depois dela */
  cobrados: Pedido[];
  /** sem nota (ou com parte faltando) há mais de seis meses: para conferir */
  antigos: Pedido[];
  /** empenhos que chegaram e o monitor ainda não leu como pedido */
  empenhos: Alerta[];
  /** alertas a verificar (licitação, nota, órgão) dos últimos dias */
  verificar: Alerta[];
  novos: number;
  vistos: Set<string>;
}
function montarAResolver(
  pedidos: Pedido[],
  central: Central | null,
  alertas: Alerta[],
  vistos: Set<string>,
  provaveis: Map<string, NotaProvavel> = new Map(),
  recados: Recados = new Map(),
): AResolverDados {
  const { abertos, antigos, atrasados, valor } = pedidosParaEntregar(pedidos, central, (pd: Pedido) => !!notaProvavelDe(pd, provaveis));
  const cobrados = pedidosCobrados(pedidos, recados, central);
  const ids = new Set(pedidos.map((pd) => pd.id));
  const limite = new Date(Date.now() - DIAS_ALERTA_VERIFICAR * 864e5).toISOString().slice(0, 10);
  const empenhos = alertas.filter((a) => a.tipo === 'empenho' && !(a.pedido && ids.has(a.pedido)) && !vistos.has(a.id) && a.data.slice(0, 10) >= limite);
  // os avisos dos portais ficam em Pregões, Em disputa (e no painel, quando têm prazo aberto)
  const verificar = alertas
    .filter((a) => a.tipo !== 'empenho' && !a.idPortal && !a.processo && a.data.slice(0, 10) >= limite)
    .sort((a, b) => b.data.localeCompare(a.data));
  return {
    abertos,
    atrasados,
    valor,
    cobrados,
    antigos,
    empenhos,
    verificar,
    novos: empenhos.length + verificar.filter((a) => !vistos.has(a.id)).length,
    vistos,
  };
}

const ROTULO_TIPO: Record<Alerta['tipo'], string> = { empenho: 'Empenho', licitacao: 'Licitação', nota: 'Nota fiscal', orgao: 'Órgão' };
function CartaoAlerta({ a, visto, marcarVisto }: { a: Alerta; visto: boolean; marcarVisto: (id: string, sim?: boolean) => void }) {
  const link = a.link || (a.conversa ? `https://mail.google.com/mail/u/0/#all/${a.conversa}` : '');
  return (
    <li className={`p-4 rounded-2xl border ${visto ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-white border-amber-200'}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold tabular-nums">{dataBR(a.data, true)}</span>
        <span className="px-2 py-0.5 rounded-full bg-[#0F2053]/10 text-[#0F2053] font-bold">{a.origem || ROTULO_TIPO[a.tipo]}</span>
        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">{ROTULO_TIPO[a.tipo]}</span>
        {a.orgao && a.orgao !== a.origem && <span className="text-slate-600">{a.orgao}</span>}
      </div>
      <p className={`mt-1.5 text-[15px] font-bold ${visto ? '' : 'text-[#0F2053]'}`}>{a.assunto || 'Sem assunto'}</p>
      {a.resumo && <p className="mt-0.5 text-[15px] text-slate-700">{a.resumo}</p>}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0369B3] underline">
            Abrir no Gmail
          </a>
        )}
        <button type="button" onClick={() => marcarVisto(a.id, !visto)} className="font-bold text-[#0369B3] underline cursor-pointer">
          {visto ? 'Voltar para a lista' : 'Marcar como visto'}
        </button>
      </p>
    </li>
  );
}

function AResolver({
  r,
  listas,
  central,
  comprar,
  verPedido,
  verPedidosDe,
  marcarVisto,
}: {
  r: AResolverDados;
  listas: Listas;
  central: Central | null;
  comprar: ComprasPorPedido;
  verPedido: (id: string) => void;
  verPedidosDe: (situacao: string) => void;
  marcarVisto: (id: string, sim?: boolean) => void;
}) {
  const [verVistos, setVerVistos] = useState(false);
  if (listas.pedidos.estado === 'bloqueado' || listas.pedidos.estado === 'senha')
    return <Cadeado estado={listas.pedidos.estado} oQue="A lista do que resolver" />;
  const naoVistos = r.verificar.filter((a) => !r.vistos.has(a.id));
  const jaVistos = r.verificar.filter((a) => r.vistos.has(a.id));
  const atualizado = listas.alertas.dados?.atualizadoEm;
  return (
    <section aria-label="A resolver" id="a-resolver" className="space-y-6">
      <div className={cartao}>
        <h2 className="text-xl font-bold font-display text-[#0F2053]">
          Pedidos para entregar e faturar <span className="text-slate-500 font-semibold">· {r.abertos.length + r.empenhos.length}</span>
        </h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Empenhos, AF, OF e ordens de compra que chegaram e ainda não têm nota (ou têm só de uma parte). Cada um sai daqui sozinho quando a nota entra na
          central.
        </p>
        {r.abertos.length + r.empenhos.length === 0 ? (
          <p className="mt-3 text-[15px] font-semibold text-emerald-700">Nada pendente.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {r.empenhos.map((a) => (
              <li key={a.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <span>
                  <span className="block text-[15px] font-bold text-[#0F2053]">{a.assunto || 'Empenho novo'}</span>
                  <span className="block text-sm text-slate-600">
                    {dataBR(a.data, true)} · {a.orgao || a.origem} · empenho chegou e ainda não foi lido como pedido
                  </span>
                </span>
                <span className="flex gap-3 text-sm">
                  {(a.link || a.conversa) && (
                    <a
                      href={a.link || `https://mail.google.com/mail/u/0/#all/${a.conversa}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-[#0369B3] underline"
                    >
                      Abrir no Gmail
                    </a>
                  )}
                  <button type="button" onClick={() => marcarVisto(a.id)} className="font-bold text-[#0369B3] underline cursor-pointer">
                    Resolvido
                  </button>
                </span>
              </li>
            ))}
            {r.abertos.map((pd) => {
              const s = central?.pedidos.get(pd.id);
              return (
                <li key={pd.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                  <span>
                    <span className="block text-[15px] font-bold text-[#0F2053]">
                      {nomeDoPedido(pd)}
                      {pd.empenho?.length > 0 && (
                        <>
                          {' '}
                          · empenho <ArquivoDoPedido pd={pd}>{pd.empenho.join(', ')}</ArquivoDoPedido>
                        </>
                      )}{' '}
                      · {s?.falta ? `faltam ${moeda(s.falta)} de ${moeda(pd.total)}` : moeda(pd.total)}
                    </span>
                    <span className="block text-sm text-slate-600">
                      {pd.orgao} · chegou em {dataBR(pd.email?.data || pd.data)}
                      {s?.prazo ? ` · prazo ${dataBR(s.prazo)}` : ''}
                      {s?.situacao === 'atrasado' || s?.atrasou ? (
                        <strong className="text-red-700"> · passou do prazo</strong>
                      ) : (
                        s?.prazoPassou && (
                          <strong className="text-amber-900">
                            {' '}
                            · o prazo venceu{central?.notasAte ? ` (as notas conhecidas vão até ${dataBR(central.notasAte)})` : ''}
                          </strong>
                        )
                      )}
                    </span>
                    <ComLink linhas={comprar.get(pd.id)} />
                  </span>
                  <button type="button" onClick={() => verPedido(pd.id)} className="text-sm font-bold text-[#0369B3] underline cursor-pointer">
                    Ver o pedido e onde comprar
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {r.antigos.length > 0 && (
          <p className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[15px] text-amber-950">
            <strong>
              Mais {r.antigos.length} {r.antigos.length === 1 ? 'pedido antigo' : 'pedidos antigos'} (
              {moeda(soma(r.antigos, (pd) => central?.pedidos.get(pd.id)?.falta ?? pd.total))})
            </strong>{' '}
            sem nota, ou com parte sem nota, há mais de {DIAS_PEDIDO_ANTIGO / 30} meses. Diga em cada um se continua em aberto, se foi entregue ou se foi
            cancelado.{' '}
            <button type="button" onClick={() => verPedidosDe('conferir')} className="font-bold text-[#0369B3] underline cursor-pointer">
              Conferir um a um
            </button>
          </p>
        )}
      </div>

      <div className={cartao}>
        <h2 className="text-xl font-bold font-display text-[#0F2053]">
          A verificar <span className="text-slate-500 font-semibold">· {naoVistos.length}</span>
        </h2>
        <p className="mt-1 text-[15px] text-slate-600">
          E-mails de prefeituras, câmaras, SAAE, oportunidades dos portais e de notas fiscais dos últimos {DIAS_ALERTA_VERIFICAR} dias (os avisos de cada
          disputa ficam em Pregões, Em disputa). O monitor lê o e-mail às 6h, 12h e 17h nos dias úteis
          {atualizado ? `; última leitura em ${dataBR(atualizado, true)}` : ''}.
        </p>
        {listas.alertas.estado === 'sem' && <p className="mt-3 text-[15px] text-slate-600">O monitor ainda não mandou alertas.</p>}
        {naoVistos.length > 0 && (
          <ul className="mt-3 space-y-3">
            {naoVistos.map((a) => (
              <CartaoAlerta key={a.id} a={a} visto={false} marcarVisto={marcarVisto} />
            ))}
          </ul>
        )}
        {listas.alertas.estado === 'ok' && !naoVistos.length && <p className="mt-3 text-[15px] font-semibold text-emerald-700">Tudo visto.</p>}
        {jaVistos.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setVerVistos((v) => !v)}
              aria-expanded={verVistos}
              className="text-sm font-bold text-[#0369B3] underline cursor-pointer"
            >
              {verVistos ? 'Esconder os vistos' : `Ver os ${jaVistos.length} já vistos`}
            </button>
            {verVistos && (
              <ul className="mt-3 space-y-3">
                {jaVistos.map((a) => (
                  <CartaoAlerta key={a.id} a={a} visto marcarVisto={marcarVisto} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const COLUNAS_PEDIDOS = [
  { titulo: 'Data', largura: 12, tipo: 'data' as const },
  { titulo: 'Chegou em', largura: 12, tipo: 'data' as const },
  { titulo: 'Órgão', largura: 38 },
  { titulo: 'Secretaria', largura: 30 },
  { titulo: 'Documento', largura: 18 },
  { titulo: 'Empenho', largura: 16 },
  { titulo: 'Processo', largura: 12 },
  { titulo: 'Valor', largura: 14, tipo: 'moeda' as const },
  { titulo: 'Situação', largura: 18 },
  { titulo: 'Notas', largura: 14 },
  { titulo: 'Falta faturar', largura: 14, tipo: 'moeda' as const },
  { titulo: 'Pago?', largura: 14 },
  { titulo: 'Pago em', largura: 12, tipo: 'data' as const },
  { titulo: 'Falta receber', largura: 14, tipo: 'moeda' as const },
  { titulo: 'Cobrado em', largura: 12, tipo: 'data' as const },
  { titulo: 'Prazo', largura: 12, tipo: 'data' as const },
  { titulo: 'Itens', largura: 70 },
  { titulo: 'O órgão escreveu', largura: 60 },
];

/** No pedido aberto: o que o órgão escreveu, o que falta faturar, a nota a mais e, sem nota, como a equipe resolveu */
function ComoFicou({
  pd,
  s,
  recados,
}: {
  pd: Pedido;
  s: (Central['pedidos'] extends Map<string, infer V> ? V : never) | undefined;
  recados: { data: string; texto: string; link: string; depoisDaNota: boolean }[];
}) {
  if (!s) return null;
  // com nota, só entra aqui quando o órgão escreveu depois (a entrega que ele diz não ter recebido)
  const resolver = ['aberto', 'atrasado', 'parcial', 'conferir'].includes(s.situacao) || (s.situacao === 'faturado' && recados.some((r) => r.depoisDaNota));
  // "continua em aberto" é para o que está em "A conferir"; o que já está em aberto não precisa
  const parado = situacaoNaTela(s) === 'conferir';
  if (!recados.length && !s.falta && !s.aMais?.length && !resolver && !s.resolvido) return null;
  return (
    <div className="mt-3 p-3 rounded-xl bg-white border border-slate-200 grid gap-2 text-[15px] text-slate-800">
      {recados.map((r) => (
        <p key={r.data + r.texto}>
          <strong className="text-red-800">O órgão escreveu em {dataBR(r.data)}:</strong> {r.texto}{' '}
          {r.link && (
            <a href={r.link} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0369B3] underline">
              Abrir o e-mail
            </a>
          )}
        </p>
      ))}
      {s.falta != null && (
        <p>
          <strong>Faltam {moeda(s.falta)} em nota.</strong>{' '}
          {s.itensFaltando?.length
            ? `${s.itensFaltando.map((i) => `${qtd(i.quantidade)} ${i.un.toLowerCase()} de ${i.descricao.slice(0, 60)} (${moeda(i.total)})`).join('; ')}.`
            : ''}
        </p>
      )}
      {!!s.aMais?.length && (
        <p>
          A nota {s.aMais.join(', ')} também cita este pedido, que já está todo faturado: confira se{' '}
          {s.aMais.length === 1 ? 'ela foi cancelada' : 'elas foram canceladas'}.
        </p>
      )}
      {s.resolvido ? (
        <p>
          <strong className="inline-block first-letter:uppercase">{comoFoiResolvido(s.resolvido.como)}</strong> em {dataBR(s.resolvido.em)}
          {s.resolvido.por ? ` por ${s.resolvido.por}` : ''}.{' '}
          <button
            type="button"
            onClick={() => resolverPedido(pd, s.resolvido!.doLote ? DESFEITO : '')}
            className="font-bold text-[#0369B3] underline cursor-pointer"
          >
            Desfazer
          </button>
        </p>
      ) : null}
      {(!s.resolvido || s.resolvido.como === 'aberto') && resolver && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Como este pedido ficou">
          <span className="font-semibold">Como ficou?</span>
          {RESOLVIDO_COMO.filter(([k]) => k !== 'aberto' || parado).map(([k, nome]) => (
            <button
              key={k}
              type="button"
              onClick={() => resolverPedido(pd, k)}
              className="px-3.5 py-1.5 rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:border-[#0F2053] cursor-pointer"
            >
              {nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Pedidos({
  pedidos,
  central,
  provaveis,
  listas,
  processos,
  recados,
  situacao,
  setSituacao,
  aberto,
  abrir,
  verItens,
  verNota,
  comprar,
  pesquisas,
}: {
  pedidos: Pedido[];
  central: Central | null;
  provaveis: Map<string, NotaProvavel>;
  listas: Listas;
  processos: Processo[];
  recados: Recados;
  situacao: string;
  setSituacao: (s: string) => void;
  aberto: string;
  abrir: (id: string) => void;
  verItens: (chave: string) => void;
  verNota: (numero: number) => void;
  comprar: ComprasPorPedido;
  pesquisas: PesquisasDaAgil;
}) {
  const [busca, setBusca] = useState('');
  const [orgao, setOrgao] = useState('');
  const [ano, setAno] = useState('');
  const [pago, setPago] = useState('');
  const { temExtrato, daNota, doPedido, nota: dadosDaNota } = useSituacaoPagamento();
  const pagamentoDe = useCallback((pd: Pedido) => doPedido(central?.pedidos.get(pd.id)?.notas), [doPedido, central]);
  // clicar no pagamento abre a nota do pedido: a que ainda se espera receber, se houver mais de uma
  const notaDe = (numeros: number[]) => numeros.find((k) => !!daNota(k)?.falta) ?? numeros[0];
  const { ordem, ordenar } = useOrdem('data');
  const porChave = useMemo(() => new Map(processos.map((p) => [p.chave, p])), [processos]);
  const porId = useMemo(() => new Map(pedidos.map((pd) => [pd.id, pd])), [pedidos]);
  const orgaos = useMemo(() => [...new Set(pedidos.map((pd) => pd.orgao))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [pedidos]);
  const anos = useMemo(() => [...new Set(pedidos.map((pd) => pd.data.slice(0, 4)))].filter(Boolean).sort().reverse(), [pedidos]);
  const sit = (pd: Pedido) => situacaoNaTela(central?.pedidos.get(pd.id)) || (pd.cancelado ? 'cancelado' : 'aberto');
  // "Em aberto" junta o atrasado, que vem primeiro e em destaque
  const noFiltro = (pd: Pedido, qual: string) => sit(pd) === qual || (qual === 'aberto' && sit(pd) === 'atrasado');
  const lista = useMemo(() => {
    const valor: Record<string, (pd: Pedido) => string | number | null> = {
      data: (pd) => `${pd.data}#${pd.id}`,
      orgao: (pd) => pd.orgao,
      documento: (pd) => nomeDoPedido(pd),
      total: (pd) => pd.total,
      prazo: (pd) => pd.prazo?.ate || null,
      // não pago primeiro, do que espera há mais tempo
      pago: (pd) => {
        const s = pagamentoDe(pd);
        return !s ? null : s.falta ? 1e6 + (s.dias ?? 0) : s.id === 'pago' ? Number(s.pagoEm.replace(/-/g, '')) / 100 : 0;
      },
    };
    const f = valor[ordem.col] || valor.data;
    const primeiro = (pd: Pedido) => Number(situacao === 'aberto' && sit(pd) === 'atrasado');
    return pedidos
      .filter(
        (pd) =>
          (!orgao || pd.orgao === orgao) &&
          (!ano || pd.data.startsWith(ano)) &&
          (!situacao || noFiltro(pd, situacao)) &&
          (!pago || passaNoFiltro(pagamentoDe(pd), pago)) &&
          contem(
            `${pd.orgao} ${pd.setor} ${pd.documento.tipo} ${pd.documento.numero} ${pd.processo} ${pd.empenho.join(' ')} ${(central?.pedidos.get(pd.id)?.notas || []).map((n) => `nota ${n}`).join(' ')} ${pd.itens.map((i) => i.descricao).join(' ')}`,
            busca,
          ),
      )
      .sort((a, b) => primeiro(b) - primeiro(a) || comparar(f(a), f(b), ordem.dir));
  }, [pedidos, orgao, ano, situacao, busca, ordem, central, pago, pagamentoDe]);
  const pagamentosDaTela = useMemo(() => pedidos.map(pagamentoDe), [pedidos, pagamentoDe]);
  useEffect(() => {
    if (aberto) document.getElementById(`pedido-${aberto}`)?.scrollIntoView({ block: 'center' });
  }, [aberto]);

  if (!central && listas.notas.estado !== 'ok') return <ListasTrancadas listas={listas} oQue="A caixa de pedidos" />;
  if (listas.pedidos.estado === 'bloqueado' || listas.pedidos.estado === 'senha') return <Cadeado estado={listas.pedidos.estado} oQue="A caixa de pedidos" />;
  if (listas.pedidos.estado === 'erro') return <p className={`${cartao} text-red-800`}>Não deu para abrir os pedidos agora. Tente “Atualizar”.</p>;
  if (listas.pedidos.estado === 'sem' || (!pedidos.length && listas.pedidos.estado !== 'abrindo'))
    return (
      <p className={`${cartao} text-[15px] text-slate-700`}>
        A caixa de pedidos ainda não foi publicada. Os pedidos (AF, OF, ordem de compra, solicitação de empenho) são lidos do e-mail todo dia útil e aparecem
        aqui cifrados, só para a equipe.
      </p>
    );
  if (listas.pedidos.estado === 'abrindo') return <p className={`${cartao} text-slate-600 animate-pulse`}>Abrindo os pedidos…</p>;
  const contagem = (id: string) => pedidos.filter((pd) => noFiltro(pd, id)).length;
  const baixarExcel = () => {
    const linhas = lista.map((pd) => {
      const s = central?.pedidos.get(pd.id);
      return [
        pd.data,
        (pd.email?.data || '').slice(0, 10),
        pd.orgao,
        pd.setor,
        nomeDoPedido(pd),
        pd.empenho.join(', '),
        pd.processo,
        pd.total,
        s?.resolvido?.como === 'cancelado' ? 'Cancelado manualmente' : SITUACAO_PEDIDO[sit(pd)]?.[0] || '',
        s?.notas.join(', ') || '',
        s?.falta ?? (['faturado', 'cancelado', 'substituido', 'resolvido'].includes(sit(pd)) ? 0 : pd.total),
        pagamentoDe(pd)?.texto || '',
        pagamentoDe(pd)?.pagoEm || '',
        pagamentoDe(pd)?.falta || '',
        pagamentoDe(pd)?.cobranca?.dia || '',
        s?.prazo || '',
        pd.itens.map((i) => `${qtd(i.quantidade)} ${i.un} ${i.descricao.slice(0, 60)}`).join('; '),
        (recados.get(pd.id) || []).map((r) => `${dataBR(r.data)}: ${r.texto}`).join(' | '),
      ];
    });
    baixarXlsx(`pedidos-${hojeBrasilia()}.xlsx`, [{ nome: 'Pedidos', colunas: COLUNAS_PEDIDOS, linhas }]);
  };

  return (
    <section aria-label="Pedidos">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Situação do pedido" className="flex flex-wrap gap-2">
          {[
            ['', 'Todos'],
            ...Object.entries(SITUACAO_PEDIDO)
              .filter(([k]) => k !== 'atrasado')
              .map(([k, [n]]) => [k, n]),
          ].map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={situacao === v}
              onClick={() => setSituacao(v)}
              className={`px-3.5 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
                situacao === v ? 'bg-[#0F2053] border-[#0F2053] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0478CA]'
              }`}
            >
              {label} <span className={situacao === v ? 'text-white/75' : 'text-slate-500'}>· {v ? contagem(v) : pedidos.length}</span>{' '}
              {v === 'aberto' && contagem('atrasado') > 0 && (
                <span className="ml-1.5 inline-block rounded-full bg-red-600 px-2 py-px text-xs font-bold text-white">
                  {contagem('atrasado')} {contagem('atrasado') === 1 ? 'atrasado' : 'atrasados'}
                </span>
              )}
            </button>
          ))}
        </div>
        <Opcoes valor={orgao} mudar={setOrgao} rotulo="Órgão" todos="Todos os órgãos" opcoes={orgaos} />
        <Opcoes valor={ano} mudar={setAno} rotulo="Ano" todos="Todos os anos" opcoes={anos} />
        {temExtrato && <FiltroPago valor={pago} mudar={setPago} situacoes={pagamentosDaTela} />}
        <Busca valor={busca} mudar={setBusca} rotulo="Filtrar por órgão, documento, empenho, nota, processo ou produto" />
        <button
          type="button"
          onClick={baixarExcel}
          disabled={!lista.length}
          className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
        >
          Baixar em Excel
        </button>
      </div>
      {situacao === 'conferir' && (
        <p className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[15px] text-amber-950 max-w-4xl">
          Aqui ficam os pedidos sem nota há mais de {DIAS_PEDIDO_ANTIGO / 30} meses e os que têm nota só de uma parte (embaixo da situação está quanto falta).
          Abra cada um e diga se continua em aberto, se foi entregue ou se foi cancelado: ele sai desta lista para a equipe toda, e dá para desfazer.
        </p>
      )}
      <p className="mt-3 text-sm text-slate-600">
        {pedidos.length} pedidos lidos do e-mail · atualizado em {dataBR(listas.pedidos.dados?.atualizadoEm || '')}. "Com nota" quando uma nota cita o empenho,
        a AF, a OF ou a ordem de compra, ou tem o mesmo valor e os mesmos itens.
        {central?.notasAte && (
          <>
            {' '}
            As notas conhecidas vão até <strong>{dataBR(central.notasAte)}</strong>: pedido mais novo que isso ainda pode ter nota.
          </>
        )}{' '}
        <strong className="text-[#0F2053]">
          Clique na data para abrir o pedido e ver onde comprar cada item, e no número do empenho ou da nota para baixar o PDF.
        </strong>
      </p>
      <FonteDasPesquisas p={pesquisas} />

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full min-w-[73rem] text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200 bg-slate-50/70">
              <Cabecalho id="data" ordem={ordem} ordenar={ordenar}>
                Data
              </Cabecalho>
              <Cabecalho id="orgao" ordem={ordem} ordenar={ordenar}>
                Órgão
              </Cabecalho>
              <Cabecalho id="documento" ordem={ordem} ordenar={ordenar}>
                Documento
              </Cabecalho>
              <th scope="col" className="p-3 font-semibold">
                Processo
              </th>
              <th scope="col" className="p-3 font-semibold">
                Empenho
              </th>
              <Cabecalho id="total" ordem={ordem} ordenar={ordenar} direita>
                Valor
              </Cabecalho>
              <Cabecalho id="prazo" ordem={ordem} ordenar={ordenar}>
                Prazo
              </Cabecalho>
              <th scope="col" className="p-3 font-semibold">
                Situação
              </th>
              {temExtrato && (
                <Cabecalho
                  id="pago"
                  ordem={ordem}
                  ordenar={ordenar}
                  dica="As notas deste pedido no extrato do Conta Azul. Clique para ver primeiro quem está devendo há mais tempo"
                >
                  Pago?
                </Cabecalho>
              )}
            </tr>
          </thead>
          <tbody>
            {lista.map((pd) => {
              const s = central?.pedidos.get(pd.id);
              const abre = aberto === pd.id;
              const [nomeSit, corSit] = SITUACAO_PEDIDO[sit(pd)] || SITUACAO_PEDIDO.aberto;
              return (
                <Fragment key={pd.id}>
                  <tr
                    id={`pedido-${pd.id}`}
                    className={`border-b border-slate-100 align-top ${sit(pd) === 'atrasado' ? 'bg-red-50' : abre ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'}`}
                  >
                    <td className={`p-3 whitespace-nowrap tabular-nums ${sit(pd) === 'atrasado' ? 'shadow-[inset_4px_0_0_#DC2626]' : ''}`}>
                      <button
                        type="button"
                        onClick={() => abrir(abre ? '' : pd.id)}
                        aria-expanded={abre}
                        className="font-bold text-[#0F2053] cursor-pointer hover:text-[#0369B3]"
                      >
                        <span aria-hidden="true" className="inline-block w-4 text-slate-400">
                          {abre ? '▾' : '▸'}
                        </span>
                        {dataBR(pd.data)}
                      </button>
                    </td>
                    <td className="p-3 min-w-[12rem]">
                      {pd.orgao}
                      {pd.setor && <span className="block text-xs text-slate-500">{pd.setor}</span>}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <strong className="text-[#0F2053]">{nomeDoPedido(pd)}</strong>
                      <span className="block text-xs text-slate-500">{pd.itens.length === 1 ? '1 item' : `${pd.itens.length} itens`}</span>
                      <ComLink linhas={comprar.get(pd.id)} />
                    </td>
                    <td className="p-3 tabular-nums whitespace-nowrap">
                      {s?.processos.length
                        ? s.processos.map((k) => (
                            <button key={k} type="button" onClick={() => verItens(k)} className="block font-semibold text-[#0369B3] underline cursor-pointer">
                              {porChave.get(k) ? rotuloProcesso(porChave.get(k)!.processo) : k}
                            </button>
                          ))
                        : pd.processo || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="p-3 tabular-nums">
                      {pd.empenho.length || pd.pdf ? (
                        <ArquivoDoPedido pd={pd} className="font-semibold">
                          {pd.empenho.join(', ') || 'baixar o PDF'}
                        </ArquivoDoPedido>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="p-3 text-right tabular-nums whitespace-nowrap font-bold text-[#0F2053]">{moeda(pd.total)}</td>
                    <td className="p-3 tabular-nums whitespace-nowrap">
                      {s?.prazo ? (
                        dataBR(s.prazo)
                      ) : pd.prazo?.ate ? (
                        <span className="text-slate-400" title="Prazo igual à emissão ou anterior ao envio do e-mail: não conta como atraso">
                          {dataBR(pd.prazo.ate)}
                        </span>
                      ) : (
                        pd.prazo?.texto || <span className="text-slate-400">—</span>
                      )}
                      {s && ['aberto', 'atrasado', 'parcial', 'conferir'].includes(s.situacao) && s.dias != null && (
                        <span className="block text-xs text-slate-500">
                          {s.prazoPassou && !s.atrasou && <strong className="block text-amber-900">o prazo venceu</strong>}chegou há {s.dias} dias
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <span className={`inline-block px-2 py-0.5 rounded-lg text-xs font-bold ${corSit}`}>{nomeSit}</span>
                      {sit(pd) === 'atrasado' && s?.prazo && (
                        <span className="block mt-0.5 text-xs font-bold text-red-700 whitespace-nowrap">venceu há {diasDesde(s.prazo)}</span>
                      )}
                      {s?.falta != null && (
                        <span className="block text-xs text-amber-900 font-semibold whitespace-nowrap">faltam {moeda(s.falta)} em nota</span>
                      )}
                      {s?.resolvido && s.resolvido.como !== 'aberto' && (
                        <span className="block text-xs text-slate-600">{comoFoiResolvido(s.resolvido.como)}</span>
                      )}
                      {s?.outro && porId.get(s.outro) && (
                        <button type="button" onClick={() => abrir(s.outro!)} className="block text-xs font-semibold text-[#0369B3] underline cursor-pointer">
                          {nomeDoPedido(porId.get(s.outro)!)}
                        </button>
                      )}
                      {(sit(pd) === 'aberto' || sit(pd) === 'atrasado') && !s?.notas.length && notaProvavelDe(pd, provaveis) && (
                        <span
                          className="block text-xs text-amber-800"
                          title="A nota cita um número com um dígito diferente do empenho: o pedido deve ter sido faturado"
                        >
                          nota {notaProvavelDe(pd, provaveis)!.nota} cita {notaProvavelDe(pd, provaveis)!.citado} (provável digitação)
                        </span>
                      )}
                      {s?.notas.length ? (
                        <span
                          className="block text-xs text-slate-600"
                          title={
                            s.pelaSoma
                              ? `A nota cita outro número ou nenhum: ligada pelo mesmo órgão e o mesmo valor${s.pelosItens ? ', com os mesmos itens' : ''}`
                              : undefined
                          }
                        >
                          nota{' '}
                          {s.notas.map((k, i) => (
                            <Fragment key={k}>
                              {i > 0 && ' '}
                              <ArquivoDaNota
                                n={dadosDaNota(k)}
                                className="font-semibold"
                                semPdf={
                                  <button
                                    type="button"
                                    onClick={() => verNota(k)}
                                    title="Abrir a nota"
                                    className="font-semibold text-[#0369B3] underline cursor-pointer"
                                  >
                                    {k}
                                  </button>
                                }
                              >
                                {k}
                              </ArquivoDaNota>
                            </Fragment>
                          ))}
                          {s.pelaSoma ? (s.pelosItens ? ' (pelo valor e itens)' : ' (pelo valor)') : ''}
                        </span>
                      ) : null}
                      {recados.has(pd.id) && (
                        // em vermelho só enquanto pede resposta: depois da entrega e da nota, é histórico
                        <span
                          className={`block text-xs font-semibold ${s?.situacao === 'faturado' && !recados.get(pd.id)![0].depoisDaNota ? 'text-slate-500' : 'text-red-700'}`}
                        >
                          o órgão escreveu em {dataBR(recados.get(pd.id)![0].data)}
                        </span>
                      )}
                    </td>
                    {temExtrato && (
                      <td className="p-3">
                        <SeloPago
                          s={pagamentoDe(pd)}
                          vazio={s?.notas.length ? '—' : 'sem nota'}
                          abrir={s?.notas.length ? () => verNota(notaDe(s.notas)) : undefined}
                        />
                      </td>
                    )}
                  </tr>
                  {abre && (
                    <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                      <td colSpan={temExtrato ? 9 : 8} className="px-4 pb-4 pt-1">
                        {/* no celular a tabela rola para o lado; o pedido aberto fica na largura da tela */}
                        <div className="sticky left-4 w-[min(100%,calc(100vw-4rem))]">
                          <ComprasDoPedido
                            titulo={`${nomeDoPedido(pd)} · ${pd.orgao}`}
                            itens={pd.itens}
                            linhas={comprar.get(pd.id) || []}
                            pesquisas={pesquisas}
                          />
                          <ComoFicou pd={pd} s={s} recados={recados.get(pd.id) || []} />
                          <div className="mt-2 grid gap-1 text-sm text-slate-700">
                            {pd.exigencias.length > 0 && (
                              <p>
                                <strong>Na nota:</strong> {pd.exigencias.join(' · ')}
                              </p>
                            )}
                            <p className="text-slate-600">
                              {[
                                pd.documento.nome,
                                pd.modalidade,
                                pd.ata && `Ata ${pd.ata}`,
                                pd.solicitacao && `Solicitação ${pd.solicitacao}`,
                                pd.vigencia?.fim && `Vigência até ${dataBR(pd.vigencia.fim)}`,
                                pd.entrega && `Entrega: ${pd.entrega}`,
                                pd.prazo?.texto && !pd.prazo.ate && `Prazo: ${pd.prazo.texto}`,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                            {pd.conferir && (
                              <p className="text-amber-800 font-semibold">A soma dos itens não bateu com o total do documento: confira no PDF.</p>
                            )}
                            {pd.email && (
                              <p>
                                <a
                                  href={`https://mail.google.com/mail/u/0/#all/${pd.email.conversa}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-[#0369B3] underline"
                                >
                                  Abrir o e-mail
                                </a>{' '}
                                <span className="text-slate-500">({pd.email.assunto})</span>
                                {pd.pdf && (
                                  <>
                                    {' · '}
                                    <ArquivoDoPedido pd={pd} className="font-semibold">
                                      Baixar o PDF do pedido
                                    </ArquivoDoPedido>
                                  </>
                                )}
                              </p>
                            )}
                          </div>
                        </div>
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
                <td className="p-3" colSpan={5}>
                  {lista.length} {lista.length === 1 ? 'pedido' : 'pedidos'}
                </td>
                <td className="p-3 text-right tabular-nums whitespace-nowrap">{moeda(soma(lista, (pd) => pd.total))}</td>
                <td colSpan={2} />
                {temExtrato && (
                  <td className="p-3 tabular-nums whitespace-nowrap">
                    {soma(lista, (pd) => pagamentoDe(pd)?.falta) > 0 && (
                      <span className="text-red-700">falta {moeda(soma(lista, (pd) => pagamentoDe(pd)?.falta))}</span>
                    )}
                  </td>
                )}
              </tr>
            </tfoot>
          )}
        </table>
        {!lista.length && <p className="p-6 text-center text-slate-600">Nenhum pedido com esse filtro.</p>}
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

/** No fim da aba Licitações: a pasta do Drive só chama a atenção quando há o que organizar (arquivos na VER, pasta sem termo) */
function OrganizarPasta({ leitura, recarregar }: { leitura: Leitura; recarregar: () => void }) {
  const [aberta, setAberta] = useState(false);
  const { ver, ops, pendencias } = leitura.resultado;
  const chegaram = ver?.arquivos || 0;
  const aFazer = chegaram || ops || 0;
  return (
    <div className="mt-6">
      <div className={`${cartao} flex flex-wrap items-center justify-between gap-3 ${aFazer ? 'border-2 !border-amber-300' : ''}`}>
        <p className="text-[15px] text-slate-700">
          <strong className="text-[#0F2053]">Pasta do Drive:</strong>{' '}
          {chegaram
            ? `${chegaram === 1 ? 'chegou 1 arquivo' : `chegaram ${chegaram.toLocaleString('pt-BR')} arquivos`} na pasta VER, para organizar.`
            : ops
              ? `há ${ops.toLocaleString('pt-BR')} ${ops === 1 ? 'mudança' : 'mudanças'} para organizar.`
              : 'organizada.'}
          {pendencias.length > 0 && (
            <> {pendencias.length === 1 ? `Uma pasta está sem termo: ${pendencias[0].nome}.` : `${pendencias.length} pastas estão sem termo.`}</>
          )}
        </p>
        <button
          type="button"
          onClick={() => setAberta((v) => !v)}
          aria-expanded={aberta}
          className="text-sm font-bold text-[#0369B3] underline underline-offset-4 cursor-pointer"
        >
          {aberta ? 'Fechar' : aFazer ? 'Organizar' : 'Ver a organização da pasta'}
        </button>
      </div>
      {aberta && (
        <div className="mt-3">
          <PastaDrive leitura={leitura} recarregar={recarregar} />
        </div>
      )}
    </div>
  );
}

function PastaDrive({ leitura, recarregar }: { leitura: Leitura; recarregar: () => void }) {
  const res = leitura.resultado;
  const google = useLoginGoogle();
  const [clientId, setClientId] = useState(lerClientId());
  const [editarId, setEditarId] = useState(!lerClientId());
  // o Client ID vem pronto com o login; se ainda estava chegando quando a tela abriu, entra agora
  useEffect(() => {
    if (!lerClientId())
      receberClientId().then((id) => {
        if (!id) return;
        setClientId(id);
        setEditarId(false);
      });
  }, []);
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
      await google.entrar();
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
      await google.entrar();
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
      await google.entrar();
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
                  {ver.conferir > 0 && (
                    <strong className="text-red-700">
                      {' '}
                      {ver.conferir === 1 ? '1 arquivo não deu para identificar e fica' : `${ver.conferir} arquivos não deu para identificar e ficam`} na VER.
                    </strong>
                  )}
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
                Já vem pronto para quem entra no Privado. Digite outro só se o app do Google mudar: vale neste navegador, para todas as telas que usam o Google
                (Google Auth Platform › Clientes, com a Google Drive API ativa e https://www.agilcm.com.br nas origens autorizadas). Vazio, volta o da equipe no
                próximo login.
              </span>
            </label>
            <button type="submit" className={`${botao} bg-[#0F2053] hover:bg-[#1a2f6e] text-white`}>
              Salvar
            </button>
          </form>
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            <ContaGoogle google={google} desligado={!!prog} /> ·{' '}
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
              {feito.erros.length > 0 && ` ${feito.erros.length} não deram certo:`} A central atualiza na próxima leitura do GitHub (em algumas horas, ou na
              hora com "Reler a pasta agora").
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
          <summary className="font-bold cursor-pointer">
            {res.avisos.length} {res.avisos.length === 1 ? 'aviso' : 'avisos'} da organização
          </summary>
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
