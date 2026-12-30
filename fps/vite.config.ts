import { defineConfig } from 'vite';

/** The first-person version builds on its own; the side-scroller's config is untouched. */
export default defineConfig({
  base: './',
  server: { fs: { allow: ['..'] } },
  worker: { format: 'es' },
  build: { outDir: '../dist-fps', emptyOutDir: true, chunkSizeWarningLimit: 1600, assetsInlineLimit: 200000 },
});
