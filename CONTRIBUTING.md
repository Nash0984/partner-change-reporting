# Contributing

Thank you for your interest in contributing to Partner Change Reporting (`partner-portal-jawn`).

## Development Environment

- **Node.js:** 26 (see `.nvmrc`)
- **Package manager:** `pnpm@10.26.1`

Install dependencies and run verification before opening a pull request:

```bash
pnpm install --frozen-lockfile
bash scripts/verify.sh
```

## Privacy and Policy Standards

- Never commit or include real resident personally identifiable information (PII), household case records, partner API keys, or Ed25519 private keys in code, fixtures, tests, issues, or pull requests. Use synthetic demonstration records only.
- Cite primary statutory or regulatory sources when updating eligibility or reporting verification logic.

## Pull Request Process

1. Create a feature or fix branch off `main`.
2. Keep changes focused and ensure `bash scripts/verify.sh` passes locally.
3. Open a pull request against `main` for maintainer review.
