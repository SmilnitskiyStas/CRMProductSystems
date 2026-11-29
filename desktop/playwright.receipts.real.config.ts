import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.receipts.real.e2e.ts',outputDir:'test-results/receipts-real',workers:1,timeout:120_000,
  reporter:[['list'],['json',{outputFile:'test-results/receipts-real.json'}]]});
