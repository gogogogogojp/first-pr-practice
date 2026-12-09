// 見張り用：郵便受けから、各ワーカーの最後の動きと未完了の依頼を読む（読むだけ）。
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const db = new DatabaseSync(fileURLToPath(new URL('../data/mailbox.sqlite', import.meta.url)), { readOnly: true });
const jst = (iso) => (iso ? new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '記録なし');
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['ANT', 'owl', 'codex2'];
for (const name of names) {
  const seen = db.prepare('SELECT MAX(last_seen) AS t FROM agents WHERE lower(name) = lower(?)').get(name).t;
  const open = db.prepare("SELECT id FROM messages WHERE kind = 'request' AND state NOT IN ('done','withdrawn') AND lower(COALESCE(assignee, recipient)) = lower(?) ORDER BY id").all(name);
  console.log(`${name}｜郵便受けの最後の動き ${jst(seen)}｜未完了の依頼 ${open.length}件${open.length ? `（${open.map((m) => `通${m.id}`).join('・')}）` : ''}`);
}
