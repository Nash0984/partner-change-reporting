/**
 * Returns the path and query to request when `path` stays on `origin`, or null when it would leave it.
 *
 * A check such as `startsWith('/') && !startsWith('//')` is not enough: browsers drop tabs and line breaks and read a
 * backslash as a slash, so `/\evil.example` and `/<tab>/evil.example` resolve to another host. Resolving the path
 * against the origin and comparing origins catches those forms.
 */
export function sameOriginPath(path: string, origin: string): string | null {
  if (!path.startsWith('/')) return null;
  let url: URL;
  try {
    url = new URL(path, origin);
  } catch {
    return null;
  }
  if (url.origin !== new URL(origin).origin) return null;
  // Dot segments such as "/.//host" normalize to a path that starts with "//", which fetch reads as a
  // protocol-relative URL on another host.
  if (url.pathname.startsWith('//')) return null;
  return url.pathname + url.search;
}
