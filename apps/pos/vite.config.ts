import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Ishlab chiqish rejimida interfeys 5174-portda, yadro (lokal API) 4310-portda ishlaydi.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:4310', changeOrigin: false } },
  },
  // Source map ishchi yig'ishga qo'shilmaydi (X6): u dastur manbasini brauzerga beradi.
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
