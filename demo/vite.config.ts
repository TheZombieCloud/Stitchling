// Builds the client with the in-memory mock backend, for stills and recordings (npm run shots, scripts/record-demo.mjs).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: here,
  base: './',
  plugins: [react(), tailwind()],
  resolve: { alias: { '@devvit/web/client': resolve(here, 'devvit-client.ts') } },
  build: {
    outDir: resolve(here, '../dist-demo'),
    emptyOutDir: true,
    rollupOptions: {
      input: { splash: resolve(here, 'splash.html'), lab: resolve(here, 'lab.html'), review: resolve(here, 'review.html'), shows: resolve(here, 'shows.html') },
    },
  },
});
