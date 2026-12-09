import express, { type Express, type Request } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import {
  MAX_REQUEST_BYTES,
  checkDatabaseReadiness,
  type PartnerApiRuntimeOptions,
} from "./partner-api.js";
import { createPartnerApiMiddleware } from "./partner-api-middleware";
import { logger } from "./lib/logger";

export function resolveClientIp(req: Request): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) {
    return cfIp.trim();
  }

  const forwarded = req.headers["x-forwarded-for"];
  const rawForwarded = Array.isArray(forwarded)
    ? forwarded[forwarded.length - 1]
    : forwarded;
  if (typeof rawForwarded === "string" && rawForwarded.trim()) {
    const addresses = rawForwarded
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (addresses.length > 0) {
      return addresses[addresses.length - 1]!;
    }
  }

  return req.socket.remoteAddress || "unknown";
}

export function createApp(options?: PartnerApiRuntimeOptions): Express {
  const app: Express = express();
  app.disable("x-powered-by");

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
    }),
  );
  app.use(
    cors({
      origin: "*",
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Content-Digest",
        "Signature-Input",
        "Signature",
      ],
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(
    express.raw({
      type: () => true,
      limit: MAX_REQUEST_BYTES,
      inflate: false,
    }),
  );

  app.get("/api/healthz", async (_req, res) => {
    const ready = await checkDatabaseReadiness(options);
    res.status(ready ? 200 : 503).json({
      status: ready ? "ok" : "unavailable",
    });
  });

  app.use(createPartnerApiMiddleware(resolveClientIp, options));

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) return next(err);

      const error = err as { type?: string };
      if (error.type === "entity.too.large") {
        return res
          .status(413)
          .set("Connection", "close")
          .json({ success: false, error: "Request body is over 1 MB." });
      }
      if (error.type === "encoding.unsupported") {
        return res.status(415).json({
          success: false,
          error: "Compressed request bodies are not supported.",
        });
      }

      logger.error(
        {
          requestId: req.id,
          errorType: err instanceof Error ? err.name : "UnknownError",
        },
        "Request processing failed",
      );
      return res
        .status(500)
        .json({ success: false, error: "Internal error." });
    },
  );

  return app;
}

const app = createApp();
export default app;
