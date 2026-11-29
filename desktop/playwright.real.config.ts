import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir:'./tests',testMatch:'desktop.real.e2e.ts',outputDir:'test-results/real',workers:1,timeout:60_000,
  reporter:[['list'],['json',{outputFile:'test-results/real-api.json'}]] });
