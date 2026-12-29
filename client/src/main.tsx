import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installGlobalFormFieldErrors } from './lib/formErrors.ts';
import './index.css';

installGlobalFormFieldErrors();

createRoot(document.getElementById('root')!).render(<App />);
