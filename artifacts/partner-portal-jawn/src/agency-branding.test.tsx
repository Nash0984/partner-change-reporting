import assert from 'node:assert/strict';
import {after, afterEach, describe, it} from 'node:test';
import {JSDOM} from 'jsdom';

const browser = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
});
Object.assign(globalThis, {
  window: browser.window,
  document: browser.window.document,
  HTMLElement: browser.window.HTMLElement,
  Node: browser.window.Node,
  MutationObserver: browser.window.MutationObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: browser.window.navigator,
});
browser.window.scrollTo = () => {};

const [
  React,
  {cleanup, fireEvent, render, screen, waitFor},
  {default: App},
  {Router},
  {memoryLocation},
  {getDesignTheme},
  {ProductBrandingProvider},
  {ProductBrandingSettings},
  {JawnWordmark},
] = await Promise.all([
  import('react'),
  import('@testing-library/react'),
  import('./App'),
  import('wouter'),
  import('wouter/memory-location'),
  import('@workspace/design-tokens'),
  import('./ProductBrandingContext'),
  import('./ProductBrandingSettings'),
  import('./JawnWordmark'),
]);
const {agencyBrandingFixture} = await import('./agency-branding.fixture');

let catalog = agencyBrandingFixture();
let jawnWordmarkEnabled = true;
let productBrandingReady = true;
const originalFetch = globalThis.fetch;

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const path = new URL(url, browser.window.location.origin).pathname;
  let status = 200;
  let payload: unknown;

  switch (path) {
    case '/v1/eligibility/programs':
      payload = catalog;
      break;
    case '/v1/health':
      payload = {success: true, database: 'connected'};
      break;
    case '/v1/design-theme':
      payload = {
        success: true,
        jawnWordmarkEnabled,
        productBrandingReady,
      };
      break;
    case '/v1/platform-health/product-branding':
      if (init?.method !== 'PUT') {
        status = 405;
        payload = {error: 'Method not allowed.'};
        break;
      }
      jawnWordmarkEnabled = JSON.parse(String(init.body)).jawnWordmarkEnabled;
      payload = {
        success: true,
        jawnWordmarkEnabled,
        productBrandingReady: true,
      };
      break;
    case '/v1/staff/session':
      status = 401;
      payload = {error: 'No staff session is active.'};
      break;
    case '/v1/staff/owner-setup/status':
      payload = {success: true, ownerExists: true, setupCodeRequired: true};
      break;
    default:
      status = 404;
      payload = {error: `Unexpected test request: ${path}`};
  }

  return new Response(JSON.stringify(payload), {
    status,
    headers: {'content-type': 'application/json'},
  });
}) as typeof fetch;

function renderApp(initialPath: string) {
  const location = memoryLocation({path: initialPath});
  return render(
    React.createElement(Router, {
      hook: location.hook,
      children: React.createElement(App),
    }),
  );
}

afterEach(() => {
  cleanup();
  catalog = agencyBrandingFixture();
  jawnWordmarkEnabled = true;
  productBrandingReady = true;
  document.documentElement.removeAttribute('data-agency-theme');
  document.documentElement.removeAttribute('style');
  document.title = '';
});

after(() => {
  globalThis.fetch = originalFetch;
  browser.window.close();
});

void describe('agency branding and demonstration paths', () => {
  void it('shows test-agency branding and demonstration guidance in public pages', async () => {
    catalog = agencyBrandingFixture({
      agencyName: 'UI Test Agency',
      themeId: 'cfa',
      demonstration: true,
    });

    renderApp('/');

    const homeLink = await screen.findByTestId('link-home');
    await waitFor(() => assert.equal(homeLink.textContent, 'UI Test Agency'));
    assert.ok(await screen.findByTestId('strip-demonstration'));
    assert.match(
      document.querySelector('.public-footer')?.textContent || '',
      /This site shows how a benefits agency could use the portal/,
    );
    assert.match(
      screen.getByTestId('link-start-apply').textContent || '',
      /Try it with made-up answers/,
    );
    const wordmark = await screen.findByRole('button', {name: 'Partner JAWN'});
    fireEvent.focus(wordmark);
    assert.ok(await screen.findByRole('tooltip'));
    fireEvent.click(wordmark);
    assert.ok(screen.getByRole('tooltip'));
    fireEvent.click(wordmark);
    await waitFor(() => assert.equal(screen.queryByRole('tooltip'), null));
    fireEvent.click(wordmark);
    assert.match(
      (await screen.findByRole('tooltip')).textContent || '',
      /Jawn is Philadelphia slang for “thing.”/,
    );
    fireEvent.keyDown(document, {key: 'Escape'});
    await waitFor(() => assert.equal(screen.queryByRole('tooltip'), null));
    await waitFor(() => {
      assert.equal(document.documentElement.dataset.agencyTheme, 'cfa');
      assert.equal(
        document.documentElement.style.getPropertyValue('--navy'),
        getDesignTheme('cfa').colors.chrome,
      );
      assert.match(document.title, /UI Test Agency$/);
    });

    fireEvent.click(screen.getByTestId('link-start-apply'));
    // One notice, the strip above every public page, says this is a demonstration.
    const strip = await screen.findByTestId('strip-demonstration');
    assert.match(strip.textContent || '', /This agency is made up/);
    assert.match(strip.textContent || '', /Nothing\s+you enter is saved/);
    assert.equal(
      screen.queryByTestId('status-public-apply-demonstration'),
      null,
    );
  });

  void it('lets platform administrators switch the shared mark off in both app headers', async () => {
    render(
      React.createElement(ProductBrandingProvider, {
        children: React.createElement(
          React.Fragment,
          null,
          React.createElement(JawnWordmark, {productName: 'Partner'}),
          React.createElement(ProductBrandingSettings, {canAdmin: true}),
        ),
      }),
    );

    const toggle = (await screen.findByRole('checkbox', {
      name: /Show JAWN after the product name/,
    })) as HTMLInputElement;
    assert.equal(toggle.checked, true);
    // WCAG 2.5.3: the visible words must match the button's name.
    assert.equal(
      screen.getByRole('button', {name: 'Partner JAWN'}).textContent,
      'Partner JAWN',
    );

    fireEvent.click(toggle);
    await waitFor(() => assert.equal(toggle.checked, false));
    assert.equal(jawnWordmarkEnabled, false);
    assert.equal(screen.queryByRole('button', {name: 'Partner JAWN'}), null);
    // Switched off, the product name stays and only the suffix goes.
    assert.ok(screen.getByText('Partner'));
  });

  void it('keeps the default mark visible but blocks edits before the database update runs', async () => {
    productBrandingReady = false;
    render(
      React.createElement(ProductBrandingProvider, {
        children: React.createElement(
          React.Fragment,
          null,
          React.createElement(JawnWordmark, {productName: 'Partner'}),
          React.createElement(ProductBrandingSettings, {canAdmin: true}),
        ),
      }),
    );

    assert.ok(await screen.findByRole('button', {name: 'Partner JAWN'}));
    assert.match(
      (await screen.findByText(/database update must run/)).textContent || '',
      /database update must run/,
    );
    assert.equal(screen.queryByRole('checkbox'), null);
  });

  void it('keeps application entry available when a real agency theme is selected', async () => {
    catalog = agencyBrandingFixture({
      themeId: 'editorial',
      demonstration: false,
    });

    renderApp('/');

    const homeLink = await screen.findByTestId('link-home');
    await waitFor(() => assert.equal(homeLink.textContent, 'UI Test Agency'));
    assert.equal(
      (await screen.findByTestId('link-start-apply')).textContent,
      'Start',
    );
    assert.equal(screen.queryByTestId('strip-demonstration'), null);
    await waitFor(() => {
      assert.equal(document.documentElement.dataset.agencyTheme, 'editorial');
      assert.equal(
        document.documentElement.style.getPropertyValue('--navy'),
        getDesignTheme('editorial').colors.chrome,
      );
    });

    fireEvent.click(screen.getByTestId('link-start-apply'));
    await waitFor(() =>
      assert.equal(
        screen.getByTestId('heading-page').textContent,
        'Apply for benefits',
      ),
    );
    assert.equal(screen.queryByTestId('strip-demonstration'), null);
    assert.ok(await screen.findByTestId('button-apply-start'));
  });

  void it('keeps staff sign-in available with agency branding and demo status', async () => {
    catalog = agencyBrandingFixture({
      themeId: 'cfa',
      demonstration: true,
    });

    renderApp('/staff');

    assert.ok(await screen.findByTestId('form-staff-sign-in'));
    const homeLink = await screen.findByTestId('link-home');
    await waitFor(() =>
      assert.match(homeLink.textContent || '', /UI Test Agency/),
    );
    assert.match(
      screen.getByText('Demonstration · made-up agency').textContent || '',
      /Demonstration · made-up agency/,
    );
    assert.ok(screen.getByTestId('input-staff-username'));
    assert.ok(screen.getByTestId('input-staff-password'));
    assert.ok(screen.getByTestId('button-staff-sign-in'));
    assert.ok(screen.getByTestId('button-staff-passkey-sign-in'));
    assert.ok(screen.getByTestId('button-staff-magic-link'));
    assert.ok(screen.getByTestId('button-staff-sso-sign-in'));
    await waitFor(() => {
      assert.equal(document.documentElement.dataset.agencyTheme, 'cfa');
      assert.equal(
        document.documentElement.style.getPropertyValue('--navy'),
        getDesignTheme('cfa').colors.chrome,
      );
    });

    fireEvent.click(screen.getByRole('button', {name: 'Show password'}));
    assert.equal(
      screen.getByTestId('input-staff-password').getAttribute('type'),
      'text',
    );
  });

  void it('keeps the no-agency application notice when no agency is configured', async () => {
    catalog = agencyBrandingFixture({
      agencyKey: undefined,
      agencyName: null,
      themeId: undefined,
      demonstration: false,
    });

    renderApp('/');

    assert.match(
      (await screen.findByTestId('link-find-benefits')).textContent || '',
      /Find benefits on USA.gov/,
    );
    assert.match(
      screen.getByTestId('heading-page').parentElement?.textContent || '',
      /No benefits agency uses this site yet/,
    );
    fireEvent.click(screen.getByTestId('link-nav-apply'));

    const unavailable = await screen.findByTestId(
      'status-public-apply-unavailable',
    );
    assert.match(
      unavailable.textContent || '',
      /No benefits agency uses this site yet/,
    );
    assert.equal(document.documentElement.dataset.agencyTheme, undefined);
    assert.equal(screen.queryByTestId('button-apply-start'), null);
  });
});
