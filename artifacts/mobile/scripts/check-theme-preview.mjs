import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import {URL} from 'node:url';
import {chromium} from 'playwright-core';

function getOrigin(name) {
  const host = process.env[name]?.trim();
  assert.ok(host, `${name} must be set to the Replit preview host.`);

  const url = new URL(`https://${host}`);
  assert.equal(url.pathname, '/', `${name} must contain only a host.`);
  assert.equal(url.search, '', `${name} must contain only a host.`);
  assert.equal(url.hash, '', `${name} must contain only a host.`);
  assert.equal(url.username, '', `${name} must not contain credentials.`);
  assert.equal(url.password, '', `${name} must not contain credentials.`);
  return url.origin;
}

const previewOrigin = getOrigin('REPLIT_EXPO_DEV_DOMAIN');
const apiOrigin = getOrigin('REPLIT_DEV_DOMAIN');
assert.notEqual(
  previewOrigin,
  apiOrigin,
  'The Expo preview and API must remain on distinct origins for this CORS check.',
);

const previewUrl = `${previewOrigin}/`;
const themeUrl = `${apiOrigin}/v1/design-theme`;
const browser = await chromium.launch({
  executablePath:
    process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
});

try {
  const page = await browser.newPage();
  const themeRequests = [];
  const failedThemeRequests = [];
  const corsErrors = [];

  page.on('request', request => {
    if (request.url() === themeUrl) themeRequests.push(request);
  });
  page.on('requestfailed', request => {
    if (request.url() === themeUrl) {
      failedThemeRequests.push(
        request.failure()?.errorText || 'unknown failure',
      );
    }
  });
  page.on('console', message => {
    if (
      message.type() === 'error' &&
      /cors|cross-origin/i.test(message.text())
    ) {
      corsErrors.push(message.text());
    }
  });
  page.on('pageerror', error => {
    if (/cors|cross-origin/i.test(error.message))
      corsErrors.push(error.message);
  });

  const themeResponsePromise = page.waitForResponse(
    response => response.url() === themeUrl,
    {timeout: 60_000},
  );
  await page.goto(previewUrl, {waitUntil: 'domcontentloaded'});
  assert.equal(
    new URL(page.url()).origin,
    previewOrigin,
    'The mobile preview redirected to an unexpected origin.',
  );

  const response = await themeResponsePromise;
  await page.waitForTimeout(100);

  assert.ok(
    themeRequests.length > 0,
    'The app did not request its design theme.',
  );
  assert.equal(
    (await themeRequests[0].allHeaders()).origin,
    previewOrigin,
    'The theme request did not originate from the expected Expo preview.',
  );
  assert.deepEqual(
    failedThemeRequests,
    [],
    `The browser failed to load the theme: ${failedThemeRequests.join('; ')}`,
  );
  assert.deepEqual(corsErrors, [], 'The browser reported a CORS failure.');
  assert.equal(
    response.status(),
    200,
    'The theme endpoint did not return HTTP 200.',
  );
  assert.ok(
    ['*', previewOrigin].includes(
      response.headers()['access-control-allow-origin'],
    ),
    'The theme response did not allow the Expo preview origin.',
  );
  assert.equal((await response.json()).success, true);

  console.log(
    `Mobile theme preview passed: ${previewOrigin} loaded ${themeUrl} in Chromium.`,
  );
} finally {
  await browser.close();
}
