import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, URL} from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const self = path.relative(root, fileURLToPath(import.meta.url));

// Tracked and not-yet-added files, so a new file is checked before its commit.
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {cwd: root, encoding: 'utf8'},
)
  .split('\0')
  .filter(file => file && existsSync(path.join(root, file)));

const read = file => readFileSync(path.join(root, file), 'utf8');

const replitConfig =
  /(^|\/)(\.replit|replit\.nix|replit\.md|\.replit-artifact(\/|$))/;
const replitBinding = /REPLIT_[A-Z0-9]|REPL_ID/;
const runtimeFile =
  /(\.([cm]?[jt]sx?|json|ya?ml|toml|sh)|(^|\/)(Dockerfile|\.npmrc|\.env[^/]*))$/;

test('no Replit config files are present', () => {
  assert.deepEqual(
    files.filter(file => replitConfig.test(file)),
    [],
  );
});

test('no @replit packages are declared or locked', () => {
  const manifests = files.filter(file =>
    /(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/.test(file),
  );
  assert.ok(manifests.includes('pnpm-lock.yaml'));
  assert.deepEqual(
    manifests.filter(file => read(file).includes('@replit/')),
    [],
  );
});

test('no runtime file binds REPL_ID or a REPLIT_ variable', () => {
  const checked = files.filter(file => file !== self && runtimeFile.test(file));
  assert.ok(checked.includes('artifacts/mobile/package.json'));
  assert.deepEqual(
    checked.filter(file => replitBinding.test(read(file))),
    [],
  );
});
