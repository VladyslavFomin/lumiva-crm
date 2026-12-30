import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// в разработке /api и /media отдаёт сервер сайта (npm run server): ключ CRM в браузер не попадает
const site = 'http://127.0.0.1:4180';
export default defineConfig({
  plugins: [react()],
  server: { port: 5180, proxy: { '/api': site, '/media': site } },
});
