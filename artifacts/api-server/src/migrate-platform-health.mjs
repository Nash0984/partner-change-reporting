import { neon } from "@neondatabase/serverless";
import { migratePlatformHealthSchema } from "./platform-health/schema.js";

if (process.env.PLATFORM_HEALTH_MODE !== "central") {
  throw new Error("Set PLATFORM_HEALTH_MODE=central before running platform-health migrations.");
}

const connectionString = process.env.PLATFORM_HEALTH_DATABASE_URL;
if (!connectionString) {
  throw new Error("PLATFORM_HEALTH_DATABASE_URL must point to the separate central operations database.");
}

const sql = neon(connectionString);
const query = (text, params = []) => sql.query(text, params);
query.tx = (statements) =>
  sql.transaction(statements.map(([text, params]) => sql.query(text, params)));

const result = await migratePlatformHealthSchema(query);
process.stdout.write(
  result.applied.length
    ? `Applied platform health migration: ${result.applied.join(", ")}\n`
    : `Platform health database is current at ${result.current}.\n`,
);
