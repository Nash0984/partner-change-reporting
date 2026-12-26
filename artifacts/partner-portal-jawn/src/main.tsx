import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import './uswds.scss';
import '../index.css';

// A new release replaces the page files. A tab that was open before it asks for files that are gone, so load the new
// release instead of showing an empty page.
window.addEventListener('vite:preloadError', () => window.location.reload());

const root = document.getElementById('root');
if (!root) throw new Error('The application root element is missing.');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
