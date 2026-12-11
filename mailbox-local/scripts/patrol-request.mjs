#!/usr/bin/env node
// 見回りの依頼を HACHI 宛てに1通出す（予定実行「ハチの見回り」から1日3回呼ばれる）。
// 配達係が HACHI を起こし、HACHI は設計書/置き去りの見回り_手順書.md のとおりに読むだけの見回りをする。
// 同じ時間帯の未処理の見回り依頼が残っていたら、重ねて出さない。
import { readFileSync } from 'node:fs';
import * as mb from '../src/db.mjs';
import { DEFAULT_WORKERS } from '../src/dispatcher.mjs';

const db = mb.openDb();
const PROJECT = '置き去りの見回り';
const open = mb.list(db, { to: 'HACHI', kind: 'request', limit: 50 }).filter((m) => m.project === PROJECT && m.state !== 'done' && m.state !== 'withdrawn');
if (open.length) {
  console.error(`未処理の見回り依頼が残っているため、出しません（通${open.map((m) => m.id).join(',')}）`);
  process.exit(0);
}
// 朝の回だけ：前日の分身の材料ファイルがあるかを見る（書き込みルール第3版 6章）。
const KB = 'G:\\マイドライブ\\モコ知識ベース';
const day = new Date(Date.now() - 24 * 3600e3).toLocaleDateString('sv-SE');
const morning = new Date().getHours() < 12
  ? `④朝の確認：${KB}\\ボスの分身\\inbox\\${day}_分身の材料.md と ${KB}\\04_AI_Outputs\\Notionから\\${day}_Notionから.md があるか（中身が「該当なし」でも可）。どちらか無ければ、muse と chatgpt に郵便受けで1通ずつ知らせる。`
  : '';
// 配達係が知らせない宛先（本人が見に来る相手・名前ちがい）の未読の依頼。本文は入れない。
const auto = Object.keys(JSON.parse(readFileSync(new URL('../data/chat-targets.json', import.meta.url), 'utf8')))
  .concat(DEFAULT_WORKERS, mb.ANYONE);
const unlisted = db.prepare("SELECT id, recipient FROM messages WHERE kind = 'request' AND state = 'unread' ORDER BY id").all()
  .filter((r) => !auto.includes(r.recipient));
const manual = unlisted.length
  ? `⑤自動で届かない宛先の未読の依頼（${unlisted.length}通）：${unlisted.map((r) => `通${r.id}→${r.recipient}`).join('、')}。前回の見回り記録から増えた分があれば、モコ宛ての記録に番号と宛先を載せる。`
  : '';
const m = mb.post(db, {
  sender: 'ANT',
  recipient: 'HACHI',
  kind: 'request',
  project: PROJECT,
  body:
    '【定例の見回り】設計書/置き去りの見回り_手順書.md（first-pr-practice）のとおり、郵便受けを読むだけで見回ってください。' +
    '①担当中で24時間動きなしの依頼 ②結果（返却）が届いて6時間たつのに、モコの【受取】【完了】【承認待ち】の返事が無い通（元の依頼番号・返却の通番号・止まっている所を書く。前回の見回り記録に載せた通は再度載せない） ③着手後30分たつのに報告も【承認待ち】も無い依頼。' +
    '見つけたらモコ宛てに1通（kind=record、プロジェクト「置き去りの見回り」、最大10件）。無ければ何も送らず、この依頼を done にするだけでかまいません。' +
    morning +
    manual +
    '依頼を勝手に done・取り下げにしない、設定変更・再起動・再配達をしない。',
});
console.error(`見回り依頼を出しました：通${m.id}`);
