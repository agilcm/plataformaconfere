// A conta do Google que a tela usa para ler e criar planilhas no Drive, com o botão para trocar. A conta fica lembrada neste
// navegador (src/lib/privado/googleToken.js): sem o botão, o Google entraria sempre na mesma, sem perguntar.
import { useEffect, useState } from 'react';
import { garantirGoogle, prepararGoogle } from '../lib/privado/googleLogin.ts';
import { contaDoGoogle } from '../lib/privado/googleToken.js';

export interface LoginGoogle {
  /** e-mail da última conta usada neste navegador ('' antes do primeiro login) */
  conta: string;
  /** entra no Google, se precisar, e devolve o e-mail da conta */
  entrar: (como?: { trocar?: boolean }) => Promise<string>;
}

/** O login do Google da tela: ao abrir, já deixa tudo pronto para a janela não ser necessária, ou abrir na hora do clique. */
export function useLoginGoogle(): LoginGoogle {
  const [conta, setConta] = useState(contaDoGoogle);
  useEffect(() => void prepararGoogle(), []);
  const entrar = async (como?: { trocar?: boolean }) => {
    const c = await garantirGoogle(como);
    setConta(c);
    return c;
  };
  return { conta, entrar };
}

/** "Conta do Google: fulano@… · usar outra"; antes do primeiro login, o que vai acontecer */
export function ContaGoogle({ google, desligado }: { google: LoginGoogle; desligado?: boolean }) {
  const [erro, setErro] = useState('');
  if (!google.conta) return <>Só na primeira vez o Google pede a conta (a mesma das planilhas) e a permissão.</>;
  const trocar = () => {
    setErro('');
    google.entrar({ trocar: true }).catch((e) => setErro((e as Error).message));
  };
  return (
    <>
      Conta do Google: <strong className="break-all">{google.conta}</strong> ·{' '}
      <button type="button" onClick={trocar} disabled={desligado} className="font-bold underline cursor-pointer disabled:opacity-50">
        usar outra
      </button>
      {erro && (
        <span role="alert" className="block text-red-700">
          {erro}
        </span>
      )}
    </>
  );
}
