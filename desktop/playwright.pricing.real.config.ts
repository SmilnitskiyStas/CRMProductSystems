import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.pricing.real.e2e.ts',outputDir:'test-results/pricing-real',workers:1,timeout:240_000,reporter:[['list'],['json',{outputFile:'test-results/pricing-real.json'}]],use:{trace:'retain-on-failure'}});
