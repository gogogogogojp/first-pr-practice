// 公開用の窓口のテスト。鍵は毎回ランダムに作る試験用の値で、本物ではない。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as mb from '../src/db.mjs';
import { startGateway, parseTokens } from '../src/gateway.mjs';

const key = () => randomBytes(24).toString('hex'); // 48文字
const post = (url, headers, body) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) });
const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } };

async function setup() {
  const db = mb.openDb(':memory:');
  const web = key();
  const other = key();
  const server = await startGateway({ db, tokens: `claude-web=${web},chatgpt=${other}`, port: 0 });
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  return { db, web, other, server, url, close: () => server.close() };
}

const connect = async (url, token) => {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return client;
};

test('鍵の読み取り：短い鍵・重複・空は断る', () => {
  assert.throws(() => parseTokens(''), /1つも/);
  assert.throws(() => parseTokens('a=short'), /短すぎ/);
  assert.throws(() => parseTokens(`a=${key()},a=${key()}`), /重複/);
  const k = key();
  assert.throws(() => parseTokens(`a=${k},b=${k}`), /重複/);
  assert.equal(parseTokens(`a=${key()}`).length, 1);
});

test('鍵なし・違う鍵・形の違う鍵は401で、中身を見せない', async () => {
  const s = await setup();
  try {
    for (const h of [{}, { authorization: 'Bearer wrong' }, { authorization: `Basic ${s.web}` }, { authorization: `Bearer ${s.web}x` }]) {
      const r = await post(s.url, h, INIT);
      assert.equal(r.status, 401);
      const t = await r.text();
      assert.ok(!t.includes('mailbox') && !t.includes('claude-web'), '断るとき内部の情報を出さない');
    }
    assert.equal((await fetch(s.url.replace('/mcp', '/nothing'))).status, 404);
    assert.equal((await fetch(s.url, { headers: { authorization: `Bearer ${s.web}` } })).status, 405, 'POST以外は断る');
    assert.equal((await fetch(s.url.replace('/mcp', '/healthz'))).status, 200);
  } finally {
    s.close();
  }
});

test('正しい鍵で道具が使える。送り主は鍵の名前に固定される', async () => {
  const s = await setup();
  try {
    const client = await connect(s.url, s.web);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(tools.includes('mailbox_post') && tools.includes('mailbox_ping'));
    // agent 引数で ANT になりすまそうとしても、送り主は claude-web になる
    const r = await client.callTool({ name: 'mailbox_post', arguments: { agent: 'ANT', to: 'owl', kind: 'chat', body: 'なりすまし試験' } });
    assert.equal(JSON.parse(r.content[0].text).message.sender, 'claude-web');
    assert.equal(mb.list(s.db, { from: 'ANT' }).length, 0);
    assert.equal(mb.list(s.db, { from: 'claude-web' }).length, 1);
    await client.close();
  } finally {
    s.close();
  }
});

test('鍵ごとに名前が分かれる／失敗が続くと429で止まる', async () => {
  const s = await setup();
  try {
    const c2 = await connect(s.url, s.other);
    const r = await c2.callTool({ name: 'mailbox_post', arguments: { to: 'anyone', kind: 'chat', body: 'こんにちは' } });
    assert.equal(JSON.parse(r.content[0].text).message.sender, 'chatgpt');
    await c2.close();

    let last = 0;
    for (let i = 0; i < 25; i++) last = (await post(s.url, { authorization: 'Bearer bad' }, INIT)).status;
    assert.equal(last, 429);
    assert.equal((await post(s.url, { authorization: `Bearer ${s.web}` }, INIT)).status, 429, '制限中は正しい鍵でも止める（総当たり対策）');
  } finally {
    s.close();
  }
});

test('予備のヘッダー X-Auth-Token でも、正しい鍵なら通り、違えば401', async () => {
  const s = await setup();
  try {
    assert.equal((await post(s.url, { 'x-auth-token': s.web }, INIT)).status, 200);
    assert.equal((await post(s.url, { 'x-auth-token': `${s.web}x` }, INIT)).status, 401);
  } finally {
    s.close();
  }
});

test('URLの中の鍵（/mcp/鍵）でも通る。違う鍵・短い鍵は401か404', async () => {
  const s = await setup();
  try {
    assert.equal((await post(`${s.url}/${s.other}`, {}, INIT)).status, 200);
    assert.equal((await post(`${s.url}/${s.other}x`, {}, INIT)).status, 401);
    assert.equal((await post(`${s.url}/short`, {}, INIT)).status, 404);
    // URLの鍵でも、送り主は鍵の名前（chatgpt）に固定される
    const c = new Client({ name: 't', version: '0' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${s.url}/${s.other}`)));
    const r = await c.callTool({ name: 'mailbox_post', arguments: { agent: 'ANT', to: 'anyone', kind: 'chat', body: 'URL鍵の試験' } });
    assert.equal(JSON.parse(r.content[0].text).message.sender, 'chatgpt');
    await c.close();
  } finally {
    s.close();
  }
});

test('127.0.0.1以外では起動しない', () => {
  const db = mb.openDb(':memory:');
  assert.throws(() => startGateway({ db, tokens: `a=${key()}`, host: '0.0.0.0' }), /127\.0\.0\.1/);
});
