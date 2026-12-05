import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { roomServer } from './scripts/roomServer.ts';

export default defineConfig({
  // roomServer: the LAN rooms for team play (docs/03 §7), in both `vite` and `vite preview`
  plugins: [react(), roomServer()],
  // three.js + postprocessing make one ~1.3 MB (360 KB gzip) chunk; expected for a 3D game.
  build: { chunkSizeWarningLimit: 1600 },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
