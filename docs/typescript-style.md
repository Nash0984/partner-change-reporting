# TypeScript style

The workspace uses Google TypeScript Style (GTS) for TypeScript formatting and
linting across all TypeScript packages (`artifacts/`, `lib/`, and `scripts/`).

## Toolchain compatibility

GTS 7.0.0 is the latest upstream release, but its package still requests ESLint
9, which is end-of-life. The workspace uses ESLint 10.16.0 and overrides
GTS's ESLint dependency to that supported version. GTS does not yet declare
ESLint 10 compatibility, so re-check this override when upgrading GTS and
remove it once an upstream release supports ESLint 10.

## Commands

Run the full workspace TypeScript lint check from the workspace root:

```sh
pnpm run lint:ts
```

Format specific TypeScript files before linting:

```sh
pnpm run format:ts -- artifacts/api-server/src/app.ts
pnpm run lint:ts
```

The API server, shared design-token declarations, scripts, mobile app, and staff
web portal packages each expose a `lint:ts` alias that delegates to the same
full workspace check:

```sh
pnpm --filter @workspace/api-server run lint:ts
pnpm --filter @workspace/design-tokens run lint:ts
pnpm --filter @workspace/scripts run lint:ts
pnpm --filter @workspace/mobile run lint:ts
pnpm --filter @workspace/partner-change-reporting run lint:ts
```

Generated and build files (`**/dist/`, `**/.expo/`, and `**/expo-env.d.ts`) are
excluded in `eslint.config.js` so tool-generated output does not fail lint.

The shared TypeScript compiler settings also enforce consistent filename
casing. Package-specific module targets and compiler options remain unchanged;
the GTS compiler preset is not inherited wholesale.
