import React from 'react';
import { createRoot } from 'react-dom/client';
import { installDiagnostics } from '../../shared/devDiagnostics';
installDiagnostics('sidepanel');
import { applyStoredTheme, isLightTheme } from '../themeSystem';

function syncStoredTheme(): void {
  const active = applyStoredTheme();
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', isLightTheme(active) ? 'light' : 'dark');
  }
}

syncStoredTheme();
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'flowgraph.settings.v1') syncStoredTheme();
  });
}
import { Sidepanel } from './Sidepanel';
import './sidepanel.css';
import './workspace-polish.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><Sidepanel /></React.StrictMode>);
