import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: ['desktop.e2e.ts','desktop.receiving.e2e.ts','desktop.transfer.e2e.ts','desktop.writeoff.e2e.ts','desktop.production.e2e.ts','desktop.requests.e2e.ts','desktop.catalog.e2e.ts','desktop.pricing.e2e.ts','desktop.labels.e2e.ts','desktop.label-server.e2e.ts'], outputDir: process.env.AGRU_E2E_OUTPUT??'test-results/ui', workers: 1, timeout: 45_000,
  reporter: [['list'], ['json', { outputFile: process.env.AGRU_E2E_JSON??'test-results/e2e.json' }]],
  use: { trace: 'retain-on-failure' },
});
