// 郵便受けの依頼に返事をする（郵便受けの道具を持たないセッション用）。
// 使い方: node scripts/reply.mjs <依頼のid> <自分の名前> "<結果の本文>"
//         node scripts/reply.mjs <依頼のid> <自分の名前> --claim   （着手の前に取るだけ。二重着手を防ぐ）
// 依頼を取り（claim）、差出人宛てに結果（result）を返し、依頼を done にする。
import * as mb from '../src/db.mjs';
const [id, agent, body] = [Number(process.argv[2]), process.argv[3], process.argv[4]];
if (!id || !agent || !body) { console.error('使い方: node scripts/reply.mjs <id> <名前> "<本文>"'); process.exit(1); }
const db = mb.openDb();
const m = mb.getMessage(db, id);
if (!m) { console.error(`通${id}がありません`); process.exit(1); }
if (body === '--claim') {
  const c = mb.claim(db, { id, agent });
  console.log(c.ok ? `通${id}を取りました。` : `通${id}は取れませんでした（${c.reason}）。ほかの担当がいるか、終わっています。`);
  process.exit(c.ok ? 0 : 2);
}
if (!m.assignee) mb.claim(db, { id, agent });
const r = mb.post(db, { sender: agent, recipient: m.sender, kind: 'result', body, replyTo: id });
mb.setState(db, { id, agent, state: 'done' });
console.log(`返事を出しました：通${r.id}（${agent} → ${m.sender}）。通${id}は done です。`);
const note = mb.deliveryNote(r.recipient);
if (note) console.log(note);
