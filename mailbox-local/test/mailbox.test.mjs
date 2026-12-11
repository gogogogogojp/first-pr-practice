// 郵便受けのテスト。`npm test` で実行する。
// 1) 核（db.mjs）の動き  2) 別プロセスの2人のAIが1往復できること  3) チャット画面のAPIと安全柵
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as mb from '../src/db.mjs';
import { startViewer } from '../src/viewer.mjs';
import { agentFromArgs } from '../src/mcp-server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SERVER = resolve(here, '..', 'src', 'mcp-server.mjs');
const T0 = Date.parse('2026-12-06T14:00:00.000Z');
const MIN = 60 * 1000;

test('書く・読む：プロジェクトと返事のつながり', () => {
  const db = mb.openDb(':memory:');
  const a = mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'request', body: '検収をお願いします', project: '郵便受け', now: T0 });
  assert.equal(a.state, 'unread');
  assert.equal(a.project, '郵便受け');
  const b = mb.post(db, { sender: 'owl', recipient: 'ANT', kind: 'result', body: '検収しました', replyTo: a.id, now: T0 + MIN });
  assert.equal(b.project, '郵便受け', 'reply_to の通のプロジェクトを引きつぐ');
  const c = mb.post(db, { sender: 'ANT', recipient: 'anyone', kind: 'chat', body: '名前のない通', now: T0 + 2 * MIN });
  assert.equal(c.project, mb.UNCLASSIFIED);
  assert.deepEqual(mb.list(db, { project: '郵便受け' }).map((m) => m.id), [a.id, b.id]);
  assert.deepEqual(mb.list(db, { sinceId: a.id }).map((m) => m.id), [b.id, c.id]);
  assert.deepEqual(mb.list(db, { inboxFor: 'owl' }).map((m) => m.id), [a.id, c.id], 'anyone宛ても受信箱に入る');
  assert.deepEqual(mb.list(db, { limit: 2 }).map((m) => m.id), [b.id, c.id], 'sinceなしは新しい順の上位を古い順で');
});

test('安全柵：パスワード・キーらしい文字列と、不正な入力を断る', () => {
  const db = mb.openDb(':memory:');
  const bad = (body) => assert.throws(() => mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'chat', body }), { code: 'secret_detected' });
  bad('キーは sk-abcdefghijklmnopqrstuvwxyz123456 です');
  bad('password: Abcdef123456789');
  bad('Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123');
  bad('-----BEGIN PRIVATE KEY-----');
  // 普通の日本語の説明は通る
  mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'chat', body: 'パスワード：書かないでください。APIキーは親方が入れます' });
  assert.throws(() => mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'bogus', body: 'x' }), { code: 'bad_kind' });
  assert.throws(() => mb.post(db, { sender: 'A N T', recipient: 'owl', kind: 'chat', body: 'x' }), { code: 'bad_name' });
  assert.throws(() => mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'chat', body: '   ' }), { code: 'bad_text' });
  assert.throws(() => mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'chat', body: 'x', replyTo: 999 }), { code: 'not_found' });
  assert.throws(() => mb.heartbeat(db, { agent: 'ANT', activity: 'token=abcdefghijklmnop1234' }), { code: 'secret_detected' });
});

test('取り合い防止：同じ依頼は先の1人だけが取れる', () => {
  const db = mb.openDb(':memory:');
  const req = mb.post(db, { sender: '親方', recipient: 'anyone', kind: 'request', body: '調べてください', now: T0 });
  const r1 = mb.claim(db, { id: req.id, agent: 'ANT', now: T0 + 1 });
  const r2 = mb.claim(db, { id: req.id, agent: 'HACHI', now: T0 + 2 });
  assert.equal(r1.ok, true);
  assert.equal(r1.message.assignee, 'ANT');
  assert.deepEqual(r2, { ok: false, reason: 'already_claimed', assignee: 'ANT' });
  // 自分宛てでない依頼は取れない
  const direct = mb.post(db, { sender: '親方', recipient: 'owl', kind: 'request', body: 'owl専用', now: T0 });
  assert.deepEqual(mb.claim(db, { id: direct.id, agent: 'ANT' }), { ok: false, reason: 'not_addressed_to_you' });
  assert.equal(mb.claim(db, { id: direct.id, agent: 'owl' }).ok, true);
  const chat = mb.post(db, { sender: '親方', recipient: 'anyone', kind: 'chat', body: '雑談' });
  assert.equal(mb.claim(db, { id: chat.id, agent: 'ANT' }).reason, 'not_a_request');
  assert.equal(mb.claim(db, { id: 12345, agent: 'ANT' }).reason, 'not_found');
});

test('状態の変え方：戻せない・担当者だけが対応済みにできる', () => {
  const db = mb.openDb(':memory:');
  const req = mb.post(db, { sender: '親方', recipient: 'anyone', kind: 'request', body: '依頼' });
  assert.throws(() => mb.setState(db, { id: req.id, agent: 'ANT', state: 'done' }), { code: 'not_allowed' }, '取る前は対応済みにできない');
  mb.claim(db, { id: req.id, agent: 'ANT' });
  assert.throws(() => mb.setState(db, { id: req.id, agent: 'HACHI', state: 'done' }), { code: 'not_allowed' }, '担当者以外は不可');
  assert.throws(() => mb.setState(db, { id: req.id, agent: 'ANT', state: 'withdrawn' }), { code: 'not_allowed' }, '取り下げは書いた人だけ');
  assert.equal(mb.setState(db, { id: req.id, agent: 'ANT', state: 'done' }).state, 'done');
  assert.throws(() => mb.setState(db, { id: req.id, agent: 'ANT', state: 'seen' }), { code: 'closed' }, '戻せない');
  const w = mb.post(db, { sender: '親方', recipient: 'ANT', kind: 'chat', body: 'やっぱりなし' });
  assert.equal(mb.setState(db, { id: w.id, agent: '親方', state: 'withdrawn' }).state, 'withdrawn');
  assert.throws(() => mb.setState(db, { id: w.id, agent: 'ANT', state: 'unread' }), { code: 'closed' });
});

test('動作表示の判定：動作中／待機中／止まっている／確認できない', () => {
  const db = mb.openDb(':memory:');
  const roster = ['ANT', 'HACHI', 'owl', 'SEAL'];
  mb.heartbeat(db, { agent: 'ANT', activity: '依頼を読んでいます', now: T0 });
  mb.heartbeat(db, { agent: 'HACHI', activity: '見張り中', now: T0 - 30 * MIN });
  mb.heartbeat(db, { agent: 'owl', activity: null, now: T0 - 3 * 60 * MIN });
  mb.post(db, { sender: '親方', recipient: 'owl', kind: 'request', body: 'owl宛ての未処理', now: T0 - 3 * 60 * MIN });
  const by = Object.fromEntries(mb.agentsStatus(db, { roster, now: T0 + 5 * MIN }).map((a) => [a.name, a]));
  assert.equal(by.ANT.status, 'active');
  assert.equal(by.ANT.activity, '依頼を読んでいます');
  assert.equal(by.HACHI.status, 'idle');
  assert.equal(by.owl.status, 'stuck', '未処理の依頼があり2時間以上動きなし');
  assert.equal(by.owl.pending, 1);
  assert.equal(by.SEAL.status, 'unknown', '記録が無いので推測で動作中にしない');
  assert.equal(by.SEAL.label, '確認できない');
  // 未処理が無ければ、長く動いていなくても「止まっている」にはならない
  assert.equal(mb.judgeStatus({ lastSeenMs: T0 - 5 * 60 * MIN, pending: 0, now: T0 }), 'idle');
});

// ---- 別プロセスの2人のAIが、MCPで1往復する ----
async function connect(dbPath, agent) {
  const client = new Client({ name: `test-${agent}`, version: '0.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--disable-warning=ExperimentalWarning', SERVER],
    env: { ...process.env, MAILBOX_DB: dbPath, MAILBOX_AGENT: agent },
    stderr: 'ignore',
  });
  await client.connect(transport);
  return client;
}
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { isError: !!r.isError, data: JSON.parse(r.content[0].text) };
};

test('MCP：別プロセスの2人が、コピペなしで1往復できる。同時に取ると1人だけ成功', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mailbox-test-'));
  const dbPath = join(dir, 'mailbox.sqlite');
  const ant = await connect(dbPath, 'ANT');
  const owl = await connect(dbPath, 'owl');
  try {
    const tools = (await ant.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, [
      'mailbox_agents', 'mailbox_claim', 'mailbox_heartbeat', 'mailbox_list', 'mailbox_ping', 'mailbox_post', 'mailbox_set_state',
    ]);
    assert.equal((await call(ant, 'mailbox_ping')).data.pong, true);

    // ANT が依頼を書く
    const posted = await call(ant, 'mailbox_post', { to: 'anyone', kind: 'request', body: '検収をお願いします', project: '郵便受け' });
    assert.equal(posted.data.ok, true);
    const id = posted.data.message.id;

    // owl が受信箱で見つけ、取って、結果を返し、対応済みにする
    const inbox = await call(owl, 'mailbox_list', { inbox: true, state: 'unread' });
    assert.deepEqual(inbox.data.messages.map((m) => m.id), [id]);
    await call(owl, 'mailbox_heartbeat', { activity: '検収しています' });

    // 同時に2人が取りにいく：1人だけ成功
    const [c1, c2] = await Promise.all([call(owl, 'mailbox_claim', { id }), call(ant, 'mailbox_claim', { id })]);
    const winners = [c1, c2].filter((c) => c.data.ok);
    const losers = [c1, c2].filter((c) => !c.data.ok);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    assert.equal(losers[0].data.reason, 'already_claimed');

    // 担当になった方で結果を返す（勝った方の名前は実行ごとに変わる）
    const winnerName = winners[0].data.message.assignee;
    const winnerClient = winnerName === 'owl' ? owl : ant;
    const loserClient = winnerName === 'owl' ? ant : owl;
    const res = await call(winnerClient, 'mailbox_post', { to: 'ANT', kind: 'result', body: '検収しました。問題なし。', reply_to: id });
    assert.equal(res.data.message.project, '郵便受け');
    assert.equal((await call(winnerClient, 'mailbox_set_state', { id, state: 'done' })).data.message.state, 'done');
    // 負けた方は対応済みにできない
    assert.equal((await call(loserClient, 'mailbox_set_state', { id, state: 'done' })).isError, true);

    // 依頼を出した側が、結果を読める
    const back = await call(ant, 'mailbox_list', { project: '郵便受け' });
    assert.deepEqual(back.data.messages.map((m) => [m.kind, m.state]), [['request', 'done'], ['result', 'unread']]);

    // 秘密は断られ、エラーとして返る
    const secret = await call(ant, 'mailbox_post', { to: 'owl', kind: 'chat', body: 'password=abcdefghijklmnop1234' });
    assert.equal(secret.isError, true);
    assert.equal(secret.data.error, 'secret_detected');

    // 各AIの状態に反映される
    const agents = (await call(ant, 'mailbox_agents')).data.agents;
    assert.equal(agents.find((a) => a.name === 'owl').status, 'active');
    assert.equal(agents.find((a) => a.name === 'SEAL').status, 'unknown');
  } finally {
    await ant.close();
    await owl.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP：自分の名前（agent）が無いと断る', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mailbox-test-'));
  const client = new Client({ name: 'noname', version: '0.0.0' });
  const env = { ...process.env, MAILBOX_DB: join(dir, 'm.sqlite') };
  delete env.MAILBOX_AGENT;
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: ['--disable-warning=ExperimentalWarning', SERVER], env, stderr: 'ignore' }),
  );
  try {
    const r = await call(client, 'mailbox_post', { to: 'owl', kind: 'chat', body: 'こんにちは' });
    assert.equal(r.isError, true);
    assert.equal(r.data.error, 'agent_required');
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP：起動コマンドの --agent 引数で名前を渡せる（Orcaのボット用）', async () => {
  assert.equal(agentFromArgs(['--agent', 'ANT']), 'ANT');
  assert.equal(agentFromArgs(['--agent=owl']), 'owl');
  assert.equal(agentFromArgs(['--agent']), undefined);
  assert.equal(agentFromArgs(['--agent', '--other']), undefined);
  assert.equal(agentFromArgs([]), undefined);

  const dir = mkdtempSync(join(tmpdir(), 'mailbox-test-'));
  const env = { ...process.env, MAILBOX_DB: join(dir, 'm.sqlite') };
  delete env.MAILBOX_AGENT;
  const client = new Client({ name: 'argname', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--disable-warning=ExperimentalWarning', SERVER, '--agent', 'ANT'],
      env,
      stderr: 'ignore',
    }),
  );
  try {
    const r = await call(client, 'mailbox_post', { to: 'owl', kind: 'chat', body: '引数で名前を渡しました' });
    assert.equal(r.data.message.sender, 'ANT');
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- チャット画面 ----
function request(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((resolveReq, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolveReq({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('チャット画面：127.0.0.1だけ。読む・人が書く。別のサイトからの呼び出しは断る', async () => {
  const db = mb.openDb(':memory:');
  // autoWake を切らないと、試験の通が本物のボットを起こす
  const server = await startViewer({ db, port: 0, roster: ['ANT', 'SEAL'], autoWake: false });
  const port = server.address().port;
  try {
    assert.equal(server.address().address, '127.0.0.1', '外に公開しない');
    const page = await request(port, { headers: { host: `127.0.0.1:${port}` } });
    assert.equal(page.status, 200);
    assert.match(page.text, /AI共通の郵便受け/);
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);

    // 人（親方）が画面から書く
    const sent = await request(port, {
      method: 'POST', path: '/api/messages',
      headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 'ANT', kind: 'request', body: '画面からの依頼', project: '郵便受け' }),
    });
    assert.equal(sent.status, 201);
    assert.equal(JSON.parse(sent.text).message.sender, '親方');

    const msgs = await request(port, { path: '/api/messages?project=' + encodeURIComponent('郵便受け'), headers: { host: `127.0.0.1:${port}` } });
    assert.equal(JSON.parse(msgs.text).messages.length, 1);

    const agents = JSON.parse((await request(port, { path: '/api/agents', headers: { host: `127.0.0.1:${port}` } })).text).agents;
    assert.deepEqual(agents.map((a) => [a.name, a.status]), [['ANT', 'unknown'], ['SEAL', 'unknown']]);

    // 画面から送れない種類・秘密・別のHost・別のOriginは断る
    const post = (extra, bodyObj) => request(port, {
      method: 'POST', path: '/api/messages',
      headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', ...extra }, body: JSON.stringify(bodyObj),
    });
    assert.equal((await post({}, { kind: 'result', body: 'x' })).status, 400);
    assert.equal((await post({}, { kind: 'chat', body: 'password=abcdefghijklmnop1234' })).status, 400);
    assert.equal((await post({ origin: 'http://evil.example' }, { kind: 'chat', body: 'x' })).status, 403);
    const wrongHost = await request(port, { path: '/api/messages', headers: { host: 'evil.example' } });
    assert.equal(wrongHost.status, 403);
    const notJson = await request(port, { method: 'POST', path: '/api/messages', headers: { host: `127.0.0.1:${port}`, 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(notJson.status, 415);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('バックアップ：コピーに同じ通が入り、古いコピーは指定の数だけ残る', async () => {
  const { backup } = await import('../scripts/backup.mjs');
  const { readdirSync } = await import('node:fs');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'mailbox-backup-'));
  try {
    const db = mb.openDb(':memory:');
    mb.post(db, { sender: 'ANT', recipient: 'owl', kind: 'chat', body: '保存の試験', now: T0 });
    let last;
    for (let i = 0; i < 4; i++) last = backup({ db, dir, keep: 2, now: new Date(2026, 11, 7, 3, 0, i) });
    assert.equal(readdirSync(dir).length, 2, '新しい2個だけ残る');
    const copy = new DatabaseSync(last.file);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 1);
    copy.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('宛先は大文字小文字をそろえ、知らない名前は使える名前を添えて断る', () => {
  const db = mb.openDb(':memory:');
  const m = mb.post(db, { sender: 'Muse', recipient: 'ChatGPT', kind: 'request', body: '確認' });
  assert.equal(m.recipient, 'chatgpt');
  assert.equal(m.sender, 'muse');
  assert.equal(mb.claim(db, { id: m.id, agent: 'CHATGPT' }).ok, true);
  assert.throws(() => mb.post(db, { sender: 'muse', recipient: 'chatgtp', kind: 'chat', body: 'x' }), /使える名前：.*chatgpt/);
  assert.match(mb.deliveryNote('Duet'), /自動では届きません/);
  assert.equal(mb.deliveryNote('ANT'), null);
});
