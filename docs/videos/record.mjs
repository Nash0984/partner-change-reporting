// Records one walkthrough of Partner change reporting. See README.md in this folder.
// Requires RECORDING_ENVIRONMENT=staging, BASE_URL, dedicated WALKTHROUGH-* case IDs, and role accounts.
import { videos } from './beats.mjs';
import { record } from './engine.mjs';
import { RecordingGuardError } from './recording-safety.mjs';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function failLoudly(err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('\n=== RECORDING GUARD BLOCKED ===\n' + message + '\n');
  process.exit(1);
}

function requireValue(key) {
  const value = process.env[key]?.trim();
  if (!value) {
    throw new RecordingGuardError(
      'MISSING_REQUIRED_ENV',
      `Set ${key} before recording. Recording refused before opening the browser.`,
    );
  }
  return value;
}

try {
  const name = process.argv[2];
  const video = videos[name];
  if (!video) {
    console.error('Pick one of: ' + Object.keys(videos).join(', '));
    process.exit(1);
  }

  const requiredAccounts = {
    caseworker: ['RECORDING_CASEWORKER_USER', 'RECORDING_CASEWORKER_PASS'],
    admin: ['RECORDING_ADMIN_USER', 'RECORDING_ADMIN_PASS'],
    medicaid: ['RECORDING_MEDICAID_USER', 'RECORDING_MEDICAID_PASS'],
  };
  for (const key of requiredAccounts[name] || []) requireValue(key);

  const base = requireValue('BASE_URL');
  const environment = requireValue('RECORDING_ENVIRONMENT');
  const caseIds = [
    requireValue('RECORDING_CASE_SNAP'),
    requireValue('RECORDING_CASE_MEDICAID'),
    requireValue('RECORDING_CASE_REFUSED'),
  ];
  const out = path.resolve(process.env.OUT_DIR || fileURLToPath(new URL('./out/', import.meta.url))) + path.sep;

  if (name === 'partner') {
    for (const filename of ['report-id.txt', 'person-code.txt']) rmSync(path.join(out, filename), { force: true });
  } else if (name === 'caseworker') {
    rmSync(path.join(out, 'person-code.txt'), { force: true });
  }

  await record({
    name,
    video,
    base,
    environment,
    caseIds,
    out,
    extraEnv: {
      snapCaseId: caseIds[0],
      medicaidCaseId: caseIds[1],
      refusedCaseId: caseIds[2],
      user: process.env.RECORDING_CASEWORKER_USER,
      pass: process.env.RECORDING_CASEWORKER_PASS,
      adminUser: process.env.RECORDING_ADMIN_USER,
      adminPass: process.env.RECORDING_ADMIN_PASS,
      mUser: process.env.RECORDING_MEDICAID_USER,
      mPass: process.env.RECORDING_MEDICAID_PASS,
    },
  });
} catch (err) {
  failLoudly(err);
}
