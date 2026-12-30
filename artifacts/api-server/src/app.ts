import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import compression from 'compression';
import express, {type Express, type Request} from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import {
  MAX_REQUEST_BYTES,
  checkDatabaseReadiness,
  createBetterAuthMiddleware,
  type PartnerApiRuntimeOptions,
} from './partner-api.js';
import {createPartnerApiMiddleware} from './partner-api-middleware';
import {logger} from './lib/logger';
import {getZ3PoolStats} from './eligibility/z3-engine.js';

export interface AppRuntimeOptions extends PartnerApiRuntimeOptions {
  /**
   * Directory containing the built static frontend (`index.html`, `consent.html`).
   * Pass `false` to disable static serving, or a path string to override the default.
   */
  staticDir?: string | false;
  /**
   * Serve built static assets and attach anti-framing security headers.
   * Defaults to `true` when `NODE_ENV === "production"`.
   */
  serveStatic?: boolean;
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const defaultStaticDir = path.resolve(
  moduleDir,
  '../../partner-portal-jawn/dist/public',
);

// The visitor's address, read from the one header each host writes itself, because a caller can write any other.
// Railway's edge sets X-Real-IP, and adds its own addresses to the end of X-Forwarded-For. Render puts Cloudflare in
// front, which refuses a request that brings its own CF-Connecting-IP.
export function resolveClientIp(
  req: Request,
  env: {RAILWAY_ENVIRONMENT_ID?: string; RENDER?: string} = process.env,
): string {
  const realIp = req.headers['x-real-ip'];
  if (
    env.RAILWAY_ENVIRONMENT_ID &&
    typeof realIp === 'string' &&
    realIp.trim()
  ) {
    return realIp.trim();
  }
  const cfIp = req.headers['cf-connecting-ip'];
  if (env.RENDER === 'true' && typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }

  const forwarded = req.headers['x-forwarded-for'];
  const rawForwarded = Array.isArray(forwarded)
    ? forwarded[forwarded.length - 1]
    : forwarded;
  if (typeof rawForwarded === 'string' && rawForwarded.trim()) {
    const addresses = rawForwarded
      .split(',')
      .map(entry => entry.trim())
      .filter(Boolean);
    if (addresses.length > 0) {
      return addresses[addresses.length - 1]!;
    }
  }

  return req.socket.remoteAddress || 'unknown';
}

export function createApp(options?: AppRuntimeOptions): Express {
  const app: Express = express();
  // Helmet's full page policy, with framing refused outright. Its request upgrade is off because the service is reached
  // only over https and Helmet already tells browsers so.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'frame-ancestors': ["'none'"],
          'upgrade-insecure-requests': null,
        },
      },
      xFrameOptions: {action: 'deny'},
    }),
  );
  app.disable('x-powered-by');

  const isProduction =
    options?.serveStatic ?? process.env['NODE_ENV'] === 'production';

  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
          };
        },
        res(res) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
      autoLogging: false,
    }),
  );
  app.use(
    // Wildcard origin is deliberate: partner servers and browsers call this API with signed headers, and credentials
    // are never enabled, so a browser will not attach cookies to a cross-origin request.
    cors({
      origin: '*', // NOSONAR
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Content-Digest',
        'Signature-Input',
        'Signature',
        'Authorization',
        'X-Session-Mode',
      ],
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.all('/api/auth/{*splat}', createBetterAuthMiddleware(options));

  app.use(
    express.raw({
      type: () => true,
      limit: MAX_REQUEST_BYTES,
      inflate: false,
    }),
  );

  // The host calls this every few seconds. It checks the database until the schema is ready once, then reports on this
  // process alone. Checking every time would keep a free Neon database awake all month, and would make the host restart a
  // healthy service whenever the database is slow. GET /v1/health is the live database check.
  let databaseReady = false;
  app.get('/api/healthz', async (_req, res) => {
    if (!databaseReady) databaseReady = await checkDatabaseReadiness(options);
    const runtimeEnv = options?.env || process.env;
    const engineReady =
      runtimeEnv.PLATFORM_HEALTH_MODE === 'central' ||
      getZ3PoolStats().readyWorkers > 0;
    const ready = databaseReady && engineReady;
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
    });
  });

  app.use(
    createPartnerApiMiddleware(
      req =>
        resolveClientIp(
          req,
          (options?.env ?? process.env) as {RENDER?: string},
        ),
      options,
    ),
  );

  if (isProduction && options?.staticDir !== false) {
    const resolvedStaticDir =
      options?.staticDir || process.env['STATIC_DIR'] || defaultStaticDir;
    if (fs.existsSync(path.join(resolvedStaticDir, 'index.html'))) {
      // Only page files are compressed. API answers, which can hold secrets, have been sent by now or pass by
      // unchanged, so compression cannot be used to guess them (BREACH).
      const assetsDir = path.join(resolvedStaticDir, 'assets') + path.sep;
      const compressPage = compression();
      app.use((req, res, next) =>
        req.path === '/api' ||
        req.path.startsWith('/api/') ||
        req.path === '/v1' ||
        req.path.startsWith('/v1/')
          ? next()
          : compressPage(req, res, next),
      );
      app.use(
        express.static(resolvedStaticDir, {
          index: 'index.html',
          extensions: ['html'],
          // Vite puts a content hash in every name under assets/, so a browser can keep those files for a year.
          setHeaders: (res, filePath) => {
            if (filePath.startsWith(assetsDir))
              res.setHeader(
                'Cache-Control',
                'public, max-age=31536000, immutable',
              );
          },
        }),
      );
      app.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (
          req.path === '/api' ||
          req.path.startsWith('/api/') ||
          req.path === '/v1' ||
          req.path.startsWith('/v1/') ||
          req.path === '/openapi.json' ||
          path.extname(req.path) !== ''
        ) {
          return next();
        }
        return res.sendFile(path.join(resolvedStaticDir, 'index.html'));
      });
    }
  }

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) return next(err);

      const error = err as {type?: string};
      if (error.type === 'entity.too.large') {
        return res
          .status(413)
          .set('Connection', 'close')
          .json({success: false, error: 'Request body is over 1 MB.'});
      }
      if (error.type === 'encoding.unsupported') {
        return res.status(415).json({
          success: false,
          error: 'Compressed request bodies are not supported.',
        });
      }

      logger.error(
        {
          requestId: req.id,
          errorType: err instanceof Error ? err.name : 'UnknownError',
        },
        'Request processing failed',
      );
      return res.status(500).json({success: false, error: 'Internal error.'});
    },
  );

  return app;
}

const app = createApp();
export default app;
