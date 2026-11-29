import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.adjustments.real.e2e.ts',outputDir:'test-results/adjustments-real',workers:1,timeout:90_000,
  reporter:[['list'],['json',{outputFile:'test-results/adjustments-real.json'}]]});
