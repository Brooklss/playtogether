import { defineConfig } from 'vite';

// base './' makes the build work from any sub-path (e.g. GitHub Pages /repo-name/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Keep three.js in its own long-cached chunk.
        manualChunks(id: string) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/trystero') || id.includes('@trystero-p2p')) return 'net';
          return undefined;
        },
      },
    },
  },
});
