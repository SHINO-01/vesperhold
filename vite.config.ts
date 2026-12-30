import { defineConfig } from 'vitest/config';

// `base: './'` keeps every asset URL relative, so the build works from a user
// page, a project page or any sub-path without knowing the repository name.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three/ },
            { name: 'trystero', test: /node_modules[\\/](trystero|@trystero-p2p|@noble)/ },
          ],
        },
      },
    },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
