import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import { App } from './App';
import { Presentation } from './Presentation';
import './styles.css';

const params = new URLSearchParams(window.location.search);
const present = params.has('present') || params.has('trailer');

createRoot(document.getElementById('root')!).render(present ? <Presentation /> : <App />);
