/**
 * Android ilovasi uchun yig'ish: `index.html` — kassir interfeysi (kompyuterdagi bilan bitta kod), `core.html` — kassa yadrosi.
 * Natija `dist-android/` — scripts/android.mts uni APK ichiga joylaydi.
 */
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { type UserConfig, defineConfig } from 'vite';

const shim = (name: string) => fileURLToPath(new URL(`./src/android/shims/${name}.ts`, import.meta.url));

export const androidConfig = (fiscal: 'unconfigured' | 'test'): UserConfig => ({
  root: fileURLToPath(new URL('.', import.meta.url)),
  mode: 'android',
  plugins: [
    react(),
    {
      // Yadro kodi `Buffer` ni global deb ishlatadi; importni faqat kerakli fayllarga qo'shamiz.
      name: 'kassa-buffer',
      transform(code, id) {
        if (id.includes('node_modules') || id.includes('/shims/') || !/\.ts$/.test(id) || !/\bBuffer\b/.test(code)) return null;
        return { code: `import { Buffer } from ${JSON.stringify(shim('buffer').replaceAll('\\', '/'))};\n${code}`, map: null };
      },
    },
  ],
  resolve: {
    alias: {
      'node:crypto': shim('crypto'), 'node:sqlite': shim('sqlite'),
      'node:fs': shim('node'), 'node:path': shim('node'), 'node:child_process': shim('node'),
    },
  },
  define: { __KASSA_FISCAL__: JSON.stringify(fiscal), 'process.platform': '"android"', 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'dist-android', emptyOutDir: true, sourcemap: false, target: 'chrome100', modulePreload: false,
    rollupOptions: { input: { index: fileURLToPath(new URL('./index.html', import.meta.url)), core: fileURLToPath(new URL('./core.html', import.meta.url)) } },
  },
});

export default defineConfig(androidConfig(process.env.KASSA_FISCAL === 'test' ? 'test' : 'unconfigured'));
