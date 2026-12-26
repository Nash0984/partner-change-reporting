import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import './uswds.scss';
import '../index.css';
import './public-pages.css';

// A new release replaces the page files. A tab that was open before it asks for files that are gone, so load the new
// release once. A second failure within a minute is something else, and reloading again would never end.
const RELOADED_AT = 'portal-reloaded-at';
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem(RELOADED_AT));
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  window.location.reload();
});

const root = document.getElementById('root');
if (!root) throw new Error('The application root element is missing.');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
