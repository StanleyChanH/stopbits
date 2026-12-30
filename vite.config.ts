/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Relative base: the build works from GitHub Pages (/<repo>/), any sub-path, and file:// previews.
  base: './',
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    projects: [
      {
        // Unit tests: pure engine code, runs in node.
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        // Throughput smoke tests: generous budgets so they never flake on slow CI runners.
        test: {
          name: 'bench',
          include: ['benchmarks/**/*.bench.ts'],
          environment: 'node',
          testTimeout: 60_000,
        },
      },
    ],
  },
})
