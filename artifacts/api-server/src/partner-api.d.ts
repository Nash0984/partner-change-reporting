import type { Request, Response } from "express";

export const MAX_REQUEST_BYTES: number;
export function checkDatabaseReadiness(): Promise<boolean>;
export function dispatchPartnerApi(
  req: Request,
  res: Response,
  clientIp: string,
): Promise<void>;
