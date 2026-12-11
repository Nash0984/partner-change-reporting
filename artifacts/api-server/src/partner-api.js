import { neon } from "@neondatabase/serverless";
import { handle } from "./partner-reporting/routes.js";
import { resolveDatabaseUrl } from "./database-url.js";
import {
  createPlatformHealthRateCheck,
  handlePlatformHealth,
  startPlatformHealthMaintenance,
} from "./platform-health/routes.js";

export { resolveDatabaseUrl } from "./database-url.js";

const MAX_REQUEST_BYTES = 1024 * 1024;

let cachedConnectionString;
let cachedQuery;
const platformHealthRateCheck = createPlatformHealthRateCheck();

export function getNeonQuery(connectionString) {
  if (!connectionString) {
    throw new Error("Neither NEON_DATABASE_URL nor DATABASE_URL is configured");
  }

  if (!cachedQuery || cachedConnectionString !== connectionString) {
    const sql = neon(connectionString);
    const query = (text, params = []) => sql.query(text, params);
    query.tx = (statements) =>
      sql.transaction(
        statements.map(([text, params]) => sql.query(text, params)),
      );
    cachedConnectionString = connectionString;
    cachedQuery = query;
  }

  return cachedQuery;
}

export { startPlatformHealthMaintenance };

function firstHeaderValue(value) {
  if (Array.isArray(value)) return firstHeaderValue(value[0]);
  if (typeof value !== "string") return "";
  return value.split(",")[0]?.trim() || "";
}

function resolvePublicOrigin(req, configuredOrigin) {
  if (configuredOrigin) return configuredOrigin.replace(/\/+$/, "");

  const rawProto = firstHeaderValue(req.headers["x-forwarded-proto"]) || req.protocol || "http";
  const proto = rawProto === "https" ? "https" : "http";
  const host = firstHeaderValue(req.headers["x-forwarded-host"]) || firstHeaderValue(req.headers.host);
  return host ? `${proto}://${host}` : undefined;
}

export async function checkDatabaseReadiness(options = {}) {
  const runtimeEnv = options.env || process.env;
  if (runtimeEnv.PLATFORM_HEALTH_MODE === "central") {
    const centralUrl = runtimeEnv.PLATFORM_HEALTH_DATABASE_URL;
    const centralQuery = options.query || (centralUrl ? getNeonQuery(centralUrl) : null);
    if (!centralQuery) return false;
    try {
      const rows = await centralQuery(
        `select
          to_regclass('public.platform_health_schema_migrations') as migrations,
          to_regclass('public.platform_deployments') as deployments,
          to_regclass('public.platform_retention_periods') as retention_periods,
          to_regclass('public.platform_health_buckets') as health_buckets,
          to_regclass('public.platform_health_alerts') as health_alerts,
          to_regclass('public.platform_health_settings') as health_settings,
          to_regclass('public.staff_users') as staff_users,
          to_regclass('public.staff_sessions') as staff_sessions,
          to_regclass('public.audit_log') as audit_log`,
      );
      return Boolean(rows[0]) && Object.values(rows[0]).every(Boolean);
    } catch {
      return false;
    }
  }
  const dbUrl = resolveDatabaseUrl(runtimeEnv);
  const query = options.query || (dbUrl ? getNeonQuery(dbUrl) : null);
  if (!query) return false;

  try {
    const rows = await query(
      `select
        to_regclass('public.agency_records') as agency_records,
        to_regclass('public.audit_checkpoints') as audit_checkpoints,
        to_regclass('public.audit_log') as audit_log,
        to_regclass('public.case_contact_preferences') as case_contact_preferences,
        to_regclass('public.case_correspondence') as case_correspondence,
        to_regclass('public.case_program_status') as case_program_status,
        to_regclass('public.client_notices') as client_notices,
        to_regclass('public.ledger_rows') as ledger_rows,
        to_regclass('public.notice_deliveries') as notice_deliveries,
        to_regclass('public.partner_consents') as partner_consents,
        to_regclass('public.partner_keys') as partner_keys,
        to_regclass('public.partners') as partners,
        to_regclass('public.policy_rule_packages') as policy_rule_packages,
        to_regclass('public.policy_rule_publication_lock') as policy_rule_publication_lock,
        to_regclass('public.policy_rule_sources') as policy_rule_sources,
        to_regclass('public.policy_rule_validations') as policy_rule_validations,
        to_regclass('public.person_access') as person_access,
        to_regclass('public.person_codes') as person_codes,
        to_regclass('public.person_sessions') as person_sessions,
        to_regclass('public.rate_hits') as rate_hits,
        to_regclass('public.seen_request_ids') as seen_request_ids,
        to_regclass('public.staff_program_assignments') as staff_program_assignments,
        to_regclass('public.staff_sessions') as staff_sessions,
        to_regclass('public.staff_users') as staff_users,
        to_regclass('public.submissions') as submissions,
        to_regclass('public.tracked_cases') as tracked_cases`,
    );

    return Boolean(rows[0]) && Object.values(rows[0]).every(Boolean);
  } catch {
    return false;
  }
}

export async function dispatchPartnerApi(req, res, clientIp, options = {}) {
  const runtimeEnv = options.env || process.env;
  if (runtimeEnv.PLATFORM_HEALTH_MODE === "central") {
    return dispatchPlatformHealthApi(req, res, clientIp, options, runtimeEnv);
  }
  const dbUrl = resolveDatabaseUrl(runtimeEnv);
  const query = options.query || (dbUrl ? getNeonQuery(dbUrl) : null);
  const requiresDatabase =
    req.method !== "OPTIONS" &&
    !(req.method === "GET" && (req.path === "/openapi.json" || req.path === "/v1/eligibility/programs")) &&
    !(req.method === "POST" && req.path === "/v1/public/eligibility-screen");
  if (!query && requiresDatabase) {
    return res
      .status(503)
      .set("Cache-Control", "no-store")
      .json({ success: false, error: "The reporting service is not configured." });
  }
  const rawBody =
    req.method === "GET" || !Buffer.isBuffer(req.body)
      ? Buffer.alloc(0)
      : req.body;
  let body = null;
  if (rawBody.length) {
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      body = null;
    }
  }

  const out = await handle(
    {
      method: req.method,
      path: req.path,
      query: req.query || {},
      headers: req.headers,
      body,
      rawBody,
      ip: clientIp,
    },
    query,
    {
      NODE_ENV: runtimeEnv.NODE_ENV,
      OWNER_SETUP_CODE: runtimeEnv.OWNER_SETUP_CODE,
      RECORDING_ENVIRONMENT: runtimeEnv.RECORDING_ENVIRONMENT,
      RECORDING_DATABASE_URL: runtimeEnv.RECORDING_DATABASE_URL,
      AUDIT_CHECKPOINT_SIGNING_KEY: runtimeEnv.AUDIT_CHECKPOINT_SIGNING_KEY,
      PUBLIC_ORIGIN: resolvePublicOrigin(req, runtimeEnv.PUBLIC_ORIGIN),
      TELNYX_API_KEY: runtimeEnv.TELNYX_API_KEY,
      TELNYX_FROM_NUMBER: runtimeEnv.TELNYX_FROM_NUMBER,
      TELNYX_MESSAGING_PROFILE_ID: runtimeEnv.TELNYX_MESSAGING_PROFILE_ID,
      TELNYX_PUBLIC_KEY: runtimeEnv.TELNYX_PUBLIC_KEY,
      TELNYX_EMAIL_FROM_ADDRESS: runtimeEnv.TELNYX_EMAIL_FROM_ADDRESS,
      TELNYX_EMAIL_REPLY_TO: runtimeEnv.TELNYX_EMAIL_REPLY_TO,
      TELNYX_EMAIL_INBOX_ID: runtimeEnv.TELNYX_EMAIL_INBOX_ID,
      CASE_CORRESPONDENCE_ENCRYPTION_KEY_V1: runtimeEnv.CASE_CORRESPONDENCE_ENCRYPTION_KEY_V1,
      LOB_API_KEY: runtimeEnv.LOB_API_KEY,
      LOB_WEBHOOK_SECRET: runtimeEnv.LOB_WEBHOOK_SECRET,
      LOB_FROM_NAME: runtimeEnv.LOB_FROM_NAME,
      LOB_FROM_ADDRESS_LINE1: runtimeEnv.LOB_FROM_ADDRESS_LINE1,
      LOB_FROM_ADDRESS_LINE2: runtimeEnv.LOB_FROM_ADDRESS_LINE2,
      LOB_FROM_CITY: runtimeEnv.LOB_FROM_CITY,
      LOB_FROM_STATE: runtimeEnv.LOB_FROM_STATE,
      LOB_FROM_ZIP: runtimeEnv.LOB_FROM_ZIP,
      IRS_VITA_EFIN: runtimeEnv.IRS_VITA_EFIN,
      IRS_MEF_SOFTWARE_ID: runtimeEnv.IRS_MEF_SOFTWARE_ID,
    },
  );

  const headers = {
    "Cache-Control": "no-store",
    ...(out.headers || {}),
  };
  res.status(out.status).set(headers);

  if (out.text !== undefined) {
    return res.type("text/plain; charset=utf-8").send(out.text);
  }
  if (out.body === null) {
    return res.end();
  }
  return res.type("application/json").send(JSON.stringify(out.body));
}

async function dispatchPlatformHealthApi(req, res, clientIp, options, runtimeEnv) {
  const centralUrl = runtimeEnv.PLATFORM_HEALTH_DATABASE_URL;
  const query = options.query || (centralUrl ? getNeonQuery(centralUrl) : null);
  const requiresDatabase =
    req.method !== "OPTIONS" &&
    !(req.method === "GET" && (req.path === "/openapi.json" || req.path === "/v1/health"));
  if (!query && requiresDatabase) {
    return res
      .status(503)
      .set("Cache-Control", "no-store")
      .json({ success: false, error: "The platform health service is not configured." });
  }
  const rawBody =
    req.method === "GET" || !Buffer.isBuffer(req.body)
      ? Buffer.alloc(0)
      : req.body;
  let body = null;
  if (rawBody.length) {
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      body = null;
    }
  }
  const out = await handlePlatformHealth(
    {
      method: req.method,
      path: req.path,
      query: req.query || {},
      headers: req.headers,
      body,
      rawBody,
      ip: clientIp,
      platformHealthMode: true,
    },
    query,
    {
      NODE_ENV: runtimeEnv.NODE_ENV,
      PLATFORM_HEALTH_MODE: "central",
      PLATFORM_HEALTH_OWNER_SETUP_CODE: runtimeEnv.PLATFORM_HEALTH_OWNER_SETUP_CODE,
      AUDIT_CHECKPOINT_SIGNING_KEY: runtimeEnv.AUDIT_CHECKPOINT_SIGNING_KEY,
    },
    platformHealthRateCheck,
  );
  res.status(out.status).set({
    "Cache-Control": "no-store",
    ...(out.headers || {}),
  });
  if (out.body === null || out.body === undefined) return res.end();
  return res.type("application/json").send(JSON.stringify(out.body));
}

export { MAX_REQUEST_BYTES };
