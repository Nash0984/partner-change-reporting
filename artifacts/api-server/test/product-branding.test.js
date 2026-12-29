import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getJawnWordmarkEnabled} from '../src/platform-health/product-branding.js';

test('an unapplied wordmark migration returns the explicit default and readiness state', async () => {
  const query = async () => {
    const error = new Error('column jawn_wordmark_enabled does not exist');
    error.code = '42703';
    throw error;
  };
  assert.deepEqual(await getJawnWordmarkEnabled(query), {
    jawnWordmarkEnabled: true,
    productBrandingReady: false,
  });
});
