import app from "./app";
import { logger } from "./lib/logger";
import {
  getNeonQuery,
  resolveDatabaseUrl,
  startPlatformHealthMaintenance,
} from "./partner-api.js";
import { startPlatformHealthReporter } from "./platform-health/reporter.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const host = process.env["HOST"] || "0.0.0.0";

if (process.env["PLATFORM_HEALTH_MODE"] === "central") {
  const centralUrl = process.env["PLATFORM_HEALTH_DATABASE_URL"];
  if (centralUrl) {
    startPlatformHealthMaintenance({
      query: getNeonQuery(centralUrl),
      logger,
    });
  }
} else {
  const agencyUrl = resolveDatabaseUrl(process.env);
  if (agencyUrl) {
    startPlatformHealthReporter({
      query: getNeonQuery(agencyUrl),
      env: process.env,
      logger,
    });
  }
}

app.listen(port, host, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ host, port }, "Server listening");
});
