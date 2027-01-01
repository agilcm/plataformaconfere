// Onde comprar: o que foi pesquisado antes da licitação (link do produto, fornecedor, marca e valor de compra) aparece no
// pedido e no item ganho, meses depois. As pesquisas vêm da lista publicada (prospeccao/pesquisas.bin) e do que este
// navegador já leu das planilhas de cotação no Google Drive (src/lib/privado/cotacao.ts). Quem acha a pesquisa de cada
// item e faz as contas é src/lib/privado/ondeComprar.js.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/ui.tsx';
import { PASTA_PLANILHAS_ID } from '../data/privadoConfig.ts';
import { abasGuardadas, carregarPlanilhas, planilhasPublicadas, type AbaPesquisada, type Pesquisa, type PesquisasDados } from '../lib/privado/cotacao.ts';
import type { ErroDrive } from '../lib/privado/drive.ts';
import { garantirGoogle } from '../lib/privado/googleLogin.ts';
import {
  buscaDoProduto,
  comOrigem,
  contaDaCompra,
  indexarPesquisas,
  juntarPesquisas,
  lojaDoLink,
  ordemDaData,
  pesquisaDoItem,
  quandoPesquisou,
  taxasDoPedido,
  textoDaCompra,
  totalDaCompra,
} from '../lib/privado/ondeComprar.js';
import { dataBR } from '../lib/privado/relatorios.js';
import { porcentagem } from '../lib/privado/taxas.js';
import { baixarXlsx } from '../lib/xlsx.js';
import { useClientesCifrados, type EstadoCofre } from './prospeccaoUi.tsx';

export interface PesquisasDaAgil {
  abas: AbaPesquisada[];
  estado: EstadoCofre;
  /** já dá para procurar: a lista abriu (ou não abre) e o que este navegador guardou já foi lido */
  pronto: boolean;
  /** quando as planilhas foram lidas pela última vez */
  lidasEm: string;
  planilhas: number;
  ocupado: string;
  erro: string;
  /**
   * lê no Google Drive só as planilhas que mudaram depois da lista publicada (deNovo: mesmo que tenha lido agora há pouco;
   * semJanela: leitura automática, fora de um clique, que não pode abrir a janela do Google)
   */
  atualizar: (deNovo?: boolean, semJanela?: boolean) => Promise<AbaPesquisada[]>;
  /** as pesquisas prontas para procurar (montadas na primeira busca) */
  indice: () => any[];
}

/** O que a Ágil já pesquisou, com o login do Privado (sem o Google) e, quando a pessoa pede, com o que mudou no Drive. */
export function usePesquisas(): PesquisasDaAgil {
  const { dados, estado } = useClientesCifrados<PesquisasDados>('pesquisas');
  const [locais, setLocais] = useState<AbaPesquisada[] | null>(null);
  const [lidoAgora, setLidoAgora] = useState('');
  const [noDrive, setNoDrive] = useState(0);
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');
  const ultima = useRef<{ quando: number; abas: AbaPesquisada[] } | null>(null);

  // o que este navegador guardou abre com a chave da sessão, que só está certa depois de a lista abrir
  useEffect(() => {
    if (estado === 'abrindo') return;
    let vivo = true;
    abasGuardadas().then((a) => vivo && setLocais((l) => (l ? juntarPesquisas(l, a) : a)));
    return () => {
      vivo = false;
    };
  }, [estado]);

  const abas = useMemo(() => juntarPesquisas(dados?.abas || [], locais || []) as AbaPesquisada[], [dados, locais]);
  const indice = useMemo(() => {
    let pronto: any[] | null = null;
    return () => (pronto ??= indexarPesquisas(abas));
  }, [abas]);

  const atualizar = useCallback(
    async (deNovo = false, semJanela = false) => {
      // o termo seguinte, ou o clique em "criar" logo depois de importar, não lista o Drive de novo
      if (!deNovo && ultima.current && Date.now() - ultima.current.quando < 5 * 60_000) return ultima.current.abas;
      setErro('');
      setOcupado('Entrando no Google');
      try {
        await garantirGoogle({ semJanela });
        const r = await carregarPlanilhas(
          PASTA_PLANILHAS_ID,
          (etapa, feito, total) => setOcupado(total ? `${etapa} (${feito} de ${total})` : etapa),
          planilhasPublicadas(dados),
        );
        const daqui = juntarPesquisas(locais || [], r.abas) as AbaPesquisada[];
        const todas = juntarPesquisas(dados?.abas || [], daqui) as AbaPesquisada[];
        setLocais(daqui);
        setNoDrive(r.planilhas);
        setLidoAgora(new Date().toISOString());
        ultima.current = { quando: Date.now(), abas: todas };
        return todas;
      } catch (e) {
        if (!(semJanela && (e as ErroDrive).status === 401)) setErro((e as Error).message);
        throw e;
      } finally {
        setOcupado('');
      }
    },
    [dados, locais],
  );

  return {
    abas,
    estado,
    pronto: estado !== 'abrindo' && locais != null,
    lidasEm: lidoAgora || dados?.atualizadoEm || '',
    planilhas: Math.max(noDrive, dados?.arquivos?.length || 0),
    ocupado,
    erro,
    atualizar,
    indice,
  };
}

const real = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: v < 1 ? 4 : 2 });
const numero = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const planilhaDe = (q: Pesquisa) => q.arquivo.replace(/\.xlsx?$/i, '').trim();
const link = 'font-bold text-[#0369B3] underline';
const botao = 'inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50';
const primario = `${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`;
const secundario = `${botao} border-2 border-slate-200 bg-white text-[#0F2053] hover:border-[#0478CA]`;

/** "Abrir no Mercado Livre"; link que é de uma busca, não do produto: "Abrir a busca salva (Mercado Livre)" */
export const rotuloDoLink = (q: Pesquisa) => (q.busca ? `Abrir a busca salva (${lojaDoLink(q.link)})` : `Abrir no ${lojaDoLink(q.link)}`);

/** De qual planilha veio, com o link para abrir */
function Origem({ q }: { q: Pesquisa }) {
  const nome = `${planilhaDe(q)}${q.aba && !/^cota/i.test(q.aba) ? ` › ${q.aba}` : ''}`;
  return q.arquivoLink ? (
    <a href={q.arquivoLink} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-[#0369B3]">
      planilha {nome}
    </a>
  ) : (
    <>planilha {nome}</>
  );
}

/** Uma linha, para as tabelas: a loja (ou o fornecedor), o valor pesquisado e quando */
export function LinkSalvo({ q }: { q: Pesquisa }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-slate-600">
      <Icon name="cart" className="w-4 h-4 shrink-0 text-emerald-700" />
      {q.link ? (
        <a href={q.link} target="_blank" rel="noopener noreferrer" className="font-bold text-emerald-800 underline" title={q.referencia || undefined}>
          {q.busca ? `Busca salva: ${lojaDoLink(q.link)}` : `Comprar: ${lojaDoLink(q.link)}`}
        </a>
      ) : (
        <strong className="text-slate-700">{q.referencia || (q.marca ? `Marca pesquisada: ${q.marca}` : 'Só o valor de compra')}</strong>
      )}
      <span>
        {q.compra != null && `por ${real(q.compra)}`}
        {q.data && ` ${quandoPesquisou(q, true)}`}
      </span>
    </span>
  );
}

/** Uma linha do pedido, com o item ganho e a pesquisa (src/lib/privado/ondeComprar.js, comprasDoPedido) */
export interface LinhaCompra {
  descricao: string;
  descricaoAta: string;
  quantidade: number | null;
  un: string;
  preco: number | null;
  ligado: boolean;
  pesquisa: Pesquisa | null;
}

/** Outras pesquisas do mesmo item (o anúncio pode ter saído do ar) e, sem nenhuma, as parecidas */
function outrasPesquisas(l: LinhaCompra, indice: () => any[]) {
  const r = pesquisaDoItem(l.descricaoAta, indice()) as { usar: Pesquisa | null; igual: boolean; parecidas: Pesquisa[] };
  const q = l.pesquisa;
  const outra = (x: Pesquisa | null): x is Pesquisa =>
    !!x && !!(x.link || x.referencia) && (!q || (q.link ? x.link !== q.link && !!x.link : !!x.link)) && !(x.arquivo === q?.arquivo && x.aba === q?.aba);
  const mesmas = (r.igual ? [r.usar, ...r.parecidas] : [r.usar]).filter(outra);
  if (mesmas.length || q?.link) return { mesmas: mesmas.slice(0, 2), parecidas: [] as Pesquisa[] };
  return { mesmas, parecidas: r.parecidas.filter(outra).slice(0, 2) };
}

function OutraPesquisa({ q, descricao }: { q: Pesquisa; descricao?: boolean }) {
  return (
    <li>
      {q.link ? (
        <a href={q.link} target="_blank" rel="noopener noreferrer" className={link}>
          {lojaDoLink(q.link)}
        </a>
      ) : (
        <strong>{q.referencia}</strong>
      )}
      {q.compra != null && ` por ${real(q.compra)}${q.un ? `/${q.un}` : ''}`}
      {q.marca && ` · ${q.marca}`}
      {descricao && ` · “${q.descricao.slice(0, 90)}${q.descricao.length > 90 ? '…' : ''}”`}
      <span className="text-slate-500">
        {' '}
        ({planilhaDe(q)}
        {q.data ? `, ${quandoPesquisou(q)}` : ''})
      </span>
    </li>
  );
}

/** Onde comprar um item do pedido */
function OndeComprarItem({ l, pesquisas }: { l: LinhaCompra; pesquisas: PesquisasDaAgil }) {
  const q = l.pesquisa;
  const conta = contaDaCompra(l.preco, q?.compra, q?.taxas);
  const outras = useMemo(() => (pesquisas.pronto ? outrasPesquisas(l, pesquisas.indice) : null), [l, pesquisas.pronto, pesquisas.indice]);
  if (!pesquisas.pronto) return <p className="text-sm text-slate-500 animate-pulse">Procurando o link que você salvou…</p>;
  const procurar = (
    <a
      href={buscaDoProduto({ descricao: l.descricaoAta, marca: q?.marca, modelo: q?.modelo })}
      target="_blank"
      rel="noopener noreferrer"
      className={q?.link ? `${link} text-sm` : secundario}
      title="Abre a busca do produto no Google Shopping"
    >
      {!q?.link && <Icon name="search" className="w-4 h-4" />}
      {q?.link ? 'Procurar outro' : 'Procurar na internet'}
    </a>
  );
  return (
    <div className="space-y-1 text-sm text-slate-700">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {q?.link ? (
          <a href={q.link} target="_blank" rel="noopener noreferrer" className={primario}>
            <Icon name="cart" className="w-4 h-4" />
            {rotuloDoLink(q)}
          </a>
        ) : q ? (
          <span>
            Você não salvou link, mas anotou: <strong className="text-[#0F2053]">{q.referencia || (q.marca ? `marca ${q.marca}` : 'o valor de compra')}</strong>
          </span>
        ) : (
          <span className="font-semibold text-amber-900">{l.ligado ? 'Sem pesquisa salva para este item' : 'Não achei de qual ata é este item'}</span>
        )}
        {procurar}
      </div>
      {q && (
        <p>
          {[q.marca, q.modelo, q.link ? q.referencia : ''].filter(Boolean).join(' · ')}
          {(q.marca || q.modelo || (q.link && q.referencia)) && ' · '}
          {q.compra != null ? (
            <>
              pesquisado por <strong>{real(q.compra)}</strong>
            </>
          ) : (
            'sem valor de compra anotado'
          )}
          {q.data && ` ${quandoPesquisou(q, true)}`}
          <span className="text-slate-500">
            {' · '}
            <Origem q={q} />
          </span>
        </p>
      )}
      {conta && (
        <p>
          Pague até <strong className="text-emerald-800">{real(conta.ate)}</strong> cada para lucrar {porcentagem(conta.taxas.lucro)}
          <span className="text-slate-500"> (acima de {real(conta.empata)} dá prejuízo)</span>
          {q?.compra != null && l.quantidade != null && l.quantidade !== 1 && (
            <>
              {' · '}comprar {numero(l.quantidade)} sai por <strong>{real(q.compra * l.quantidade)}</strong>
            </>
          )}
        </p>
      )}
      {outras && outras.mesmas.length > 0 && (
        <div className="text-[13px]">
          <span className="text-slate-600">
            {q?.link ? 'Você também pesquisou o mesmo item em outro pregão:' : 'O mesmo item, pesquisado em outro pregão:'}
          </span>
          <ul className="list-disc pl-5">
            {outras.mesmas.map((x) => (
              <OutraPesquisa key={`${x.arquivo}${x.aba}${x.linha}`} q={x} />
            ))}
          </ul>
        </div>
      )}
      {outras && outras.parecidas.length > 0 && (
        <div className="text-[13px]">
          <span className="text-slate-600">Parecido no que você já pesquisou (confira se serve):</span>
          <ul className="list-disc pl-5">
            {outras.parecidas.map((x) => (
              <OutraPesquisa key={`${x.arquivo}${x.aba}${x.linha}`} q={x} descricao />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** A lista de compras em Excel, com os links */
function baixarLista(titulo: string, linhas: LinhaCompra[]) {
  const comuns = taxasDoPedido(linhas);
  baixarXlsx(
    `lista de compras - ${titulo}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w .-]+/g, '-')
      .slice(0, 90) + '.xlsx',
    [
      {
        nome: 'Comprar',
        colunas: [
          { titulo: 'Item', largura: 60 },
          { titulo: 'Quantidade', largura: 12, tipo: 'numero' },
          { titulo: 'Unidade', largura: 10 },
          { titulo: 'Marca', largura: 18 },
          { titulo: 'Modelo', largura: 18 },
          { titulo: 'Onde comprar', largura: 26 },
          { titulo: 'Fornecedor ou referência', largura: 26 },
          { titulo: 'Valor pesquisado', largura: 16, tipo: 'moeda' },
          { titulo: 'Pesquisado em', largura: 14 },
          { titulo: comuns ? `Pagar até (lucro de ${porcentagem(comuns.lucro)})` : 'Pagar até (com o lucro da planilha)', largura: 16, tipo: 'moeda' },
          { titulo: 'Acima disso dá prejuízo', largura: 16, tipo: 'moeda' },
          { titulo: 'Total da compra', largura: 16, tipo: 'moeda' },
          { titulo: 'Preço ganho', largura: 14, tipo: 'moeda' },
          { titulo: 'Planilha da pesquisa', largura: 40 },
        ],
        linhas: linhas.map((l) => {
          const q = l.pesquisa;
          const c = contaDaCompra(l.preco, q?.compra, q?.taxas);
          return [
            l.descricao,
            l.quantidade,
            l.un,
            q?.marca || '',
            q?.modelo || '',
            q?.link ? { link: q.link, texto: lojaDoLink(q.link) } : '',
            q?.referencia || '',
            q?.compra ?? null,
            quandoPesquisou(q),
            c?.ate ?? null,
            c?.empata ?? null,
            q?.compra != null && l.quantidade != null ? Math.round(q.compra * l.quantidade * 100) / 100 : null,
            l.preco,
            q ? `${planilhaDe(q)} › ${q.aba}` : '',
          ];
        }),
      },
    ],
  );
}

/** O pedido aberto: cada item com onde comprar, a conta do pedido e a lista de compras para copiar */
export function ComprasDoPedido({
  titulo,
  itens,
  linhas,
  pesquisas,
}: {
  titulo: string;
  itens: { descricao: string; un: string; quantidade: number; unitario: number; total: number; marca?: string }[];
  linhas: LinhaCompra[];
  pesquisas: PesquisasDaAgil;
}) {
  const [copiado, setCopiado] = useState('');
  const t = useMemo(() => totalDaCompra(linhas), [linhas]);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoDaCompra(titulo, linhas));
      setCopiado('Lista copiada: é só colar no WhatsApp ou no e-mail.');
    } catch {
      setCopiado('O navegador não deixou copiar. Use "Baixar em Excel".');
    }
    setTimeout(() => setCopiado(''), 5000);
  };
  return (
    <div>
      <ul className="divide-y divide-slate-200/80 border-y border-slate-200/80">
        {linhas.map((l, k) => {
          const i = itens[k];
          return (
            <li key={k} className="py-3 grid gap-x-6 gap-y-2 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <DescricaoCurta texto={i.descricao} />
                <p className="mt-0.5 text-sm text-slate-700 tabular-nums">
                  <strong className="text-[#0F2053]">
                    {numero(i.quantidade)} {i.un}
                  </strong>{' '}
                  × {real(i.unitario)} = {real(i.total)}
                  {i.marca && <span className="text-slate-500"> · Marca: {i.marca}</span>}
                </p>
              </div>
              <OndeComprarItem l={l} pesquisas={pesquisas} />
            </li>
          );
        })}
      </ul>
      {pesquisas.pronto && t.comLink + t.comValor > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700 max-w-3xl">
            {t.comValor > 0 && (
              <>
                {t.comValor === t.itens ? 'Comprar tudo' : `Comprar ${t.comValor} de ${t.itens} itens`} pelo valor pesquisado: <strong>{real(t.compra)}</strong>
                .{' '}
                {t.taxas
                  ? `Com ${porcentagem(t.taxas.despesas)} de despesas e ${porcentagem(t.taxas.imposto)} de imposto`
                  : 'Com as despesas e o imposto de cada planilha'}
                , {t.lucro >= 0 ? 'sobra' : 'falta'} <strong className={t.lucro >= 0 ? 'text-emerald-800' : 'text-red-700'}>{real(Math.abs(t.lucro))}</strong>
                {t.venda > 0 && ` (${(Math.round((t.lucro / t.venda) * 1000) / 10).toLocaleString('pt-BR')}% da venda)`}.
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copiar} className={secundario}>
              Copiar lista de compras
            </button>
            <button type="button" onClick={() => baixarLista(titulo, linhas)} className={secundario}>
              Baixar em Excel
            </button>
          </div>
        </div>
      )}
      {copiado && (
        <p role="status" className="mt-2 text-sm font-semibold text-emerald-800">
          {copiado}
        </p>
      )}
    </div>
  );
}

function DescricaoCurta({ texto }: { texto: string }) {
  const [aberto, setAberto] = useState(false);
  const longo = texto.length > 180;
  return (
    <p className="text-sm text-slate-800">
      <span className={aberto || !longo ? '' : 'line-clamp-3'}>{texto}</span>
      {longo && (
        <button type="button" onClick={() => setAberto(!aberto)} className="font-bold text-[#0369B3] underline cursor-pointer">
          {aberto ? 'ver menos' : 'ver mais'}
        </button>
      )}
    </p>
  );
}

/** De onde vêm os links e o botão para ler agora o que mudou nas planilhas */
export function FonteDasPesquisas({ p }: { p: PesquisasDaAgil }) {
  if (!p.pronto) return null;
  const itens = p.abas.reduce((s, a) => s + a.itens.length, 0);
  return (
    <p className="mt-2 text-sm text-slate-600">
      {p.ocupado ? (
        <span className="animate-pulse">{p.ocupado}…</span>
      ) : (
        <>
          <Icon name="cart" className="inline w-4 h-4 -mt-0.5 mr-1 text-emerald-700" />
          {itens ? (
            <>
              Onde comprar: os links vêm das suas planilhas de cotação ({p.abas.length.toLocaleString('pt-BR')} pregões pesquisados
              {p.lidasEm && `, lidos em ${dataBR(p.lidasEm, true)}`}).
            </>
          ) : (
            'Onde comprar: os links das suas planilhas de cotação ainda não foram publicados.'
          )}{' '}
          <button type="button" onClick={() => p.atualizar(true).catch(() => {})} className={`${link} cursor-pointer`}>
            Ler agora o que mudou
          </button>
          {p.erro && (
            <span role="alert" className="block text-red-700">
              Não consegui ler as planilhas: {p.erro}
            </span>
          )}
        </>
      )}
    </p>
  );
}

const semAcento = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Procura em todas as planilhas de cotação de uma vez: o link, a marca e quanto custou na época */
export function JaPesquisei({ pesquisas }: { pesquisas: PesquisasDaAgil }) {
  const [busca, setBusca] = useState('');
  const [limite, setLimite] = useState(30);
  const todas = useMemo(
    () =>
      pesquisas.abas.flatMap((a) =>
        a.itens
          .filter((q) => q.link || q.referencia || q.compra != null)
          .map((q) => ({
            q: comOrigem(q, a) as Pesquisa,
            t: semAcento(`${q.descricao} ${q.marca} ${q.modelo} ${q.referencia} ${a.arquivo} ${a.aba}`),
          })),
      ),
    [pesquisas.abas],
  );
  const palavras = semAcento(busca)
    .split(/[^a-z0-9,.]+/)
    .filter((w) => w.length >= 2);
  const achados = useMemo(
    () => (palavras.length ? todas.filter((x) => palavras.every((w) => x.t.includes(w))).sort((a, b) => ordemDaData(b.q).localeCompare(ordemDaData(a.q))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todas, palavras.join(' ')],
  );
  useEffect(() => setLimite(30), [busca]);
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200">
      <h2 className="text-xl font-bold font-display text-[#0F2053]">O que já pesquisei</h2>
      <p className="mt-1 text-[15px] text-slate-600">
        Procura em todas as suas planilhas de cotação de uma vez: o link, a marca e o valor de compra da época. Ex.: <em>fralda geriátrica g</em>,{' '}
        <em>toner 85a</em>, <em>rodeiro cadeira</em>.
      </p>
      <label className="mt-3 relative block max-w-2xl">
        <span className="sr-only">Procurar um item no que já foi pesquisado</span>
        <Icon name="search" className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Produto, marca, cidade ou pregão"
          className="w-full pl-11 pr-4 py-2.5 rounded-xl border border-slate-300 text-base bg-white focus:outline-none focus:border-[#0478CA]"
        />
      </label>
      <FonteDasPesquisas p={pesquisas} />
      {palavras.length > 0 && pesquisas.pronto && (
        <p className="mt-3 text-[15px] font-semibold text-[#0F2053]" role="status">
          {achados.length
            ? `${achados.length.toLocaleString('pt-BR')} ${achados.length === 1 ? 'pesquisa' : 'pesquisas'}, da mais nova para a mais antiga`
            : 'Nada com essas palavras. Tente menos palavras.'}
        </p>
      )}
      {achados.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100">
          {achados.slice(0, limite).map(({ q }) => (
            <li key={`${q.arquivoId}${q.aba}${q.linha}`} className="py-3 grid gap-x-6 gap-y-1.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <DescricaoCurta texto={q.descricao} />
                <p className="mt-0.5 text-sm text-slate-600">
                  {[q.marca && `Marca: ${q.marca}`, q.modelo && `Modelo: ${q.modelo}`, q.referencia].filter(Boolean).join(' · ')}
                  {(q.marca || q.modelo || q.referencia) && ' · '}
                  <span className="text-slate-500">
                    <Origem q={q} />
                    {q.data && `, ${quandoPesquisou(q)}`}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 md:justify-end">
                <strong className="text-[#0F2053] tabular-nums">{q.compra != null ? real(q.compra) : 'sem valor'}</strong>
                {q.link && (
                  <a href={q.link} target="_blank" rel="noopener noreferrer" className={secundario}>
                    <Icon name="cart" className="w-4 h-4" />
                    {rotuloDoLink(q)}
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {achados.length > limite && (
        <button type="button" onClick={() => setLimite((n) => n + 60)} className={`${secundario} mt-3`}>
          Mostrar mais {Math.min(60, achados.length - limite)} de {(achados.length - limite).toLocaleString('pt-BR')}
        </button>
      )}
    </div>
  );
}
