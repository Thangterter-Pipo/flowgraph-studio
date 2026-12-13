import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Chrome extensions can reject Vite's modulepreload hints as cross-world
    // resources. Extension pages load the generated chunks normally instead.
    modulePreload: false,
    rollupOptions: {
      input: {
        sidepanel: resolve(rootDir, 'sidepanel.html'),
        studio: resolve(rootDir, 'studio.html'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
        manualChunks: (id) => {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/')) {
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'vendor-lucide';
            }
            if (
              normalized.includes('/node_modules/@xyflow/') ||
              normalized.includes('/node_modules/zustand/') ||
              normalized.includes('/node_modules/d3-')
            ) {
              return 'vendor-xyflow';
            }
            if (normalized.includes('/node_modules/mediabunny/')) {
              return 'vendor-mediabunny';
            }
            if (normalized.includes('/node_modules/@pilio/gemini-watermark-remover/')) {
              return 'vendor-watermark';
            }
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
          }
        },
      },
    },
  },
});
