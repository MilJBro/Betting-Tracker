// Owner-only user management: list accounts and delete test accounts safely.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const PORT = 6600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-users-'));
const dbPath = join(dir, 'u.db');
let server;
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;

before(async () => {
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath, ADMIN_EMAILS: 'owner@example.com', JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('only the owner can list or delete accounts', async () => {
  const owner = (await reg('owner')).token; const reg1 = await reg('tester'); const other = await reg('stranger');
  assert.equal((await call('/api/admin/users', { token: reg1.token })).s, 403);
  assert.equal((await call('/api/admin/users')).s, 401);
  assert.equal((await call(`/api/admin/users/${other.user.id}`, { method: 'DELETE', token: reg1.token, body: { email: 'stranger@example.com' } })).s, 403);
  const list = (await call('/api/admin/users', { token: owner })).j.users;
  assert.deepEqual(list.map((u) => u.username).sort(), ['owner', 'stranger', 'tester']);
  assert.equal(list.find((u) => u.username === 'owner').you, true);
  assert.equal(list.find((u) => u.username === 'owner').owner, true);
  assert.equal(list.find((u) => u.username === 'tester').owner, false);
  assert.equal(JSON.stringify(list).includes('password'), false, 'no password data in the list');
});

test('deleting needs the right email, refuses owners, and removes the account and its data', async () => {
  const owner = (await call('/api/auth/login', { method: 'POST', body: { email: 'owner@example.com', password: 'correct-horse-9' } })).j;
  const t = await reg('tester2');
  await call('/api/bets', { method: 'POST', token: t.token, body: { selection: 'x', odds: 2, stake: 5, status: 'pending' } });
  await call('/api/track', { method: 'POST', token: t.token, body: { sid: 'tester-browser', path: '/' } });
  await call('/api/track', { method: 'POST', body: { sid: 'someone-else', path: '/' } });

  assert.equal((await call(`/api/admin/users/${t.user.id}`, { method: 'DELETE', token: owner.token, body: { email: 'wrong@example.com' } })).s, 400, 'wrong email');
  assert.equal((await call(`/api/admin/users/${t.user.id}`, { method: 'DELETE', token: owner.token, body: {} })).s, 400, 'no email');
  assert.equal((await call(`/api/admin/users/${owner.user.id}`, { method: 'DELETE', token: owner.token, body: { email: 'owner@example.com' } })).s, 403, 'cannot delete yourself');

  const ok = await call(`/api/admin/users/${t.user.id}`, { method: 'DELETE', token: owner.token, body: { email: ' Tester2@Example.com ' } });
  assert.equal(ok.s, 200);
  assert.equal((await call('/api/auth/me', { token: t.token })).s, 401, 'the deleted account can no longer sign in');
  assert.equal((await call('/api/admin/users', { token: owner.token })).j.users.some((u) => u.username === 'tester2'), false);
  assert.equal((await call(`/api/admin/users/${t.user.id}`, { method: 'DELETE', token: owner.token, body: { email: 'tester2@example.com' } })).s, 404, 'already gone');

  const db = new Database(dbPath, { readonly: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bets WHERE user_id = ?').get(t.user.id).n, 0, 'their bets are gone');
  const sessions = db.prepare('SELECT DISTINCT session_id FROM analytics_events').all().map((r) => r.session_id);
  assert.equal(sessions.includes('tester-browser'), false, 'their usage history is gone');
  assert.equal(sessions.includes('someone-else'), true, 'other visitors are untouched');
  db.close();
});
