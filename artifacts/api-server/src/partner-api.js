import { neon } from "@neondatabase/serverless";
import { handle } from "../../../.migration-backup/lib/routes.js";

const MAX_REQUEST_BYTES = 1024 * 1024;

let cachedConnectionString;
let cachedQuery;

function getQuery() {
  const connectionString = process.env.NEON_DATABASE_URL;
  if (!connectionString) {
    throw new Error("NEON_DATABASE_URL is not configured");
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

export async function checkDatabaseReadiness() {
  if (!process.env.NEON_DATABASE_URL) return false;

  try {
    const rows = await getQuery()(
      `select
        to_regclass('public.agency_records') as agency_records,
        to_regclass('public.audit_checkpoints') as audit_checkpoints,
        to_regclass('public.audit_log') as audit_log,
        to_regclass('public.ledger_rows') as ledger_rows,
        to_regclass('public.partner_consents') as partner_consents,
        to_regclass('public.partner_keys') as partner_keys,
        to_regclass('public.partners') as partners,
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

export async function dispatchPartnerApi(req, res, clientIp) {
  if (!process.env.NEON_DATABASE_URL) {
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
      headers: req.headers,
      body,
      rawBody,
      ip: clientIp,
    },
    getQuery(),
    {
      OWNER_SETUP_CODE: process.env.OWNER_SETUP_CODE,
      AUDIT_CHECKPOINT_SIGNING_KEY:
        process.env.AUDIT_CHECKPOINT_SIGNING_KEY,
      PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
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

export { MAX_REQUEST_BYTES };
