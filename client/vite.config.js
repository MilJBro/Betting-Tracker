import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Fills the build id and the list of files to keep for offline use into the
// service worker (public/sw.js) once the bundle is written.
function offlineShell() {
  return {
    name: 'betbooks-offline-shell',
    apply: 'build',
    writeBundle(options, bundle) {
      const dir = options.dir || 'dist';
      const swPath = join(dir, 'sw.js');
      if (!existsSync(swPath)) return;
      const built = Object.keys(bundle)
        .filter((f) => /\.(js|css)$/.test(f))
        .map((f) => '/' + f);
      const urls = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png',
        '/apple-touch-icon.png', '/favicon.svg', '/favicon-48.png', ...built].sort();
      const html = bundle['index.html']?.source ?? '';
      const build = createHash('sha1')
        .update(urls.join('|')).update(String(html)).digest('hex').slice(0, 10);
      const src = readFileSync(swPath, 'utf8')
        .replace("'__BUILD__'", JSON.stringify(build))
        .replace("'__PRECACHE__'", JSON.stringify(JSON.stringify(urls)));
      writeFileSync(swPath, src);
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineShell()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
});
