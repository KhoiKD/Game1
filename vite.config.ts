import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Lets tests read the packed models of the first-person version.
  assetsInclude: ['**/*.bin'],
  // Relative base so the build works on GitHub Pages and Netlify.
  base: './',
  build: {
    chunkSizeWarningLimit: 1800, // Phaser is large, and the fonts are inlined
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
