const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');

const mobileRoot = path.resolve(__dirname, '..');
const manifestPath = path.join(mobileRoot, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const appConfig = JSON.parse(
  fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8'),
).expo;

function fail(message) {
  console.error(`Mobile preview preflight failed: ${message}`);
  process.exit(1);
}

if (Number(process.versions.node.split('.')[0]) !== 26) {
  fail(
    `Node.js 26 is required by the workspace; found ${process.versions.node}.`,
  );
}

const declaredDependencies = {
  ...manifest.dependencies,
  ...manifest.devDependencies,
};
const requireFromMobile = createRequire(manifestPath);
const resolvedPlugins = [];

for (const configuredPlugin of appConfig.plugins ?? []) {
  const pluginName = Array.isArray(configuredPlugin)
    ? configuredPlugin[0]
    : configuredPlugin;

  if (typeof pluginName !== 'string' || pluginName.length === 0) {
    fail('Every Expo config plugin must be a package name or local path.');
  }

  const isLocalPlugin =
    pluginName.startsWith('.') || path.isAbsolute(pluginName);
  if (!isLocalPlugin && !declaredDependencies[pluginName]) {
    fail(
      `Expo config plugin "${pluginName}" is not declared by the mobile package.`,
    );
  }

  try {
    const resolutionTarget = isLocalPlugin
      ? path.resolve(mobileRoot, pluginName)
      : pluginName;
    requireFromMobile.resolve(resolutionTarget);
    resolvedPlugins.push(pluginName);
  } catch {
    fail(
      `Expo config plugin "${pluginName}" cannot be resolved from the mobile package. Run pnpm install from the workspace root.`,
    );
  }
}

console.log(
  `Mobile preview preflight passed under Node.js ${process.versions.node}; resolved Expo plugins: ${resolvedPlugins.join(', ') || 'none'}.`,
);
