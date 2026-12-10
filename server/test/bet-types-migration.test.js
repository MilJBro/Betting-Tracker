// Existing doubles and trebles that were saved as "Accumulator" are relabelled once, by their number of selections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('old two- and three-leg accumulators become a Double and a Treble; real accumulators and builders are untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bt-mig-'));
  const env = { ...process.env, DB_PATH: join(dir, 'm.db'), JWT_SECRET: 'test-secret-not-real-0123456789' };
  const run = (code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, cwd: process.cwd(), encoding: 'utf8' });
  try {
    // first start: make the schema, then plant the old-style rows and forget the migration happened
    const seed = run(`
      const { db } = await import('./src/lib/db.js');
      db.prepare("INSERT INTO users (id, email, username, password, created_at) VALUES ('u', 'a@b.c', 'u', 'x', 'now')").run();
      const t = db.prepare('SELECT id FROM trackers').get()?.id || 't1';
      if (!db.prepare('SELECT 1 FROM trackers WHERE id = ?').get(t)) db.prepare("INSERT INTO trackers (id, user_id, name, bankroll_start, position, created_at) VALUES (?, 'u', 'x', 0, 0, 'now')").run(t);
      const ins = db.prepare("INSERT INTO bets (id, user_id, tracker_id, placed_at, selection, bet_type, legs, odds, stake, status, created_at, updated_at) VALUES (?, 'u', ?, '2026-12-01', 's', ?, ?, 2, 10, 'pending', 'n', 'n')");
      const L = (n) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ selection: 'x' + i, odds: 0 })));
      ins.run('b2', t, 'Accumulator', L(2)); ins.run('b3', t, 'Accumulator', L(3)); ins.run('b4', t, 'Accumulator', L(4)); ins.run('bb', t, 'Bet builder', L(2)); ins.run('bs', t, 'Single', '[]');
      db.prepare("DELETE FROM app_kv WHERE key = 'bet_types_v2'").run();
    `);
    assert.equal(seed.status, 0, seed.stderr);
    const check = run(`
      const { db } = await import('./src/lib/db.js');
      console.log(JSON.stringify(Object.fromEntries(db.prepare('SELECT id, bet_type FROM bets').all().map((r) => [r.id, r.bet_type]))));
    `);
    assert.equal(check.status, 0, check.stderr);
    assert.deepEqual(JSON.parse(check.stdout.trim().split('\n').pop()), { b2: 'Double', b3: 'Treble', b4: 'Accumulator', bb: 'Bet builder', bs: 'Single' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
