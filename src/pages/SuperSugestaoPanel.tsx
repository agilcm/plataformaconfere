// Super Sugestão (aba AGIL CNAE): editais abertos onde a AGIL já ganhou o mesmo produto ou a mesma categoria.
// Abre já procurando, com o histórico mais recente; mostra primeiro a Zona da Mata e depois o restante de Minas.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/ui.tsx';
import { formatBRL } from '../data/servicesData.ts';
import { baixarHistorico, carregarHistorico, importarHistorico } from '../lib/historicoVitorias.js';
import { guardarItens, itensGuardados } from '../lib/itensCache.ts';
import { fetchItensCompra } from '../lib/pncp.js';
import { callApi } from '../lib/pncpClient.ts';
import { ROUTES } from '../lib/routes.ts';
import { editaisNasCidades, superSugestao } from '../lib/superSugestao.js';
import { csvSuperGoogle, linhasSuperGoogle } from '../lib/superSugestaoGoogle.js';
import { PASTA_PLANILHAS_ID } from '../data/privadoConfig.ts';
import { indexar } from '../lib/privado/baseCustos.js';
import { carregarBase } from '../lib/privado/cotacao.ts';
import { garantirGoogle, lerClientId, prepararGoogle } from '../lib/privado/googleLogin.ts';
import { baixarXlsx } from '../lib/xlsx.js';

type Progresso = (etapa: string, feito: number, total: number) => void;

const NIVEIS = {
  forte: { titulo: 'Mesma cidade, mesmo produto', cor: 'bg-red-100 text-red-800 border-red-200', ponto: 'bg-red-600' },
  media: { titulo: 'Mesma cidade, mesma categoria', cor: 'bg-amber-100 text-amber-900 border-amber-200', ponto: 'bg-amber-500' },
  fraca: { titulo: 'Mesmo produto em outra cidade', cor: 'bg-slate-100 text-slate-700 border-slate-200', ponto: 'bg-slate-400' },
} as const;
type Nivel = keyof typeof NIVEIS;

const dataBR = (s?: string | null) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` às ${m[4]}` : ''}` : 'ver edital';
};
const curto = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const SIT: Record<string, string> = { vigente: 'válido', vencendo: 'vencendo', vencido: 'vencido', 'sem-data': '' };

function motivoTexto(m: any) {
  const onde = m.nivel === 'fraca' ? `${m.orgao}` : `${m.cidade} (${m.orgao})`;
  const proc = `processo ${m.processo}${SIT[m.situacao] ? `, ${SIT[m.situacao]}` : ''}`;
  return m.nivel === 'media' ? `Já ganhamos ${m.porque.toLowerCase()} em ${onde}, ${proc}` : `Já ganhamos "${m.porque}" em ${onde}, ${proc}`;
}

const ORIGEM: Record<string, string> = {
  privado: 'leitura da pasta do Privado',
  navegador: 'guardado neste navegador',
  sistema: 'histórico do sistema',
  importado: 'cache importado',
};

export default function SuperSugestaoPanel({
  obterEditais,
  obterEditaisZM,
  onClose,
}: {
  /** editais abertos de Minas Gerais inteira */
  obterEditais: (p: Progresso) => Promise<any[]>;
  /** editais abertos da Zona da Mata (rápido: filtro de municípios do PNCP) */
  obterEditaisZM: (p: Progresso) => Promise<any[]>;
  onClose: () => void;
}) {
  // histórico: o mais recente entre a leitura do Privado (GitHub), o deste navegador e o do sistema
  const [historico, setHistorico] = useState<any>(null);
  const [origem, setOrigem] = useState('');
  const [carregandoHist, setCarregandoHist] = useState(true);
  const [erroCache, setErroCache] = useState('');
  const arquivo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    carregarHistorico()
      .then((h) => {
        if (!h) return setErroCache('Não encontrei o histórico do que a AGIL já ganhou. Importe o cache baixado na área Privado.');
        setHistorico(h.dados);
        setOrigem(h.origem);
      })
      .catch(() => setErroCache('Não consegui abrir o histórico do que a AGIL já ganhou.'))
      .finally(() => setCarregandoHist(false));
  }, []);

  // cache baixado na área Privado: dispensa fazer login de novo neste navegador
  const importar = async (f: File | undefined) => {
    if (!f) return;
    setErroCache('');
    try {
      setHistorico(importarHistorico(await f.text()));
      setOrigem('importado');
      iniciou.current = false; // procura de novo com o cache importado
      setEstado('idle');
    } catch (e) {
      setErroCache((e as Error).message);
    } finally {
      if (arquivo.current) arquivo.current.value = '';
    }
  };
  const [estado, setEstado] = useState<'idle' | 'loading' | 'ok' | 'erro'>('idle');
  const [prog, setProg] = useState<{ etapa: string; feito: number; total: number } | null>(null);
  const [resZM, setResZM] = useState<any[]>([]);
  const [resResto, setResResto] = useState<any[]>([]);
  const [fase, setFase] = useState<'zm' | 'resto' | 'itens' | null>(null);
  const res = useMemo(() => [...resZM, ...resResto], [resZM, resResto]);
  const iniciou = useRef(false);
  const itensRef = useRef<Map<string, any[]>>(new Map());
  const [google, setGoogle] = useState<{ ocupado: boolean; msg: string; erro?: boolean }>({ ocupado: false, msg: '' });
  useEffect(() => void prepararGoogle(), []);
  const [verFracas, setVerFracas] = useState<string[]>([]);
  const cancelar = useRef(false);

  // itens dos editais (o objeto às vezes é genérico; os itens dizem o que é comprado)
  const lerItens = async (alvo: any[], etapa: string, itens: Map<string, any[]>, aoAvancar: () => void) => {
    let i = 0;
    let feitos = 0;
    let ultima = Date.now();
    setProg({ etapa, feito: 0, total: alvo.length });
    await Promise.all(
      Array.from({ length: Math.min(8, alvo.length) }, async () => {
        while (i < alvo.length && !cancelar.current) {
          const e = alvo[i++];
          try {
            const viaApi = await callApi<{ itens: any[] | null }>('compra', { cnpj: e.compra.cnpj, ano: e.compra.ano, seq: e.compra.seq });
            // o PNCP às vezes leva 20–40 s para devolver os itens: espera mais e tenta menos
            const lidos = viaApi?.itens ?? (await fetchItensCompra(e.compra, fetch, 3, { timeout: 45000, retries: 1 }));
            itens.set(e.id, lidos);
            guardarItens(e.id, lidos);
          } catch {
            /* sem itens: usa só o objeto do edital */
          }
          setProg({ etapa, feito: ++feitos, total: alvo.length });
          // a lista na tela vai melhorando enquanto os itens chegam
          if (Date.now() - ultima > 5000) {
            ultima = Date.now();
            aoAvancar();
          }
        }
      }),
    );
    cancelar.current = false;
  };

  const porPrazo = (a: any, b: any) => String(a.propostasAte || '9').localeCompare(String(b.propostasAte || '9'));

  const buscar = async () => {
    if (!historico) return;
    cancelar.current = false;
    setEstado('loading');
    setResZM([]);
    setResResto([]);
    const itens = new Map<string, any[]>();
    itensRef.current = itens;
    try {
      // 1) Zona da Mata primeiro (poucas páginas do PNCP): aparece já, pelo objeto do edital
      setFase('zm');
      const zm = await obterEditaisZM((etapa, feito, total) => setProg({ etapa, feito, total }));
      const alvoZM = editaisNasCidades(historico, zm)
        .filter((e: any) => e.compra)
        .sort(porPrazo)
        .slice(0, 250);
      for (const [id, v] of await itensGuardados(alvoZM.map((e: any) => e.id))) itens.set(id, v);
      setResZM(superSugestao(historico, zm, itens));
      // 2) em seguida, o restante de Minas Gerais
      setFase('resto');
      const mg = await obterEditais((etapa, feito, total) => setProg({ etapa, feito, total }));
      const idsZM = new Set(zm.map((e: any) => e.id));
      const resto = mg.filter((e: any) => !idsZM.has(e.id) && !e.microrregiao);
      const alvoResto = editaisNasCidades(historico, resto)
        .filter((e: any) => e.compra)
        .sort(porPrazo)
        .slice(0, 300);
      for (const [id, v] of await itensGuardados(alvoResto.map((e: any) => e.id))) itens.set(id, v);
      setResResto(superSugestao(historico, resto, itens));
      // 3) os itens dos editais refinam as duas listas (Zona da Mata primeiro)
      setFase('itens');
      const atualizar = () => {
        setResZM(superSugestao(historico, zm, itens));
        setResResto(superSugestao(historico, resto, itens));
      };
      const faltam = [...alvoZM, ...alvoResto].filter((e: any) => !itens.has(e.id));
      if (faltam.length) await lerItens(faltam, 'Conferindo os itens dos editais (a lista vai se ajustando)', itens, atualizar);
      atualizar();
      setEstado('ok');
    } catch {
      setEstado('erro');
    } finally {
      setProg(null);
      setFase(null);
    }
  };

  // abriu a Super Sugestão: com o histórico carregado, já começa a procurar
  useEffect(() => {
    if (!historico || iniciou.current) return;
    iniciou.current = true;
    buscar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historico, estado]);

  // Super Sugestão Google: itens dos editais sugeridos × preço de compra nas planilhas de custo (CSV)
  const superGoogle = async () => {
    setGoogle({ ocupado: true, msg: 'Entrando no Google…' });
    try {
      const conta = await garantirGoogle();
      const b = await carregarBase(PASTA_PLANILHAS_ID, (etapa, feito, total) =>
        setGoogle({ ocupado: true, msg: `${etapa}${total ? `: ${feito} de ${total}` : ''}…` }),
      );
      const base = indexar(b.itens);
      // editais de outras cidades (alerta "fraca") ainda não tiveram os itens lidos
      const itens = itensRef.current;
      const faltam = res.filter((r) => r.edital.compra && !itens.has(r.edital.id)).slice(0, 150);
      let feitos = 0;
      for (const r of faltam) {
        setGoogle({ ocupado: true, msg: `Lendo os itens dos editais: ${++feitos} de ${faltam.length}…` });
        try {
          itens.set(r.edital.id, await fetchItensCompra(r.edital.compra));
        } catch {
          /* sem itens: o edital sai com uma linha só */
        }
      }
      const linhas = linhasSuperGoogle(res, itens, base);
      const url = URL.createObjectURL(new Blob([csvSuperGoogle(linhas)], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `super-sugestao-google-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      const comPreco = linhas.filter((l: any) => l.achado && l.confiavel).length;
      setGoogle({
        ocupado: false,
        msg: `CSV baixado (${conta}): ${linhas.length} itens de ${res.length} editais, ${comPreco} com preço de compra nas planilhas (${b.planilhas} planilhas lidas).`,
      });
    } catch (e) {
      setGoogle({ ocupado: false, msg: (e as Error).message, erro: true });
    }
  };

  // Excel: aba 1 com as oportunidades na mesma cidade (mesmo produto e mesma categoria); aba 2 com o mesmo produto em outras cidades
  const exportar = () => {
    const colunas = [
      { titulo: 'Alerta', largura: 30 },
      { titulo: 'Órgão do edital', largura: 36 },
      { titulo: 'Cidade', largura: 20 },
      { titulo: 'Objeto do edital', largura: 70 },
      { titulo: 'Valor estimado', largura: 16, tipo: 'moeda' as const },
      { titulo: 'Propostas até', largura: 18, tipo: 'dataHora' as const },
      { titulo: 'Local do pregão', largura: 26 },
      { titulo: 'Por quê', largura: 30 },
      { titulo: 'Onde já ganhamos', largura: 36 },
      { titulo: 'Processo ganho', largura: 14 },
      { titulo: 'Situação do processo ganho', largura: 14 },
      { titulo: 'Itens ganhos (exemplos)', largura: 70 },
      { titulo: 'Link no PNCP', largura: 50 },
      { titulo: 'Link do local do pregão', largura: 50 },
    ];
    const linhas = (aqui: boolean) =>
      res
        .filter((r) => (r.nivel === 'fraca') !== aqui)
        .flatMap((r) =>
          r.motivos
            .filter((m: any) => !aqui || m.nivel !== 'fraca')
            .map((m: any) => [
              NIVEIS[m.nivel as Nivel].titulo,
              r.edital.orgao,
              r.edital.municipio,
              r.edital.objeto,
              r.edital.valor ?? null,
              r.edital.propostasAte,
              r.edital.local || '',
              m.nivel === 'media' ? `Categoria: ${m.porque}` : `Produto: ${m.porque}`,
              m.orgao,
              m.processo,
              SIT[m.situacao] || '',
              m.exemplos.map((x: any) => x.descricao).join(' | '),
              r.edital.link,
              r.edital.linkLocal || '',
            ]),
        );
    baixarXlsx(`super-sugestao-agil-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      { nome: 'Mesma cidade', colunas, linhas: linhas(true) },
      { nome: 'Outras cidades', colunas, linhas: linhas(false) },
    ]);
  };

  return (
    <section id="super-sugestao" aria-label="Super Sugestão" className="mt-6 p-5 sm:p-6 rounded-2xl bg-white border-2 border-[#0F2053]/20 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xl font-bold font-display text-[#0F2053]">Super Sugestão</p>
          <p className="mt-1 text-[15px] text-slate-600 max-w-3xl">
            Procura editais abertos em Minas Gerais nas cidades onde a AGIL já ganhou: o mesmo produto (ex.: toner onde já vendemos toner) ou a mesma categoria
            (ex.: brinquedos onde já vendemos carrinho).
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-sm font-bold text-slate-600 underline cursor-pointer">
          Fechar
        </button>
      </div>

      <input ref={arquivo} type="file" accept=".json,application/json" className="hidden" onChange={(e) => importar(e.target.files?.[0])} />
      {erroCache && (
        <p role="alert" className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[15px] text-red-800">
          {erroCache}
        </p>
      )}
      {!historico && carregandoHist ? (
        <p className="mt-4 text-[15px] text-slate-600">Carregando o histórico do que a AGIL já ganhou…</p>
      ) : !historico ? (
        <div className="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-[15px] text-amber-900">
          <p>
            <strong>Falta o histórico do que a AGIL já ganhou.</strong> Importe o cache baixado na área Privado (botão "Baixar cache") ou entre na área Privado
            e conecte o Google Drive.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => arquivo.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2053] hover:bg-[#13306f] text-white font-bold cursor-pointer"
            >
              <Icon name="doc" className="w-5 h-5" /> Importar cache
            </button>
            <a href={ROUTES.privado} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-[#0F2053] text-[#0F2053] font-bold">
              Entrar na área Privado
            </a>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={buscar}
            disabled={estado === 'loading'}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0F2053] hover:bg-[#13306f] text-white font-extrabold cursor-pointer disabled:opacity-50"
          >
            <Icon name="search" className="w-5 h-5" />
            {estado === 'ok' ? 'Procurar de novo' : 'Procurar oportunidades'}
          </button>
          <span className="text-sm text-slate-500">
            Histórico: {historico.processos.length} processos, {historico.processos.reduce((s: number, p: any) => s + p.itens.length, 0)} itens · atualizado em{' '}
            {dataBR(historico.atualizadoEm)} ({ORIGEM[origem] || origem}) ·{' '}
            <button type="button" onClick={() => baixarHistorico(historico)} className="font-bold text-[#0369B3] underline cursor-pointer">
              baixar cache
            </button>{' '}
            ·{' '}
            <button type="button" onClick={() => arquivo.current?.click()} className="font-bold text-[#0369B3] underline cursor-pointer">
              importar cache
            </button>
          </span>
          {(estado === 'ok' || fase === 'itens') && res.length > 0 && (
            <button
              type="button"
              onClick={superGoogle}
              disabled={google.ocupado}
              title="Procura os itens dos editais sugeridos nas planilhas de custo do Google Drive e baixa um CSV com valor do edital e preço de compra"
              className="ml-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0478CA] hover:bg-[#03609F] text-white text-[15px] font-bold cursor-pointer disabled:opacity-50"
            >
              <Icon name="sheet" className="w-5 h-5" /> Super Sugestão Google (CSV)
            </button>
          )}
          {(estado === 'ok' || fase === 'itens') && res.length > 0 && (
            <button
              type="button"
              onClick={exportar}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D6F42] hover:bg-[#185C37] text-white text-[15px] font-bold cursor-pointer"
            >
              <Icon name="sheet" className="w-5 h-5" /> Exportar Excel
            </button>
          )}
        </div>
      )}
      {historico && (google.msg || (estado === 'ok' && res.length > 0 && !lerClientId())) && (
        <p
          role="status"
          className={`mt-3 p-3 rounded-xl text-sm ${google.erro ? 'bg-red-50 border border-red-200 text-red-800' : 'bg-[#F2F7FC] border border-slate-200 text-slate-700'}`}
        >
          {google.msg ||
            'A Super Sugestão Google precisa do login do Google com a conta que tem as planilhas de custo. Configure o Client ID uma vez no Privado (Licitações Ágil → aba "Pasta do Drive").'}
        </p>
      )}

      {prog && (
        <div className="mt-4" aria-live="polite">
          <div className="flex flex-wrap justify-between gap-2 text-[15px] text-slate-700">
            <span>
              {prog.etapa}
              {prog.total ? `: ${prog.feito.toLocaleString('pt-BR')} de ${prog.total.toLocaleString('pt-BR')}` : '…'}
            </span>
            <button type="button" onClick={() => (cancelar.current = true)} className="text-sm font-bold text-slate-600 underline cursor-pointer">
              Pular esta etapa
            </button>
          </div>
          <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full bg-[#0F2053] transition-all ${prog.total ? '' : 'w-1/3 animate-pulse'}`}
              style={prog.total ? { width: `${Math.min(100, (prog.feito / Math.max(1, prog.total)) * 100)}%` } : undefined}
            />
          </div>
        </div>
      )}
      {estado === 'erro' && <p className="mt-4 text-[15px] text-amber-900">O PNCP não respondeu agora. Tente de novo em alguns minutos.</p>}

      {(['zm', 'resto'] as const).map((bloco) => {
        const lista = bloco === 'zm' ? resZM : resResto;
        const pronto = bloco === 'zm' ? fase === 'resto' || fase === 'itens' || estado === 'ok' : fase === 'itens' || estado === 'ok';
        if (!pronto && !lista.length) return null;
        const grupos = (['forte', 'media', 'fraca'] as Nivel[]).map((n) => ({ n, lista: lista.filter((r) => r.nivel === n) }));
        return (
          <div key={bloco} className="mt-8">
            <p className="pb-2 border-b-2 border-[#0F2053]/15 text-xl font-extrabold text-[#0F2053]">
              {bloco === 'zm' ? '🟢 Zona da Mata' : '🔵 Restante de Minas Gerais'}{' '}
              <span className="text-base font-semibold text-slate-500">
                ({lista.length} {lista.length === 1 ? 'edital' : 'editais'})
              </span>
            </p>
            {!lista.length && <p className="mt-3 text-[15px] text-slate-600">Nenhum edital aberto parecido com o que a AGIL já ganhou.</p>}
            {grupos.map(({ n, lista: doNivel }) =>
              !doNivel.length ? null : (
                <div key={n} className="mt-5">
                  <p className="flex items-center gap-2 text-lg font-bold text-[#0F2053]">
                    <span className={`w-2.5 h-2.5 rounded-full ${NIVEIS[n].ponto}`} aria-hidden="true" />
                    {NIVEIS[n].titulo} <span className="text-slate-500 font-semibold">({doNivel.length})</span>
                  </p>
                  {n === 'fraca' && !verFracas.includes(bloco) ? (
                    <button
                      type="button"
                      onClick={() => setVerFracas((v) => [...v, bloco])}
                      className="mt-2 text-[15px] font-bold text-[#0369B3] underline cursor-pointer"
                    >
                      Mostrar {doNivel.length} {doNivel.length === 1 ? 'edital' : 'editais'}
                    </button>
                  ) : (
                    <ul className="mt-3 space-y-3">
                      {doNivel.slice(0, n === 'fraca' ? 60 : 200).map((r) => (
                        <Card key={r.edital.id} r={r} n={n} />
                      ))}
                    </ul>
                  )}
                </div>
              ),
            )}
          </div>
        );
      })}
    </section>
  );
}

function Card({ r, n }: { r: any; n: Nivel }) {
  return (
    <li className={`p-4 rounded-xl border ${NIVEIS[n].cor}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <strong>{r.edital.municipio}</strong>
        <span>{r.edital.orgao}</span>
        <span>· propostas até {dataBR(r.edital.propostasAte)}</span>
        {r.edital.valor && <span>· {formatBRL(r.edital.valor, 2)}</span>}
        {r.edital.local && <span>· pregão: {r.edital.local}</span>}
      </div>
      <p className="mt-1 font-bold text-[#0F2053] line-clamp-2">{r.edital.objeto || r.edital.titulo}</p>
      <ul className="mt-2 space-y-1 text-[15px]">
        {r.motivos.slice(0, 4).map((m: any, k: number) => (
          <li key={k}>
            <span className="font-semibold">{motivoTexto(m)}</span>
            {m.exemplos[0] && (
              <span className="text-slate-600">
                {' '}
                · ex.: {curto(m.exemplos[0].descricao)}
                {m.exemplos[0].unitario ? ` a ${formatBRL(m.exemplos[0].unitario, 2)}` : ''}
              </span>
            )}
          </li>
        ))}
        {r.motivos.length > 4 && <li className="text-slate-600">e mais {r.motivos.length - 4} motivo(s)</li>}
      </ul>
      <a
        href={r.edital.link}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-[#0369B3] underline"
      >
        Ver edital no PNCP <Icon name="arrow" className="w-4 h-4" />
      </a>
    </li>
  );
}
