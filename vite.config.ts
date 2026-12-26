import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs, so the build also works under a sub-path (for example GitHub Pages).
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
