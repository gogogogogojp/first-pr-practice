import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mb from '../src/db.mjs';
import { createViewer } from '../src/viewer.mjs';

async function boot(orcaOverrides = {}) {
  const db = mb.openDb(':memory:');
  const woken = [];
  const orca = {
    listBots: async () => ({ ok: true, bots: [{ name: 'ANT', paused: false }, { name: 'slack-claude', paused: false }] }),
    wakeBot: async (a) => (woken.push(a), { ok: true, attempts: 1 }),
    projectTree: async () => ({ ok: true, projects: [] }),
    ...orcaOverrides,
  };
  const server = createViewer(db, { orca });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, body) => {
    const r = await fetch(base + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { db, server, call, woken, close: () => server.close() };
}
const settle = () => new Promise((r) => setTimeout(r, 50));

test('宛先なしは断る（誰から→誰宛が必須）', async () => {
  const t = await boot();
  const r = await t.call('/api/messages', { body: 'こんにちは', kind: 'chat' });
  assert.equal(r.status, 400);
  assert.equal(r.error, 'to_required');
  t.close();
});

test('PC内のボット宛は、見出しつきで自動で起こす。Slack系は起こさない', async () => {
  const t = await boot();
  const r = await t.call('/api/messages', { to: 'ANT', kind: 'request', body: '調べてください', project: '試験' });
  assert.equal(r.status, 201);
  await settle();
  assert.equal(t.woken.length, 1);
  assert.match(t.woken[0].body, /差出人：親方 → 宛先：ANT/);
  assert.match(t.woken[0].body, /mailbox_claim/);
  await t.call('/api/messages', { to: 'slack-claude', kind: 'request', body: 'こんにちは' });
  await settle();
  assert.equal(t.woken.length, 1);
  t.close();
});

test('お金の語は確認なしだと409。確認すれば送れる', async () => {
  const t = await boot();
  const r1 = await t.call('/api/messages', { to: 'ANT', kind: 'chat', body: '1000円で購入して', wake: false });
  assert.equal(r1.status, 409);
  assert.equal(r1.error, 'money_confirm_required');
  assert.deepEqual(r1.words.sort(), ['円', '購入'].sort());
  const r2 = await t.call('/api/messages', { to: 'ANT', kind: 'chat', body: '1000円で購入して', money_confirmed: true, wake: false });
  assert.equal(r2.status, 201);
  t.close();
});

test('設定の保存・非表示・メモ・プロジェクト作成と移動', async () => {
  const t = await boot();
  assert.equal((await t.call('/api/settings', { key: 'sound', value: true })).ok, true);
  assert.equal((await t.call('/api/settings', { key: 'evil', value: 1 })).ok, false);
  assert.equal((await t.call('/api/settings')).settings.sound, true);

  const m = (await t.call('/api/messages', { to: 'ANT', kind: 'chat', body: 'a', wake: false })).message;
  await t.call(`/api/messages/${m.id}/hide`, { hide: true });
  assert.equal((await t.call('/api/messages')).messages.length, 0);
  assert.equal((await t.call('/api/messages?include_hidden=1')).messages.length, 1);

  await t.call('/api/projects', { name: '空のプロジェクト' });
  assert.ok((await t.call('/api/projects')).projects.some((p) => p.project === '空のプロジェクト'));
  await t.call(`/api/messages/${m.id}/move`, { project: '空のプロジェクト' });
  assert.equal(mb.getMessage(t.db, m.id).project, '空のプロジェクト');

  const memo = (await t.call('/api/memos', { title: '下書き', body: '本文' })).memo;
  assert.equal((await t.call('/api/memos')).memos.length, 1);
  await t.call(`/api/memos/${memo.id}/delete`, {});
  assert.equal((await t.call('/api/memos')).memos.length, 0);
  t.close();
});

test('未読数：親方宛てのみ。記録は数えない', async () => {
  const t = await boot();
  mb.post(t.db, { sender: 'ANT', recipient: '親方', kind: 'result', body: '終わりました' });
  mb.post(t.db, { sender: '親方', recipient: '親方', kind: 'record', body: '記録' });
  const u = await t.call('/api/unread');
  assert.equal(u.total, 1);
  assert.equal(u.by_sender.ANT, 1);
  t.close();
});
