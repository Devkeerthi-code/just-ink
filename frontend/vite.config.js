import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  envDir: '..', // share the repo-root .env; only VITE_* values reach the browser
  server: { port: 3000, strictPort: true },
  preview: { port: 3000, strictPort: true },
});
