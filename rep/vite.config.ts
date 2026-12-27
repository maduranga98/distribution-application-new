import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = join(root, '..', 'dist-rep');

/** Writes the list of built files into the service worker, so the app opens with no signal. */
function precache(): Plugin {
  return {
    name: 'rep-precache',
    apply: 'build',
    closeBundle() {
      const assets = readdirSync(join(outDir, 'assets')).map((name) => `/assets/${name}`);
      const files = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', ...assets];
      const path = join(outDir, 'sw.js');
      const source = readFileSync(path, 'utf8')
        .replace('__FILES__', JSON.stringify(files))
        .replace('__VERSION__', String(Date.now()));
      writeFileSync(path, source);
    },
  };
}

export default defineConfig({
  root,
  // The same .env files as the dashboard.
  envDir: join(root, '..'),
  // Its own dependency cache: sharing the dashboard's breaks whichever dev server started first.
  cacheDir: join(root, '..', 'node_modules', '.vite-rep'),
  plugins: [react(), tailwindcss(), precache()],
  server: { port: 5174, fs: { allow: [join(root, '..')] } },
  build: { outDir, emptyOutDir: true },
});
