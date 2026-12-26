import './lib/origem.ts';
import { createRoot, hydrateRoot } from 'react-dom/client';
import PrivacidadePage from './pages/PrivacidadePage.tsx';
import './index.css';

const root = document.getElementById('root')!;
if (root.hasChildNodes()) hydrateRoot(root, <PrivacidadePage />);
else createRoot(root).render(<PrivacidadePage />);
