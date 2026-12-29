// Clicar no número baixa o PDF: o do pedido (empenho, AF, OF...), o mesmo que o órgão mandou por e-mail, e o da nota (a DANFE).
// Eles ficam no site cifrados (prospeccao/arquivos/<id>.bin, de scripts/arquivos-pedidos.mjs) e só abrem com a chave do login do
// Privado.
import { useState, type ReactNode } from 'react';
import { Icon } from '../components/ui.tsx';
import { decifrar } from '../lib/cofre.js';
import { chaveDaSessao } from '../lib/privado/cofreDaSessao.ts';
import { nomeDaDanfe, nomeDoArquivo } from '../lib/privado/nomePedido.js';

export interface PedidoComArquivo {
  documento: { tipo: string; numero: string; parte?: number };
  orgao: string;
  /** o arquivo em prospeccao/arquivos/; sem ele, o PDF está só no e-mail */
  pdf?: string;
}
export interface NotaComArquivo {
  numero: number;
  orgao: string;
  /** a DANFE em prospeccao/arquivos/ */
  pdf?: string;
}

async function baixarPdf(id: string, nome: string) {
  const chave = await chaveDaSessao();
  if (!chave) throw new Error('Entre no Privado de novo para baixar.');
  const r = await fetch(`${import.meta.env.BASE_URL}prospeccao/arquivos/${id}.bin`).catch(() => null);
  if (!r?.ok) throw new Error('Não deu para baixar agora. Tente de novo daqui a pouco.');
  const pdf = (await decifrar(new Uint8Array(await r.arrayBuffer()), chave)) as Uint8Array;
  const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** O número (ou o texto) que baixa um PDF; sem texto, só a setinha, que diz a quem não vê a tela o que ela baixa */
function BaixarPdf({ pdf, nome, oQue, children, className = '' }: { pdf: string; nome: string; oQue: string; children?: ReactNode; className?: string }) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState('');
  const baixar = async () => {
    setBaixando(true);
    setErro('');
    try {
      await baixarPdf(pdf, nome);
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
        title={`Baixar o PDF: ${nome}`}
        className={`relative inline-flex items-center gap-1 text-left text-[#0369B3] underline underline-offset-2 cursor-pointer hover:text-[#0F2053] disabled:opacity-60 ${className}`}
      >
        {children}
        {/* o botão é "relative" para este texto não alargar a página no celular, onde a tabela rola para o lado */}
        <span className="sr-only">{children ? ` (baixar ${oQue})` : `Baixar ${oQue}`}</span>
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

/** O número do empenho que baixa o PDF do pedido; sem o PDF no site, fica só o texto */
export function ArquivoDoPedido({ pd, children, className = '' }: { pd?: PedidoComArquivo | null; children: ReactNode; className?: string }) {
  if (!pd?.pdf) return <span className={className}>{children}</span>;
  return (
    <BaixarPdf pdf={pd.pdf} nome={nomeDoArquivo(pd)} oQue="o PDF" className={className}>
      {children}
    </BaixarPdf>
  );
}

/** O número da nota que baixa a DANFE (sem texto, só a setinha). Sem o PDF no site, fica o que vier em semPdf */
export function ArquivoDaNota({
  n,
  children,
  className = '',
  semPdf = null,
}: {
  n?: NotaComArquivo | null;
  children?: ReactNode;
  className?: string;
  semPdf?: ReactNode;
}) {
  if (!n?.pdf) return <>{semPdf}</>;
  return (
    <BaixarPdf pdf={n.pdf} nome={nomeDaDanfe(n)} oQue={children ? 'a nota' : `a nota ${n.numero}`} className={className}>
      {children}
    </BaixarPdf>
  );
}
