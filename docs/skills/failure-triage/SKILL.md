---
name: failure-triage
description: 作業やワーカーの失敗を「通信不良／権限／詰まり／本当のエラー」の4つに分け、次の動きを決める。ログに失敗が出た時、ミスの回数を数える時、再試行するか迷った時に使う。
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
