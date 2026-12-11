#!/usr/bin/env node
// チャット画面のサーバー。127.0.0.1 だけで待ち受ける（外には出さない）。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as mb from './db.mjs';
import * as orcaMod from './orca.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const INDEX_PATH = resolve(here, '..', 'public', 'index.html');
const MAX_BODY_BYTES = 64 * 1024;

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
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

// 起こしてよい相手：Orca のボットのうち、Slack など外につながるもの（slack-…）を除く
const isLocalBot = (name) => !/^slack-/i.test(name);

export function createViewer(db, { roster = mb.DEFAULT_ROSTER, orca = orcaMod, autoWake = true } = {}) {
  // 送った通を、宛先がPC内のボットなら定型の見出しつきで自動で起こす。結果は record 通で残す。
  async function wakeFor(m) {
    const bots = await orca.listBots();
    if (!bots.ok || !bots.bots.some((b) => b.name === m.recipient && !b.paused) || !isLocalBot(m.recipient)) {
      return { woke: false, reason: 'not_a_local_bot' };
    }
    const r = await orca.wakeBot({
      bot: m.recipient,
      subject: `通${m.id}｜${m.sender}→${m.recipient}｜${m.kind}`,
      body: mb.wakeHeader(m),
    });
    mb.post(db, {
      sender: mb.HUMAN, recipient: mb.HUMAN, kind: 'record', project: m.project, replyTo: m.id,
      body: r.ok ? `通${m.id}：${m.recipient} を起こしました（${r.attempts}回目）。` : `通${m.id}：${m.recipient} を起こせませんでした（${r.error}）。`,
    });
    return { woke: r.ok, ...r };
  }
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
      if (req.method === 'GET' && path === '/api/projects') return sendJson(res, 200, { ok: true, projects: mb.allProjects(db) });
      if (req.method === 'GET' && path === '/api/settings') {
        return sendJson(res, 200, { ok: true, settings: mb.getSettings(db), defaults: { money_words: mb.DEFAULT_MONEY_WORDS } });
      }
      if (req.method === 'GET' && path === '/api/unread') {
        // 親方宛ての未読（record は数えない）。相手別・プロジェクト別・合計
        const rows = db
          .prepare(`SELECT sender, project, COUNT(*) AS n FROM messages WHERE recipient = ? AND state = 'unread' AND kind <> 'record'
                    AND id NOT IN (SELECT message_id FROM hidden) GROUP BY sender, project`)
          .all(mb.HUMAN);
        const by_sender = {};
        const by_project = {};
        let total = 0;
        for (const r of rows) {
          by_sender[r.sender] = (by_sender[r.sender] ?? 0) + r.n;
          by_project[r.project] = (by_project[r.project] ?? 0) + r.n;
          total += r.n;
        }
        return sendJson(res, 200, { ok: true, total, by_sender, by_project });
      }
      if (req.method === 'GET' && path === '/api/memos') {
        return sendJson(res, 200, { ok: true, memos: mb.listMemos(db, url.searchParams.get('project') || undefined) });
      }
      if (req.method === 'GET' && path === '/api/orca/bots') return sendJson(res, 200, await orca.listBots());
      if (req.method === 'GET' && path === '/api/orca/projects') return sendJson(res, 200, await orca.projectTree());
      if (req.method === 'GET' && path === '/api/orca/sessions') return sendJson(res, 200, await orca.sessions());
      if (req.method === 'GET' && path === '/api/orca/search') return sendJson(res, 200, await orca.searchSessions(url.searchParams.get('q')));
      if (req.method === 'GET' && path === '/api/orca/repos') return sendJson(res, 200, await orca.listRepos());
      if (req.method === 'GET' && path === '/api/orca/chats') {
        return sendJson(res, 200, await orca.botChats(url.searchParams.get('bot') ?? ''));
      }
      if (req.method === 'GET' && path === '/api/agents') {
        return sendJson(res, 200, { ok: true, now: new Date().toISOString(), agents: mb.agentsStatus(db, { roster }) });
      }
      if (req.method === 'GET' && path === '/api/messages') {
        const q = url.searchParams;
        let messages = mb.list(db, {
          project: q.get('project') || undefined,
          sinceId: Number(q.get('since_id')) || 0,
          limit: Number(q.get('limit')) || 200,
        });
        const hidden = new Set(mb.hiddenIds(db));
        if (q.get('include_hidden') !== '1') messages = messages.filter((m) => !hidden.has(m.id));
        const peer = q.get('peer');
        if (peer) messages = messages.filter((m) => m.sender === peer || m.recipient === peer);
        return sendJson(res, 200, { ok: true, messages: messages.map((m) => ({ ...m, hidden: hidden.has(m.id) })) });
      }
      if (req.method === 'POST' && path === '/api/messages') {
        if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
          return sendJson(res, 415, { ok: false, error: 'json_only' });
        }
        const b = await readJson(req);
        if (!['chat', 'request'].includes(b.kind ?? 'chat')) {
          return sendJson(res, 400, { ok: false, error: 'bad_kind', message: '画面から送れる種類は chat か request です。' });
        }
        // 「誰から→誰宛」を必ず明示する（親方の決まり）。宛先なしは受け付けない。
        if (typeof b.to !== 'string' || b.to.trim() === '') {
          return sendJson(res, 400, { ok: false, error: 'to_required', message: '宛先を選んでください。（誰から→誰宛が必須です）' });
        }
        const words = mb.getSettings(db).money_words ?? mb.DEFAULT_MONEY_WORDS;
        const hits = mb.moneyHits(b.body, Array.isArray(words) ? words : mb.DEFAULT_MONEY_WORDS);
        if (hits.length && b.money_confirmed !== true) {
          return sendJson(res, 409, { ok: false, error: 'money_confirm_required', words: hits, message: 'お金に関わる語が含まれます。確認してから送ってください。' });
        }
        const message = mb.post(db, {
          sender: mb.HUMAN,
          recipient: b.to.trim(),
          kind: b.kind ?? 'chat',
          body: b.body,
          project: b.project,
          replyTo: Number.isInteger(b.reply_to) ? b.reply_to : null,
        });
        if (autoWake && b.wake !== false) wakeFor(message).catch(() => {});
        return sendJson(res, 201, { ok: true, message });
      }
      if (req.method === 'POST' && path.startsWith('/api/')) {
        if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
          return sendJson(res, 415, { ok: false, error: 'json_only' });
        }
        const b = await readJson(req);
        let m;
        if (path === '/api/settings') return sendJson(res, 200, { ok: true, ...mb.setSetting(db, b.key, b.value) });
        if (path === '/api/projects') return sendJson(res, 201, { ok: true, ...mb.createProject(db, b.name) });
        if (path === '/api/memos') return sendJson(res, 201, { ok: true, memo: mb.addMemo(db, b) });
        if (path === '/api/wake') {
          const target = mb.getMessage(db, b.id);
          if (!target) return sendJson(res, 404, { ok: false, error: 'not_found' });
          return sendJson(res, 200, { ok: true, ...(await wakeFor(target)) });
        }
        if ((m = /^\/api\/memos\/(\d+)\/delete$/.exec(path))) return sendJson(res, 200, { ok: true, ...mb.deleteMemo(db, Number(m[1])) });
        if ((m = /^\/api\/messages\/(\d+)\/(state|hide|move)$/.exec(path))) {
          const id = Number(m[1]);
          if (m[2] === 'hide') return sendJson(res, 200, { ok: true, ...mb.hideMessage(db, id, b.hide !== false) });
          if (m[2] === 'move') return sendJson(res, 200, { ok: true, message: mb.moveMessage(db, { id, project: b.project }) });
          return sendJson(res, 200, { ok: true, message: mb.setState(db, { id, agent: mb.HUMAN, state: b.state }) });
        }
      }
      return sendJson(res, 404, { ok: false, error: 'not_found' });
    } catch (e) {
      if (e instanceof mb.MailboxError) return sendJson(res, 400, { ok: false, error: e.code, message: e.message });
      return sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
  });
  return server;
}

export function startViewer({ db, port = 8787, host = '127.0.0.1', roster, autoWake = true } = {}) {
  const server = createViewer(db, { roster, autoWake });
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
