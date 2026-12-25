export function shouldRunMigrationsAtStartup(
  env?: Record<string, string | undefined>,
): boolean;

export function runDeployMigrations(input?: {
  env?: Record<string, string | undefined>;
}): Promise<{applied: string[]; current: string | null}>;
