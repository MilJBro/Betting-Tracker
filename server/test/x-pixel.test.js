// X ad tracking is off unless both IDs are set (and look right); the public pricing info says which.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'betbooks-xpixel-'));
const servers = [];
after(() => { servers.forEach((s) => s.kill()); rmSync(dir, { recursive: true, force: true }); });

async function pricingWith(extra, n) {
  const port = 7300 + Math.floor(Math.random() * 600);
  const base = `http://127.0.0.1:${port}`;
  const s = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(port), DB_PATH: join(dir, `${n}.db`), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development', ...extra },
    stdio: 'ignore',
  });
  servers.push(s);
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  return (await fetch(base + '/api/pricing')).json();
}

test('no IDs set: ad tracking is off', async () => {
  const p = await pricingWith({ X_PIXEL_ID: '', X_SIGNUP_EVENT_ID: '' }, 1);
  assert.equal(p.xPixel, null);
});

test('both IDs set: the browser is told what to use', async () => {
  const p = await pricingWith({ X_PIXEL_ID: 'abc12', X_SIGNUP_EVENT_ID: 'tw-abc12-def34' }, 2);
  assert.deepEqual(p.xPixel, { pixelId: 'abc12', signupEvent: 'tw-abc12-def34' });
});

test('only one ID, or a badly shaped one: stays off (nothing odd is ever put on a page)', async () => {
  assert.equal((await pricingWith({ X_PIXEL_ID: 'abc12', X_SIGNUP_EVENT_ID: '' }, 3)).xPixel, null);
  assert.equal((await pricingWith({ X_PIXEL_ID: '"><script>', X_SIGNUP_EVENT_ID: 'tw-abc12-def34' }, 4)).xPixel, null);
});
