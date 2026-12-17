// Prints a new one-time setup link. It replaces the open link, ends a lock, and is shown once.
// On Railway: railway run pnpm --filter @workspace/api-server run owner-setup:issue
import {resolveDatabaseUrl} from '../src/database-url.js';
import {createPgQuery} from '../src/pg-client.js';
import {
  OWNER_SETUP_CODE_HOURS,
  issueFreshOwnerSetupCode,
  describeOwnerSetupAtStartup,
  getOwnerSetupOrigin,
} from '../src/partner-reporting/owner-setup-code.js';

const url = resolveDatabaseUrl(process.env);
if (!url) {
  console.error(
    'No database address is set (NEON_DATABASE_URL or DATABASE_URL).',
  );
  process.exit(1);
}
const query = createPgQuery(url);
try {
  const issued = await issueFreshOwnerSetupCode(query);
  if (!issued) {
    console.error(
      'An owner account already exists, so no setup link was made.',
    );
    process.exitCode = 1;
  } else {
    const linkNotice = describeOwnerSetupAtStartup({
      ownerExists: false,
      issued,
      envCodeSet: false,
      setupOrigin: getOwnerSetupOrigin(process.env),
    });
    console.log(linkNotice.message);
    console.log(`The link expires in ${OWNER_SETUP_CODE_HOURS} hours.`);
  }
} catch (err) {
  if (err && err.code === '42P01') {
    console.error(
      'The database needs its latest schema update (migration 0016_owner_setup_codes) before a setup link can be made.',
    );
  } else {
    console.error(
      err instanceof Error ? err.message : 'Could not make a setup link.',
    );
  }
  process.exitCode = 1;
} finally {
  await query.close();
}
