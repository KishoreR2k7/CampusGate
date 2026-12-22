import path from 'node:path';
import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const sharedDir = existsSync('/shared/economics.js')
  ? '/shared'
  : path.resolve(__dirname, '../shared');

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': sharedDir,
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    watch: {
      usePolling: true,
    },
    fs: {
      allow: ['/app', '/shared', path.resolve(__dirname, '..')],
    },
    proxy: {
      '/api': {
        target: 'http://server:4000',
        changeOrigin: true,
        xfwd: true,
      },
      '/socket.io': {
        target: 'http://server:4000',
        ws: true,
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
});
