import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// Fonts ship inside the app, so the book looks the same offline.
import '@fontsource-variable/inter';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource/noto-naskh-arabic/400.css';
import '@fontsource/noto-naskh-arabic/600.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Keep Chrome's install prompt for the first-run welcome (phones only, until the welcome is done).
window.addEventListener('beforeinstallprompt', (e) => {
  if (localStorage.getItem('suara-buku:welcomed')) return;
  e.preventDefault();
  (window as any).__installPrompt = e;
});

// Offline support + installable on the home screen (only in the built app, not in dev or tests).
if (import.meta.env.PROD && 'serviceWorker' in navigator && !location.search.includes('mock')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
