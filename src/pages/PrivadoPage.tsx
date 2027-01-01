// /privado/: a entrada da área da equipe. Um login só (components/AreaPrivada.tsx) e a escolha da área:
//   (sem #)               a escolha da área
//   #licitacoes-agil      Licitações Ágil: a central das licitações ganhas (LicitacoesAgil.tsx); #agenda, #a-concorrer e #pedidos abrem direto nessas abas
//   #planilha-de-custos   Planilha de custos: termo de referência → planilha de custos do pregão (PlanilhaCustosArea.tsx)
//   #possiveis-clientes   Possíveis clientes: mercados da Zona da Mata no Lucro Presumido ou Real e empresas que disputam licitações
// DocPref (/docpref/) e Consulta CNPJ (/consulta-cnpj/) ficam nos próprios endereços, atrás do mesmo login.
import { useEffect, useState } from 'react';
import Header from '../components/Header.tsx';
import { BarraPrivado, InicioPrivado, Portao } from '../components/AreaPrivada.tsx';
import { Container } from '../components/ui.tsx';
import { receberClientId } from '../lib/privado/googleLogin.ts';
import LicitacoesAgil from './LicitacoesAgil.tsx';
import PlanilhaCustosArea from './PlanilhaCustosArea.tsx';
import PossiveisClientes from './PossiveisClientesArea.tsx';

type Vista = 'inicio' | 'licitacoes' | 'custos' | 'clientes';
const ENDERECOS: Record<string, Vista> = {
  '#licitacoes-agil': 'licitacoes',
  '#agenda': 'licitacoes',
  '#pregoes': 'licitacoes',
  '#a-concorrer': 'licitacoes',
  '#em-disputa': 'licitacoes',
  '#antes-do-lance': 'licitacoes',
  '#pedidos': 'licitacoes',
  '#planilha-de-custos': 'custos',
  '#possiveis-clientes': 'clientes',
};
const vistaDoEndereco = (): Vista => ENDERECOS[window.location.hash] || 'inicio';

export default function PrivadoPage() {
  // o login já diz a área que a pessoa tentou abrir (um link para #possiveis-clientes, por exemplo)
  const vista = vistaDoEndereco();
  return (
    <Portao area={vista === 'inicio' ? undefined : vista}>
      <Privado />
    </Portao>
  );
}

function Privado() {
  const [vista, setVista] = useState<Vista>(vistaDoEndereco);
  // o acesso do Google fica pronto neste navegador assim que a pessoa entra
  useEffect(() => void receberClientId(), []);
  useEffect(() => {
    const aoMudar = () => {
      setVista(vistaDoEndereco());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);

  return (
    <>
      <Header page="privado" />
      <BarraPrivado atual={vista === 'inicio' ? 'inicio' : vista} />
      <main id="conteudo" className="bg-[#F4F7FB] min-h-screen">
        {vista === 'clientes' ? (
          <PossiveisClientes />
        ) : vista === 'custos' ? (
          <PlanilhaCustosArea />
        ) : (
          <div className="py-10 sm:py-14">
            {/* a central tem tabelas largas: usa mais da tela */}
            <Container className={vista === 'licitacoes' ? '!max-w-[96rem]' : ''}>{vista === 'licitacoes' ? <LicitacoesAgil /> : <InicioPrivado />}</Container>
          </div>
        )}
      </main>
    </>
  );
}
