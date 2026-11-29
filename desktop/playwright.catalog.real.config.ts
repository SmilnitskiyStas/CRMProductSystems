import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.catalog.real.e2e.ts',outputDir:'test-results/catalog-real',workers:1,timeout:300_000,reporter:[['list'],['json',{outputFile:'test-results/catalog-real.json'}]],use:{trace:'retain-on-failure'}});
