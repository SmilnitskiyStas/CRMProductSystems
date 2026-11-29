import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir:'./tests',testMatch:'desktop.packaged.e2e.ts',outputDir:'test-results/packaged',workers:1,timeout:30_000,
  reporter:[['list'],['json',{outputFile:'test-results/packaged.json'}]] });
