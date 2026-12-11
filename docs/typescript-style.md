# TypeScript style

The workspace uses Google TypeScript Style (GTS) for TypeScript formatting and
linting. The rollout is staged so existing files are not reformatted in a
single, risky change.

## Toolchain compatibility

GTS 7.0.0 is the latest upstream release, but its package still requests ESLint
9, which is end-of-life. The workspace uses ESLint 10.16.0 and overrides
GTS's ESLint dependency to that supported version. The GTS API-source lint
command has been verified with this combination. GTS does not yet declare
ESLint 10 compatibility, so re-check this override when upgrading GTS and
remove it once an upstream release supports ESLint 10.

## Commands

From the workspace root, lint specific TypeScript files:

```sh
pnpm run lint:ts -- artifacts/api-server/src/app.ts
```

Format specific files before linting them:

```sh
pnpm run format:ts -- artifacts/api-server/src/app.ts
pnpm run lint:ts -- artifacts/api-server/src/app.ts
```

The API server, shared design-token declarations, and scripts packages each
have a `lint:ts` command for their current TypeScript source set:

```sh
pnpm --filter @workspace/api-server run lint:ts
pnpm --filter @workspace/design-tokens run lint:ts
pnpm --filter @workspace/scripts run lint:ts
```

Pass explicit file paths to keep checks scoped during staged adoption. Do not
run `gts fix` without paths until the remaining workspace files have been
reviewed for formatting changes.

## Adoption plan

1. **Initial package baseline:** format and lint the API server, shared
   design-token declarations, and scripts TypeScript sources; keep the existing
   build and test commands passing.
2. **New or edited TypeScript:** format and lint each new or touched TypeScript
   file in the same change, using explicit paths.
3. **Existing package files:** reformat and lint the remaining files in
   manageable package-level batches, validating each batch with that package's
   typecheck and tests.
4. **Workspace enforcement:** expand lint coverage to all TypeScript packages
   after their existing files pass, then make the full check part of routine
   validation.

The shared TypeScript compiler settings also enforce consistent filename
casing. Package-specific module targets and compiler options remain unchanged;
the GTS compiler preset is not inherited wholesale.
