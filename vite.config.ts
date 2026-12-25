import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {onRequest as metabaseProxyHandler} from './functions/api/metabase-proxy.ts';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'metabase-cf-dev-proxy',
        apply: 'serve',
        configureServer(server) {
          server.middlewares.use('/api/metabase-proxy', async (req, res) => {
            const origin = `http://${req.headers.host || '127.0.0.1:3000'}`;
            const requestUrl = `${origin}/api/metabase-proxy${req.url || ''}`;
            const cfRequest = new Request(requestUrl, {
              method: req.method || 'GET',
              headers: Object.entries(req.headers).reduce<Record<string, string>>((acc, [k, v]) => {
                if (typeof v === 'string') acc[k] = v;
                else if (Array.isArray(v)) acc[k] = v.join(', ');
                return acc;
              }, {}),
            });
            const response = await metabaseProxyHandler({
              request: cfRequest,
              env: {
                // Local dev server only; Cloudflare production/preview stays fail-closed until Access is configured.
                ALLOW_UNAUTHENTICATED_LOCAL_PROXY: 'true',
              },
            });
            res.statusCode = response.status;
            response.headers.forEach((value, key) => {
              res.setHeader(key, value);
            });
            const body = await response.text();
            res.end(body);
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
