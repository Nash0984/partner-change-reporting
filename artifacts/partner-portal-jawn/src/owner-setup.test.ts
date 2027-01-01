import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';

// The server refuses a first owner who does not send the setup code. A second sign-up form that leaves the code
// out looks correct and always fails, so the portal keeps one call for it, on the owner setup page. The other call is a
// community partner making a password, which the server allows only for an email address the agency added.
void describe('first owner sign-up', () => {
  void it('has one owner sign-up call, and it sends the setup code', () => {
    const root = new URL('./', import.meta.url);
    const calls = readdirSync(root, {recursive: true, encoding: 'utf8'})
      .filter(file => /\.tsx?$/.test(file) && !file.endsWith('.test.ts'))
      .flatMap(file => {
        const source = readFileSync(new URL(file, root), 'utf8');
        return source
          .split('signUp.email(')
          .slice(1)
          .map(after => ({file, after: after.slice(0, 400)}));
      });
    assert.deepEqual(
      calls.map(call => call.file),
      ['pages/PartnerPage.tsx', 'pages/PlatformHealthPages.tsx'],
    );
    assert.match(calls[1].after, /'x-owner-setup-code': setupCode\b/);
  });
});
