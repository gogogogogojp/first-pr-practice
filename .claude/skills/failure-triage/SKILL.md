---
name: failure-triage
description: 作業やワーカーの失敗を「通信不良／権限／詰まり／本当のエラー」の4つに分け、次の動きと再発防止（スキルの新規作成か既存スキルの改善か）を決める。ログに失敗が出た時、ミスの回数を数える時、再試行するか迷った時、エラーや詰まりを報告書に書く時は必ず使う。
---

# 失敗の仕分け（failure-triage）

依頼144で作成。親方のルール：**通信不良はミスの回数に数えない**。

## 1. 自動で仕分ける

```powershell
powershell -NoProfile -File docs/skills/failure-triage/失敗の仕分け.ps1 -Path logs/worker-YYYYMMDD-HHmm.log
powershell -NoProfile -File docs/skills/failure-triage/失敗の仕分け.ps1 -Text "エラー文"
```

## 2. 4つの区分と次の動き

| 区分 | 目印の例 | ミスに数える | 次の動き |
|---|---|---|---|
| 通信不良 | `Could not resolve host`・`timed out`・`オフライン`・`Connection reset`・`503` | **数えない** | `offline-guard`。接続が戻ったら1回だけ再試行 |
| 権限 | `permission`・`denied`・`許可`・`approval`・`403`・`401` | 数える（設定の問題） | 再試行しない。報告書に「要承認：どの許可が要るか」。設定を変えたら `fresh-session` |
| 詰まり | `would be overwritten`・`CONFLICT`・`index.lock`・`detached HEAD` | 数える | `git-stall-recovery` |
| 本当のエラー | 上のどれでもない（テスト失敗・例外・文法エラー） | 数える | `superpowers:systematic-debugging` で原因を探す |

- 複数に当たる時は、上の行を優先する（通信不良 → 権限 → 詰まり → 本当のエラー）。
- 判断がつかない時は「本当のエラー（未確認）」とする。
- 通信の目印は `worker/Watch-ClaudeWorker.ps1` の判定と合わせてある。

## 3. 記録

- 報告書・日報に「区分・回数・次の動き」を1行で書く。例：`通信不良1回（数えない）→ 次回起動で再試行`。

## 4. 再発防止のスキル化（依頼149、2026-12-01 親方の方針）

ねらい：同じエラーで別のAIがまた止まらないよう、学びをスキルに残す。

- **対象**：権限・詰まり・本当のエラー。**通信不良は対象外**（スキルでは防げないため）。
- エラーや詰まりが起きた報告書には、次の2点を必ず書く。

```markdown
## エラーと再発防止
- エラーの内容と原因：（原因が分からなければ「未確認」）
- スキルで防げるか：新規作成／既存の改善（スキル名）／防げない（理由）
```

- 防げる時は、`skill-creator` で作成または改善まで行い、結果を同じ報告書に書く。
- **改善を先に考える**：同じ役目のスキルは1〜2個にしぼる。似たスキルが `docs/skills/` にあれば新規にしない。
- 置き場：正本は `docs/skills/<名前>/`。配布は依頼147の形（`.claude/skills/` へ写す＋直下 `AGENTS.md` の表を更新。写しの更新はアント）。
- 削除はしない。お金・送信・外部公開が絡む改善は、親方の承認まで実行しない（「要承認」と書く）。

## 5. 道具そのものが起動しない時（依頼159、2026-12-01）

- 例：PowerShell の道具が `Failed to spawn PowerShell ... EUNKNOWN: unknown error, uv_spawn` で失敗する。
- 区分は「本当のエラー（原因未確認）」。同じ道具で再試行を重ねない。
- 代わりに Bash の道具から Windows のコマンドを直接呼ぶ。
  - `powercfg.exe //query ...` のように、`/` で始まる引数は `//` と2つ重ねる（Git Bash が道のりと取り違えるため）。
  - 重ねられない時は、行頭に `MSYS_NO_PATHCONV=1` を付ける（例：`wevtutil.exe qe System "/q:..."`）。
  - 文字化けする時は、先に `chcp.com 65001 >/dev/null` を実行する。
  - PowerShell の命令が要る時は `powershell.exe -NoProfile -Command "..."`（Windows 標準の版）を使う。
- 報告書にはエラー文をそのまま残す（確認基準7）。
