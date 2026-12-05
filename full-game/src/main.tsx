import { createRoot } from 'react-dom/client';
import App from './ui/App';
import './ui/styles.css';

// No StrictMode: its double mount makes drei <Html> labels unmount their React roots mid-render.
createRoot(document.getElementById('root')!).render(<App />);
