import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'desktop.request-shipments.real.e2e.ts',outputDir:'test-results/request-shipments-real',workers:1,timeout:300_000,reporter:[['list'],['json',{outputFile:'test-results/request-shipments-real.json'}]],use:{trace:'retain-on-failure'}});
