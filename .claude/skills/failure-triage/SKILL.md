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

## 6. Codexワーカーの依頼が毎回「規定外」で保留される時（依頼178、2026-12-02）

- ログの文：`規定外または認証情報の可能性がある依頼ファイルを保留しました`
- 区分は「詰まり」。まず依頼ファイルの**名前**を疑う（中身ではない）。
- 受付できる名前：`YYYY-MM-DD_NNN_件名.md`。件名に使えるのは、文字・数字と `_・ー（）() -` だけ。
  - 例：`§` `%` `/` `:` などの記号が入ると、毎回保留になる（依頼178で007の「§」が原因だった）。
  - `password` `token` `認証情報` などの語が入っても保留になる。
- 確かめ方：`powershell.exe -NoProfile -Command "'名前.md' -match '^\d{4}-\d{2}-\d{2}_\d{3}_[\p{L}\p{N}_・ー（）() -]+\.md$'"` が `True` なら受付できる。
- 直し方：記号を言葉に置き換えて名前だけ変える（中身は変えない。削除しない）。
- Codex向けの依頼を書く側も、名前に記号を使わない。

## 7. Codexワーカーが同じ依頼で失敗・停止を繰り返す時（依頼188、2026-12-02）

ログの止まり方で、原因を分ける。Codexの出力は `logs/<依頼名>-<番号>-Codex出力.md` にある。

| ログの文 | まず見る所 | よくある原因 |
|---|---|---|
| `Codex失敗 N 回目：報告が空、またはstatusが不正` | 出力の `status` | Codex自身が `failed` と答えている。依頼が1回で終わらない形（毎回続ける役割・書き込めない場所への追記・前提の依頼が未完了） |
| `停止: 削除されたファイルがあります` | `削除対象:` の行 | 名前が出ない・警告文が出る時は、**gitの警告の混入**を疑う（下記） |

- status が `failed` の繰り返しは、回数を0に戻しても直らない。依頼の書き直しか取り下げを、司令塔へ上げる。
- 偽の削除検知：git は改行コードの警告（`LF will be replaced by CRLF`）を標準エラーに出す。`2>&1` で出力に混ぜると、削除1件と数えられる。
  - 直し方：標準出力と標準エラーを分ける（`worker/CodexWorkerGuard.ps1` の `Invoke-GitQuiet`、依頼188で修正）。
  - 削除検知での停止は失敗回数に数えないため、**保留にならず毎回Codexを呼び続ける**。利用枠を使うので早めに止める。
- 回数を戻す前に、直近の出力2〜3件の `status` と `report` を読む。同じ理由なら戻さない。
- `report` に「権限で拒否」「runtime_access_denied」とある時は区分「権限」。Codexの砂場の外の操作（Orcaなど）が原因。依頼を分け、その部分を別の担当へ移す（`orca-ops` の6、依頼227）。
- `Codexエラー.txt` の `Untrusted project-local configuration is disabled` は、成功した回にも出る警告。失敗の原因ではない（依頼227）。
- 保留になっても、途中の成果は `worker-退避/日時` の枝に残っていることがある。`git log --all -- "*依頼番号*"` で探す（依頼227）。

## 8. 検索の道具 `rg` が無い時（依頼193-4・依頼197、2026-12-03）
- 目印：`用語 'rg' は…認識されません`・`CommandNotFoundException`。区分は「権限」でも「本当のエラー」でもなく、道具が無いだけ。ミスに数えない（報告書の「エラーと再発防止」欄には書かなくてよい）。`rg` は入れない。
- **最初から `rg` を使わず**、次のどちらかで探す（日本語のファイル名・本文で確認済み）。
  - Git の追跡ファイル：`git -c core.quotepath=false grep -n "語" -- "reports/*.md"`（未追跡も含めるなら `--untracked`）
  - PowerShell：`Get-ChildItem reports -Recurse -File -Filter *.md | Select-String -Pattern '語' -Encoding UTF8`
- `findstr` は日本語を拾えない（0件になる）ので使わない。
- 出力が化ける時は、先頭に `[Console]::OutputEncoding=[Text.Encoding]::UTF8;` を付ける。

## 9. ハチの見張り報告で「止まった」と出た時（依頼215、2026-12-03）
- 見張り報告（`reports/YYYY-MM-DD_見張り報告.md`）の行には**時刻が無く**、1日分が追記される。新しい行か古い行かは、ハチのログ（`..\first-pr-practice-claude-worker2\logs\claude-worker2-*.log`）で `見張り：異常を報告` の時刻を探して決める。
- 「ログが90分以上更新されていません」は、**ログの最終更新時刻だけ**で判定している（`worker/Invoke-ClaudeWorker2.ps1` の `Test-WorkerHealth`）。アントは1件の処理中（Claude実行中）にログを書かないため、重い依頼では実行中でも出る。
- 判定の前に確かめること（`確認基準.md` の「動いていない」基準に合わせる）：
  1. アントのログ（`logs/worker-*.log`、UTF-16なので Git Bash なら `iconv -f UTF-16 -t UTF-8`）の最後の行が `モデル: …` で終わっていれば、**実行中**。止まりではない。
  2. `オフラインのためスキップ` の回は、動けない時間として除く。
  3. 次の回のログ・コミットが出ていれば、止まっていない。
- 区分：実行中の誤報は「詰まり」でも「本当のエラー」でもない。ミスに数えない。

## 10. 見張り報告で「直近3回の実行がすべて失敗」と出た時（依頼284、2026-12-05）
- 判定は、Codexワーカーの直近3つのログに `FAILED|停止:|pull failed|commit failed|push failed` があるかだけで行う（`Test-WorkerHealth`）。
- `停止: git push が失敗しました` の前に `! [rejected] main -> main (fetch first)` があれば、**他のワーカーと同時に push した競合**。区分は「詰まり」だが、次の回が pull → merge → push で自動で送る。
- 確かめ方：`git fetch` の後、`git log origin/main --oneline | grep 'CodexWorker'` で、失敗した回のコミットが GitHub にあるか見る。あれば止まりではない。手で再実行しない。
- 次の回が `オフラインのためスキップ` の間は送られない。接続が戻った最初の回で送られる。
