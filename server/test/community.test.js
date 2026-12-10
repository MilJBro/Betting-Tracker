// Following, the public directory, the feed and owner moderation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 6900 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-comm-'));
let server;
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;
const bet = (token, o) => call('/api/bets', { method: 'POST', token, body: { selection: 'Sel', odds: 2, stake: 10, status: 'pending', sport: 'Football', ...o } });

before(async () => {
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'c.db'), ADMIN_EMAILS: 'boss@example.com', JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('the directory only lists people who opted in, and follow/unfollow works', async () => {
  const tipster = await reg('tipster'); const fan = await reg('fan'); const quiet = await reg('quiet');
  assert.equal((await call('/api/community/directory')).s, 401, 'sign-in required');

  const share = (await call('/api/share/enable', { method: 'POST', token: tipster.token })).j.share;
  assert.equal((await call('/api/share/listing', { method: 'POST', token: quiet.token, body: { listed: true } })).s, 400, 'no share page, cannot list');
  assert.equal((await call('/api/community/directory', { token: fan.token })).j.people.length, 0, 'sharing alone is not listing');
  assert.equal((await call('/api/share/listing', { method: 'POST', token: tipster.token, body: { listed: true } })).j.listed, true);

  const dir1 = (await call('/api/community/directory', { token: fan.token })).j.people;
  assert.equal(dir1.length, 1);
  assert.equal(dir1[0].name, 'tipster');
  assert.equal(dir1[0].following, false);
  assert.equal(JSON.stringify(dir1).includes('example.com'), false, 'no emails leak');
  assert.equal(dir1[0].publicId, share.publicId);

  assert.equal((await call(`/api/community/follow/${share.publicId}`, { method: 'POST', token: tipster.token })).s, 400, 'cannot follow yourself');
  assert.equal((await call('/api/community/follow/nope', { method: 'POST', token: fan.token })).s, 404);
  const f = await call(`/api/community/follow/${share.publicId}`, { method: 'POST', token: fan.token });
  assert.deepEqual(f.j, { following: true, followers: 1 });
  await call(`/api/community/follow/${share.publicId}`, { method: 'POST', token: fan.token });
  assert.equal((await call('/api/community/directory', { token: fan.token })).j.people[0].followers, 1, 'following twice counts once');
  assert.equal((await call(`/api/share/public/${share.publicId}`)).j.profile.followers, 1);
  assert.equal((await call('/api/community/following', { token: fan.token })).j.people.length, 1);
  assert.equal((await call(`/api/community/state/${share.publicId}`, { token: fan.token })).j.following, true);

  assert.equal((await call(`/api/community/follow/${share.publicId}`, { method: 'DELETE', token: fan.token })).j.following, false);
  assert.equal((await call('/api/community/following', { token: fan.token })).j.people.length, 0);

  // search
  assert.equal((await call('/api/community/directory?q=tip', { token: fan.token })).j.people.length, 1);
  assert.equal((await call('/api/community/directory?q=zzz', { token: fan.token })).j.people.length, 0);

  // Stopping sharing removes them from the directory and the follow list.
  await call(`/api/community/follow/${share.publicId}`, { method: 'POST', token: fan.token });
  await call('/api/share/disable', { method: 'POST', token: tipster.token });
  assert.equal((await call('/api/community/directory', { token: fan.token })).j.people.length, 0);
  assert.equal((await call('/api/community/following', { token: fan.token })).j.people.length, 0);
  assert.equal((await call(`/api/community/follow/${share.publicId}`, { method: 'POST', token: quiet.token })).s, 404);
});

test('the feed shows new bets from people you follow, honours privacy, and tracks unread', async () => {
  const a = await reg('feeda'); const b = await reg('feedb');
  const sa = (await call('/api/share/enable', { method: 'POST', token: a.token })).j.share;
  await bet(a.token, { selection: 'Before follow', stake: 20 });
  await call(`/api/community/follow/${sa.publicId}`, { method: 'POST', token: b.token });
  let feed = (await call('/api/community/feed', { token: b.token })).j;
  assert.equal(feed.unread, 0, 'bets from before you followed are not "new"');
  assert.equal(feed.items.length, 1);
  await new Promise((r) => setTimeout(r, 20));
  await bet(a.token, { selection: 'After follow', stake: 33 });
  feed = (await call('/api/community/feed', { token: b.token })).j;
  assert.equal(feed.unread, 1);
  assert.equal(feed.items[0].selection, 'After follow');
  assert.equal(feed.items[0].name, 'feeda');
  assert.equal(feed.items[0].stake, null, 'stakes stay private by default');
  assert.equal((await call('/api/community/unread', { token: b.token })).j.unread, 1);
  await call('/api/community/feed/seen', { method: 'POST', token: b.token });
  assert.equal((await call('/api/community/unread', { token: b.token })).j.unread, 0);

  // Hiding recent bets removes them from followers' feeds.
  const s = (await call('/api/settings', { token: a.token })).j;
  const settings = s.settings || s;
  await call('/api/settings', { method: 'PUT', token: a.token, body: { sharing: { ...settings.sharing, showRecentBets: false } } });
  assert.equal((await call('/api/community/feed', { token: b.token })).j.items.length, 0);
});

test('owner can hide an account from the community', async () => {
  const boss = await reg('boss'); const p = await reg('badname'); const f = await reg('viewer');
  const sp = (await call('/api/share/enable', { method: 'POST', token: p.token })).j.share;
  await call('/api/share/listing', { method: 'POST', token: p.token, body: { listed: true } });
  assert.equal((await call(`/api/admin/users/${p.user.id}/community-block`, { method: 'POST', token: f.token, body: { blocked: true } })).s, 403);
  assert.equal((await call(`/api/admin/users/${p.user.id}/community-block`, { method: 'POST', token: boss.token, body: { blocked: true } })).j.blocked, true);
  assert.equal((await call('/api/community/directory', { token: f.token })).j.people.some((x) => x.name === 'badname'), false);
  assert.equal((await call(`/api/community/follow/${sp.publicId}`, { method: 'POST', token: f.token })).s, 404);
  assert.equal((await call(`/api/share/public/${sp.publicId}`)).s, 404);
  assert.equal((await call('/api/share/listing', { method: 'POST', token: p.token, body: { listed: true } })).s, 403);
  const row = (await call('/api/admin/users', { token: boss.token })).j.users.find((u) => u.username === 'badname');
  assert.equal(row.blocked, true);
});

test('deleting your only tracker works: its bets go and a fresh empty one takes its place', async () => {
  const u = await reg('solo');
  const t1 = (await call('/api/trackers', { token: u.token })).j.trackers;
  assert.equal(t1.length, 1);
  await bet(u.token, { selection: 'Gone soon' });
  const del = await call(`/api/trackers/${t1[0].id}`, { method: 'DELETE', token: u.token });
  assert.equal(del.s, 200);
  assert.equal(del.j.replaced, true);
  const t2 = (await call('/api/trackers', { token: u.token })).j.trackers;
  assert.equal(t2.length, 1, 'still has one to log into');
  assert.equal(t2[0].placeholder, true, 'but it is a hidden stand-in, not a tracker the person has');
  assert.notEqual(t2[0].id, t1[0].id, 'and it is a new one');
  assert.equal((await call(`/api/bets?tracker=${t2[0].id}`, { token: u.token })).j.bets.length, 0, 'empty');
  assert.equal((await call(`/api/trackers/${t1[0].id}`, { method: 'DELETE', token: u.token })).s, 404, 'already gone');
});

test('after deleting your last tracker you have none until you create one (free accounts can too)', async () => {
  const u = await reg('fresh'); // a free account
  const only = (await call('/api/trackers', { token: u.token })).j.trackers[0];
  assert.equal(only.placeholder, false);
  await call(`/api/trackers/${only.id}`, { method: 'DELETE', token: u.token });
  let list = (await call('/api/trackers', { token: u.token })).j.trackers;
  assert.deepEqual(list.filter((t) => !t.placeholder), [], 'nothing real to show');

  // Starting again is allowed on a free plan, and the stand-in disappears.
  const made = await call('/api/trackers', { method: 'POST', token: u.token, body: { name: 'Tipster A' } });
  assert.equal(made.s, 201);
  list = (await call('/api/trackers', { token: u.token })).j.trackers;
  assert.deepEqual(list.map((t) => t.name), ['Tipster A'], 'only the new one is left');
  // ...but a second tracker is still a Pro feature.
  assert.equal((await call('/api/trackers', { method: 'POST', token: u.token, body: { name: 'B' } })).s, 402);

  // With no tracker, adding a bet is refused until one is created.
  const v = await reg('usesitanyway');
  const t0 = (await call('/api/trackers', { token: v.token })).j.trackers[0];
  await call(`/api/trackers/${t0.id}`, { method: 'DELETE', token: v.token });
  const refused = await bet(v.token, { selection: 'Straight in' });
  assert.equal(refused.s, 409);
  assert.equal(refused.j.noTracker, true);
  assert.match(refused.j.error, /Create one first/);
  const imp = await call('/api/bets/import', { method: 'POST', token: v.token, body: { bets: [{ selection: 'x', odds: 2, stake: 1 }] } });
  assert.ok(imp.s === 409 || imp.s === 402, 'import is refused too (Pro-only, or no tracker)');
  await call('/api/trackers', { method: 'POST', token: v.token, body: { name: 'Back again' } });
  assert.equal((await bet(v.token, { selection: 'Now it works' })).s, 201);
});
