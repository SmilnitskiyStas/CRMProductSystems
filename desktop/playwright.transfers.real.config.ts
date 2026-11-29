import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.transfers.real.e2e.ts',outputDir:'test-results/transfers-real',workers:1,timeout:180_000,
  reporter:[['list'],['json',{outputFile:'test-results/transfers-real.json'}]],use:{trace:'retain-on-failure'}});
