// The demo scripts drop and refill their database, so they accept only a database on this computer named demo_video.
export function requireLocalDatabase(url) {
  const parsed = new URL(url || 'postgres://unset/unset');
  if (
    !['localhost', '127.0.0.1'].includes(parsed.hostname) ||
    parsed.pathname !== '/demo_video' ||
    parsed.search
  )
    throw new Error(
      'Set DEMO_DATABASE_URL to postgres://USER:PASSWORD@127.0.0.1:5432/demo_video. No database changes were made.',
    );
  return parsed;
}
