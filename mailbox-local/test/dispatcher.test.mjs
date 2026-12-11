// 配達係（src/dispatcher.mjs）のテスト。Orcaは呼ばず、偽の起こす関数を差し込む。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mb from '../src/db.mjs';
import { runOnce, redeliverOnce, wakeText, ringOnce } from '../src/dispatcher.mjs';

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

test('1時間の上限は宛先ごと：上限の宛先だけ止まり、他の宛先は届く', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'chatgpt', 'ANT');
  const f = fake();
  await runOnce(db, { wake: f.ok, maxPerHour: 1 });
  req(db, 'chatgpt', 'ANT');
  req(db, 'chatgpt', 'HACHI');
  const r = await runOnce(db, { wake: f.ok, maxPerHour: 1 });
  assert.deepEqual(f.calls.map((c) => c[0]), ['ANT', 'HACHI']);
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

test('チャット宛ての返事（result）は届け、それ以外の宛先の返事は届けない', async () => {
  const db = mb.openDb(':memory:');
  const q = req(db, 'fuku-research', 'fuku-rakuten');
  mb.post(db, { sender: 'fuku-rakuten', recipient: 'fuku-research', kind: 'result', body: '答え', replyTo: q.id });
  mb.post(db, { sender: 'ANT', recipient: 'chatgpt', kind: 'result', body: '答え' });
  const f = fake();
  const opts = { wake: f.ok, workers: ['fuku-research', 'fuku-rakuten'], senders: ['fuku-research', 'fuku-rakuten', 'ANT'], resultTo: ['fuku-research', 'fuku-rakuten'] };
  await runOnce(db, opts);
  const tos = f.calls.map((c) => c[0]).sort();
  assert.deepEqual(tos, ['fuku-rakuten', 'fuku-research']);
});

test('宛先 anyone の依頼は、当番に1回だけ知らせる（当番なしなら飛ばす・取り済みは知らせない）', async () => {
  const db = mb.openDb(':memory:');
  req(db, 'muse', 'anyone');
  const f = fake();
  await runOnce(db, { wake: f.ok });
  assert.equal(f.calls.length, 0);
  await runOnce(db, { wake: f.ok, anyoneTo: 'ANT' });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][0], 'ANT');
  await runOnce(db, { wake: f.ok, anyoneTo: 'ANT' });
  assert.equal(f.calls.length, 1);
  const db2 = mb.openDb(':memory:');
  const t = req(db2, 'muse', 'anyone');
  mb.claim(db2, { id: t.id ?? t, agent: 'HACHI' });
  const f2 = fake();
  await runOnce(db2, { wake: f2.ok, anyoneTo: 'ANT' });
  assert.equal(f2.calls.length, 0);
});

test('起こし：新しい未読だけ、30分に1回、2回目の後は停止の知らせで終わる', async () => {
  const db = mb.openDb(':memory:');
  const send = (sender, recipient, body = '返事') => mb.post(db, { sender, recipient, kind: 'result', body });
  send('ANT', 'muse'); // 始める前の分
  const texts = [];
  const ring = async (x) => { texts.push(x); return true; };
  const MIN = 60 * 1000;
  const t0 = Date.now() + 60 * MIN; // 送り手の last_seen より後の時刻
  await ringOnce(db, { ring, now: t0 });
  assert.equal(texts.length, 0);
  send('ANT', 'muse');
  send('HACHI', 'muse', '【起こし記録】送った'); // 記録では起こさない
  await ringOnce(db, { ring, now: t0 });
  assert.equal(texts.length, 1);
  assert.ok(texts[0].includes('muse.ai'));
  await ringOnce(db, { ring, now: t0 + 10 * MIN });
  assert.equal(texts.length, 1);
  await ringOnce(db, { ring, now: t0 + 31 * MIN });
  assert.ok(texts[1].includes('2回目'));
  await ringOnce(db, { ring, now: t0 + 62 * MIN });
  assert.ok(texts[2].includes('何も送らず'));
  await ringOnce(db, { ring, now: t0 + 93 * MIN });
  assert.equal(texts.length, 3);
});

test('起こし：起こした後に相手が郵便受けを使えば、もう起こさない', async () => {
  const db = mb.openDb(':memory:');
  const texts = [];
  const ring = async (x) => { texts.push(x); return true; };
  await ringOnce(db, { ring, now: 1000 });
  mb.post(db, { sender: 'ANT', recipient: 'duet', kind: 'result', body: '返事' });
  const t0 = Date.now() - 60 * 60 * 1000;
  await ringOnce(db, { ring, now: t0 });
  mb.post(db, { sender: 'duet', recipient: 'ANT', kind: 'chat', body: '読んだ' });
  await ringOnce(db, { ring, now: t0 + 31 * 60 * 1000 });
  assert.equal(texts.length, 1);
});

const MIN = 60 * 1000;
async function delivered(db, now, to = 'HACHI') {
  const f = fake();
  await redeliverOnce(db, { wake: f.ok, now: now - MIN }); // 導入の印
  const m = mb.post(db, { sender: 'chatgpt', recipient: to, kind: 'request', body: '依頼', now });
  await runOnce(db, { wake: f.ok, now });
  return m;
}

test('届け直し：30分後に1回、60分後に2回目、そのあとは知らせを1回だけ', async () => {
  const db = mb.openDb(':memory:');
  const t0 = Date.now();
  await delivered(db, t0);
  const f = fake();
  const at = (min) => redeliverOnce(db, { wake: f.ok, now: t0 + min * MIN });
  assert.equal((await at(29)).resent.length, 0);
  assert.equal((await at(30)).resent.length, 1);
  assert.equal((await at(89)).resent.length, 0);
  assert.equal((await at(90)).resent.length, 1);
  assert.equal((await at(120)).noticed.length, 1);
  assert.equal((await at(200)).noticed.length, 0);
  assert.equal(f.calls.length, 2);
  assert.equal(mb.list(db, { from: 'dispatcher', kind: 'record' }).length, 2); // モコとクモ
});

test('届け直し：取り済み・郵便受けに触れた相手・返事・古い通は対象外', async () => {
  const db = mb.openDb(':memory:');
  const t0 = Date.now();
  const old = mb.post(db, { sender: 'chatgpt', recipient: 'SEAL', kind: 'request', body: '古い', now: t0 - 5 * MIN });
  await runOnce(db, { wake: fake().ok, now: t0 - 4 * MIN });
  const taken = await delivered(db, t0);
  mb.claim(db, { id: taken.id, agent: 'HACHI', now: t0 + MIN });
  mb.post(db, { sender: 'chatgpt', recipient: 'ANT', kind: 'request', body: '触れた', now: t0 });
  mb.post(db, { sender: 'chatgpt', recipient: 'RHINO', kind: 'result', body: '返事', now: t0 });
  await runOnce(db, { wake: fake().ok, now: t0, resultTo: ['RHINO'] });
  mb.touch(db, 'ANT', { now: t0 + 2 * MIN });
  const f = fake();
  const r = await redeliverOnce(db, { wake: f.ok, now: t0 + 40 * MIN });
  assert.deepEqual(r.resent, []);
  assert.ok(old.id);
});

test('上限に達していても届け直す', async () => {
  const db = mb.openDb(':memory:');
  const t0 = Date.now();
  await delivered(db, t0);
  for (let i = 1; i <= 5; i += 1) { req(db, 'chatgpt', 'HACHI'); db.prepare('INSERT INTO dispatched (message_id, recipient, notified_at) VALUES ((SELECT MAX(id) FROM messages), ?, ?)').run('HACHI', t0 + 20 * MIN + i); }
  const r = await redeliverOnce(db, { wake: fake().ok, now: t0 + 31 * MIN });
  assert.equal(r.resent.length, 1);
});

test('届け直しの後も普段の枠が減らない', async () => {
  const db = mb.openDb(':memory:');
  const t0 = Date.now();
  await delivered(db, t0);
  await redeliverOnce(db, { wake: fake().ok, now: t0 + 31 * MIN });
  req(db, 'chatgpt', 'HACHI');
  const r = await runOnce(db, { wake: fake().ok, now: t0 + 32 * MIN, maxPerHour: 2 });
  assert.equal(r.notified.length, 1);
});

test('上限は起こした回数：10通まとめは1回、11通目は次の回', async () => {
  const db = mb.openDb(':memory:');
  for (let i = 0; i < 11; i += 1) req(db, 'chatgpt', 'ANT');
  const f = fake();
  await runOnce(db, { wake: f.ok, maxPerHour: 2, now: 1_000_000 });
  await runOnce(db, { wake: f.ok, maxPerHour: 2, now: 1_030_000 });
  assert.deepEqual(f.calls.map((c) => c[1].length), [10, 1]);
});
