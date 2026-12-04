import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// On GitHub Pages the site lives under /<repo-name>/. The deploy workflow sets
// VITE_BASE to "/dirati/"; locally it is "/".
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || '/',
  build: {
    chunkSizeWarningLimit: 2000,
  },
});
