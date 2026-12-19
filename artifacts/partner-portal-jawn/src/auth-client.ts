import {createAuthClient} from 'better-auth/react';
import {magicLinkClient, twoFactorClient} from 'better-auth/client/plugins';
import {passkeyClient} from '@better-auth/passkey/client';
import {ssoClient} from '@better-auth/sso/client';

export const authClient = createAuthClient({
  baseURL: typeof window !== 'undefined' ? window.location.origin : '',
  plugins: [passkeyClient(), magicLinkClient(), ssoClient(), twoFactorClient()],
});
