import { defineConfig } from 'vite';
import { duelAhead } from './scripts/duelAhead.ts';
import { oldPages } from './scripts/oldPages.ts';

// base './' makes the build work from any sub-path (e.g. GitHub Pages /repo-name/).
export default defineConfig({
  base: './',
  plugins: [oldPages(), duelAhead()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      // The second page is the phone as a controller (src/pad).
      input: ['index.html', 'pad.html'],
      output: {
        // Keep three.js in its own long-cached chunk.
        manualChunks(id: string) {
          if (id.includes('node_modules/three')) return 'three';
          return undefined;
        },
      },
    },
  },
});
