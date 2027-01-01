import {defineConfig} from '@playwright/test';

const port = 4179;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: 'chromium',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}
      : {},
  },
  projects: [
    {
      name: 'desktop',
      use: {
        viewport: {width: 1440, height: 1000},
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'phone',
      use: {
        viewport: {width: 390, height: 844},
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'tablet',
      use: {
        viewport: {width: 768, height: 1024},
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command:
      `PORT=${port} BASE_PATH=/ API_PROXY_TARGET=http://127.0.0.1:8080 ` +
      'pnpm --filter @workspace/partner-portal-jawn run dev',
    url: `http://127.0.0.1:${port}`,
    timeout: 60_000,
    reuseExistingServer: !process.env.CI,
  },
});
