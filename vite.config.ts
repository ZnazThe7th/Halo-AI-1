import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Do not add `define` entries for keys. Anything defined here ends up in files every visitor can read.
export default defineConfig({
  server: {
    port: 3000,
    host: '0.0.0.0',
    proxy: { '/api': 'http://localhost:3001', '/mcp': 'http://localhost:3001', '/.well-known/oauth': 'http://localhost:3001' }, // npm run dev:api
  },
  plugins: [react()],
});
