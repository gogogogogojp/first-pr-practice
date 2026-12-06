#!/usr/bin/env node
// チャット画面のサーバー。127.0.0.1 だけで待ち受ける（外には出さない）。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as mb from './db.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const INDEX_PATH = resolve(here, '..', 'public', 'index.html');
const MAX_BODY_BYTES = 64 * 1024;

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY_BYTES) throw new mb.MailboxError('too_large', '送る内容が大きすぎます。');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new mb.MailboxError('bad_json', 'JSONとして読めません。');
  }
}

export function createViewer(db, { roster = mb.DEFAULT_ROSTER } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address()?.port;
      const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
      // 別のサイトから勝手に呼ばれるのを防ぐ（DNS rebinding・CSRF 対策）
      if (!allowedHosts.has(req.headers.host ?? '')) return sendJson(res, 403, { ok: false, error: 'bad_host' });
      const origin = req.headers.origin;
      if (origin && ![...allowedHosts].some((h) => origin === `http://${h}`)) {
        return sendJson(res, 403, { ok: false, error: 'bad_origin' });
      }

      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      const path = url.pathname;

      if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
        const html = await readFile(INDEX_PATH);
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (req.method === 'GET' && path === '/api/ping') return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      if (req.method === 'GET' && path === '/api/projects') return sendJson(res, 200, { ok: true, projects: mb.projects(db) });
      if (req.method === 'GET' && path === '/api/agents') {
        return sendJson(res, 200, { ok: true, now: new Date().toISOString(), agents: mb.agentsStatus(db, { roster }) });
      }
      if (req.method === 'GET' && path === '/api/messages') {
        const q = url.searchParams;
        const messages = mb.list(db, {
          project: q.get('project') || undefined,
          sinceId: Number(q.get('since_id')) || 0,
          limit: Number(q.get('limit')) || 200,
        });
        return sendJson(res, 200, { ok: true, messages });
      }
      if (req.method === 'POST' && path === '/api/messages') {
        if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
          return sendJson(res, 415, { ok: false, error: 'json_only' });
        }
        const b = await readJson(req);
        if (!['chat', 'request'].includes(b.kind ?? 'chat')) {
          return sendJson(res, 400, { ok: false, error: 'bad_kind', message: '画面から送れる種類は chat か request です。' });
        }
        const message = mb.post(db, {
          sender: mb.HUMAN,
          recipient: b.to || mb.ANYONE,
          kind: b.kind ?? 'chat',
          body: b.body,
          project: b.project,
        });
        return sendJson(res, 201, { ok: true, message });
      }
      return sendJson(res, 404, { ok: false, error: 'not_found' });
    } catch (e) {
      if (e instanceof mb.MailboxError) return sendJson(res, 400, { ok: false, error: e.code, message: e.message });
      return sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
  });
  return server;
}

export function startViewer({ db, port = 8787, host = '127.0.0.1', roster } = {}) {
  const server = createViewer(db, { roster });
  return new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolveListen(server));
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.MAILBOX_PORT) || 8787;
  const roster = process.env.MAILBOX_ROSTER
    ? process.env.MAILBOX_ROSTER.split(',').map((s) => s.trim()).filter(Boolean)
    : mb.DEFAULT_ROSTER;
  const server = await startViewer({ db: mb.openDb(), port, roster });
  console.log(`チャット画面：http://127.0.0.1:${server.address().port}/（この画面はPCの中だけです）`);
}
