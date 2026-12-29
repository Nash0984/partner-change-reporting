function normalizeHttpOrigin(value: string): string {
  const trimmed = value.trim();
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;

  try {
    url = new URL(candidate);
  } catch {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL must be a valid HTTP or HTTPS URL.',
    );
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL must be a public HTTP or HTTPS origin without credentials.',
    );
  }

  return url.origin;
}

export function resolveApiBaseUrl(
  configuredUrl: string | undefined,
  browserOrigin: string | undefined,
  isWeb: boolean,
): string {
  if (configuredUrl?.trim()) return normalizeHttpOrigin(configuredUrl);
  if (isWeb && browserOrigin) return normalizeHttpOrigin(browserOrigin);
  return 'http://localhost:8080';
}
