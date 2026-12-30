import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { initStore } from './lib/store.js';
import { autoStart } from './lib/velxio.js';

// Read the saved records before the first paint, so the app never shows an empty list by mistake.
initStore().catch((e) => console.error(e)).finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
  autoStart().catch((e) => console.error(e));
});
