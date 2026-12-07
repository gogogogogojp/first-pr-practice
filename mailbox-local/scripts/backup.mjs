#!/usr/bin/env node
// 郵便受けのバックアップ。PCの中だけ（~/.mailbox-backups）。SQLite の VACUUM INTO で、動いている最中でも一貫したコピーを作る。
// 古いコピーは、新しい順に KEEP 個だけ残す。本体のデータは変えない。
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as mb from '../src/db.mjs';

const KEEP = Number(process.env.MAILBOX_BACKUP_KEEP ?? 14);
const dir = process.env.MAILBOX_BACKUP_DIR ?? join(homedir(), '.mailbox-backups');

export function backup({ db = mb.openDb(), dir: outDir = dir, keep = KEEP, now = new Date() } = {}) {
  mkdirSync(outDir, { recursive: true });
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const file = join(outDir, `mailbox-${stamp}.sqlite`);
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);

  const olds = readdirSync(outDir)
    .filter((f) => /^mailbox-\d{8}-\d{6}\.sqlite$/.test(f))
    .map((f) => ({ f, t: statSync(join(outDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(Math.max(keep, 1));
  for (const o of olds) rmSync(join(outDir, o.f));
  return { file, removed: olds.length };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll('\\', '/')}`).href;
if (isMain) {
  try {
    const r = backup();
    console.log(`バックアップ：${r.file}（古いコピーを ${r.removed} 個整理）`);
  } catch (e) {
    console.error(`バックアップに失敗しました：${e.message}`);
    process.exit(1);
  }
}
