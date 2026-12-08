import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import {
  MAX_REQUEST_BYTES,
  checkDatabaseReadiness,
} from "./partner-api.js";
import { logger } from "./lib/logger";

const app: Express = express();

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
app.use(
  express.raw({
    type: () => true,
    limit: MAX_REQUEST_BYTES,
    inflate: false,
  }),
);

app.get("/api/healthz", async (_req, res) => {
  const ready = await checkDatabaseReadiness();
  res.status(ready ? 200 : 503).json({
    status: ready ? "ok" : "unavailable",
  });
});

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
      return res
        .status(415)
        .json({ success: false, error: "Compressed request bodies are not supported." });
    }

    logger.error(
      { requestId: req.id, errorType: err instanceof Error ? err.name : "UnknownError" },
      "Request processing failed",
    );
    return res
      .status(500)
      .json({ success: false, error: "Internal error." });
  },
);

export default app;
