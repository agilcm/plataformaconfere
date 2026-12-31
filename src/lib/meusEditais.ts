// Meus editais: os editais marcados com a estrela, com a etapa (funil), anotações e prazos.
// Ficam neste navegador (localStorage) e, com a planilha da equipe conectada, iguais para todos.
import { useSyncExternalStore } from 'react';
import { MEUS_EDITAIS_URL } from '../data/privadoConfig.ts';
import {
  ehPagamento,
  ID_EXTRATO,
  pagamentosDaEquipe,
  PREFIXO_CANCELADA,
  PREFIXO_COBRADA,
  PREFIXO_COBRANCA,
  PREFIXO_CONCLUIDA,
  PREFIXO_EMPENHO,
  PREFIXO_NOTA,
} from './privado/pagamentosDaEquipe.js';
import { PREFIXO_PEDIDO, pedidosResolvidos } from './privado/pedidosResolvidos.js';
import { PREFIXO_PENDENCIA, pendenciasFeitas } from './privado/pendencias.js';

export const ETAPAS = [
  { id: 'interesse', nome: 'Interesse', cor: 'bg-slate-100 text-slate-700' },
  { id: 'analisando', nome: 'Analisando o edital', cor: 'bg-sky-100 text-sky-800' },
  { id: 'participar', nome: 'Vamos participar', cor: 'bg-amber-100 text-amber-900' },
  { id: 'enviada', nome: 'Proposta enviada', cor: 'bg-indigo-100 text-indigo-800' },
  { id: 'ganhamos', nome: 'Ganhamos', cor: 'bg-emerald-100 text-emerald-800' },
  { id: 'perdemos', nome: 'Não ganhamos', cor: 'bg-red-100 text-red-800' },
  { id: 'desistimos', nome: 'Desistimos', cor: 'bg-slate-200 text-slate-600' },
] as const;
export type Etapa = (typeof ETAPAS)[number]['id'];

// Funil de prospecção (aba Possíveis clientes): cada empresa abordada vira um registro "funil:<CNPJ>" nesta mesma lista,
// para ir junto à planilha da equipe e às cópias de segurança. As telas de editais não mostram esses registros.
export const ETAPAS_FUNIL = [
  { id: 'contato', nome: 'Mensagem enviada', cor: 'bg-sky-100 text-sky-800' },
  { id: 'respondeu', nome: 'Respondeu', cor: 'bg-indigo-100 text-indigo-800' },
  { id: 'diagnostico', nome: 'Diagnóstico enviado', cor: 'bg-amber-100 text-amber-900' },
  { id: 'reuniao', nome: 'Reunião marcada', cor: 'bg-violet-100 text-violet-900' },
  { id: 'fechou', nome: 'Fechou', cor: 'bg-emerald-100 text-emerald-800' },
  { id: 'naoquis', nome: 'Não quis', cor: 'bg-slate-200 text-slate-600' },
] as const;
export type EtapaFunil = (typeof ETAPAS_FUNIL)[number]['id'];
export const PREFIXO_FUNIL = 'funil:';
// Número sem WhatsApp, marcado por quem tentou: um registro "funil:semwhats:<número>" por número, na mesma lista. Assim vale
// para a equipe toda, em qualquer empresa que tenha aquele telefone e em todas as listas do Privado.
const PREFIXO_SEM_WHATS = `${PREFIXO_FUNIL}semwhats:`;

export interface MeuEdital {
  edital: {
    id: string;
    titulo: string;
    objeto: string;
    orgao: string;
    municipio: string;
    uf?: string;
    modalidade: string;
    valor: number | null;
    propostasAte: string | null;
    link: string;
    linkOrigem?: string | null;
    local?: string;
    linkLocal?: string | null;
    // da planilha de custos (src/lib/privado/participacoes.js)
    planilha?: string;
    itens?: number;
    processo?: string;
    idPortal?: string;
    // do funil: o número do WhatsApp em que a mensagem foi aberta (ou "e-mail")
    para?: string;
    // o extrato do Conta Azul importado no site, ou quanto entrou de uma nota paga em parte, cifrado (pagamentosDaEquipe.js)
    cofre?: string;
  };
  // 'pedido': os registros da central (pedido resolvido, nota paga, cobrança, extrato)
  etapa: Etapa | EtapaFunil | 'semwhats' | 'pedido';
  nota: string;
  por?: string; // quem salvou (nome digitado ao conectar à planilha da equipe)
  salvoEm: string;
  atualizadoEm: string;
}

const CHAVE = 'agilcm:meus-editais';
const CHAVE_REMOVIDOS = 'agilcm:meus-editais:removidos';
const CHAVE_EQUIPE = 'agilcm:meus-editais:equipe';
const EVENTO = 'agilcm:meus-editais';
let cache: Record<string, MeuEdital> | null = null;

function lerJson<T>(chave: string, padrao: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(chave) || 'null');
    return v && typeof v === 'object' ? v : padrao;
  } catch {
    return padrao;
  }
}
function gravarJson(chave: string, v: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(v));
  } catch {
    /* sem armazenamento: fica só enquanto a página estiver aberta */
  }
}

function ler(): Record<string, MeuEdital> {
  cache ??= lerJson<Record<string, MeuEdital>>(CHAVE, {});
  return cache;
}
// editais tirados da lista: guardados com a data, para a remoção chegar à planilha da equipe também
const lerRemovidos = () => lerJson<Record<string, MeuEdital>>(CHAVE_REMOVIDOS, {});

function gravar(novo: Record<string, MeuEdital>, removidos?: Record<string, MeuEdital>, enviar = true) {
  cache = novo;
  gravarJson(CHAVE, novo);
  if (removidos) {
    // remoções com mais de 90 dias já chegaram a todo mundo
    const limite = new Date(Date.now() - 90 * 86400e3).toISOString();
    gravarJson(CHAVE_REMOVIDOS, Object.fromEntries(Object.entries(removidos).filter(([, m]) => (m.atualizadoEm || '') > limite)));
  }
  window.dispatchEvent(new Event(EVENTO));
  if (enviar) agendarSincronizacao();
}

function assinar(aviso: () => void) {
  const deOutraAba = (e: StorageEvent) => {
    if (e.key === CHAVE) {
      cache = null;
      aviso();
    }
  };
  window.addEventListener(EVENTO, aviso);
  window.addEventListener('storage', deOutraAba);
  iniciarSincronizacao();
  return () => {
    window.removeEventListener(EVENTO, aviso);
    window.removeEventListener('storage', deOutraAba);
  };
}

const VAZIO: Record<string, MeuEdital> = {};
// a lista separada em editais, funil, números sem WhatsApp e pedidos resolvidos (refeita só quando a lista muda)
type Lista = Record<string, MeuEdital>;
/** doLote: a marca também veio na lista publicada (pedidosResolvidos.js) */
export type PedidoResolvido = { como: string; por: string; em: string; doLote?: boolean };
const NENHUM: Map<string, PedidoResolvido> = new Map();
export type PagamentosDaEquipe = {
  notas: Map<number, { pago: string; em: string; por: string; cofre?: string; recebido?: number }>;
  cobrancas: Map<string, { em: string; por: string; notas: number[] }>;
  extrato: { em: string; cofre: string } | null;
  canceladas: Map<number, { em: string; por: string }>;
  cobradas: Map<number, { em: string; por: string }>;
  empenhos: Map<number, { empenho: string; em: string; por: string }>;
  concluidas: Map<number, { em: string; por: string }>;
};
const SEM_PAGAMENTOS = pagamentosDaEquipe({}) as PagamentosDaEquipe;
/** id da pendência anotada → quem deu por feita, e quando (pendencias.js) */
export type PendenciasFeitas = Map<string, { em: string; por: string }>;
const NADA_FEITO: PendenciasFeitas = new Map();
let separada: {
  base: Lista | null;
  editais: Lista;
  funil: Lista;
  semWhats: Lista;
  resolvidos: Map<string, PedidoResolvido>;
  pagamentos: PagamentosDaEquipe;
  feitas: PendenciasFeitas;
} = {
  base: null,
  editais: VAZIO,
  funil: VAZIO,
  semWhats: VAZIO,
  resolvidos: NENHUM,
  pagamentos: SEM_PAGAMENTOS,
  feitas: NADA_FEITO,
};
function separar() {
  const base = ler();
  if (separada.base !== base) {
    const editais: Lista = {};
    const funil: Lista = {};
    const semWhats: Lista = {};
    for (const [id, m] of Object.entries(base)) {
      if (id.startsWith(PREFIXO_PEDIDO) || id.startsWith(PREFIXO_PENDENCIA) || ehPagamento(id)) continue;
      if (id.startsWith(PREFIXO_SEM_WHATS)) semWhats[id.slice(PREFIXO_SEM_WHATS.length)] = m;
      else (id.startsWith(PREFIXO_FUNIL) ? funil : editais)[id] = m;
    }
    separada = {
      base,
      editais,
      funil,
      semWhats,
      resolvidos: pedidosResolvidos(base) as Map<string, PedidoResolvido>,
      pagamentos: pagamentosDaEquipe(base) as PagamentosDaEquipe,
      feitas: pendenciasFeitas(base) as PendenciasFeitas,
    };
  }
  return separada;
}
/** Os editais salvos (atualiza a tela quando mudam, inclusive em outra aba do navegador) */
export function useMeusEditais(): Record<string, MeuEdital> {
  return useSyncExternalStore(
    assinar,
    () => separar().editais,
    () => VAZIO,
  );
}
/** O funil de prospecção: "funil:<CNPJ>" → etapa, anotação e data de retorno (em edital.propostasAte) */
export function useFunil(): Record<string, MeuEdital> {
  return useSyncExternalStore(
    assinar,
    () => separar().funil,
    () => VAZIO,
  );
}

/** Os números que a equipe já tentou e não têm WhatsApp: "32999999999" → quem marcou e quando */
export function useSemWhats(): Record<string, MeuEdital> {
  return useSyncExternalStore(
    assinar,
    () => separar().semWhats,
    () => VAZIO,
  );
}

/** Os pedidos (empenho, AF, OF) que a equipe resolveu à mão: id do pedido → como, quem e quando */
export function usePedidosResolvidos(): Map<string, PedidoResolvido> {
  return useSyncExternalStore(
    assinar,
    () => separar().resolvidos,
    () => NENHUM,
  );
}

/** O que a equipe registrou dos pagamentos: notas pagas à mão, cobranças feitas e o extrato importado no site */
export function usePagamentosDaEquipe(): PagamentosDaEquipe {
  return useSyncExternalStore(
    assinar,
    () => separar().pagamentos,
    () => SEM_PAGAMENTOS,
  );
}

/** As pendências anotadas que a equipe já deu por feitas */
export function usePendenciasFeitas(): PendenciasFeitas {
  return useSyncExternalStore(
    assinar,
    () => separar().feitas,
    () => NADA_FEITO,
  );
}

/** Grava (ou refaz) um registro da central na lista da equipe */
function registrarDaCentral(id: string, nota: string, edital: Partial<MeuEdital['edital']>) {
  const removidos = lerRemovidos();
  delete removidos[id];
  const agora = new Date().toISOString();
  const nova: MeuEdital = {
    edital: { id, titulo: '', objeto: '', orgao: '', municipio: '', modalidade: 'Pedido', valor: null, propostasAte: null, link: '', ...edital },
    etapa: 'pedido',
    nota,
    por: equipe()?.nome || '',
    salvoEm: agora,
    atualizadoEm: agora,
  };
  gravar({ ...ler(), [id]: nova }, removidos);
}

/**
 * Marca uma nota como paga no dia dado (AAAA-MM-DD) ou, com '', desfaz. Para a planilha da equipe não vai o valor.
 * @param cofre  paga em parte: quanto entrou, já cifrado com a chave das listas
 */
export function marcarNotaPaga(n: { numero: number; orgao: string; municipio?: string }, pagoEm: string, cofre = '') {
  const id = PREFIXO_NOTA + n.numero;
  if (!pagoEm) return removerMeuEdital(id);
  registrarDaCentral(id, cofre ? 'parte' : 'pago', {
    titulo: `NF ${n.numero}`,
    objeto: `Nota paga${cofre ? ' em parte' : ''} (marcada à mão)`,
    orgao: n.orgao,
    municipio: n.municipio || '',
    propostasAte: pagoEm,
    ...(cofre ? { cofre } : {}),
  });
}

/** Dá uma pendência anotada por feita ou, com false, desfaz. O texto dela não vai para a planilha da equipe. */
export function marcarPendencia(id: string, feita = true) {
  if (!feita) return removerMeuEdital(PREFIXO_PENDENCIA + id);
  registrarDaCentral(PREFIXO_PENDENCIA + id, 'feita', { titulo: 'Pendência', objeto: 'Pendência feita' });
}

type NotaMarcada = { numero: number; orgao: string; municipio?: string };
/** Marca uma nota como cancelada (não conta como faturada nem a receber) ou, com false, desfaz */
export function marcarNotaCancelada(n: NotaMarcada, sim = true) {
  const id = PREFIXO_CANCELADA + n.numero;
  if (!sim) return removerMeuEdital(id);
  registrarDaCentral(id, 'cancelada', { titulo: `NF ${n.numero}`, objeto: 'Nota cancelada (marcada à mão)', orgao: n.orgao, municipio: n.municipio || '' });
}

/** Dá a nota por concluída mesmo faltando alguma coisa ou, com false, desfaz */
export function marcarNotaConcluida(n: NotaMarcada, sim = true) {
  const id = PREFIXO_CONCLUIDA + n.numero;
  if (!sim) return removerMeuEdital(id);
  registrarDaCentral(id, 'concluida', { titulo: `NF ${n.numero}`, objeto: 'Nota concluída (marcada à mão)', orgao: n.orgao, municipio: n.municipio || '' });
}

/** Guarda o empenho de uma nota que o e-mail não disse qual é ou, com '', apaga */
export function escreverEmpenho(n: NotaMarcada, empenho: string) {
  const id = PREFIXO_EMPENHO + n.numero;
  if (!empenho) return removerMeuEdital(id);
  registrarDaCentral(id, 'empenho', { titulo: `NF ${n.numero}`, objeto: empenho, orgao: n.orgao, municipio: n.municipio || '' });
}

/** Marca que o órgão foi cobrado hoje por estas notas ou, sem notas, desfaz */
export function marcarCobranca(g: { cnpj: string; orgao: string }, notas: number[]) {
  const id = PREFIXO_COBRANCA + g.cnpj;
  if (!notas.length) return removerMeuEdital(id);
  registrarDaCentral(id, 'cobrado', { titulo: 'Cobrança', objeto: `NF ${notas.join(', ')}`, orgao: g.orgao });
}

/** Marca que esta nota foi cobrada hoje (por e-mail, telefone ou WhatsApp) ou, com false, desfaz */
export function marcarNotaCobrada(n: NotaMarcada, sim = true) {
  const id = PREFIXO_COBRADA + n.numero;
  if (!sim) return removerMeuEdital(id);
  registrarDaCentral(id, 'cobrado', { titulo: `NF ${n.numero}`, objeto: 'Nota cobrada', orgao: n.orgao, municipio: n.municipio || '' });
}

/** Guarda o extrato importado no site, já cifrado (vale para a equipe toda até o próximo) */
export function guardarExtrato(em: string, cofre: string, resumo: string) {
  registrarDaCentral(ID_EXTRATO, em, { titulo: 'Extrato do Conta Azul', objeto: resumo, cofre });
}

/**
 * Resolve um pedido à mão (RESOLVIDO_COMO: continua em aberto, entregue, cancelado, não vai entregar) ou, com '', apaga a marca.
 * Para a planilha da equipe vai só o número do documento e o órgão.
 */
export function resolverPedido(pd: { id: string; documento: { tipo: string; numero: string }; orgao: string; cidade?: string }, como: string) {
  const id = PREFIXO_PEDIDO + pd.id;
  if (!como) return removerMeuEdital(id);
  registrarDaCentral(id, como, {
    titulo: `${pd.documento.tipo} ${pd.documento.numero}`,
    objeto: 'Pedido resolvido à mão',
    orgao: pd.orgao,
    municipio: pd.cidade || '',
  });
}

/**
 * Marca (ou desmarca) um número que o WhatsApp não achou. A mensagem não saiu: a empresa que entrou em "Mensagem enviada" por
 * este número volta para "Sem contato", para o lembrete de retorno não tocar à toa.
 * @param semOutro  CNPJ da empresa que só tem este número para tentar (registro antigo não guardava o número usado)
 */
export function marcarSemWhats(t: { numero: string; texto: string }, sim = true, semOutro = '') {
  const id = PREFIXO_SEM_WHATS + t.numero;
  if (!sim) return removerMeuEdital(id);
  const atual = { ...ler() };
  const removidos = lerRemovidos();
  delete removidos[id];
  const agora = new Date().toISOString();
  atual[id] = {
    edital: {
      id,
      titulo: t.texto,
      objeto: 'Número sem WhatsApp',
      orgao: '',
      municipio: '',
      modalidade: 'Prospecção',
      valor: null,
      propostasAte: null,
      link: '',
    },
    etapa: 'semwhats',
    nota: '',
    por: equipe()?.nome || '',
    salvoEm: agora,
    atualizadoEm: agora,
  };
  for (const [k, m] of Object.entries(atual)) {
    if (!k.startsWith(PREFIXO_FUNIL) || m.etapa !== 'contato' || m.nota) continue;
    if (m.edital.para !== t.numero && (m.edital.para || k !== PREFIXO_FUNIL + semOutro)) continue;
    removidos[k] = { ...m, atualizadoEm: agora };
    delete atual[k];
  }
  gravar(atual, removidos);
}

/**
 * Muda a etapa, a anotação ou a data de retorno de uma empresa no funil. Etapa '' ("sem contato") tira do funil.
 * @param e  a empresa da lista Possíveis clientes
 * @param p  para: o número do WhatsApp em que a mensagem foi aberta (ou "e-mail")
 */
export function atualizarFunil(
  e: { cnpj: string; razao: string; cidade: string; uf: string },
  p: { etapa?: EtapaFunil | ''; nota?: string; retornarEm?: string | null; para?: string },
) {
  const id = PREFIXO_FUNIL + e.cnpj;
  const atual = { ...ler() };
  if (p.etapa === '') return atual[id] ? removerMeuEdital(id) : undefined;
  const agora = new Date().toISOString();
  const antes = atual[id];
  const base: MeuEdital = antes ?? {
    edital: {
      id,
      titulo: e.razao,
      objeto: `Prospecção: ${e.razao}`,
      orgao: '',
      municipio: e.cidade,
      uf: e.uf,
      modalidade: 'Prospecção',
      valor: null,
      propostasAte: null,
      link: 'https://www.agilcm.com.br/licitacoes/#possiveis-clientes',
    },
    etapa: 'contato',
    nota: '',
    por: equipe()?.nome || '',
    salvoEm: agora,
    atualizadoEm: agora,
  };
  atual[id] = {
    ...base,
    edital: {
      ...base.edital,
      ...(p.retornarEm !== undefined ? { propostasAte: p.retornarEm || null } : {}),
      ...(p.para ? { para: p.para } : {}),
    },
    ...(p.etapa ? { etapa: p.etapa } : {}),
    ...(p.nota !== undefined ? { nota: p.nota } : {}),
    atualizadoEm: agora,
  };
  const removidos = lerRemovidos();
  delete removidos[id];
  gravar(atual, removidos);
}

/** Guarda só o que a lista precisa mostrar (o edital completo do PNCP é grande) */
function resumir(e: any): MeuEdital['edital'] {
  return {
    id: e.id,
    titulo: e.titulo,
    objeto: e.objeto,
    orgao: e.orgao,
    municipio: e.municipio,
    uf: e.uf,
    modalidade: e.modalidade,
    valor: e.valor ?? null,
    propostasAte: e.propostasAte ?? null,
    link: e.link,
    linkOrigem: e.linkOrigem ?? null,
    local: e.local,
    linkLocal: e.linkLocal ?? null,
  };
}

/** Estrela: salva o edital (etapa "Interesse") ou tira da lista */
export function alternarMeuEdital(e: any) {
  if (ler()[e.id]) return removerMeuEdital(e.id);
  const atual = { ...ler() };
  const removidos = lerRemovidos();
  delete removidos[e.id];
  const agora = new Date().toISOString();
  atual[e.id] = { edital: resumir(e), etapa: 'interesse', nota: '', por: equipe()?.nome || '', salvoEm: agora, atualizadoEm: agora };
  gravar(atual, removidos);
}

/**
 * A planilha de custos foi criada: a licitação entra na lista em "Vamos participar" (se já passou disso, a etapa fica), com a
 * data da disputa e o link da planilha. Mudou de data ou apareceu no PNCP depois: é a mesma linha.
 * @param e  o que editalDaPlanilha devolve (src/lib/privado/participacoes.js)
 */
export function guardarParticipacao({ provisorio, ...e }: MeuEdital['edital'] & { provisorio: string }) {
  const atual = { ...ler() };
  const removidos = lerRemovidos();
  const agora = new Date().toISOString();
  const antes: MeuEdital | undefined = atual[e.id] ?? atual[provisorio];
  if (e.id !== provisorio && atual[provisorio]) {
    removidos[provisorio] = { ...atual[provisorio], atualizadoEm: agora };
    delete atual[provisorio];
  }
  delete removidos[e.id];
  const nova: MeuEdital = { edital: e, etapa: 'participar', nota: '', por: equipe()?.nome || '', salvoEm: agora, atualizadoEm: agora };
  // o que veio vazio não apaga o que já se sabia
  const sabido = Object.fromEntries(Object.entries(e).filter(([, v]) => v !== '' && v != null));
  atual[e.id] = antes
    ? {
        ...antes,
        edital: { ...antes.edital, ...sabido },
        etapa: ['interesse', 'analisando', 'desistimos'].includes(antes.etapa) ? 'participar' : antes.etapa,
        atualizadoEm: agora,
      }
    : nova;
  gravar(atual, removidos);
}

export function atualizarMeuEdital(id: string, p: Partial<Pick<MeuEdital, 'etapa' | 'nota'>>) {
  const atual = ler();
  if (!atual[id]) return;
  gravar({ ...atual, [id]: { ...atual[id], ...p, atualizadoEm: new Date().toISOString() } });
}

/** Corrige a data da disputa, o link ou outro dado de uma licitação da lista (aba A concorrer) */
export function corrigirMeuEdital(id: string, dados: Partial<MeuEdital['edital']>) {
  const atual = ler();
  if (!atual[id]) return;
  gravar({ ...atual, [id]: { ...atual[id], edital: { ...atual[id].edital, ...dados, id }, atualizadoEm: new Date().toISOString() } });
}

export function removerMeuEdital(id: string) {
  const atual = { ...ler() };
  const m = atual[id];
  if (!m) return;
  delete atual[id];
  gravar(atual, { ...lerRemovidos(), [id]: { ...m, atualizadoEm: new Date().toISOString() } });
}

/** Cópia de segurança (JSON) */
export function exportarMeusEditais(): string {
  return JSON.stringify({ versao: 1, exportadoEm: new Date().toISOString(), editais: ler() }, null, 1);
}

/** Junta uma cópia de segurança à lista (o que já existe aqui e foi mexido por último fica) */
export function importarMeusEditais(texto: string): number {
  const v = JSON.parse(texto);
  const vindos: Record<string, MeuEdital> = v?.editais && typeof v.editais === 'object' ? v.editais : {};
  const atual = { ...ler() };
  let n = 0;
  for (const [id, m] of Object.entries(vindos)) {
    if (!m?.edital?.id || !(id.startsWith(PREFIXO_SEM_WHATS) || m.etapa === 'pedido' || [...ETAPAS, ...ETAPAS_FUNIL].some((e) => e.id === m.etapa))) continue;
    if (!atual[id] || (m.atualizadoEm || '') > (atual[id].atualizadoEm || '')) {
      atual[id] = m;
      n++;
    }
  }
  gravar(atual);
  return n;
}

// ---------------------------------------------------------------- equipe: a mesma lista para todos (planilha Google)
// A planilha "AGIL CM - Meus editais (equipe)" tem um App da Web (scripts/apps-script/meus-editais.gs)
// que lê e grava os editais com a senha da equipe. Cada navegador guarda uma cópia e sincroniza:
// ao abrir a página, a cada minuto, ao voltar para a janela e logo depois de cada mudança.

export interface Equipe {
  url: string;
  senha: string;
  nome: string;
}
export interface Sincronizacao {
  estado: 'desligada' | 'sincronizando' | 'ok' | 'erro';
  em?: string;
  erro?: string;
}

/** A conexão que veio com o login do Privado vale só na aba e some no Sair (src/lib/privado/auth.ts) */
function equipeDoLogin(): Equipe | null {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE_EQUIPE) || 'null');
  } catch {
    return null;
  }
}
export const equipe = (): Equipe | null => {
  const e = lerJson<Equipe | null>(CHAVE_EQUIPE, null) ?? equipeDoLogin();
  const url = e?.url || MEUS_EDITAIS_URL;
  return e?.senha && url ? { ...e, url } : null;
};

let sinc: Sincronizacao = { estado: 'desligada' };
const ouvintesSinc = new Set<() => void>();
function mudarSinc(s: Sincronizacao) {
  sinc = s;
  ouvintesSinc.forEach((f) => f());
}
export function useSincronizacao(): Sincronizacao {
  return useSyncExternalStore(
    (f) => {
      ouvintesSinc.add(f);
      return () => ouvintesSinc.delete(f);
    },
    () => sinc,
    () => sinc,
  );
}

type Registro = MeuEdital & { id: string; removido?: boolean };

/** Chamada ao App da Web da planilha: grava os registros (pode ser nenhum) e devolve a lista da equipe */
async function chamar(e: Equipe, registros: Registro[]): Promise<Record<string, MeuEdital & { removido?: boolean }>> {
  // corpo em texto puro: o navegador não precisa pedir licença antes (o Apps Script não responde a essa pergunta)
  const r = await fetch(e.url, { method: 'POST', body: JSON.stringify({ senha: e.senha, registros }), redirect: 'follow' });
  let j: any;
  try {
    j = await r.json();
  } catch {
    throw new Error('A planilha da equipe não respondeu como esperado. Confira o endereço do App da Web.');
  }
  if (!j?.ok) throw new Error(j?.erro === 'senha' ? 'Senha da equipe errada.' : 'A planilha da equipe recusou o pedido.');
  return j.editais || {};
}

/** Junta a lista da equipe com a deste navegador (vale a mudança mais recente) e devolve o que falta enviar */
export function mesclar(
  locais: Record<string, MeuEdital>,
  removidos: Record<string, MeuEdital>,
  servidor: Record<string, MeuEdital & { removido?: boolean }>,
): { locais: Record<string, MeuEdital>; removidos: Record<string, MeuEdital>; enviar: Registro[] } {
  const L = { ...locais };
  const R = { ...removidos };
  const enviar: Registro[] = [];
  for (const id of new Set([...Object.keys(servidor), ...Object.keys(L), ...Object.keys(R)])) {
    const s = servidor[id];
    const meu = L[id] ?? R[id];
    const tMeu = meu?.atualizadoEm || '';
    const tS = s?.atualizadoEm || '';
    if (meu && (!s || tMeu > tS)) enviar.push({ ...meu, id, removido: !L[id] });
    else if (s && (!meu || tS > tMeu)) {
      const { removido, ...m } = s;
      if (removido) {
        delete L[id];
        R[id] = m;
      } else {
        L[id] = m;
        delete R[id];
      }
    }
  }
  return { locais: L, removidos: R, enviar };
}

let rodando: Promise<void> | null = null;
let deNovo = false;
/** Sincroniza agora com a planilha da equipe (se estiver conectada) */
export function sincronizar(): Promise<void> {
  if (rodando) {
    deNovo = true;
    return rodando;
  }
  const e = equipe();
  if (!e) {
    mudarSinc({ estado: 'desligada' });
    return Promise.resolve();
  }
  rodando = (async () => {
    mudarSinc({ ...sinc, estado: 'sincronizando' });
    try {
      let servidor = await chamar(e, []);
      let m = mesclar(ler(), lerRemovidos(), servidor);
      if (m.enviar.length) {
        servidor = await chamar(e, m.enviar);
        m = mesclar(m.locais, m.removidos, servidor);
      }
      gravar(m.locais, m.removidos, false);
      mudarSinc({ estado: 'ok', em: new Date().toISOString() });
    } catch (err) {
      mudarSinc({ estado: 'erro', em: sinc.em, erro: (err as Error).message || 'Sem conexão com a planilha da equipe.' });
    }
  })().finally(() => {
    rodando = null;
    if (deNovo) {
      deNovo = false;
      sincronizar();
    }
  });
  return rodando;
}

let espera: ReturnType<typeof setTimeout> | null = null;
function agendarSincronizacao() {
  if (!equipe()) return;
  if (espera) clearTimeout(espera);
  espera = setTimeout(() => sincronizar(), 800);
}

let iniciada = false;
function iniciarSincronizacao() {
  if (iniciada || typeof window === 'undefined') return;
  iniciada = true;
  if (!equipe()) return;
  sincronizar();
  const talvez = () => {
    if (document.visibilityState === 'visible' && Date.now() - Date.parse(sinc.em || '0') > 20_000) sincronizar();
  };
  window.addEventListener('focus', talvez);
  document.addEventListener('visibilitychange', talvez);
  setInterval(talvez, 60_000);
}

/**
 * Liga este navegador à planilha da equipe (testa a senha antes) e envia o que já estava salvo aqui.
 * @param peloLogin  a senha veio com o login do Privado: vale só nesta aba
 */
export async function conectarEquipe(dados: Equipe, peloLogin = false): Promise<void> {
  const e = { url: (dados.url || MEUS_EDITAIS_URL).trim(), senha: dados.senha, nome: dados.nome.trim() };
  if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(e.url))
    throw new Error('O endereço precisa ser o do App da Web do Apps Script (https://script.google.com/macros/s/…/exec).');
  await chamar(e, []);
  const guardar = { ...e, url: e.url === MEUS_EDITAIS_URL ? '' : e.url };
  if (peloLogin) sessionStorage.setItem(CHAVE_EQUIPE, JSON.stringify(guardar));
  else gravarJson(CHAVE_EQUIPE, guardar);
  // o que este navegador já tinha ganha o nome de quem salvou
  const atual = ler();
  if (e.nome) gravar(Object.fromEntries(Object.entries(atual).map(([id, m]) => [id, m.por ? m : { ...m, por: e.nome }])), undefined, false);
  iniciada = false;
  iniciarSincronizacao();
  await sincronizar();
}

/** Desliga este navegador da planilha (a lista daqui continua) */
export function desconectarEquipe() {
  try {
    localStorage.removeItem(CHAVE_EQUIPE);
    sessionStorage.removeItem(CHAVE_EQUIPE);
  } catch {
    /* sem armazenamento */
  }
  mudarSinc({ estado: 'desligada' });
}

// ---------------------------------------------------------------- agenda (.ics, abre no Google Agenda / Outlook / celular)

const doisDig = (n: number) => String(n).padStart(2, '0');
/** "2026-11-24T08:59" (Brasília) → "20261124T115900Z" */
function utc(s: string) {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4] || '09'}:${m[5] || '00'}:00-03:00`);
  return `${d.getUTCFullYear()}${doisDig(d.getUTCMonth() + 1)}${doisDig(d.getUTCDate())}T${doisDig(d.getUTCHours())}${doisDig(d.getUTCMinutes())}00Z`;
}
const esc = (s: string) =>
  String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/[,;]/g, (c) => `\\${c}`);
// linhas do .ics têm no máximo 75 caracteres
const dobrar = (linha: string) => linha.replace(/(.{73})(?=.)/g, '$1\r\n ');

/** Arquivo de calendário com o fim do prazo de cada edital (e um lembrete no dia anterior) */
export function agendaIcs(lista: MeuEdital[]): string {
  const agora = utc(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16)) || '';
  const eventos = lista
    .filter((m) => m.edital.propostasAte && utc(m.edital.propostasAte))
    .map((m) => {
      const e = m.edital;
      const fim = utc(e.propostasAte!)!;
      const descricao = `${e.objeto}\n\nÓrgão: ${e.orgao} (${e.municipio}/${e.uf || 'MG'})\nModalidade: ${e.modalidade}\nLocal do pregão: ${e.local || '-'}\n${e.link}${m.nota ? `\n\nAnotações: ${m.nota}` : ''}`;
      return [
        'BEGIN:VEVENT',
        `UID:${e.id.replace(/[^\w-]/g, '')}@agilcm.com.br`,
        `DTSTAMP:${agora}`,
        `DTSTART:${fim}`,
        `DTEND:${fim}`,
        dobrar(`SUMMARY:${esc(`Prazo do edital: ${e.municipio} - ${e.titulo}`)}`),
        dobrar(`DESCRIPTION:${esc(descricao)}`),
        dobrar(`URL:${e.link}`),
        'BEGIN:VALARM',
        'TRIGGER:-P1D',
        'ACTION:DISPLAY',
        'DESCRIPTION:Prazo do edital amanhã',
        'END:VALARM',
        'END:VEVENT',
      ].join('\r\n');
    });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agil CM//Meus editais//PT', 'CALSCALE:GREGORIAN', ...eventos, 'END:VCALENDAR'].join('\r\n');
}

export function baixarTexto(nome: string, texto: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
