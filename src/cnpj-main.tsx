import { createRoot } from 'react-dom/client';
import { Portao } from './components/AreaPrivada.tsx';
import ConsultaCnpjPage from './pages/ConsultaCnpjPage.tsx';
import './index.css';

// A Consulta CNPJ inteira fica dentro do Privado: abre só com o login da área da equipe
createRoot(document.getElementById('root')!).render(
  <Portao area="cnpj">
    <ConsultaCnpjPage />
  </Portao>,
);
