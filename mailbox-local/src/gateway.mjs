#!/usr/bin/env node
// 公開用の窓口（第2段階）。鍵つきHTTPSの手前に置く、MCP over HTTP の入口。
// - 127.0.0.1 だけで待ち受ける。外に出すのは、親方の承認後に、トンネルがここへつなぐ形で行う。
// - 鍵（Bearer）が無い・違うと、中身を一切見せずに断る。鍵は「名前=鍵」の組で、環境変数から読む。
// - 鍵に結びついた名前だけが送り主になる（道具の agent 引数ではなりすませない）。
// - 鍵の値は、ログにも画面にも出さない。ファイルにも書かない（親方が環境変数に入れる）。
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as mb from './db.mjs';
import { createServer } from './mcp-server.mjs';

const MIN_TOKEN_LENGTH = 32;
const MAX_BODY = 256 * 1024;
const FAIL_LIMIT = 20; // 1分あたりの失敗の上限（全体で数える）
const FAIL_WINDOW_MS = 60 * 1000;

const digest = (s) => createHash('sha256').update(s).digest();

// "名前=鍵,名前=鍵" を読む。短い鍵・重複・空は起動時に断る。
export function parseTokens(spec) {
  const entries = [];
  const names = new Set();
  const hashes = new Set();
  for (const part of String(spec ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf('=');
    const name = i > 0 ? part.slice(0, i).trim() : '';
    const token = i > 0 ? part.slice(i + 1).trim() : '';
    if (!name || !token) throw new Error('鍵の指定は「名前=鍵」の形にしてください。');
    if (token.length < MIN_TOKEN_LENGTH) throw new Error(`鍵が短すぎます（${MIN_TOKEN_LENGTH}文字以上）。`);
    const h = digest(token).toString('hex');
    if (names.has(name) || hashes.has(h)) throw new Error('名前または鍵が重複しています。');
    names.add(name);
    hashes.add(h);
    entries.push({ name, hash: digest(token) });
  }
  if (!entries.length) throw new Error('鍵が1つも指定されていません。環境変数 MAILBOX_GATEWAY_TOKENS に入れてください。');
  return entries;
}

function agentForToken(entries, token) {
  const h = digest(token);
  let found = null;
  for (const e of entries) if (timingSafeEqual(e.hash, h)) found = e.name; // 全件を比べる（時間で漏らさない）
  return found;
}

const send = (res, status, obj, extra = {}) => {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    ...extra,
  });
  res.end(body);
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too_large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('bad_json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function createGateway(db, { tokens, now = () => Date.now() }) {
  const entries = Array.isArray(tokens) ? tokens : parseTokens(tokens);
  let fails = [];

  const tooManyFails = () => {
    const t = now();
    fails = fails.filter((x) => t - x < FAIL_WINDOW_MS);
    return fails.length >= FAIL_LIMIT;
  };

  return http.createServer(async (req, res) => {
    try {
      const path = (req.url ?? '').split('?')[0];
      if (path === '/healthz') return send(res, 200, { ok: true }); // 中身なし。鍵不要。
      // `/mcp`（ヘッダーの鍵）か、`/mcp/鍵`（URLの中に鍵。ChatGPTのように鍵を送る欄が無いAI用）。
      const pm = /^\/mcp(?:\/([A-Za-z0-9_-]{16,128}))?\/?$/.exec(path);
      if (!pm) return send(res, 404, { ok: false, error: 'not_found' });

      if (tooManyFails()) return send(res, 429, { ok: false, error: 'too_many_failures' }, { 'retry-after': '60' });
      // 鍵は `Authorization: Bearer 鍵`、`X-Auth-Token: 鍵`、または URLの `/mcp/鍵` で受ける。
      const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const raw = m ? m[1] : /^\S+$/.test(req.headers['x-auth-token'] ?? '') ? req.headers['x-auth-token'] : (pm[1] ?? null);
      const agent = raw ? agentForToken(entries, raw) : null;
      if (!agent) {
        fails.push(now());
        return send(res, 401, { ok: false, error: 'unauthorized' }, { 'www-authenticate': 'Bearer' });
      }

      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' }, { allow: 'POST' });
      const body = await readJson(req);

      mb.touch(db, agent);
      const server = createServer(db, { defaultAgent: agent, lockAgent: true });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        transport.close();
        server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (res.headersSent) return res.end();
      send(res, e?.status ?? 500, { ok: false, error: e?.status ? e.message : 'internal_error' });
    }
  });
}

export function startGateway({ db, tokens, port = 8788, host = '127.0.0.1' }) {
  if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') {
    throw new Error('窓口は 127.0.0.1 だけで待ち受けます。');
  }
  const server = createGateway(db, { tokens });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const db = mb.openDb();
  const port = Number(process.env.MAILBOX_GATEWAY_PORT ?? 8788);
  try {
    await startGateway({ db, tokens: process.env.MAILBOX_GATEWAY_TOKENS, port });
  } catch (e) {
    console.error(`窓口を起動できません：${e.message}`);
    process.exit(1);
  }
  console.error(`窓口：http://127.0.0.1:${port}/mcp （鍵つき。公開はトンネルの承認後）`);
}
