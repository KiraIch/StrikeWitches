import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Development only: tells the page about changed art instead of reloading it (01 §1.7). */
const assetWatch = (): Plugin => ({
  name: 'sw-asset-watch',
  apply: 'serve',
  handleHotUpdate({ file, server }) {
    if (!/\/data\/assets\.json$|\/public\/assets\//.test(file)) return;
    try {
      const data: unknown = JSON.parse(readFileSync(new URL('data/assets.json', import.meta.url), 'utf8'));
      server.ws.send({ type: 'custom', event: 'sw:assets', data });
    } catch (error) {
      server.config.logger.warn(`assets.json not readable: ${String(error)}`);
    }
    // No module reload: the running sortie keeps going.
    return [];
  },
});

export default defineConfig({
  // Relative asset URLs, so the build also works under a sub-path (for example GitHub Pages).
  base: './',
  plugins: [assetWatch()],
  build: {
    target: 'es2022',
    // The data file is one JSON string (about 720 kB, 92 kB compressed); no code chunk comes near this.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // Three.js and the game data change far less often than the code, so each keeps its own cached file.
        manualChunks(id) {
          if (/\/node_modules\/three\/build\//.test(id)) return 'three';
          if (/\/(data|schemas)\/[a-z_.]+\.json$/.test(id)) return 'data';
          return undefined;
        },
      },
    },
  },
});
