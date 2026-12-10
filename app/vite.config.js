import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Profileringsbygget (npm run build:profile) använder Reacts profileringsversion,
// så att <Profiler> mäter renderingstider även i den byggda appen. Det hamnar i
// dist-profile/ och används bara av mätskriptet tools/matning-prestanda.mjs.
const profile = process.env.PROFILE === '1';

// Under utvecklingen körs PHP-servern parallellt (php -S localhost:8000 router.php
// i projektroten). Vite skickar vidare anrop till API:t och videofilerna dit.
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: profile ? { alias: { 'react-dom/client': 'react-dom/profiling' } } : {},
  build: {
    // Den byggda appen hamnar bredvid api/ så att den når API:t via ../api
    outDir: profile ? '../dist-profile' : '../dist',
    emptyOutDir: true
  },
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
      '/testdata': 'http://localhost:8000',
      '/uploads': 'http://localhost:8000'
    }
  }
});
