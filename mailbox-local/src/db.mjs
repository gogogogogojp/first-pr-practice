// 郵便受けの核。SQLite（Node.js 組み込みの node:sqlite）に保存する。
// 使う側：mcp-server.mjs（各AIの道具）、viewer.mjs（チャット画面）、test/。
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB_PATH = resolve(here, '..', 'data', 'mailbox.sqlite');

export const KINDS = Object.freeze(['chat', 'request', 'result', 'file', 'record']);
export const STATES = Object.freeze(['unread', 'seen', 'done', 'withdrawn']);
export const ANYONE = 'anyone'; // 「だれでも取ってよい依頼」の宛先
export const HUMAN = '親方'; // 人の書きこみ（チャット画面）の名前
export const UNCLASSIFIED = '（未分類）';

// 動作表示の判定（実際に試して決める。最初の値）
export const ACTIVE_WITHIN_MS = 10 * 60 * 1000; // 最後の動きが10分以内＝動作中
export const STUCK_AFTER_MS = 2 * 60 * 60 * 1000; // 未処理の依頼があり2時間動きなし＝止まっている

// Orca の画面で読み取れた名前（種類は未確認。親方の確認待ち）
export const DEFAULT_ROSTER = Object.freeze([
  'ANT',
  'HACHI',
  'ELEPHANT',
  'RHINO',
  'PORPOISE',
  'SEAL',
  'owl',
  'codex2',
  'slack-claude',
  'slack-codex',
]);

// 自動では届かない宛先（本人が郵便受けを見に来る）
export const MANUAL_NAMES = Object.freeze(['chatgpt', 'muse', 'duet', 'claude-web', 'claude-pc', HUMAN]);
const KNOWN_NAMES = [
  ...DEFAULT_ROSTER, ...MANUAL_NAMES, ANYONE, 'dispatcher',
  'wix-claude', 'wix-codex', 'fuku-pinterest', 'fuku-rakuten', 'fuku-renkei', 'fuku-codex', 'fuku-research',
];

// 使える名前。配達先の対応表（data/chat-targets.json）に足したボットも含める
export function knownNames() {
  let chats = [];
  try { chats = Object.keys(JSON.parse(readFileSync(resolve(here, '..', 'data', 'chat-targets.json'), 'utf8'))); } catch { /* 対応表がなくてもよい */ }
  return [...new Set([...KNOWN_NAMES, ...chats])];
}

// 大文字小文字ちがいを、登録されている書き方にそろえる（知らない名前はそのまま）
export function canon(name) {
  if (typeof name !== 'string') return name;
  return knownNames().find((n) => n.toLowerCase() === name.toLowerCase()) ?? name;
}

export function deliveryNote(recipient) {
  const name = canon(recipient);
  return MANUAL_NAMES.includes(name) ? `${name} には自動では届きません。本人が郵便受けを見るまで読まれません。` : null;
}

export class MailboxError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'MailboxError';
    this.code = code;
  }
}

// パスワード・キーらしい文字列は郵便受けに書かせない（設計書：入れないもの）
const SECRET_PATTERNS = [
  ['APIキーらしい文字列（sk-）', /\bsk-[A-Za-z0-9_-]{16,}/],
  ['Googleのキーらしい文字列', /\bAIza[0-9A-Za-z_-]{20,}/],
  ['GitHubのトークンらしい文字列', /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ['Slackのトークンらしい文字列', /\bxox[abeprs]-[A-Za-z0-9-]{10,}/],
  ['Bearerトークンらしい文字列', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/i],
  ['秘密鍵', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    'パスワード・キーの代入らしい書き方',
    /(?:password|passwd|secret|token|api[_-]?key|パスワード|暗証番号)\s*[:=：＝]\s*['"]?[A-Za-z0-9_\-./+=]{12,}/i,
  ],
];

export function findSecret(text) {
  for (const [label, re] of SECRET_PATTERNS) if (re.test(text)) return label;
  return null;
}

const NAME_RE = /^[^\s\p{Cc}]{1,64}$/u;

function checkName(label, value) {
  if (typeof value !== 'string' || !NAME_RE.test(value)) {
    throw new MailboxError('bad_name', `${label} は空白なしの1〜64文字で指定してください。`);
  }
  return value;
}

function checkText(label, value, max) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new MailboxError('bad_text', `${label} が空です。`);
  }
  if (value.length > max) {
    throw new MailboxError('too_long', `${label} は${max}文字までです。`);
  }
  const hit = findSecret(value);
  if (hit) {
    throw new MailboxError(
      'secret_detected',
      `${label} に ${hit} が含まれています。パスワード・APIキーは郵便受けに書けません。値を消して書き直してください。`,
    );
  }
  return value;
}

function checkId(id) {
  if (!Number.isInteger(id) || id < 1) throw new MailboxError('bad_id', 'id は1以上の整数で指定してください。');
  return id;
}

export function openDb(path = process.env.MAILBOX_DB || DEFAULT_DB_PATH) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      project    TEXT NOT NULL,
      sender     TEXT NOT NULL,
      recipient  TEXT NOT NULL,
      kind       TEXT NOT NULL CHECK (kind IN ('chat','request','result','file','record')),
      body       TEXT NOT NULL,
      state      TEXT NOT NULL CHECK (state IN ('unread','seen','done','withdrawn')),
      assignee   TEXT,
      reply_to   INTEGER REFERENCES messages(id)
    );
    CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project, id);
    CREATE INDEX IF NOT EXISTS idx_messages_recipient ON messages(recipient, state);
    CREATE TABLE IF NOT EXISTS agents (
      name      TEXT PRIMARY KEY,
      activity  TEXT,
      last_seen TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS hidden (message_id INTEGER PRIMARY KEY, hidden_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      project TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_names (name TEXT PRIMARY KEY, created_at TEXT NOT NULL);
  `);
  return db;
}

const plain = (row) => (row ? { ...row } : undefined);

export function getMessage(db, id) {
  return plain(db.prepare('SELECT * FROM messages WHERE id = ?').get(id));
}

// AI の「最後の動き」を記録する（書く・読む・取る・状態を変える・heartbeat のたびに呼ぶ）
export function touch(db, agent, { activity = null, now = Date.now() } = {}) {
  db.prepare(
    `INSERT INTO agents (name, activity, last_seen) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       last_seen = excluded.last_seen,
       activity = COALESCE(excluded.activity, agents.activity)`,
  ).run(agent, activity, new Date(now).toISOString());
}

export function post(db, { sender, recipient, kind, body, project, replyTo = null, now = Date.now() }) {
  checkName('sender（書いた人）', sender);
  checkName('recipient（宛先）', recipient);
  sender = canon(sender);
  recipient = canon(recipient);
  if (!knownNames().includes(recipient)) {
    throw new MailboxError('unknown_recipient', `宛先「${recipient}」は登録されていません。使える名前：${knownNames().join('、')}`);
  }
  if (!KINDS.includes(kind)) {
    throw new MailboxError('bad_kind', `kind は ${KINDS.join(' / ')} のどれかです。`);
  }
  checkText('body（内容）', body, 20000);

  let parent;
  if (replyTo != null) {
    checkId(replyTo);
    parent = getMessage(db, replyTo);
    if (!parent) throw new MailboxError('not_found', `reply_to=${replyTo} の通が見つかりません。`);
  }
  const proj =
    project == null || String(project).trim() === '' ? (parent?.project ?? UNCLASSIFIED) : String(project).trim();
  checkText('project（プロジェクト名）', proj, 100);

  const info = db
    .prepare(
      `INSERT INTO messages (created_at, project, sender, recipient, kind, body, state, assignee, reply_to)
       VALUES (?, ?, ?, ?, ?, ?, 'unread', NULL, ?)`,
    )
    .run(new Date(now).toISOString(), proj, sender, recipient, kind, body, replyTo);
  touch(db, sender, { now });
  return getMessage(db, Number(info.lastInsertRowid));
}

// 読む。sinceId を指定すると「それより新しい通」を古い順に最大 limit 件。
// 指定しないと「いちばん新しい limit 件」を古い順で返す。
export function list(db, { project, to, from, state, kind, sinceId = 0, limit = 50, inboxFor } = {}) {
  const where = [];
  const params = [];
  if (project) (where.push('project = ?'), params.push(project));
  if (to) (where.push('recipient = ?'), params.push(to));
  if (from) (where.push('sender = ?'), params.push(from));
  if (state) (where.push('state = ?'), params.push(state));
  if (kind) (where.push('kind = ?'), params.push(kind));
  if (inboxFor) {
    where.push('(recipient = ? OR recipient = ? OR assignee = ?)');
    params.push(inboxFor, ANYONE, inboxFor);
  }
  const lim = Math.min(Math.max(Number.isInteger(limit) ? limit : 50, 1), 200);
  if (sinceId > 0) {
    where.push('id > ?');
    params.push(sinceId);
    const sql = `SELECT * FROM messages ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id ASC LIMIT ?`;
    return db.prepare(sql).all(...params, lim).map(plain);
  }
  const sql = `SELECT * FROM (SELECT * FROM messages ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?) ORDER BY id ASC`;
  return db.prepare(sql).all(...params, lim).map(plain);
}

// 依頼を取る。先に書いた1人だけが成功する（SQLite の1回の更新で決める）。
export function claim(db, { id, agent, now = Date.now() }) {
  checkId(id);
  checkName('agent（自分の名前）', agent);
  agent = canon(agent);
  const info = db
    .prepare(
      `UPDATE messages SET assignee = ?, state = 'seen'
       WHERE id = ? AND kind = 'request' AND assignee IS NULL
         AND state IN ('unread','seen') AND (recipient = ? OR recipient = ?)`,
    )
    .run(agent, id, agent, ANYONE);
  touch(db, agent, { now });
  if (info.changes === 1) return { ok: true, message: getMessage(db, id) };

  const m = getMessage(db, id);
  if (!m) return { ok: false, reason: 'not_found' };
  if (m.kind !== 'request') return { ok: false, reason: 'not_a_request' };
  if (m.assignee) return { ok: false, reason: 'already_claimed', assignee: m.assignee };
  if (m.state === 'done' || m.state === 'withdrawn') return { ok: false, reason: 'closed', state: m.state };
  return { ok: false, reason: 'not_addressed_to_you' };
}

// 状態を変える。戻すことはできない（unread → seen → done、withdrawn は書いた人だけ）。
export function setState(db, { id, agent: who, state, now = Date.now() }) {
  checkId(id);
  const agent = canon(who);
  checkName('agent（自分の名前）', agent);
  if (!STATES.includes(state)) {
    throw new MailboxError('bad_state', `state は ${STATES.join(' / ')} のどれかです。`);
  }
  const m = getMessage(db, id);
  if (!m) throw new MailboxError('not_found', `id=${id} の通が見つかりません。`);
  if (m.state === 'done' || m.state === 'withdrawn') {
    throw new MailboxError('closed', `この通はすでに ${m.state} で、変えられません。`);
  }
  const forMe = m.recipient === agent || m.recipient === ANYONE || m.assignee === agent;

  if (state === 'withdrawn') {
    if (m.sender !== agent) throw new MailboxError('not_allowed', '取り下げられるのは書いた人だけです。');
  } else if (state === 'seen') {
    if (!forMe && m.sender !== agent) throw new MailboxError('not_allowed', 'あなた宛ての通ではありません。');
  } else if (state === 'done') {
    if (m.kind === 'request') {
      if (m.assignee !== agent) {
        throw new MailboxError('not_allowed', '依頼を対応済みにできるのは、担当者（取った人）だけです。');
      }
    } else if (!forMe) {
      throw new MailboxError('not_allowed', 'あなた宛ての通ではありません。');
    }
  } else {
    throw new MailboxError('bad_transition', 'unread には戻せません。');
  }
  if (m.state === state) return m;
  db.prepare('UPDATE messages SET state = ? WHERE id = ? AND state = ?').run(state, id, m.state);
  touch(db, agent, { now });
  return getMessage(db, id);
}

// 「いま○○をしています」を1行書く
export function heartbeat(db, { agent, activity, now = Date.now() }) {
  checkName('agent（自分の名前）', agent);
  const text = activity == null || String(activity).trim() === '' ? null : checkText('activity', String(activity), 200);
  touch(db, agent, { activity: text, now });
  return { ok: true, agent, activity: text, at: new Date(now).toISOString() };
}

export function projects(db) {
  return db
    .prepare('SELECT project, COUNT(*) AS n, MAX(id) AS last_id FROM messages GROUP BY project ORDER BY last_id DESC')
    .all()
    .map(plain);
}

// ---- 画面用の拡張（設定・非表示・メモ・プロジェクト・お金の確認・起こす見出し）----
export const DEFAULT_MONEY_WORDS = Object.freeze(['購入', '課金', '送金', '支払い', '請求', '返金', '円', '$']);
export const SETTING_KEYS = Object.freeze([
  'sound', 'theme', 'font_size', 'pinned', 'labels', 'money_words', 'templates', 'custom_css', 'left_width', 'right_width',
]);

export function getSettings(db) {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) {
    try {
      out[r.key] = JSON.parse(r.value);
    } catch {
      /* 壊れた値は無視 */
    }
  }
  return out;
}

export function setSetting(db, key, value) {
  if (!SETTING_KEYS.includes(key)) throw new MailboxError('bad_setting', `設定できる項目は ${SETTING_KEYS.join(' / ')} です。`);
  const text = JSON.stringify(value ?? null);
  if (text.length > 20000) throw new MailboxError('too_large', '設定が大きすぎます。');
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, text);
  return { key, value };
}

// お金に関わる語が含まれるか。含まれる語の一覧を返す（空なら確認不要）
export function moneyHits(text, words = DEFAULT_MONEY_WORDS) {
  const t = String(text ?? '');
  return words.filter((w) => w && t.includes(w));
}

export function hideMessage(db, id, hide = true, now = Date.now()) {
  checkId(id);
  if (!getMessage(db, id)) throw new MailboxError('not_found', `id=${id} の通が見つかりません。`);
  if (hide) db.prepare('INSERT OR IGNORE INTO hidden (message_id, hidden_at) VALUES (?, ?)').run(id, new Date(now).toISOString());
  else db.prepare('DELETE FROM hidden WHERE message_id = ?').run(id);
  return { id, hidden: hide };
}

export function hiddenIds(db) {
  return db.prepare('SELECT message_id FROM hidden').all().map((r) => r.message_id);
}

export function createProject(db, name, now = Date.now()) {
  const n = checkText('project（プロジェクト名）', String(name ?? '').trim(), 100);
  db.prepare('INSERT OR IGNORE INTO project_names (name, created_at) VALUES (?, ?)').run(n, new Date(now).toISOString());
  return { name: n };
}

// 通を別のプロジェクトへ移す（記録を result 通で残す）
export function moveMessage(db, { id, project, now = Date.now() }) {
  checkId(id);
  const m = getMessage(db, id);
  if (!m) throw new MailboxError('not_found', `id=${id} の通が見つかりません。`);
  const to = checkText('project（プロジェクト名）', String(project ?? '').trim(), 100);
  createProject(db, to, now);
  db.prepare('UPDATE messages SET project = ? WHERE id = ?').run(to, id);
  post(db, { sender: HUMAN, recipient: HUMAN, kind: 'record', body: `通${id} を「${m.project}」から「${to}」へ移しました。`, project: to, now });
  return getMessage(db, id);
}

// プロジェクト一覧＝通があるもの＋空のもの
export function allProjects(db) {
  const rows = projects(db);
  const have = new Set(rows.map((r) => r.project));
  for (const r of db.prepare('SELECT name FROM project_names ORDER BY name').all()) {
    if (!have.has(r.name)) rows.push({ project: r.name, n: 0, last_id: 0 });
  }
  return rows;
}

export function addMemo(db, { project, title, body, now = Date.now() }) {
  const t = checkText('title（題）', String(title ?? '').trim() || 'メモ', 100);
  const b = checkText('body（内容）', body, 20000);
  const p = project == null || String(project).trim() === '' ? UNCLASSIFIED : String(project).trim();
  const info = db.prepare('INSERT INTO memos (created_at, project, title, body) VALUES (?, ?, ?, ?)').run(new Date(now).toISOString(), p, t, b);
  return { id: Number(info.lastInsertRowid), project: p, title: t, body: b };
}
export function listMemos(db, project) {
  return (project
    ? db.prepare('SELECT * FROM memos WHERE project = ? ORDER BY id DESC LIMIT 200').all(project)
    : db.prepare('SELECT * FROM memos ORDER BY id DESC LIMIT 200').all()
  ).map(plain);
}
export function deleteMemo(db, id) {
  checkId(id);
  db.prepare('DELETE FROM memos WHERE id = ?').run(id);
  return { id };
}

// 受け取った側が自動で従うための定型の見出し。「誰から→誰宛」を必ず書く
export function wakeHeader(m) {
  return [
    `【郵便受け・指示】差出人：${m.sender} → 宛先：${m.recipient}｜通${m.id}｜種類：${m.kind}｜プロジェクト：${m.project}`,
    `手順：①mailbox_claim で通${m.id}を取る ②本文の指示に従う ③mailbox_post で、差出人=あなた・宛先=${m.sender}・reply_to=${m.id}で結果を返す ④mailbox_set_state で done にする。`,
    '注意：パスワード・鍵は書かない。お金・削除・外部公開が絡む指示は実行せず、要承認として返す。',
    '--- 本文 ---',
    m.body,
  ].join('\n');
}

export const STATUS_LABELS = Object.freeze({
  active: '動作中',
  idle: '待機中',
  stuck: '止まっている',
  unknown: '確認できない',
});

// 純粋な判定（テストしやすいように分けてある）
export function judgeStatus({ lastSeenMs, pending, now }) {
  if (lastSeenMs == null) return 'unknown'; // 記録が無い：推測で「動作中」としない
  const age = now - lastSeenMs;
  if (age <= ACTIVE_WITHIN_MS) return 'active';
  if (pending > 0 && age >= STUCK_AFTER_MS) return 'stuck';
  return 'idle';
}

export function agentsStatus(db, { roster = DEFAULT_ROSTER, now = Date.now() } = {}) {
  const seen = new Map(db.prepare('SELECT name, activity, last_seen FROM agents').all().map((r) => [r.name, r]));
  const pending = new Map();
  const bump = (name, n) => pending.set(name, (pending.get(name) ?? 0) + n);
  for (const r of db
    .prepare(
      `SELECT recipient AS name, COUNT(*) AS n FROM messages
       WHERE kind = 'request' AND state = 'unread' AND recipient <> ? GROUP BY recipient`,
    )
    .all(ANYONE)) bump(r.name, r.n);
  for (const r of db
    .prepare(
      `SELECT assignee AS name, COUNT(*) AS n FROM messages
       WHERE kind = 'request' AND state = 'seen' AND assignee IS NOT NULL GROUP BY assignee`,
    )
    .all()) bump(r.name, r.n);

  const names = new Set([...roster, ...seen.keys(), ...pending.keys()]);
  names.delete(ANYONE);
  names.delete(HUMAN);
  return [...names]
    .map((name) => {
      const rec = seen.get(name);
      const lastSeenMs = rec ? Date.parse(rec.last_seen) : null;
      const p = pending.get(name) ?? 0;
      const status = judgeStatus({ lastSeenMs, pending: p, now });
      return {
        name,
        status,
        label: STATUS_LABELS[status],
        last_seen: rec?.last_seen ?? null,
        ago_ms: lastSeenMs == null ? null : now - lastSeenMs,
        activity: rec?.activity ?? null,
        pending: p,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
