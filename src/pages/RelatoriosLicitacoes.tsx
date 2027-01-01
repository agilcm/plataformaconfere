// Relatórios da central (aba "Relatórios" de Licitações Ágil): o preço inicial (o valor estimado pelo órgão) x o valor
// com que a AGIL ganhou, por órgão, por edital, por tipo de produto e por item, com Excel e versão para imprimir. Com o
// valor de compra pesquisado (ou o custo digitado), mostra também o lucro previsto e a margem de cada um.
// Cálculos em src/lib/privado/descontos.js; o estimado de cada item vem do PNCP (scripts/privado-pncp.mjs).
import { Fragment, useMemo, useState } from 'react';
import { Icon } from '../components/ui.tsx';
import { baixarXlsx } from '../lib/xlsx.js';
import { anosDe, filtrar, linhasDeEditais, linhasDeItens, porCategoria, porcento, porOrgao, TIPOS_ORGAO, totais } from '../lib/privado/descontos.js';
import { dataBR } from '../lib/privado/relatorios.js';
import { porcentagem, TAXAS_PADRAO } from '../lib/privado/taxas.js';

interface ItemRel {
  lote?: string | number | null;
  descricao: string;
  quantidade: number | null;
  medida?: string;
  unitario: number | null;
  estimado?: number | null;
}
export interface ProcessoRel {
  chave: string;
  situacao: string;
  orgao: string;
  processo: { numero: string; ano: string };
  edital: { numero: string; ano: string } | null;
  modalidade: string;
  objeto: string;
  linkAmm: string;
  pncp?: { id: string; link: string };
  dataPregao: string | null;
  dataTermo: string | null;
  dataHomologacao: string | null;
  dataAdjudicacao: string | null;
  valorAgil: number | null;
  estimadoAgil: number | null;
  itens: ItemRel[];
}
type Edital = ReturnType<typeof linhasDeEditais>[number];
type ItemLinha = ReturnType<typeof linhasDeItens>[number];
type Orgao = ReturnType<typeof porOrgao>[number];
type Ordem = 'margem' | 'desconto' | 'lucro' | 'lucroPct' | 'valor' | 'mais';

const moeda = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const precoUnit = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 });
const qtd = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 3 }));
const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const botao =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const cartao = 'p-4 sm:p-5 rounded-2xl bg-white border border-slate-200';
const seletor = 'px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-700 focus:outline-none focus:border-[#0478CA] max-w-[18rem]';
const campoBusca = 'w-full pl-11 pr-4 py-2.5 rounded-xl border border-slate-300 text-base bg-white focus:outline-none focus:border-[#0478CA]';
const COMO_LUCRO = `Lucro previsto: o que foi ganho menos a compra que você pesquisou antes da licitação (ou o custo digitado), com as despesas e o imposto da planilha daquele pregão (no padrão, ${porcentagem(TAXAS_PADRAO.despesas)} e ${porcentagem(TAXAS_PADRAO.imposto)}), só nos itens que têm esse valor.`;
/** Ganho mínimo para um órgão entrar nos destaques (um edital de R$ 70 não diz muito sobre a margem) */
const MINIMO_DESTAQUE = 1000;

const ORDENS: Record<Ordem, (a: Edital | Orgao, b: Edital | Orgao) => number> = {
  margem: (a, b) => (a.desconto ?? 9) - (b.desconto ?? 9) || b.ganho - a.ganho,
  desconto: (a, b) => (b.desconto ?? -9) - (a.desconto ?? -9) || b.ganho - a.ganho,
  lucro: (a, b) => (b.lucro ?? -1e12) - (a.lucro ?? -1e12) || b.ganho - a.ganho,
  lucroPct: (a, b) => (b.margem ?? -99) - (a.margem ?? -99) || b.ganho - a.ganho,
  valor: (a, b) => b.ganho - a.ganho,
  mais: (a, b) =>
    'editais' in a && 'editais' in b
      ? b.editais - a.editais || b.ganho - a.ganho
      : String((b as Edital).data || '').localeCompare(String((a as Edital).data || '')),
};

function corDoDesconto(d: number | null) {
  if (d == null) return { barra: 'bg-slate-300', texto: 'text-slate-500' };
  if (d < 0) return { barra: 'bg-red-500', texto: 'text-red-700' };
  if (d <= 0.1) return { barra: 'bg-emerald-500', texto: 'text-emerald-700' };
  if (d <= 0.3) return { barra: 'bg-sky-500', texto: 'text-sky-700' };
  if (d <= 0.5) return { barra: 'bg-amber-500', texto: 'text-amber-800' };
  return { barra: 'bg-orange-500', texto: 'text-orange-700' };
}

function Desconto({ d }: { d: number | null }) {
  if (d == null) return <span className="text-slate-400">—</span>;
  const c = corDoDesconto(d);
  return (
    <span className="inline-flex items-center justify-end gap-2" title={d < 0 ? 'Ganhou acima do estimado' : `${porcento(d)} abaixo do estimado`}>
      <span className="hidden sm:block w-20 h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
        <span className={`block h-full ${c.barra}`} style={{ width: `${Math.min(100, Math.max(3, Math.abs(d) * 100))}%` }} />
      </span>
      <span className={`tabular-nums font-bold ${c.texto}`}>{d < 0 ? `+${porcento(-d)}` : porcento(d)}</span>
    </span>
  );
}

/** Lucro previsto do grupo, a margem sobre a venda e em quantos itens foi possível calcular */
function Lucro({ l, semItens }: { l: { lucro: number | null; margem: number | null; comCusto: number; itens?: number }; semItens?: boolean }) {
  if (l.lucro == null) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-block text-right tabular-nums">
      <span className={`font-bold ${l.lucro < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
        {moeda(l.lucro)} · {porcento(l.margem)}
      </span>
      {!semItens && (
        <span className="block text-xs text-slate-500">
          em {l.comCusto} de {l.itens} {l.itens === 1 ? 'item' : 'itens'}
        </span>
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

function Seletor<T extends string>({ valor, mudar, rotulo, opcoes }: { valor: T; mudar: (v: T) => void; rotulo: string; opcoes: [T, string][] }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-slate-600">
      <span>{rotulo}</span>
      <select value={valor} onChange={(e) => mudar(e.target.value as T)} className={seletor}>
        {opcoes.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}

const COLUNAS_LUCRO = [
  { titulo: 'Lucro previsto', largura: 14, tipo: 'moeda' as const },
  { titulo: 'Margem de lucro', largura: 11, tipo: 'porcentagem' as const },
  { titulo: 'Itens com custo', largura: 10, tipo: 'numero' as const },
];

/** Texto do filtro em uso (para o Excel e a versão de imprimir) */
const textoFiltro = (ano: string, tipo: string, busca: string) =>
  [ano ? `homologadas em ${ano}` : 'todos os anos', tipo ? TIPOS_ORGAO[tipo as keyof typeof TIPOS_ORGAO] : 'todos os órgãos', busca && `busca "${busca}"`]
    .filter(Boolean)
    .join(' · ');

export default function RelatoriosLicitacoes({
  processos,
  verItens,
  custos,
}: {
  processos: ProcessoRel[];
  verItens: (chave: string) => void;
  /** custo de cada item ganho: o digitado ou o estimado pela compra pesquisada (com `compra`) */
  custos: Map<string, { custo: number; compra?: number }>;
}) {
  const [ano, setAno] = useState('');
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const [ordemOrgaos, setOrdemOrgaos] = useState<Ordem>('margem');
  const [ordemEditais, setOrdemEditais] = useState<Ordem>('margem');
  const [ordemItens, setOrdemItens] = useState<Ordem>('margem');
  const [aberto, setAberto] = useState('');
  const [todosEditais, setTodosEditais] = useState(false);
  const [todosItens, setTodosItens] = useState(false);
  const [buscaItem, setBuscaItem] = useState('');

  const base = useMemo(() => linhasDeEditais(processos, custos), [processos, custos]);
  const baseItens = useMemo(() => linhasDeItens(processos, custos), [processos, custos]);
  const comLucro = custos.size > 0;
  const anos = useMemo(() => anosDe(base), [base]);
  const linhas = useMemo(() => filtrar(base, { ano, tipo, busca }), [base, ano, tipo, busca]);
  const itens = useMemo(() => filtrar(baseItens, { ano, tipo, busca }), [baseItens, ano, tipo, busca]);
  const t = useMemo(() => totais(linhas), [linhas]);
  const orgaos = useMemo(() => porOrgao(linhas), [linhas]);
  const orgaosVistos = useMemo(() => [...orgaos].sort(ORDENS[ordemOrgaos]) as Orgao[], [orgaos, ordemOrgaos]);
  const editais = useMemo(() => [...linhas].sort(ORDENS[ordemEditais]) as Edital[], [linhas, ordemEditais]);
  const categorias = useMemo(() => porCategoria(itens), [itens]);
  const itensVistos = useMemo(
    () =>
      (filtrar(itens, { busca: buscaItem }) as ItemLinha[]).sort(
        ORDENS[ordemItens === 'mais' ? 'valor' : ordemItens] as unknown as (a: ItemLinha, b: ItemLinha) => number,
      ),
    [itens, buscaItem, ordemItens],
  );
  const relevantes = orgaos.filter((o) => o.ganho >= MINIMO_DESTAQUE && o.desconto != null);
  const melhores = relevantes.slice(0, 3);
  // margem de lucro só diz alguma coisa quando mais da metade da venda tem custo
  const lucrativos = relevantes
    .filter((o) => o.margem != null && o.venda >= o.ganho / 2)
    .sort(ORDENS.lucroPct)
    .slice(0, 3) as Orgao[];
  const maiores = [...relevantes].sort(ORDENS.desconto).slice(0, 3) as Orgao[];
  const filtro = textoFiltro(ano, tipo, busca);
  const ordensDeLucro: [Ordem, string][] = comLucro
    ? [
        ['lucroPct', 'Melhor margem de lucro'],
        ['lucro', 'Maior lucro previsto'],
      ]
    : [];

  if (!base.length)
    return (
      <p className={`${cartao} text-slate-600`}>
        Ainda não há licitação homologada com o preço estimado no termo. Os relatórios aparecem quando a leitura da pasta trouxer os termos de homologação.
      </p>
    );

  const excel = () =>
    baixarXlsx(`relatorio-descontos-agil${ano ? `-${ano}` : ''}.xlsx`, [
      {
        nome: 'Órgãos',
        colunas: [
          { titulo: 'Órgão', largura: 44 },
          { titulo: 'Tipo', largura: 18 },
          { titulo: 'Cidade', largura: 22 },
          { titulo: 'Licitações ganhas', largura: 12, tipo: 'numero' },
          { titulo: 'Preço inicial (estimado)', largura: 18, tipo: 'moeda' },
          { titulo: 'Valor ganho', largura: 16, tipo: 'moeda' },
          { titulo: 'Diferença', largura: 16, tipo: 'moeda' },
          { titulo: 'Desconto médio', largura: 12, tipo: 'porcentagem' },
          { titulo: 'Menor desconto', largura: 12, tipo: 'porcentagem' },
          { titulo: 'Maior desconto', largura: 12, tipo: 'porcentagem' },
          ...COLUNAS_LUCRO,
        ],
        linhas: orgaosVistos.map((o) => [
          o.orgao,
          TIPOS_ORGAO[o.tipo as keyof typeof TIPOS_ORGAO],
          o.cidade,
          o.editais,
          o.estimado,
          o.ganho,
          o.economia,
          o.desconto,
          o.menor,
          o.maior,
          o.lucro,
          o.margem,
          o.comCusto,
        ]),
      },
      {
        nome: 'Editais',
        colunas: [
          { titulo: 'Órgão', largura: 40 },
          { titulo: 'Processo', largura: 11 },
          { titulo: 'Edital', largura: 18 },
          { titulo: 'Homologação', largura: 12, tipo: 'data' },
          { titulo: 'Objeto', largura: 60 },
          { titulo: 'Itens ganhos', largura: 10, tipo: 'numero' },
          { titulo: 'Preço inicial (estimado)', largura: 18, tipo: 'moeda' },
          { titulo: 'Valor ganho', largura: 16, tipo: 'moeda' },
          { titulo: 'Diferença', largura: 16, tipo: 'moeda' },
          { titulo: 'Desconto', largura: 11, tipo: 'porcentagem' },
          ...COLUNAS_LUCRO,
          { titulo: 'Link', largura: 18 },
        ],
        linhas: editais.map((e) => [
          e.orgao,
          e.processo,
          e.edital,
          (e.data || '').slice(0, 10),
          e.objeto,
          e.itens,
          e.estimado,
          e.ganho,
          e.economia,
          e.desconto,
          e.lucro,
          e.margem,
          e.comCusto,
          e.link ? { texto: 'Abrir no portal', link: e.link } : '',
        ]),
      },
      {
        nome: 'Tipos de produto',
        colunas: [
          { titulo: 'Tipo de produto', largura: 32 },
          { titulo: 'Itens', largura: 8, tipo: 'numero' },
          { titulo: 'Preço inicial (estimado)', largura: 18, tipo: 'moeda' },
          { titulo: 'Valor ganho', largura: 16, tipo: 'moeda' },
          { titulo: 'Desconto médio', largura: 12, tipo: 'porcentagem' },
          { titulo: 'Desconto mediano', largura: 12, tipo: 'porcentagem' },
          ...COLUNAS_LUCRO,
        ],
        linhas: categorias.map((c) => [c.nome, c.itens, c.estimado, c.ganho, c.desconto, c.mediana, c.lucro, c.margem, c.comCusto]),
      },
      {
        nome: 'Itens',
        colunas: [
          { titulo: 'Órgão', largura: 36 },
          { titulo: 'Processo', largura: 11 },
          { titulo: 'Lote', largura: 6 },
          { titulo: 'Item', largura: 60 },
          { titulo: 'Tipo de produto', largura: 24 },
          { titulo: 'Quantidade', largura: 10, tipo: 'numero' },
          { titulo: 'Unidade', largura: 9 },
          { titulo: 'Preço inicial unitário', largura: 14, tipo: 'moeda' },
          { titulo: 'Ganho unitário', largura: 14, tipo: 'moeda' },
          { titulo: 'Desconto', largura: 10, tipo: 'porcentagem' },
          { titulo: 'Custo unitário (com despesas e imposto)', largura: 16, tipo: 'moeda' },
          { titulo: 'Lucro previsto', largura: 14, tipo: 'moeda' },
          { titulo: 'Margem de lucro', largura: 11, tipo: 'porcentagem' },
        ],
        linhas: itensVistos.map((i) => [
          i.orgao,
          i.processo,
          i.lote,
          i.descricao,
          i.categoria,
          i.quantidade,
          i.medida,
          i.estimadoUnitario,
          i.unitario,
          i.desconto,
          i.custo,
          i.lucro,
          i.margem,
        ]),
      },
    ]);

  const imprimir = () => {
    const thLucro = comLucro ? '<th>Lucro previsto</th>' : '';
    const tdLucro = (l: { lucro: number | null; margem: number | null; comCusto: number; itens: number }) =>
      !comLucro
        ? ''
        : `<td class="n">${l.lucro == null ? '—' : `<b>${moeda(l.lucro)}</b><br><small>${porcento(l.margem)} em ${l.comCusto} de ${l.itens} itens</small>`}</td>`;
    const linhaOrgao = (o: Orgao, n: number) =>
      `<tr><td class="n">${n}</td><td>${esc(o.orgao)}</td><td class="n">${o.editais}</td><td class="n">${moeda(o.estimado)}</td><td class="n">${moeda(o.ganho)}</td><td class="n"><b>${porcento(o.desconto)}</b></td><td class="n">${o.editais > 1 ? `${porcento(o.menor)} a ${porcento(o.maior)}` : '—'}</td>${tdLucro(o)}</tr>`;
    const linhaEdital = (e: Edital) =>
      `<tr><td>${esc(e.orgao)}</td><td>${esc(e.processo)}<br><small>${esc(e.edital)}</small></td><td class="n">${esc(dataBR(e.data || ''))}</td><td><small>${esc(e.objeto.slice(0, 140))}${e.objeto.length > 140 ? '…' : ''}</small></td><td class="n">${moeda(e.estimado)}</td><td class="n">${moeda(e.ganho)}</td><td class="n"><b>${porcento(e.desconto)}</b></td>${tdLucro(e)}</tr>`;
    const linhaCategoria = (c: (typeof categorias)[number]) =>
      `<tr><td>${esc(c.nome)}</td><td class="n">${c.itens}</td><td class="n">${moeda(c.estimado)}</td><td class="n">${moeda(c.ganho)}</td><td class="n"><b>${porcento(c.desconto)}</b></td>${tdLucro(c)}</tr>`;
    const hoje = new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de descontos - Ágil</title>
<style>body{font-family:Arial,sans-serif;font-size:10.5pt;line-height:1.4;max-width:60rem;margin:1.5rem auto;padding:0 1rem;color:#111}h1{font-size:15pt;margin:0}h2{font-size:12pt;margin:1.6rem 0 .4rem}
.sub{color:#555;margin:.2rem 0 1rem}.kpis{display:flex;gap:.6rem;flex-wrap:wrap}.kpi{border:1px solid #ccc;border-radius:6px;padding:.5rem .8rem;min-width:9rem}.kpi b{display:block;font-size:13pt}
table{width:100%;border-collapse:collapse;font-size:9.5pt}td,th{border:1px solid #bbb;padding:3px 5px;vertical-align:top}th{background:#eef1f6;text-align:left}.n{text-align:right;white-space:nowrap}small{color:#555}
.dica{background:#fff7d6;border:1px solid #e0c060;padding:.5rem .7rem;font-size:9.5pt;margin-bottom:1rem}@media print{.dica{display:none}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body>
<p class="dica">Confira e imprima (ou salve em PDF). <button onclick="print()">Imprimir</button></p>
<h1>Relatório de descontos · AGIL CM SOLUCOES INTEGRADAS LTDA</h1>
<p class="sub">Preço inicial (valor estimado pelo órgão para os lotes que a Ágil ganhou, conforme o termo de homologação) x valor ganho. Desconto = quanto abaixo do preço inicial a Ágil ganhou: quanto menor, melhor a margem.${comLucro ? ` ${COMO_LUCRO}` : ''} Filtro: ${esc(filtro)}. Gerado em ${hoje}.</p>
<div class="kpis"><div class="kpi">Licitações<b>${t.editais}</b>${t.orgaos} órgãos</div><div class="kpi">Preço inicial somado<b>${moeda(t.estimado)}</b></div><div class="kpi">Valor ganho somado<b>${moeda(t.ganho)}</b>${moeda(t.economia)} abaixo</div><div class="kpi">Desconto médio<b>${porcento(t.desconto)}</b>mediana por edital ${porcento(t.mediana)}</div>${t.lucro == null ? '' : `<div class="kpi">Lucro previsto<b>${moeda(t.lucro)}</b>${porcento(t.margem)} em ${t.comCusto} de ${t.itens} itens</div>`}</div>
<h2>Órgãos, do menor desconto para o maior</h2>
<table><thead><tr><th>#</th><th>Órgão</th><th>Licitações</th><th>Preço inicial</th><th>Ganho</th><th>Desconto médio</th><th>Faixa</th>${thLucro}</tr></thead><tbody>${[...orgaos].map((o, i) => linhaOrgao(o, i + 1)).join('')}</tbody></table>
<h2>Editais, do menor desconto para o maior</h2>
<table><thead><tr><th>Órgão</th><th>Processo</th><th>Homologação</th><th>Objeto</th><th>Preço inicial</th><th>Ganho</th><th>Desconto</th>${thLucro}</tr></thead><tbody>${[
      ...linhas,
    ]
      .sort(ORDENS.margem)
      .map((e) => linhaEdital(e as Edital))
      .join('')}</tbody></table>
${
  categorias.length
    ? `<h2>Por tipo de produto (itens com o preço estimado no PNCP)</h2><table><thead><tr><th>Tipo</th><th>Itens</th><th>Preço inicial</th><th>Ganho</th><th>Desconto médio</th>${thLucro}</tr></thead><tbody>${categorias.map(linhaCategoria).join('')}</tbody></table>`
    : ''
}
</body></html>`;
    const w = window.open('', '_blank');
    if (!w) return alert('O navegador bloqueou a janela do relatório. Libere as janelas deste site e tente de novo.');
    w.document.write(html);
    w.document.close();
  };

  return (
    <div className="space-y-4">
      <section className={cartao}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-3xl">
            <h2 className="text-xl font-bold font-display text-[#0F2053]">Relatórios: preço inicial x valor ganho</h2>
            <p className="mt-1 text-[15px] text-slate-600">
              <strong>Preço inicial</strong> é o valor estimado pelo órgão para os lotes que a Ágil ganhou (está no termo de homologação).{' '}
              <strong>Desconto</strong> é quanto abaixo desse preço a Ágil ganhou: quanto menor o desconto, melhor a margem.
              {comLucro && (
                <>
                  {' '}
                  <strong>Lucro previsto</strong>
                  {COMO_LUCRO.replace(/^Lucro previsto/, '')}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={excel} className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
              <Icon name="sheet" className="w-5 h-5" /> Baixar Excel
            </button>
            <button type="button" onClick={imprimir} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}>
              <Icon name="doc" className="w-5 h-5" /> Imprimir ou PDF
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-col lg:flex-row gap-3">
          <Busca valor={busca} mudar={setBusca} rotulo="Órgão, cidade, processo ou objeto" />
          <label>
            <span className="sr-only">Ano da homologação</span>
            <select value={ano} onChange={(e) => setAno(e.target.value)} className={seletor}>
              <option value="">Todos os anos</option>
              {anos.map((a) => (
                <option key={a} value={a}>
                  Homologadas em {a}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Tipo de órgão</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={seletor}>
              <option value="">Todos os órgãos</option>
              {Object.entries(TIPOS_ORGAO).map(([v, nome]) => (
                <option key={v} value={v}>
                  {nome}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {!linhas.length ? (
        <p className={`${cartao} text-slate-600`}>Nenhuma licitação com esse filtro.</p>
      ) : (
        <>
          <div className={`grid grid-cols-2 gap-3 ${t.lucro != null ? 'md:grid-cols-3 xl:grid-cols-5' : 'lg:grid-cols-4'}`}>
            {(
              [
                ['Licitações no relatório', t.editais.toLocaleString('pt-BR'), `${t.orgaos} ${t.orgaos === 1 ? 'órgão' : 'órgãos'}`],
                ['Preço inicial somado', moeda(t.estimado), 'valor estimado pelos órgãos'],
                ['Valor ganho somado', moeda(t.ganho), `${moeda(t.economia)} abaixo do estimado`],
                ['Desconto médio', porcento(t.desconto), `pelo valor · mediana por edital ${porcento(t.mediana)}`],
                ...(t.lucro != null
                  ? [['Lucro previsto', moeda(t.lucro), `${porcento(t.margem)} da venda, nos ${t.comCusto} de ${t.itens} itens com valor de compra`] as const]
                  : []),
              ] as const
            ).map(([k, v, s]) => (
              <div key={k} className="p-4 rounded-2xl bg-white border border-slate-200">
                <p className="text-sm text-slate-500">{k}</p>
                <p className="mt-1 text-lg sm:text-xl font-bold tabular-nums text-[#0F2053]">{v}</p>
                <p className="mt-0.5 text-xs text-slate-500">{s}</p>
              </div>
            ))}
          </div>

          {relevantes.length > 1 && (
            <div className={`grid gap-3 md:grid-cols-2 ${lucrativos.length ? 'xl:grid-cols-3' : ''}`}>
              {(
                [
                  ...(lucrativos.length ? [['Melhor margem de lucro', 'pelo valor de compra que você pesquisou', lucrativos] as const] : []),
                  ['Menores descontos', 'ganhou mais perto do preço inicial', melhores],
                  ['Maiores descontos', 'onde a disputa puxou o preço para baixo', maiores],
                ] as const
              ).map(([titulo, sub, lista]) => (
                <div key={titulo} className={cartao}>
                  <h3 className="text-lg font-bold text-[#0F2053]">{titulo}</h3>
                  <p className="text-sm text-slate-500">
                    {sub} (órgãos com pelo menos {moeda(MINIMO_DESTAQUE)} ganhos)
                  </p>
                  <ol className="mt-2 divide-y divide-slate-100 text-[15px]">
                    {lista.map((o) => (
                      <li key={o.orgao} className="py-2 flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-800">{o.orgao}</span>
                          <span className="block text-sm text-slate-500">
                            {o.editais} {o.editais === 1 ? 'licitação' : 'licitações'} · ganho {moeda(o.ganho)} de {moeda(o.estimado)}
                          </span>
                        </span>
                        {lista === lucrativos ? <Lucro l={o} /> : <Desconto d={o.desconto} />}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}

          <section className="rounded-2xl bg-white border border-slate-200">
            <div className="p-4 sm:p-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#0F2053]">Por órgão</h3>
                <p className="text-sm text-slate-500">Desconto médio pelo valor (soma ganha ÷ soma estimada). Clique no órgão para ver os editais.</p>
              </div>
              <Seletor
                rotulo="Ordenar"
                valor={ordemOrgaos}
                mudar={setOrdemOrgaos}
                opcoes={[
                  ['margem', 'Menor desconto primeiro'],
                  ['desconto', 'Maior desconto primeiro'],
                  ...ordensDeLucro,
                  ['valor', 'Maior valor ganho'],
                  ['mais', 'Mais licitações'],
                ]}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-sm">
                <thead>
                  <tr className="text-left text-slate-500 border-y border-slate-200 bg-slate-50/70">
                    <th className="px-3 py-2.5 min-w-[14rem]">Órgão</th>
                    <th className="px-3 py-2.5 text-right">Licitações</th>
                    <th className="px-3 py-2.5 text-right">Preço inicial</th>
                    <th className="px-3 py-2.5 text-right">Ganho</th>
                    <th className="px-3 py-2.5 text-right">Desconto médio</th>
                    <th className="px-3 py-2.5 text-right">Menor a maior</th>
                    {comLucro && <th className="px-3 py-2.5 text-right">Lucro previsto</th>}
                  </tr>
                </thead>
                <tbody>
                  {orgaosVistos.map((o) => {
                    const abrir = aberto === o.orgao;
                    return (
                      <Fragment key={o.orgao}>
                        <tr className={`border-b border-slate-100 ${abrir ? 'bg-[#0478CA]/5' : 'hover:bg-slate-50'}`}>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => setAberto(abrir ? '' : o.orgao)}
                              aria-expanded={abrir}
                              className="text-left font-semibold text-[#0F2053] cursor-pointer hover:text-[#0369B3]"
                            >
                              <span aria-hidden="true" className="inline-block w-4 text-slate-400">
                                {abrir ? '▾' : '▸'}
                              </span>
                              {o.orgao}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{o.editais}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{moeda(o.estimado)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[#0F2053]">{moeda(o.ganho)}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <Desconto d={o.desconto} />
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                            {o.editais > 1 ? `${porcento(o.menor)} a ${porcento(o.maior)}` : '—'}
                          </td>
                          {comLucro && (
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <Lucro l={o} />
                            </td>
                          )}
                        </tr>
                        {abrir && (
                          <tr className="border-b border-slate-200 bg-[#0478CA]/5">
                            <td colSpan={7} className="px-4 pb-3 pt-1">
                              <ul className="divide-y divide-slate-200/70">
                                {o.linhas.map((e) => (
                                  <li key={e.chave} className="py-2 flex flex-wrap items-center justify-between gap-3">
                                    <span className="min-w-[16rem] flex-1">
                                      <span className="font-semibold text-slate-800">
                                        Processo {e.processo} · {e.edital}
                                      </span>
                                      <span className="block text-xs text-slate-500">
                                        {dataBR(e.data || '')} · {e.objeto.slice(0, 120)}
                                        {e.objeto.length > 120 ? '…' : ''}
                                      </span>
                                    </span>
                                    <span className="tabular-nums whitespace-nowrap text-slate-700">
                                      {moeda(e.estimado)} → <strong className="text-[#0F2053]">{moeda(e.ganho)}</strong>
                                    </span>
                                    <Desconto d={e.desconto} />
                                    {comLucro && <Lucro l={e} />}
                                    <button
                                      type="button"
                                      onClick={() => verItens(e.chave)}
                                      className="text-sm font-semibold text-[#0369B3] underline cursor-pointer"
                                    >
                                      Ver os itens
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl bg-white border border-slate-200">
            <div className="p-4 sm:p-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#0F2053]">Por edital</h3>
                <p className="text-sm text-slate-500">Cada licitação ganha: o preço inicial dos lotes da Ágil, o valor ganho e o desconto.</p>
              </div>
              <Seletor
                rotulo="Ordenar"
                valor={ordemEditais}
                mudar={setOrdemEditais}
                opcoes={[
                  ['margem', 'Menor desconto primeiro'],
                  ['desconto', 'Maior desconto primeiro'],
                  ...ordensDeLucro,
                  ['valor', 'Maior valor ganho'],
                  ['mais', 'Mais recentes'],
                ]}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-sm">
                <thead>
                  <tr className="text-left text-slate-500 border-y border-slate-200 bg-slate-50/70">
                    <th className="px-3 py-2.5">Órgão e processo</th>
                    <th className="px-3 py-2.5">Homologação</th>
                    <th className="px-3 py-2.5">Objeto</th>
                    <th className="px-3 py-2.5 text-right">Preço inicial</th>
                    <th className="px-3 py-2.5 text-right">Ganho</th>
                    <th className="px-3 py-2.5 text-right">Desconto</th>
                    {comLucro && <th className="px-3 py-2.5 text-right">Lucro previsto</th>}
                  </tr>
                </thead>
                <tbody>
                  {(todosEditais ? editais : editais.slice(0, 25)).map((e) => (
                    <tr key={e.chave} className="border-b border-slate-100 align-top hover:bg-slate-50">
                      <td className="px-3 py-2.5 min-w-[15rem]">
                        <span className="block text-slate-800">{e.orgao}</span>
                        <button type="button" onClick={() => verItens(e.chave)} className="text-xs font-semibold text-[#0369B3] underline cursor-pointer">
                          Processo {e.processo} · {e.edital}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{dataBR(e.data || '') || '—'}</td>
                      <td className="px-3 py-2.5 min-w-[16rem] text-slate-600">
                        {e.objeto.slice(0, 110)}
                        {e.objeto.length > 110 ? '…' : ''}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{moeda(e.estimado)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[#0F2053]">{moeda(e.ganho)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <Desconto d={e.desconto} />
                      </td>
                      {comLucro && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <Lucro l={e} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {editais.length > 25 && (
              <div className="p-3 text-center">
                <button type="button" onClick={() => setTodosEditais(!todosEditais)} className="text-sm font-semibold text-[#0369B3] underline cursor-pointer">
                  {todosEditais ? 'Mostrar só os 25 primeiros' : `Mostrar os ${editais.length} editais`}
                </button>
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white border border-slate-200">
            <div className="p-4 sm:p-5">
              <h3 className="text-lg font-bold text-[#0F2053]">Por tipo de produto e por item</h3>
              <p className="text-sm text-slate-500">
                O preço inicial de cada item vem do PNCP (o órgão publica o valor estimado de cada item). O tipo de produto sai da descrição do item, de forma
                automática.
                {baseItens.length > 0 && (
                  <>
                    {' '}
                    Com o estimado do PNCP: {baseItens.length.toLocaleString('pt-BR')} de{' '}
                    {processos.reduce((s, p) => s + (p.situacao === 'homologado' ? p.itens.length : 0), 0)} itens ganhos.
                  </>
                )}
              </p>
            </div>
            {!baseItens.length ? (
              <p className="px-5 pb-5 text-slate-600">
                O preço estimado de cada item ainda não chegou: ele é buscado no PNCP na leitura da pasta e aparece aqui depois da próxima leitura.
              </p>
            ) : !itens.length ? (
              <p className="px-5 pb-5 text-slate-600">Nenhum item com preço estimado nesse filtro.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[44rem] text-sm">
                    <thead>
                      <tr className="text-left text-slate-500 border-y border-slate-200 bg-slate-50/70">
                        <th className="px-3 py-2.5">Tipo de produto</th>
                        <th className="px-3 py-2.5 text-right">Itens</th>
                        <th className="px-3 py-2.5 text-right">Preço inicial</th>
                        <th className="px-3 py-2.5 text-right">Ganho</th>
                        <th className="px-3 py-2.5 text-right">Desconto médio</th>
                        {comLucro && <th className="px-3 py-2.5 text-right">Lucro previsto</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {categorias.map((c) => (
                        <tr key={c.nome} className="border-b border-slate-100">
                          <td className="px-3 py-2.5 font-semibold text-slate-800">{c.nome}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{c.itens}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{moeda(c.estimado)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[#0F2053]">{moeda(c.ganho)}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <Desconto d={c.desconto} />
                          </td>
                          {comLucro && (
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <Lucro l={c} />
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-4 sm:p-5 flex flex-col md:flex-row gap-3 md:items-center">
                  <Busca valor={buscaItem} mudar={setBuscaItem} rotulo="Procurar item (ex.: papel a4, hd externo)" />
                  <Seletor
                    rotulo="Ordenar"
                    valor={ordemItens}
                    mudar={setOrdemItens}
                    opcoes={[['margem', 'Menor desconto primeiro'], ['desconto', 'Maior desconto primeiro'], ...ordensDeLucro, ['valor', 'Maior valor ganho']]}
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[56rem] text-sm">
                    <thead>
                      <tr className="text-left text-slate-500 border-y border-slate-200 bg-slate-50/70">
                        <th className="px-3 py-2.5">Item</th>
                        <th className="px-3 py-2.5 text-right">Quantidade</th>
                        <th className="px-3 py-2.5 text-right">Preço inicial (un.)</th>
                        <th className="px-3 py-2.5 text-right">Ganho (un.)</th>
                        <th className="px-3 py-2.5 text-right">Desconto</th>
                        {comLucro && <th className="px-3 py-2.5 text-right">Lucro previsto</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(todosItens ? itensVistos : itensVistos.slice(0, 30)).map((i) => (
                        <tr key={`${i.chave}|${i.lote}`} className="border-b border-slate-100 align-top hover:bg-slate-50">
                          <td className="px-3 py-2.5 min-w-[20rem]">
                            <span className="block text-slate-800">{i.descricao.length > 140 ? `${i.descricao.slice(0, 140)}…` : i.descricao}</span>
                            <span className="block text-xs text-slate-500">
                              {i.orgao} · processo {i.processo} · lote {i.lote} · {i.categoria}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                            {qtd(i.quantidade)} {i.medida}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{precoUnit(i.estimadoUnitario)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[#0F2053]">{precoUnit(i.unitario)}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <Desconto d={i.desconto} />
                          </td>
                          {comLucro && (
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <Lucro l={i} semItens />
                            </td>
                          )}
                        </tr>
                      ))}
                      {!itensVistos.length && (
                        <tr>
                          <td colSpan={6} className="p-5 text-center text-slate-600">
                            Nenhum item com essas palavras.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {itensVistos.length > 30 && (
                  <div className="p-3 text-center">
                    <button type="button" onClick={() => setTodosItens(!todosItens)} className="text-sm font-semibold text-[#0369B3] underline cursor-pointer">
                      {todosItens ? 'Mostrar só os 30 primeiros' : `Mostrar os ${itensVistos.length} itens`}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          <p className="text-sm text-slate-500">
            Cores do desconto: <span className="font-semibold text-emerald-700">verde</span> até 10% abaixo do preço inicial (melhor margem) ·{' '}
            <span className="font-semibold text-sky-700">azul</span> de 10% a 30% · <span className="font-semibold text-amber-800">amarelo</span> de 30% a 50% ·{' '}
            <span className="font-semibold text-orange-700">laranja</span> mais de 50%. Um desconto grande nem sempre é prejuízo: às vezes o órgão estimou alto.
            {comLucro && ' Por isso vale olhar o lucro previsto ao lado.'}
          </p>
        </>
      )}
    </div>
  );
}
