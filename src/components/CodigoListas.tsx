// O código que libera o login do Privado a abrir as listas da equipe sem a senha das listas (auth.ts, codigoDasListas).
// Aparece no início do Privado e nas listas, só enquanto o login ainda não foi liberado.
import { useEffect, useState } from 'react';
import { codigoDasListas, listasDoLogin } from '../lib/privado/auth.ts';
import { Icon } from './ui.tsx';

/** O código deste login, com o botão de copiar */
export function CodigoDasListas() {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    let vivo = true;
    void codigoDasListas().then((c) => vivo && setCodigo(c));
    return () => {
      vivo = false;
    };
  }, []);
  if (codigo === null) return null;
  if (!codigo)
    return (
      <p className="mt-3 text-[15px] text-slate-700">
        Para gerar o código, clique em <strong>Sair</strong>, na faixa azul lá em cima, e entre de novo no Privado.
      </p>
    );
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
    } catch {
      /* sem área de transferência: dá para selecionar o texto */
    }
  };
  return (
    <div className="mt-3">
      <label className="block">
        <span className="text-sm font-bold text-slate-700">Código deste login (não revela a senha)</span>
        <textarea
          readOnly
          value={codigo}
          rows={2}
          onFocus={(e) => e.target.select()}
          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm break-all"
        />
      </label>
      <button
        type="button"
        onClick={copiar}
        className="mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2053] hover:bg-[#13306f] text-white text-[15px] font-bold cursor-pointer"
      >
        {copiado ? 'Código copiado' : 'Copiar o código'}
      </button>
    </div>
  );
}

/** Aviso do início do Privado: aparece só se as listas ainda não abrem com este login */
export function AvisoLiberarListas() {
  const [estado, setEstado] = useState<'ok' | 'falta' | 'sem' | null>(null);
  useEffect(() => {
    let vivo = true;
    void listasDoLogin().then((e) => vivo && setEstado(e));
    return () => {
      vivo = false;
    };
  }, []);
  if (estado !== 'falta') return null;
  return (
    <section aria-label="Liberar as listas para este login" className="mt-6 max-w-3xl p-5 sm:p-6 rounded-2xl bg-amber-50 border border-amber-200">
      <h2 className="flex items-center gap-2 text-lg sm:text-xl font-bold font-display text-[#0F2053]">
        <Icon name="shield" className="w-6 h-6" />
        Falta liberar este login para as listas
      </h2>
      <p className="mt-2 text-[15px] sm:text-base text-slate-700 leading-relaxed">
        Possíveis clientes, Consulta CNPJ e as notas e pedidos de Licitações Ágil são só da equipe e vão cifrados. Para abrirem sozinhos com este login, sem
        outra senha, copie o código e mande para quem cuida do site. É uma vez só e vale em qualquer computador.
      </p>
      <CodigoDasListas />
    </section>
  );
}
