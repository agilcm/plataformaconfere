// Clicar no número do empenho baixa o PDF do pedido (empenho, AF, OF...), o mesmo que o órgão mandou por e-mail. Ele fica no site
// cifrado (prospeccao/arquivos/<id>.bin, de scripts/arquivos-pedidos.mjs) e só abre com a chave do login do Privado.
import { useState, type ReactNode } from 'react';
import { Icon } from '../components/ui.tsx';
import { decifrar } from '../lib/cofre.js';
import { chaveDaSessao } from '../lib/privado/cofreDaSessao.ts';
import { nomeDoArquivo } from '../lib/privado/nomePedido.js';

export interface PedidoComArquivo {
  documento: { tipo: string; numero: string; parte?: number };
  orgao: string;
  /** o arquivo em prospeccao/arquivos/; sem ele, o PDF está só no e-mail */
  pdf?: string;
}

async function baixarPdf(pd: PedidoComArquivo) {
  const chave = await chaveDaSessao();
  if (!chave) throw new Error('Entre no Privado de novo para baixar.');
  const r = await fetch(`${import.meta.env.BASE_URL}prospeccao/arquivos/${pd.pdf}.bin`).catch(() => null);
  if (!r?.ok) throw new Error('Não deu para baixar agora. Tente de novo daqui a pouco.');
  const pdf = (await decifrar(new Uint8Array(await r.arrayBuffer()), chave)) as Uint8Array;
  const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeDoArquivo(pd);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** O número (ou o texto) que baixa o PDF do pedido; sem o PDF no site, fica só o texto */
export function ArquivoDoPedido({ pd, children, className = '' }: { pd?: PedidoComArquivo | null; children: ReactNode; className?: string }) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState('');
  if (!pd?.pdf) return <span className={className}>{children}</span>;
  const baixar = async () => {
    setBaixando(true);
    setErro('');
    try {
      await baixarPdf(pd);
    } catch (e) {
      setErro(e instanceof Error && !(e instanceof DOMException) ? e.message : 'Não deu para abrir o arquivo.');
    } finally {
      setBaixando(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={baixar}
        disabled={baixando}
        aria-busy={baixando}
        title={`Baixar o PDF: ${nomeDoArquivo(pd)}`}
        className={`relative inline-flex items-center gap-1 text-left text-[#0369B3] underline underline-offset-2 cursor-pointer hover:text-[#0F2053] disabled:opacity-60 ${className}`}
      >
        {children}
        {/* o botão é "relative" para este texto não alargar a página no celular, onde a tabela rola para o lado */}
        <span className="sr-only"> (baixar o PDF)</span>
        <Icon name="baixar" className="w-4 h-4 shrink-0" />
      </button>
      {erro && (
        <span role="alert" className="block text-xs font-semibold text-red-700">
          {erro}
        </span>
      )}
    </>
  );
}
