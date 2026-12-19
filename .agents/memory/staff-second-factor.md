---
name: Staff second factor required
description: Staff sign-in needs a second factor on the server; the 8 character password minimum depends on it.
---

Every staff and platform route refuses a session that has not passed a second factor: an authenticator app code or backup code (Better Auth two-factor plugin) or a passkey sign-in with user verification required. A password, a magic link or agency SSO alone reaches only sign-out, the session status and enrollment. The server records the factor each session passed in `staff_session_assurance` (migration 0026). The platform owner resets another person's second factor from the platform accounts page, and each reset is audit-logged.

**Why:** NIST SP 800-63B-4 allows an 8 character password only with a second factor, and Gitar flagged the missing one after the minimum dropped to 8. Graham approved building it (December 19, 2026).

**How to apply:** Do not add a staff route that skips `currentStaff` plus the second factor refusal. Do not raise the password minimum back or drop the second factor without telling the owner that the two go together. Better Auth is cached per process, so a restart follows migration 0026.
