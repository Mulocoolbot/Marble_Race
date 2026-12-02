import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: {
    format: 'es',
  },
  build: {
    rolldownOptions: {
      output: {
        // Vite 8 / Rolldown native equivalent of manualChunks to isolate heavy 3D, physics, and Firebase vendors.
        codeSplitting: {
          groups: [
            {
              name: 'firebase-firestore',
              test: /node_modules\/@firebase\/firestore/,
              priority: 30,
            },
            {
              name: 'firebase-auth',
              test: /node_modules\/@firebase\/auth/,
              priority: 25,
            },
            {
              name: 'rapier-vendor',
              test: /node_modules\/@dimforge\/rapier3d-compat\//,
              priority: 24,
            },
            {
              name: 'three-vendor',
              test: /node_modules\/three\//,
              priority: 22,
            },
            {
              name: 'kokoro-tts-vendor',
              test: /node_modules\/(kokoro-js|@huggingface\/transformers|onnxruntime-web|phonemizer)\//,
              priority: 23,
            },
            {
              name: 'firebase-core',
              test: /node_modules\/(@firebase|firebase)\//,
              priority: 20,
            },
            {
              name: 'react-vendor',
              test: /node_modules\/(react|react-dom|scheduler|zustand)\//,
              priority: 15,
            },
            {
              name: 'zod-vendor',
              test: /node_modules\/zod\//,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    maxWorkers: 2,
  },
});
