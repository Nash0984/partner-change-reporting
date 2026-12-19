import {useEffect, useState} from 'react';
import {api, type PasswordPolicy} from './api.ts';

// Used until the service answers, and when it cannot be reached. The server enforces the real minimum.
export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minimumLength: 8,
  floor: 6,
  ceiling: 64,
  default: 8,
};

export const passwordHint = (minimumLength: number) =>
  `Use at least ${minimumLength} characters.`;

export const passwordTooShortMessage = (minimumLength: number) =>
  `Use at least ${minimumLength} characters for the owner password.`;

// A policy from the service, with any missing or unusable number replaced by the default.
export function normalizePasswordPolicy(
  value: Partial<PasswordPolicy> | null | undefined,
): PasswordPolicy {
  const whole = (n: unknown, fallback: number) =>
    typeof n === 'number' && Number.isInteger(n) ? n : fallback;
  const floor = whole(value?.floor, DEFAULT_PASSWORD_POLICY.floor);
  const ceiling = whole(value?.ceiling, DEFAULT_PASSWORD_POLICY.ceiling);
  const minimum = whole(
    value?.minimumLength,
    DEFAULT_PASSWORD_POLICY.minimumLength,
  );
  return {
    minimumLength: Math.min(ceiling, Math.max(floor, minimum)),
    floor,
    ceiling,
    default: whole(value?.default, DEFAULT_PASSWORD_POLICY.default),
  };
}

// The current policy from the public route, for the sign-up hint and the input's minLength.
export function usePasswordPolicy(): PasswordPolicy {
  const [policy, setPolicy] = useState(DEFAULT_PASSWORD_POLICY);
  useEffect(() => {
    const controller = new AbortController();
    api
      .passwordPolicy(controller.signal)
      .then(result => setPolicy(normalizePasswordPolicy(result.passwordPolicy)))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return policy;
}
