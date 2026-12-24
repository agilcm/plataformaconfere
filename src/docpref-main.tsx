import { createRoot } from 'react-dom/client';
import { Portao } from './components/AreaPrivada.tsx';
import DocPrefPage from './pages/DocPrefPage.tsx';
import './index.css';

// O DocPref fica dentro do Privado: abre só com o login da área da equipe
createRoot(document.getElementById('root')!).render(
  <Portao area="docpref">
    <DocPrefPage />
  </Portao>,
);
