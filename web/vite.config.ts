import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// In development the API runs separately (npm run dev in the repo root, port 3000);
// Vite serves the web app on 5173 and forwards /api to it.
const API = process.env.API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: { '/api': API, '/healthz': API },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
