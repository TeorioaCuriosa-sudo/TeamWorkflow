import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker (só para as notificações) e navegação ao tocar numa notificação com a plataforma já aberta.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sem service worker não há notificações, mas tudo o resto funciona */ });
  });
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type?: string; url?: string }>) => {
    if (e.data?.type !== 'navigate' || !e.data.url) return;
    try {
      const target = new URL(e.data.url, location.origin);
      if (target.origin === location.origin) location.hash = target.hash || '#workflow';
    } catch { /* endereço inválido */ }
  });
}
