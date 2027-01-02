import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// Sending a message must survive a passing hiccup, so a saved bet still gets its "Added" confirmation.
let plan = []; const seen = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d));
  req.on('end', () => {
    seen.push(b);
    const step = plan.shift() || { status: 200 };
    res.statusCode = step.status; res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(step.status === 200 ? { ok: true, result: { message_id: 9 } } : { ok: false, description: 'nope', ...(step.body || {}) }));
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
process.env.DB_PATH = path.join(os.tmpdir(), `tgr-${Date.now()}.db`);
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.TELEGRAM_BOT_TOKEN = '123:dummy';
process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${fake.address().port}`;
const { say } = await import('../src/lib/telegram.js');

test('a message is sent again after a server error, and the confirmation still arrives', async () => {
  plan = [{ status: 502 }, { status: 200 }]; seen.length = 0;
  const r = await say('1', '✅ Added to Betbooks');
  assert.equal(r?.message_id, 9);
  assert.equal(seen.length, 2);
});
test('"too many requests" is waited out, not given up on', async () => {
  plan = [{ status: 429, body: { parameters: { retry_after: 1 } } }, { status: 200 }]; seen.length = 0;
  const t = Date.now(); const r = await say('1', 'hi');
  assert.equal(r?.message_id, 9); assert.ok(Date.now() - t >= 900, 'it waited about the time Telegram asked for');
});
test('a real refusal (blocked bot) is not retried, and never throws', async () => {
  plan = [{ status: 403 }]; seen.length = 0;
  assert.equal(await say('1', 'hi'), null);
  assert.equal(seen.length, 1);
});
test('it gives up after a few tries rather than hanging', async () => {
  plan = [{ status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }]; seen.length = 0;
  assert.equal(await say('1', 'hi'), null);
  assert.equal(seen.length, 3);
});
test.after(() => fake.close());
