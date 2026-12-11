import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Ishlab chiqishda operator paneli 5175-portda; /api so'rovlari markaziy serverga (3100) yo'naltiriladi.
// Yig'ilgan panelni markaziy serverning o'zi beradi (apps/hub/src/static.ts).
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5175, strictPort: true, proxy: { '/api': { target: process.env.HUB_URL ?? 'http://127.0.0.1:3100' } } },
  // Source map ishchi yig'ishga qo'shilmaydi (X6): u dastur manbasini brauzerga beradi.
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
