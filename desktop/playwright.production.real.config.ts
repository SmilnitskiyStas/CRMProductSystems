import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.production.real.e2e.ts',outputDir:'test-results/production-real',workers:1,timeout:180_000,
reporter:[['list'],['json',{outputFile:'test-results/production-real.json'}]],use:{trace:'retain-on-failure'}});
