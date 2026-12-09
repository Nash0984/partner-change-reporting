import type { Request, Response } from "express";

export type QueryFn = ((
  text: string,
  params?: unknown[],
) => Promise<Record<string, unknown>[]>) & {
  tx?: (
    statements: [string, unknown[]][],
  ) => Promise<Record<string, unknown>[][]>;
};

export interface PartnerApiEnv {
  OWNER_SETUP_CODE?: string;
  AUDIT_CHECKPOINT_SIGNING_KEY?: string;
  PUBLIC_ORIGIN?: string;
}

export interface PartnerApiRuntimeOptions {
  query?: QueryFn;
  env?: PartnerApiEnv;
}

export const MAX_REQUEST_BYTES: number;
export function checkDatabaseReadiness(
  options?: PartnerApiRuntimeOptions,
): Promise<boolean>;
export function dispatchPartnerApi(
  req: Request,
  res: Response,
  clientIp: string,
  options?: PartnerApiRuntimeOptions,
): Promise<void>;
