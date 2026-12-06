import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// React Fast Refresh injects an inline preamble in dev, which the production CSP
// (script-src 'self') would block. Loosen it for the dev server only.
const devCsp = {
  name: 'dev-csp',
  apply: 'serve' as const,
  transformIndexHtml(html: string) {
    return html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
  },
};

// `base: './'` matters: the packaged app loads index.html from disk, so every
// asset URL has to stay relative.
export default defineConfig({
  base: './',
  plugins: [react(), devCsp],
  server: { port: 5183, strictPort: true },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'chrome128',
    sourcemap: false,
  },
});
