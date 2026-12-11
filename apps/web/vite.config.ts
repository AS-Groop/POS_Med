import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Ishlab chiqishda panel 5173-portda; /api so'rovlari markaziy serverga (3000) yo'naltiriladi.
// Ishchi muhitda xuddi shu yo'naltirishni teskari proksi (nginx/Caddy) bajaradi.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:3000', rewrite: (path) => path.replace(/^\/api/, '') } },
  },
  // Source map ishchi yig'ishga qo'shilmaydi (X6): u dastur manbasini brauzerga beradi.
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
