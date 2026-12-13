import {resolve} from 'node:path';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

function requireServePort(): number {
  const rawPort = process.env.PORT;

  if (!rawPort) {
    throw new Error(
      'PORT environment variable is required but was not provided.',
    );
  }

  const port = Number(rawPort);

  if (!Number.isSafeInteger(port) || port <= 0) {
    throw new Error(`Invalid PORT value: "${rawPort}"`);
  }

  return port;
}

export default defineConfig(({command}) => {
  const basePath = process.env.BASE_PATH || '/';

  const config = {
    base: basePath,
    plugins: [react()],
    css: {
      preprocessorOptions: {
        scss: {
          loadPaths: [resolve(__dirname, 'node_modules/@uswds/uswds/packages')],
        },
      },
    },
    optimizeDeps: {
      esbuildOptions: {target: 'esnext'},
    },
    build: {
      target: 'esnext',
      outDir: 'dist/public',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          consent: resolve(__dirname, 'consent.html'),
        },
      },
    },
  };

  if (command !== 'serve') {
    return config;
  }

  const port = requireServePort();
  const apiProxyTarget = process.env.API_PROXY_TARGET;
  if (!apiProxyTarget) {
    throw new Error(
      'API_PROXY_TARGET is required to connect the development web server to the API.',
    );
  }

  return {
    ...config,
    server: {
      port,
      strictPort: true,
      host: '0.0.0.0',
      allowedHosts: true as const,
      proxy: {
        '/api': {target: apiProxyTarget, changeOrigin: true},
        '/v1': {target: apiProxyTarget, changeOrigin: true},
        '/openapi.json': {target: apiProxyTarget, changeOrigin: true},
      },
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    },
    preview: {
      port,
      host: '0.0.0.0',
      allowedHosts: true as const,
      strictPort: true,
      headers: {
        'Content-Security-Policy': "frame-ancestors 'none'",
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    },
  };
});
