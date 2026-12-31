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
  location: browser.window.location,
  history: browser.window.history,
  addEventListener: browser.window.addEventListener.bind(browser.window),
  removeEventListener: browser.window.removeEventListener.bind(browser.window),
  dispatchEvent: browser.window.dispatchEvent.bind(browser.window),
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: browser.window.navigator,
});
browser.window.scrollTo = () => {};

const [
  React,
  {cleanup, fireEvent, render, screen},
  {TaxHelpScreen},
  {PublicPage},
  {ProductBrandingProvider},
] = await Promise.all([
  import('react'),
  import('@testing-library/react'),
  import('./pages/PersonScreens'),
  import('./components/PublicPage'),
  import('./ProductBrandingContext'),
]);
// The page frame loads the program list. These tests do not need it.
globalThis.fetch = (async () =>
  new Response('{}', {status: 500})) as typeof fetch;

const referral = {
  id: 7,
  direction: 'benefits_to_vita',
  status: 'requested',
  targetPrograms: [],
  createdAt: '2026-12-01T12:00:00Z',
  contactNote: null,
} as unknown as Parameters<typeof TaxHelpScreen>[0]['referrals'][number];

function show() {
  const cancelled: number[] = [];
  render(
    React.createElement(ProductBrandingProvider, {
      children: React.createElement(PublicPage, {
        children: React.createElement(TaxHelpScreen, {
          referrals: [referral],
          busy: false,
          error: '',
          onAsk: async () => true,
          onCancel: (id: number) => cancelled.push(id),
        }),
      }),
    }),
  );
  fireEvent.click(screen.getByTestId('button-person-cancel-referral-7'));
  return cancelled;
}

afterEach(cleanup);
after(() => browser.window.close());

void describe('cancelling a tax help request', () => {
  void it('asks first and cancels only after the resident confirms', () => {
    const cancelled = show();
    assert.ok(screen.getByRole('alertdialog'));
    assert.deepEqual(cancelled, []);
    fireEvent.click(screen.getByTestId('button-confirm'));
    assert.deepEqual(cancelled, [7]);
    assert.equal(screen.queryByRole('alertdialog'), null);
  });

  void it('keeps the request when the resident backs out', () => {
    const cancelled = show();
    fireEvent.click(screen.getByRole('button', {name: 'Keep request'}));
    assert.deepEqual(cancelled, []);
    assert.equal(screen.queryByRole('alertdialog'), null);
  });
});
