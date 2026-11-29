import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.requests.real.e2e.ts',outputDir:'test-results/requests-real',workers:1,timeout:360_000,reporter:[['list'],['json',{outputFile:'test-results/requests-real.json'}]],use:{trace:'retain-on-failure'}});
