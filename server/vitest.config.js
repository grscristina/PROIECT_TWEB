import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Fiecare fișier de test primește propria bază de date în memorie (migrată în tests/setup.js).
    // SCAN_URL gol: fără scanare în fundal. Testele I-EXT pornesc propriul simulator.
    env: { NODE_ENV: 'test', DB_FILE: ':memory:', SCAN_URL: '' },
    setupFiles: ['./tests/setupUploads.js', './tests/setup.js'],
    include: ['tests/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      // Excluderi justificate în docs/testing.md §9.
      exclude: ['src/index.js', 'src/config/**'],
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: './coverage',
      thresholds: { statements: 70, branches: 60, lines: 70, functions: 70 },
    },
  },
});
