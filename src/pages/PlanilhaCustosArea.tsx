// Planilha de custos (/privado/#planilha-de-custos): importa o termo de referência (PDF, Word ou Excel), mostra os
// itens para conferir e gera a planilha de custos no molde da Ágil (link do produto, valor de compra e as contas),
// com o número do pregão no nome. A planilha vai para o Google Drive (PLANILHAS PARA LICITAÇÕES › cloud, pelo login
// Google de quem tem acesso à pasta) ou sai em Excel. O termo é lido no próprio navegador: nada é enviado ao site.
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Container, Icon } from '../components/ui.tsx';
import { PASTA_COTACOES_NOME, PASTA_PLANILHAS_ID } from '../data/privadoConfig.ts';
import { indexar, pesquisaRecente } from '../lib/privado/baseCustos.js';
import { carregarBase, type Cotacao } from '../lib/privado/cotacao.ts';
import { conectado, enviarComoPlanilhaGoogle, pastaFilha } from '../lib/privado/drive.ts';
import { garantirGoogle } from '../lib/privado/googleLogin.ts';
import { lerTermo, type DadosPregao, type ItemTermo } from '../lib/privado/lerTermo.ts';
import { criarPlanilhaCustos, nomePlanilha } from '../lib/privado/planilhaCustos.js';
import { avisosDosItens, numBr } from '../lib/privado/termoItens.js';

/** Cotação já pesquisada, com o critério da escolha ("mesma descrição"...) */
type Pesquisa = Cotacao & { criterio?: string };

interface Linha extends ItemTermo {
  id: number;
  /** pesquisa que entra na planilha (link, marca e valor de compra) */
  base: Pesquisa | null;
  /** pesquisa parecida, para a pessoa decidir */
  sugestao: Pesquisa | null;
}

const moeda = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const numTexto = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }));
const botao = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const card = 'p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm';
const campo = 'w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-[#0478CA] outline-none text-[15px] bg-white';
const celula = 'w-full px-2 py-1 rounded-md border border-slate-200 focus:border-[#0478CA] outline-none text-sm bg-white';
const VAZIO: DadosPregao = { orgao: '', pregao: '', processo: '', data: '' };

/** Nome curto do produto (antes do primeiro " - " ou ":"), para procurar nas cotações antigas. */
const nomeCurto = (d: string) => d.split(/\s[-–—]\s|:\s/)[0].slice(0, 80);

let proximoId = 1;
const comId = (it: ItemTermo): Linha => ({ ...it, id: proximoId++, base: null, sugestao: null });
const dataBr = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? iso.slice(0, 10).split('-').reverse().join('/') : '');

// O que já foi pesquisado: as planilhas de cotação da pasta, lidas uma vez e guardadas nesta aba por 15 minutos
// (são uns 10 termos por semana: o próximo termo não relê a pasta inteira).
let baseLida: { quando: number; idx: any[]; planilhas: number } | null = null;
async function obterBase(progresso: (etapa: string) => void) {
  if (baseLida && Date.now() - baseLida.quando < 15 * 60_000) return baseLida;
  const b = await carregarBase(PASTA_PLANILHAS_ID, (etapa, feito, total) => progresso(total ? `${etapa} (${feito} de ${total})` : etapa));
  baseLida = { quando: Date.now(), idx: indexar(b.itens), planilhas: b.planilhas };
  return baseLida;
}

/** A pesquisa mais recente de cada item (as que batem entram na planilha; as parecidas ficam para decidir). */
function comPesquisas(lista: Linha[], b: { idx: any[]; planilhas: number }) {
  let usados = 0;
  let parecidos = 0;
  const nova = lista.map((it) => {
    const r = pesquisaRecente(
      {
        numero: it.numero,
        produto: nomeCurto(it.descricao),
        especificacao: it.descricao,
        descricao: it.descricao,
        unidade: it.unidade,
        quantidade: it.quantidade,
        valorTermo: it.valorUnit,
      },
      b.idx,
    ) as { melhor: Pesquisa | null; confiavel: boolean; alternativas: Pesquisa[] };
    const usar = r.confiavel ? r.melhor : null;
    const sugestao = usar ? null : r.melhor || r.alternativas[0] || null;
    if (usar) usados++;
    else if (sugestao) parecidos++;
    return { ...it, base: usar, sugestao };
  });
  return { nova, resumo: { planilhas: b.planilhas, usados, parecidos } };
}

export default function PlanilhaCustosArea() {
  const entrada = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState('');
  const [lendo, setLendo] = useState('');
  const [erro, setErro] = useState('');
  const [lido, setLido] = useState<{ origem: string; onde: string; achados: number } | null>(null);
  const [avisosLeitura, setAvisosLeitura] = useState<string[]>([]);
  const [itens, setItens] = useState<Linha[]>([]);
  const [dados, setDados] = useState<DadosPregao>(VAZIO);
  const [nomeLivre, setNomeLivre] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const [base, setBase] = useState<{ planilhas: number; usados: number; parecidos: number } | null>(null);
  const [criado, setCriado] = useState<{ nome: string; link: string } | null>(null);
  const [aviso, setAviso] = useState('');

  const nomeSugerido = nomePlanilha(dados);
  const nome = (nomeLivre ?? nomeSugerido).trim();
  const total = useMemo(() => itens.reduce((s, it) => s + (it.valorUnit != null && it.quantidade != null ? it.valorUnit * it.quantidade : 0), 0), [itens]);
  const avisos = useMemo(() => (itens.length ? avisosDosItens(itens) : []), [itens]);
  const lotes = useMemo(() => new Set(itens.map((i) => i.lote).filter(Boolean)).size, [itens]);

  const importar = async (f: File) => {
    setErro('');
    setAviso('');
    setCriado(null);
    setBase(null);
    setArquivo(f.name);
    setLendo('Abrindo o arquivo');
    try {
      const r = await lerTermo(f, setLendo);
      const lista = r.itens.map(comId);
      setItens(lista);
      setAvisosLeitura(r.avisos.filter((a) => /escaneado/.test(a)));
      setLido({ origem: r.origem, onde: r.onde, achados: r.itens.length });
      // o que veio do termo preenche o que ainda está vazio
      setDados((d) => ({
        orgao: d.orgao || r.dados.orgao,
        pregao: d.pregao || r.dados.pregao,
        processo: d.processo || r.dados.processo,
        data: d.data || r.dados.data,
      }));
      setLendo('');
      // Google já conectado nesta aba: puxa sozinho o que você já pesquisou (sem abrir janela de login)
      if (lista.length && conectado()) {
        try {
          await puxarPesquisas(lista);
        } catch {
          /* segue sem: o botão "Puxar o que já pesquisei" tenta de novo */
        } finally {
          setOcupado('');
        }
      }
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
    setNomeLivre(null);
    setCriado(null);
    setBase(null);
    setErro('');
    setAviso('');
    if (entrada.current) entrada.current.value = '';
  };

  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setArrastando(false);
    const f = e.dataTransfer.files?.[0];
    if (f) importar(f);
  };

  const mudar = (id: number, campo: keyof Linha, valor: string) =>
    setItens((xs) =>
      xs.map((it) => {
        if (it.id !== id) return it;
        if (campo === 'quantidade' || campo === 'valorUnit') return { ...it, [campo]: numBr(valor) };
        return { ...it, [campo]: valor };
      }),
    );
  const remover = (id: number) => setItens((xs) => xs.filter((it) => it.id !== id));
  const adicionar = () => {
    const ult = itens[itens.length - 1];
    const n = ult && /^\d+$/.test(ult.numero) ? String(Number(ult.numero) + 1) : String(itens.length + 1);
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
      setAviso('Importe o termo (ou adicione os itens) antes de gerar a planilha.');
      return false;
    }
    if (!dados.pregao.trim()) {
      setAviso('Informe o número do pregão: ele vai no nome da planilha.');
      return false;
    }
    setAviso('');
    return true;
  };

  const baixarExcel = async () => {
    if (!pronto()) return;
    let lista = itens;
    if (!base && conectado()) {
      try {
        lista = await puxarPesquisas(itens);
      } catch {
        /* sem as pesquisas: a planilha sai só com o termo */
      } finally {
        setOcupado('');
      }
    }
    const bytes = criarPlanilhaCustos({ ...dados, itens: linhasDaPlanilha(lista) }) as Uint8Array;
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
    setErro('');
    setOcupado('Entrando no Google');
    try {
      await garantirGoogle();
      // ainda não puxou o que já foi pesquisado: puxa agora, no mesmo clique
      let lista = itens;
      if (!base) {
        try {
          lista = await puxarPesquisas(itens);
        } catch {
          /* sem as pesquisas: a planilha sai só com o termo */
        }
      }
      setOcupado(`Abrindo a pasta "${PASTA_COTACOES_NOME}"`);
      const pasta = await pastaFilha(PASTA_COTACOES_NOME, PASTA_PLANILHAS_ID);
      setOcupado('Criando a planilha no Google Drive');
      const bytes = criarPlanilhaCustos({ ...dados, itens: linhasDaPlanilha(lista) }) as Uint8Array;
      const f = await enviarComoPlanilhaGoogle({
        nome,
        pai: pasta.id,
        bytes,
        propriedades: {
          agilcm_tipo: 'planilha-de-custos',
          agilcm_pregao: dados.pregao.trim().slice(0, 30),
          agilcm_processo: dados.processo.trim().slice(0, 30),
          agilcm_orgao: dados.orgao.trim().slice(0, 90),
        },
        descricao: `Planilha de custos do Pregão ${dados.pregao.trim()}${dados.orgao ? ` · ${dados.orgao.trim()}` : ''}, gerada no site a partir do termo de referência.`,
      });
      setCriado({ nome, link: f.webViewLink || `https://docs.google.com/spreadsheets/d/${f.id}/edit` });
    } catch (e) {
      setErro(`Não consegui criar a planilha no Google Drive: ${(e as Error).message}`);
    } finally {
      setOcupado('');
    }
  };

  /** Procura o que já foi pesquisado para a lista e devolve a lista com as pesquisas (as edições feitas enquanto lia ficam). */
  const puxarPesquisas = async (lista: Linha[]): Promise<Linha[]> => {
    if (!lista.length) return lista;
    if (!conectado()) {
      setOcupado('Entrando no Google');
      await garantirGoogle();
    }
    setOcupado('Lendo o que você já pesquisou');
    const b = await obterBase(setOcupado);
    const { nova, resumo } = comPesquisas(lista, b);
    const porId = new Map(nova.map((n) => [n.id, n]));
    setItens((xs) => xs.map((x) => (porId.has(x.id) ? { ...x, base: porId.get(x.id)!.base, sugestao: porId.get(x.id)!.sugestao } : x)));
    setBase(resumo);
    return nova;
  };

  const puxarAgora = async () => {
    setErro('');
    try {
      await puxarPesquisas(itens);
    } catch (e) {
      setErro(`Não consegui ler o que você já pesquisou: ${(e as Error).message}`);
    } finally {
      setOcupado('');
    }
  };

  const proximo = () => {
    recomecar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => entrada.current?.click(), 300);
  };

  return (
    <div className="py-8 sm:py-12">
      <Container className="!max-w-[90rem]">
        <h1 className="text-2xl sm:text-3xl font-bold font-display text-[#0F2053]">Planilha de custos</h1>
        <p className="mt-1 text-[15px] text-slate-600 max-w-4xl">
          Importe o termo de referência (PDF, Word ou Excel): os itens viram a planilha de custos no molde das suas cotações, com as colunas para o link do
          produto e o valor de compra e as contas de custo, imposto, lance e lucro. O nome da planilha leva o número do pregão. O arquivo é lido aqui no
          navegador: nada é enviado para o site.
        </p>

        {/* 1. termo */}
        <section className={`${card} mt-6`} aria-labelledby="t-termo">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="t-termo" className="text-lg font-bold text-[#0F2053]">
              1. Termo de referência
            </h2>
            {(arquivo || itens.length > 0) && (
              <button type="button" onClick={recomecar} className={`${botao} border-2 border-slate-200 text-slate-700 hover:border-[#0478CA] text-sm py-2`}>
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
            className={`mt-4 p-5 sm:p-6 rounded-2xl border-2 border-dashed text-center ${arrastando ? 'border-[#0478CA] bg-sky-50' : 'border-slate-300 bg-slate-50'}`}
          >
            <Icon name="doc" className="w-8 h-8 mx-auto text-[#0478CA]" />
            <p className="mt-2 text-[15px] text-slate-700">
              Arraste o termo aqui ou{' '}
              <button type="button" onClick={() => entrada.current?.click()} className="font-bold text-[#0369B3] underline cursor-pointer">
                escolha o arquivo
              </button>
            </p>
            <p className="mt-1 text-sm text-slate-500">
              PDF (com texto, não escaneado), Word (.docx) ou Excel (.xlsx, .csv). Pode ser o edital inteiro, com o termo anexo.
            </p>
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
                <p className="text-slate-700">
                  <strong className="text-[#0F2053]">{arquivo}</strong>: li <strong>{lido.achados.toLocaleString('pt-BR')}</strong>{' '}
                  {lido.achados === 1 ? 'item' : 'itens'}
                  {lotes > 1 ? ` em ${lotes} lotes` : ''} ({[lido.origem, lido.onde].filter(Boolean).join(', ')}). Confira a tabela abaixo antes de gerar.
                </p>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <p className="font-bold">Não achei a tabela de itens em {arquivo}.</p>
                  <p className="mt-1 text-sm">
                    O termo de referência às vezes vem num anexo separado do edital, ou a tabela está como imagem. Tente o anexo do termo (no portal ou no
                    PNCP), a planilha de itens do sistema (Excel) ou adicione os itens à mão.
                  </p>
                  <button type="button" onClick={adicionar} className={`${botao} mt-3 bg-white border-2 border-amber-300 text-amber-900 text-sm py-2`}>
                    Adicionar itens à mão
                  </button>
                </div>
              )}
              {ocupado && (
                <p className="mt-2 text-sm text-slate-600 animate-pulse" aria-live="polite">
                  {ocupado}…
                </p>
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
            2. Dados do pregão
          </h2>
          <p className="mt-1 text-sm text-slate-500">O que deu para achar no termo já vem preenchido; confira.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-sm font-bold text-slate-700 lg:col-span-2">
              Órgão
              <input
                className={`${campo} mt-1 font-normal`}
                value={dados.orgao}
                onChange={(e) => setDados({ ...dados, orgao: e.target.value })}
                placeholder="Prefeitura Municipal de …"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              Nº do pregão <span className="text-red-700">*</span>
              <input
                className={`${campo} mt-1 font-normal`}
                value={dados.pregao}
                onChange={(e) => setDados({ ...dados, pregao: e.target.value })}
                placeholder="18/2026"
                aria-required="true"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              Processo
              <input
                className={`${campo} mt-1 font-normal`}
                value={dados.processo}
                onChange={(e) => setDados({ ...dados, processo: e.target.value })}
                placeholder="45/2026"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              Data da disputa
              <input type="date" className={`${campo} mt-1 font-normal`} value={dados.data} onChange={(e) => setDados({ ...dados, data: e.target.value })} />
            </label>
            <label className="block text-sm font-bold text-slate-700 sm:col-span-2 lg:col-span-3">
              Nome da planilha
              <input
                className={`${campo} mt-1 font-normal`}
                value={nomeLivre ?? nomeSugerido}
                onChange={(e) => setNomeLivre(e.target.value)}
                placeholder="Pregão 18-2026 - Rodeiro"
              />
              {nomeLivre != null && nomeLivre !== nomeSugerido && (
                <button type="button" onClick={() => setNomeLivre(null)} className="mt-1 text-xs font-bold text-[#0369B3] underline cursor-pointer">
                  Voltar ao nome automático ({nomeSugerido || 'falta o pregão'})
                </button>
              )}
            </label>
          </div>
        </section>

        {/* 3. itens */}
        {itens.length > 0 && (
          <section className={`${card} mt-5`} aria-labelledby="t-itens">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="t-itens" className="text-lg font-bold text-[#0F2053]">
                3. Itens ({itens.length.toLocaleString('pt-BR')})
              </h2>
              <p className="text-[15px] text-slate-700">
                Valor estimado no termo: <strong className="text-[#0F2053]">{moeda(total)}</strong>
              </p>
            </div>
            <p className="mt-1 text-sm text-slate-500">Dá para corrigir qualquer campo, apagar linhas que não são itens e adicionar o que faltou.</p>
            {avisos.length > 0 && (
              <ul className="mt-3 space-y-1">
                {avisos.map((a) => (
                  <li key={a} className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                    {a}
                  </li>
                ))}
              </ul>
            )}
            {/* relative: o texto só para leitor de tela (sr-only) não vaza da rolagem e alarga a página no celular */}
            <div className="mt-4 overflow-x-auto relative">
              <table className="w-full min-w-[980px] text-sm border-collapse">
                <thead>
                  <tr className="text-left text-slate-600 border-b-2 border-slate-200">
                    <th className="py-2 pr-2 w-16">Lote</th>
                    <th className="py-2 pr-2 w-16">Item</th>
                    <th className="py-2 pr-2">Descrição</th>
                    <th className="py-2 pr-2 w-24">Unid.</th>
                    <th className="py-2 pr-2 w-24">Qtd.</th>
                    <th className="py-2 pr-2 w-28">Valor ref. (un.)</th>
                    <th className="py-2 pr-2 w-28 text-right">Total</th>
                    <th className="py-2 pr-2 w-36">Marca de ref.</th>
                    <th className="py-2 w-10">
                      <span className="sr-only">Apagar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((it) => (
                    <tr key={it.id} className="border-b border-slate-100 align-top">
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label={`Lote do item ${it.numero}`}
                          className={celula}
                          value={it.lote}
                          onChange={(e) => mudar(it.id, 'lote', e.target.value)}
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input aria-label="Número do item" className={celula} value={it.numero} onChange={(e) => mudar(it.id, 'numero', e.target.value)} />
                      </td>
                      <td className="py-1.5 pr-2">
                        <textarea
                          aria-label={`Descrição do item ${it.numero}`}
                          className={`${celula} resize-y min-h-[2.4rem]`}
                          rows={it.descricao.length > 160 ? 3 : 2}
                          value={it.descricao}
                          onChange={(e) => mudar(it.id, 'descricao', e.target.value)}
                        />
                        {it.base && (
                          <p className="mt-1 text-xs text-emerald-800">
                            Você já pesquisou{it.base.criterio === 'mesma descrição' ? ' (mesma descrição)' : ''}: {moeda(it.base.compra)}
                            {it.base.marca ? ` · ${it.base.marca}` : ''} ·{' '}
                            {it.base.link ? (
                              <a href={it.base.link} target="_blank" rel="noopener noreferrer" className="underline">
                                link
                              </a>
                            ) : (
                              'sem link'
                            )}{' '}
                            ({it.base.arquivo}
                            {dataBr(it.base.modificado) ? `, ${dataBr(it.base.modificado)}` : ''}){' '}
                            <button
                              type="button"
                              onClick={() => setItens((xs) => xs.map((x) => (x.id === it.id ? { ...x, base: null, sugestao: it.base } : x)))}
                              className="font-bold underline cursor-pointer"
                            >
                              não usar
                            </button>
                          </p>
                        )}
                        {!it.base && it.sugestao && (
                          <p className="mt-1 text-xs text-slate-600">
                            Parecido no que você já pesquisou: {it.sugestao.descricao.slice(0, 90)} · {moeda(it.sugestao.compra)} ({it.sugestao.arquivo}
                            {dataBr(it.sugestao.modificado) ? `, ${dataBr(it.sugestao.modificado)}` : ''}){' '}
                            <button
                              type="button"
                              onClick={() => setItens((xs) => xs.map((x) => (x.id === it.id ? { ...x, base: it.sugestao, sugestao: null } : x)))}
                              className="font-bold text-[#0369B3] underline cursor-pointer"
                            >
                              usar
                            </button>
                          </p>
                        )}
                      </td>
                      <td className="py-1.5 pr-2">
                        <input aria-label="Unidade" className={celula} value={it.unidade} onChange={(e) => mudar(it.id, 'unidade', e.target.value)} />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label="Quantidade"
                          inputMode="decimal"
                          className={`${celula} tabular-nums ${it.quantidade == null ? 'border-amber-400 bg-amber-50' : ''}`}
                          defaultValue={numTexto(it.quantidade)}
                          onBlur={(e) => mudar(it.id, 'quantidade', e.target.value)}
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label="Valor de referência unitário"
                          inputMode="decimal"
                          className={`${celula} tabular-nums`}
                          defaultValue={numTexto(it.valorUnit)}
                          onBlur={(e) => mudar(it.id, 'valorUnit', e.target.value)}
                        />
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-slate-700">
                        {it.valorUnit != null && it.quantidade != null ? moeda(it.valorUnit * it.quantidade) : '—'}
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label="Marca de referência"
                          className={celula}
                          value={it.marcaRef}
                          onChange={(e) => mudar(it.id, 'marcaRef', e.target.value)}
                        />
                      </td>
                      <td className="py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => remover(it.id)}
                          aria-label={`Apagar o item ${it.numero}`}
                          title="Apagar esta linha"
                          className="w-8 h-8 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer text-lg leading-none"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={adicionar} className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA] text-sm py-2`}>
                Adicionar item
              </button>
              <button
                type="button"
                onClick={puxarAgora}
                disabled={!!ocupado}
                className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA] text-sm py-2`}
                title="Procura cada item nas suas planilhas de cotação (pasta PLANILHAS PARA LICITAÇÕES) e traz link, marca e valor de compra da pesquisa mais recente"
              >
                <Icon name="search" className="w-4 h-4" />
                {base ? 'Procurar de novo no que já pesquisei' : 'Puxar o que já pesquisei'}
              </button>
            </div>
            {base && (
              <p className="mt-2 text-sm text-slate-600" aria-live="polite">
                Procurei nas suas {base.planilhas.toLocaleString('pt-BR')} planilhas de cotação. Já vêm com link, marca e valor de compra da pesquisa mais
                recente:{' '}
                <strong>
                  {base.usados.toLocaleString('pt-BR')} de {itens.length.toLocaleString('pt-BR')}
                </strong>{' '}
                {itens.length === 1 ? 'item' : 'itens'}. Parecidos, para você decidir: {base.parecidos.toLocaleString('pt-BR')}.
              </p>
            )}
            {!base && !ocupado && (
              <p className="mt-2 p-3 rounded-xl bg-sky-50 border border-sky-200 text-sm text-slate-700">
                Clique em <strong>Puxar o que já pesquisei</strong> (ou direto em Criar Planilha Google, que puxa sozinho): os itens que você já cotou vêm com o
                link, a marca e o valor de compra da pesquisa mais recente.
              </p>
            )}
          </section>
        )}

        {/* 4. gerar */}
        <section className={`${card} mt-5`} aria-labelledby="t-gerar">
          <h2 id="t-gerar" className="text-lg font-bold text-[#0F2053]">
            4. Gerar a planilha
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-4xl">
            A Planilha Google vai para a pasta <strong>PLANILHAS PARA LICITAÇÕES › {PASTA_COTACOES_NOME}</strong>, junto das suas cotações, e entra na busca das
            cotações antigas das próximas licitações. Nela você preenche <strong>Marca</strong>, <strong>referencia</strong> (o link do produto) e{' '}
            <strong>VALOR DE COMPRA</strong>; as contas (despesas, imposto, lance máximo e lucro) já vêm prontas.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={criarGoogle} disabled={!!ocupado} className={`${botao} bg-[#0478CA] hover:bg-[#03609F] text-white`}>
              <Icon name="sheet" className="w-5 h-5" />
              Criar Planilha Google
            </button>
            <button
              type="button"
              onClick={baixarExcel}
              disabled={!!ocupado}
              className={`${botao} border-2 border-slate-200 text-[#0F2053] hover:border-[#0478CA]`}
            >
              Baixar em Excel
            </button>
          </div>
          {nome && itens.length > 0 && <p className="mt-2 text-sm text-slate-500">Nome: {nome}</p>}
          {ocupado && (
            <p className="mt-3 text-[15px] text-slate-600 animate-pulse" aria-live="polite">
              {ocupado}…
            </p>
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
          {criado && (
            <p className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[15px]" aria-live="polite">
              Planilha criada: <strong>{criado.nome}</strong>.{' '}
              <a href={criado.link} target="_blank" rel="noopener noreferrer" className="font-bold underline">
                Abrir no Google Planilhas
              </a>
              . Daqui o site não mexe mais nela, para não apagar o que você digitar.{' '}
              <button type="button" onClick={proximo} className="font-bold underline cursor-pointer">
                Importar o próximo termo
              </button>
            </p>
          )}
        </section>
      </Container>
    </div>
  );
}
