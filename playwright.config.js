const { defineConfig, devices } = require('@playwright/test');

// These specs change server/storage/tree.json through request sequences (read
// the tree, PUT it back) and a direct file restore, which no server-side lock
// can make atomic, so they share one worker instead of running in parallel.
const TREE_MUTATING_SPECS = ['api-contract.spec.js', 'canvas-api.spec.js'];

module.exports = defineConfig({
  testDir: './test/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'tree-api',
      testMatch: TREE_MUTATING_SPECS,
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium',
      testIgnore: TREE_MUTATING_SPECS,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm start',
    url: 'http://localhost:3001',
    reuseExistingServer: !process.env.CI,
  },
});
