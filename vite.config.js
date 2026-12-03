import { defineConfig } from 'vite';

// Relative base so the build works on GitHub Pages (/stack-the-sky/) or any static host.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', chunkSizeWarningLimit: 1000 },
});
