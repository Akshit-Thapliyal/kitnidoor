import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  worker: { format: 'es' },
  // These know light-dark(), which has to be worked out where a colour is used, not at the root.
  build: { cssTarget: ['chrome123', 'firefox120', 'safari17.5'] },
  server: {
    proxy: {
      // The API compares the browser's address with this one, so the proxy must not change it.
      '/api': { target: 'http://localhost:3000', changeOrigin: false, ws: true },
    },
  },
});
