// Possíveis clientes (/privado/#possiveis-clientes): duas listas, escolhidas no topo.
//   Mercados        mercados da Zona da Mata no Lucro Presumido ou Real (MercadosZonaDaMata.tsx)
//   Grandes         empresas com mais de 50 funcionários, pela RAIS cruzada com o cadastro (GrandesZonaDaMata.tsx)
//   Licitações      empresas que disputam licitações e chegam perto (PossiveisClientesTab.tsx)
import { useState } from 'react';
import { Container } from '../components/ui.tsx';
import GrandesZonaDaMata from './GrandesZonaDaMata.tsx';
import MercadosZonaDaMata from './MercadosZonaDaMata.tsx';
import PossiveisClientesTab from './PossiveisClientesTab.tsx';
import { useEquipeDoLogin } from './prospeccaoUi.tsx';

type Lista = 'mercados' | 'grandes' | 'licitacoes';
const CHAVE = 'agilcm:possiveis-clientes-lista';
const LISTAS: [Lista, string, string][] = [
  ['mercados', 'Mercados da Zona da Mata', 'Lucro Presumido ou Real'],
  ['grandes', 'Empresas com mais de 50 funcionários', 'todos os setores, pela RAIS'],
  ['licitacoes', 'Empresas que disputam licitações', 'ficaram do 2º ao 5º lugar'],
];

export default function PossiveisClientes() {
  useEquipeDoLogin();
  const [lista, setLista] = useState<Lista>(() => {
    const salva = localStorage.getItem(CHAVE);
    return salva === 'licitacoes' || salva === 'grandes' ? salva : 'mercados';
  });
  const escolher = (l: Lista) => {
    setLista(l);
    localStorage.setItem(CHAVE, l);
  };
  return (
    <>
      <div className="bg-[#F4F7FB] pt-8 sm:pt-10">
        <Container>
          <h1 className="text-sm font-bold uppercase tracking-wide text-slate-500">Possíveis clientes</h1>
          <div role="tablist" aria-label="Listas de possíveis clientes" className="mt-2 flex flex-wrap gap-1 p-1 rounded-2xl bg-slate-200/60">
            {LISTAS.map(([id, nome, sub]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={lista === id}
                onClick={() => escolher(id)}
                className={`flex-[1_0_auto] px-4 py-2.5 rounded-xl text-left cursor-pointer ${
                  lista === id ? 'bg-white text-[#0F2053] shadow-sm' : 'text-slate-600 hover:text-[#0F2053]'
                }`}
              >
                <span className="block text-[15px] font-bold">{nome}</span>
                <span className="block text-xs">{sub}</span>
              </button>
            ))}
          </div>
        </Container>
      </div>
      {lista === 'mercados' ? (
        <MercadosZonaDaMata />
      ) : lista === 'grandes' ? (
        <GrandesZonaDaMata />
      ) : (
        <PossiveisClientesTab titulo="Empresas que disputam licitações" />
      )}
    </>
  );
}
