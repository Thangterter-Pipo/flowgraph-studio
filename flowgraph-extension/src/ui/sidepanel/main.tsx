import React from 'react';
import { createRoot } from 'react-dom/client';
import { installDiagnostics } from '../../shared/devDiagnostics';
installDiagnostics('sidepanel');
import { applyStoredTheme } from '../themeSystem';
applyStoredTheme();
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'flowgraph.settings.v1') applyStoredTheme();
  });
}
import { Sidepanel } from './Sidepanel';
import './sidepanel.css';
import './workspace-polish.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><Sidepanel /></React.StrictMode>);
