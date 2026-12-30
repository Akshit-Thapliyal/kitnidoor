import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  worker: { format: 'es' },
  server: {
    proxy: {
      // The API compares the browser's address with this one, so the proxy must not change it.
      '/api': { target: 'http://localhost:3000', changeOrigin: false, ws: true },
    },
  },
});
