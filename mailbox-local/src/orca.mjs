// Orca の読み取り（bot list / bot chats / repo list）と、ボットを起こす操作。
// orca.exe を直接実行する（シェルを通さない）。名前は英数字・記号の安全な形だけ通す。
import { execFile } from 'node:child_process';

const ORCA = process.env.MAILBOX_ORCA_BIN || 'orca.exe';
const SAFE_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

export function run(args, { timeout = 20000, exec = execFile } = {}) {
  return new Promise((resolve) => {
    exec(ORCA, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, error: String(stderr || err.message).slice(0, 400) });
      try {
        resolve({ ok: true, json: JSON.parse(stdout) });
      } catch {
        resolve({ ok: true, text: String(stdout).slice(0, 2000) });
      }
    });
  });
}

export async function listBots(opts) {
  const r = await run(['bot', 'list', '--json'], opts);
  if (!r.ok || !r.json?.result?.bots) return { ok: false, error: r.error ?? '読み取れませんでした', bots: [] };
  return {
    ok: true,
    bots: r.json.result.bots.map((b) => ({
      name: b.name, agent: b.agent ?? null, paused: !!b.paused, linked: !!b.linked, chats: b.chats?.count ?? 0,
    })),
  };
}

export async function botChats(bot, opts) {
  if (!SAFE_NAME.test(bot ?? '')) return { ok: false, error: 'ボット名が不正です', chats: [] };
  const r = await run(['bot', 'chats', '--bot', bot, '--json'], opts);
  if (!r.ok || !r.json?.result?.chats) return { ok: false, error: r.error ?? '読み取れませんでした', chats: [] };
  return {
    ok: true,
    chats: r.json.result.chats.map((c) => ({ id: c.id, title: c.title ?? null, lastActivityAt: c.lastActivityAt ?? null })),
  };
}

export async function listRepos(opts) {
  const r = await run(['repo', 'list', '--json'], opts);
  const repos = r.json?.result?.repos ?? r.json?.result;
  if (!r.ok || !Array.isArray(repos)) return { ok: false, error: r.error ?? '読み取れませんでした', repos: [] };
  return { ok: true, repos: repos.map((x) => ({ name: x.displayName ?? x.name ?? null, kind: x.kind ?? null })) };
}

// Orca のプロジェクトと、その中のワークツリー（読み取りだけ）
export async function projectTree(opts) {
  const [p, w] = await Promise.all([run(['project', 'list', '--json'], opts), run(['worktree', 'list', '--json'], opts)]);
  const projects = p.json?.result?.projects;
  if (!p.ok || !Array.isArray(projects)) return { ok: false, error: p.error ?? '読み取れませんでした', projects: [] };
  const wts = w.json?.result?.worktrees ?? [];
  return {
    ok: true,
    projects: projects.map((x) => ({
      id: x.id, name: x.displayName, kind: x.kind,
      worktrees: wts.filter((t) => t.projectId === x.id).map((t) => ({ name: t.displayName, branch: t.branch || null, comment: t.comment || '' })),
    })),
  };
}

// いま動いているセッション（Orcaが管理する端末）。読み取りだけ。
export async function sessions(opts) {
  const r = await run(['terminal', 'list', '--json'], opts);
  const list = r.json?.result?.terminals;
  if (!r.ok || !Array.isArray(list)) return { ok: false, error: r.error ?? '読み取れませんでした', sessions: [] };
  return {
    ok: true,
    sessions: list.map((t) => ({
      handle: t.handle, title: t.title ?? null, agent: t.agentIdentity ?? null,
      project: String(t.worktreePath ?? '').split(/[\\/]/).filter(Boolean).pop() ?? null,
      branch: String(t.branch ?? '').replace('refs/heads/', '') || null,
      writable: !!t.writable, lastOutputAt: t.lastOutputAt ?? null,
      preview: String(t.preview ?? '').replace(/[─]+/g, '').trim().slice(-200),
    })),
  };
}

// Orca の「セッション全文検索」（読み取りだけ）。検索語は先頭が - の場合は拒否する。
export async function searchSessions(query, opts) {
  const q = String(query ?? '').trim();
  if (!q || q.length > 200 || q.startsWith('-')) return { ok: false, error: '検索語が不正です', hits: [] };
  const r = await run(['search', q, '--limit', '20', '--json'], opts);
  if (!r.ok) return { ok: false, error: r.error, hits: [] };
  const res = r.json?.result ?? {};
  const hits = res.hits ?? res.results ?? [];
  return { ok: true, hits: hits.slice(0, 20).map((h) => ({ title: h.title ?? h.sessionTitle ?? null, snippet: String(h.snippet ?? h.text ?? '').slice(0, 300), agent: h.agent ?? null, path: h.path ?? null })) };
}

// ボットを起こす。一時エラー（no_active_sender_terminal 等）は間を空けて再試行する。
export async function wakeBot({ bot, subject, body, tries = 3, waitMs = 8000, opts, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!SAFE_NAME.test(bot ?? '')) return { ok: false, error: 'ボット名が不正です' };
  let last = null;
  for (let i = 0; i < tries; i += 1) {
    last = await run(
      ['orchestration', 'send', '--to', `bot:${bot}`, '--chat', 'new', '--type', 'handoff', '--subject', String(subject).slice(0, 200), '--body', String(body).slice(0, 20000), '--json'],
      opts,
    );
    if (last.ok) return { ok: true, attempts: i + 1 };
    if (i < tries - 1) await sleep(waitMs);
  }
  return { ok: false, error: last?.error ?? '起こせませんでした', attempts: tries };
}
