import {expect, test, type Page} from '@playwright/test';

const unavailableCatalog = {
  success: true,
  rulePackageVersion: 'visual-test',
  instanceScope: {
    jurisdictionCode: null,
    jurisdictionName: null,
    agencyName: null,
    enabledPrograms: null,
    locked: false,
    lockedByEnv: false,
  },
  farmWorkQuestion: null,
  hearingRights: [],
  programCount: 0,
  programs: [],
  agencyWideFactSchemas: [],
  jurisdictions: [],
  agencyAdminExclusions: [],
  vitaCertificationTiers: [],
};

async function preparePage(page: Page) {
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;

    if (path === '/v1/eligibility/programs') {
      await route.fulfill({json: unavailableCatalog});
      return;
    }
    if (path === '/v1/health') {
      await route.fulfill({json: {success: true, database: 'connected'}});
      return;
    }
    if (path === '/v1/staff/session') {
      await route.fulfill({
        status: 401,
        json: {error: 'No staff session', code: 'AUTH_REQUIRED'},
      });
      return;
    }
    if (path === '/v1/staff/owner-setup/status') {
      await route.fulfill({
        json: {success: true, ownerExists: false, setupCodeRequired: true},
      });
      return;
    }
    if (path === '/v1/platform-health/password-policy') {
      await route.fulfill({
        json: {
          success: true,
          passwordPolicy: {
            minimumLength: 8,
            floor: 6,
            ceiling: 64,
            default: 8,
          },
        },
      });
      return;
    }

    throw new Error(`Unexpected API request in visual test: ${path}`);
  });
}

async function capture(
  page: Page,
  path: string,
  ready: () => Promise<unknown>,
) {
  await preparePage(page);
  await page.goto(path);
  await ready();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot({
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
  });
}

test('public home layout', async ({page}) => {
  await capture(page, '/', () =>
    expect(page.getByTestId('heading-page')).toBeVisible(),
  );
});

test('application unavailable layout', async ({page}) => {
  await capture(page, '/apply', () =>
    expect(page.getByTestId('status-public-apply-unavailable')).toBeVisible(),
  );
});

test('staff sign-in layout', async ({page}) => {
  await capture(page, '/staff', () =>
    expect(page.getByTestId('form-staff-sign-in')).toBeVisible(),
  );
});

test('first-owner setup layout', async ({page}) => {
  await capture(page, '/staff/owner-setup', () =>
    expect(
      page.getByRole('button', {name: 'Create platform owner'}),
    ).toBeVisible(),
  );
});
