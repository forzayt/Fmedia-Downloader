import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    react(),
    // The dev server needs inline scripts and a websocket for hot reload; builds keep the strict policy.
    command === 'serve' && { name: 'dev-csp', transformIndexHtml: (html) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') },
  ],
  server: { port: 5178, strictPort: true },
  build: { outDir: 'dist', target: 'chrome140' },
}));
