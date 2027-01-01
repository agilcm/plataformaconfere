import './lib/origem.ts';
import { createRoot, hydrateRoot } from 'react-dom/client';
import TermosPage from './pages/TermosPage.tsx';
import './index.css';

const root = document.getElementById('root')!;
if (root.hasChildNodes()) hydrateRoot(root, <TermosPage />);
else createRoot(root).render(<TermosPage />);
