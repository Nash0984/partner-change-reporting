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

const productBranding = {
  success: true,
  themeId: 'uswds',
  jawnWordmarkEnabled: true,
  productBrandingReady: true,
  updatedAt: null,
  themes: [],
};

async function preparePage(page: Page) {
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;

    if (path === '/v1/design-theme') {
      await route.fulfill({json: productBranding});
      return;
    }
    if (path === '/v1/eligibility/programs') {
      await route.fulfill({json: unavailableCatalog});
      return;
    }
    if (path === '/v1/health') {
      await route.fulfill({json: {success: true, database: 'connected'}});
      return;
    }
    if (path === '/v1/person/session') {
      await route.fulfill({
        status: 401,
        json: {error: 'No resident session', code: 'AUTH_REQUIRED'},
      });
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

async function preparePartnerGuide(page: Page) {
  await preparePage(page);
  await page.route('**/openapi.json', async route => {
    const module = (await import(
      new URL(
        '../../api-server/src/partner-reporting/openapi.js',
        import.meta.url,
      ).href
    )) as {
      openApiSpec: (origin: string) => Record<string, unknown>;
    };
    await route.fulfill({json: module.openApiSpec('/')});
  });
}

async function prepareStaffPage(
  page: Page,
  role: 'caseworker' | 'platform_admin',
) {
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;

    if (path === '/v1/design-theme') {
      await route.fulfill({json: productBranding});
      return;
    }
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
        json: {
          success: true,
          user: {
            username: 'visual-reviewer',
            displayName: 'Visual review',
            role,
            programs: role === 'caseworker' ? ['snap'] : [],
            mustChangePassword: false,
            isOwner: role === 'platform_admin',
          },
          secondFactor: {
            required: true,
            satisfied: true,
            method: 'totp',
            authenticatorEnrolled: true,
            passkeys: 0,
          },
        },
      });
      return;
    }
    if (path === '/v1/staff/queue') {
      await route.fulfill({json: {success: true, items: []}});
      return;
    }
    if (path === '/v1/platform-health/overview') {
      await route.fulfill({
        json: {
          success: true,
          window: '24h',
          windowLabel: 'Last 24 hours',
          generatedAt: '2026-12-28T12:00:00.000Z',
          totals: {
            checks: 0,
            errors: 0,
            errorRatePercent: 0,
            activeDeployments: 0,
          },
          deployments: [],
          byProgram: [],
          series: [],
          alerts: [],
        },
      });
      return;
    }
    if (path === '/v1/platform-health/retention') {
      await route.fulfill({
        json: {
          success: true,
          coverage: {
            total: 0,
            verified: 0,
            conditional: 0,
            scheduleUnverified: 0,
          },
          programs: [],
        },
      });
      return;
    }
    if (path === '/v1/platform-health/deployments') {
      await route.fulfill({json: {success: true, deployments: []}});
      return;
    }
    if (path === '/v1/platform-health/alerts') {
      await route.fulfill({json: {success: true, alerts: []}});
      return;
    }
    if (path === '/v1/platform-health/settings') {
      await route.fulfill({
        json: {
          success: true,
          settings: {
            errorRatePercent: 5,
            errorWindowMinutes: 15,
            staleAfterMinutes: 60,
            updatedAt: '2026-12-28T12:00:00.000Z',
          },
        },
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

    throw new Error(`Unexpected API request in staff visual test: ${path}`);
  });
}

async function capture(
  page: Page,
  path: string,
  ready: () => Promise<unknown>,
  prepare: (page: Page) => Promise<void> = preparePage,
  fullPage = true,
) {
  await prepare(page);
  await page.goto(path);
  await ready();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot({
    fullPage,
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
  });
}

test('public home layout', async ({page}) => {
  await capture(page, '/', () =>
    expect(page.getByTestId('heading-page')).toBeVisible(),
  );
  await expect(page.getByRole('link', {name: 'Partner Portal'})).toBeVisible();
  await expect(
    page.getByRole('heading', {name: 'Community partner reporting'}),
  ).toBeVisible();
  await expect(
    page.getByRole('link', {
      name: 'Read the community partner reporting guide',
    }),
  ).toHaveAttribute('href', '/developer/api');
  await expect(
    page.getByRole('link', {
      name: 'Community organizations: reporting guide',
    }),
  ).toHaveAttribute('href', '/developer/api');
  await expect(
    page.getByText(
      /Partner account holders sign in and check report status in the Partner tab of the Benefits Companion mobile app/,
    ),
  ).toBeVisible();
});

test('application unavailable layout', async ({page}) => {
  await capture(page, '/apply', () =>
    expect(page.getByTestId('status-public-apply-unavailable')).toBeVisible(),
  );
});

test('resident case access layout', async ({page}) => {
  await capture(page, '/consent', () =>
    expect(page.getByTestId('form-person-sign-in')).toBeVisible(),
  );
});

test('community partner guide layout', async ({page}) => {
  await capture(
    page,
    '/developer/api',
    async () => {
      await expect(
        page.getByRole('heading', {name: 'Community partner reporting'}),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', {name: 'Addresses you can call'}),
      ).toBeVisible();
    },
    preparePartnerGuide,
    false,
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

test('agency report queue layout', async ({page}) => {
  await capture(
    page,
    '/staff/queue',
    () => expect(page.getByText('No reports to show')).toBeVisible(),
    page => prepareStaffPage(page, 'caseworker'),
  );
  await expect(
    page.getByTestId('link-home').locator('.app-brand__title'),
  ).toHaveCSS('color', 'rgb(255, 255, 255)');
});

test('platform health dashboard layout', async ({page}) => {
  await capture(
    page,
    '/staff/platform-health',
    () => expect(page.locator('.platform-hero')).toBeVisible(),
    page => prepareStaffPage(page, 'platform_admin'),
  );
});

test('community partner guide has visible keyboard focus', async ({page}) => {
  await preparePage(page);
  await page.goto('/');
  const guide = page.getByRole('link', {
    name: 'Read the community partner reporting guide',
  });
  await page.keyboard.press('Tab');
  await guide.focus();
  await expect(guide).toHaveCSS('outline-style', 'solid');
  await expect
    .poll(() =>
      guide.evaluate(element =>
        Number.parseFloat(getComputedStyle(element).outlineWidth),
      ),
    )
    .toBeGreaterThanOrEqual(3);
});
