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

const previewUrl = `${previewOrigin}/theme`;
const themeUrl = `${apiOrigin}/v1/design-theme`;
const initialThemeResponse = await fetch(themeUrl, {
  headers: {
    Accept: 'application/json',
    Origin: previewOrigin,
  },
});
assert.equal(
  initialThemeResponse.status,
  200,
  'The theme endpoint could not provide a baseline theme for the browser check.',
);
const initialTheme = await initialThemeResponse.json();
assert.equal(
  initialTheme.success,
  true,
  'The theme endpoint did not return a successful baseline theme.',
);
const staleTheme = initialTheme.themes?.find(
  option => option.id !== initialTheme.themeId,
);
assert.ok(
  staleTheme,
  'The theme endpoint must provide another option to verify that the API selection replaces a cached theme.',
);
const browser = await chromium.launch({
  executablePath:
    process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
});

try {
  const page = await browser.newPage();
  await page.addInitScript(
    ({key, value}) => window.localStorage.setItem(key, value),
    {
      key: 'benefits_companion_design_theme',
      value: staleTheme.id,
    },
  );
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
  const theme = await response.json();
  assert.equal(theme.success, true);
  assert.equal(
    typeof theme.themeId,
    'string',
    'The theme response did not include a selected theme ID.',
  );
  assert.equal(
    theme.themeId,
    initialTheme.themeId,
    'The selected theme changed while the browser check was running.',
  );
  const selectedTheme = theme.themes?.find(
    option => option.id === theme.themeId,
  );
  assert.ok(
    selectedTheme?.name,
    'The theme response did not include the selected theme name.',
  );

  const selectedThemeTestId = `theme-option-${theme.themeId}`;
  await page.waitForFunction(
    ({testId, heading}) => {
      const option = Array.from(
        document.querySelectorAll('[data-testid]'),
      ).find(element => element.getAttribute('data-testid') === testId);
      return (
        option?.innerText.includes('ACTIVE') &&
        document.body.innerText.includes(heading)
      );
    },
    {
      testId: selectedThemeTestId,
      heading: `Active: ${selectedTheme.name}`,
    },
    {timeout: 15_000},
  );

  const activeThemeIds = await page
    .locator('[data-testid^="theme-option-"]')
    .evaluateAll(options =>
      options
        .filter(option => option.innerText.includes('ACTIVE'))
        .map(option => option.getAttribute('data-testid')),
    );
  assert.equal(
    activeThemeIds.length,
    1,
    'The mobile interface did not show exactly one active design theme.',
  );
  assert.equal(
    activeThemeIds[0],
    selectedThemeTestId,
    'The mobile interface marked a different theme as active than the API returned.',
  );
  assert.equal(
    await page.evaluate(
      heading => document.body.innerText.includes(heading),
      `Active: ${selectedTheme.name}`,
    ),
    true,
    'The mobile screen heading did not match the theme returned by the API.',
  );

  console.log(
    `Mobile theme preview passed: Chromium loaded ${theme.themeId} from ${themeUrl} and marked it active at ${previewUrl}.`,
  );
} finally {
  await browser.close();
}
