// 配達係（src/dispatcher.mjs）のテスト。Orcaは呼ばず、偽の起こす関数を差し込む。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mb from '../src/db.mjs';
import { runOnce, wakeText } from '../src/dispatcher.mjs';

const req = (db, sender, recipient) => mb.post(db, { sender, recipient, kind: 'request', body: '依頼' });
const fake = () => {
  const calls = [];
  return {
    calls,
    ok: async (to, ids) => { calls.push([to, ids]); return true; },
    ng: async () => { throw new Error('boom'); },
  };
};

test('対象の依頼だけ起こす（ワーカー宛て・許可した送り主・依頼）', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'chatgpt', 'ANT'); // 起こす
  req(db, 'chatgpt', 'slack-codex'); // 宛先が対象外
  req(db, 'stranger', 'HACHI'); // 送り主が対象外
  mb.post(db, { sender: 'chatgpt', recipient: 'ANT', kind: 'chat', body: '雑談' }); // 依頼ではない
  const f = fake();
  const r = await runOnce(db, { wake: f.ok });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][0], 'ANT');
  assert.equal(r.notified.length, 1);
});

test('同じ通は二度知らせない', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'muse', 'owl');
  const f = fake();
  await runOnce(db, { wake: f.ok });
  await runOnce(db, { wake: f.ok });
  assert.equal(f.calls.length, 1);
});

test('同じ宛先への複数の依頼は、知らせを1通にまとめる', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'chatgpt', 'ANT');
  req(db, 'duet', 'ANT');
  req(db, 'chatgpt', 'RHINO');
  const f = fake();
  await runOnce(db, { wake: f.ok });
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls.find((c) => c[0] === 'ANT')[1].length, 2);
});

test('失敗が上限に達したら、親方に知らせて止まる', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'chatgpt', 'SEAL');
  const f = fake();
  for (let i = 0; i < 3; i += 1) await runOnce(db, { wake: f.ng, maxAttempts: 3 });
  const after = await runOnce(db, { wake: f.ok, maxAttempts: 3 });
  assert.equal(after.notified.length, 0); // もう試さない
  const notes = mb.list(db, { to: mb.HUMAN, from: 'dispatcher' });
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /起こせませんでした/);
});

test('失敗のあと成功すれば、知らせたことになる', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'chatgpt', 'PORPOISE');
  const f = fake();
  await runOnce(db, { wake: f.ng });
  const r = await runOnce(db, { wake: f.ok });
  assert.equal(r.notified.length, 1);
});

test('1時間の上限を超えたら知らせない', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'chatgpt', 'ANT');
  req(db, 'chatgpt', 'HACHI');
  const f = fake();
  const r = await runOnce(db, { wake: f.ok, maxPerHour: 1 });
  assert.equal(f.calls.length, 1);
  assert.equal(r.skippedByLimit.length, 1);
});

test('大文字小文字は同じ名前として扱い、取り済みの依頼は起こさない', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'ChatGPT', 'ant');
  const taken = req(db, 'chatgpt', 'HACHI');
  mb.claim(db, { id: taken.id, agent: 'HACHI' });
  const f = fake();
  await runOnce(db, { wake: f.ok });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][0], 'ANT');
});

test('起こす文面：通の番号と、承認が要る操作の注意が入る', () => {
  const t = wakeText([3, 5]);
  assert.match(t, /通3・通5/);
  assert.match(t, /要承認/);
});
