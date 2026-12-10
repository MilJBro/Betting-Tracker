// The public app icons and manifest can be embedded by other sites (app-store tools, listings); nothing else can.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');
const PORT = 8100 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'bt-static-'));
let server;
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 's.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('icons and the manifest may be embedded elsewhere; the API and the app itself may not', { skip: !existsSync(dist) && 'client is not built' }, async () => {
  for (const path of ['/icon-512.png', '/apple-touch-icon.png', '/manifest.webmanifest']) {
    const r = await fetch(BASE + path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin', path);
  }
  assert.equal((await fetch(BASE + '/api/health')).headers.get('cross-origin-resource-policy'), 'same-origin', 'the API stays private');
  assert.equal((await fetch(BASE + '/sw.js')).headers.get('cross-origin-resource-policy'), 'same-origin');
});
