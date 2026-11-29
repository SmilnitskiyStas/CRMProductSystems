import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.writeoffs.real.e2e.ts',outputDir:'test-results/writeoffs-real',workers:1,timeout:180_000,
reporter:[['list'],['json',{outputFile:'test-results/writeoffs-real.json'}]],use:{trace:'retain-on-failure'}});
