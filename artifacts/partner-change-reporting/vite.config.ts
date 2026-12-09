import { resolve } from 'node:path';
import { defineConfig } from 'vite';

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

export default defineConfig(({ command }) => {
  const basePath = process.env.BASE_PATH || '/';
  const apiPort = process.env.API_PORT || '8080';
  const apiTarget = `http://127.0.0.1:${apiPort}`;

  const config = {
    base: basePath,
    build: {
      outDir: 'dist/public',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          designOptions: resolve(__dirname, 'design-options.html'),
        },
      },
    },
  };

  if (command !== 'serve') {
    return config;
  }

  const port = requireServePort();

  return {
    ...config,
    server: {
      port,
      strictPort: true,
      host: '0.0.0.0',
      allowedHosts: true as const,
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
      proxy: {
        '/v1': {
          target: apiTarget,
        },
        '/openapi.json': {
          target: apiTarget,
        },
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
