import type { NextFunction, Request, Response } from "express";
import { dispatchPartnerApi } from "./partner-api.js";
import { logger } from "./lib/logger";

export type ClientIpResolver = (req: Request) => string;

export function createPartnerApiMiddleware(
  resolveClientIp: ClientIpResolver,
) {
  return function partnerApiMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    const path = req.path;
    if (
      path !== "/v1" &&
      !path.startsWith("/v1/") &&
      path !== "/openapi.json"
    ) {
      return next();
    }

    return dispatchPartnerApi(req, res, resolveClientIp(req)).catch((err) => {
      logger.error(
        {
          requestId: req.id,
          errorType: err instanceof Error ? err.name : "UnknownError",
        },
        "Partner reporting request failed",
      );

      if (!res.headersSent) {
        res.status(500).json({ success: false, error: "Internal error." });
      }
    });
  };
}
