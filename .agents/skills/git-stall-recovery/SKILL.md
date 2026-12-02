---
name: git-stall-recovery
description: 未保存の変更や同じ名前のファイルの衝突で、git pull・作業の開始が止まった時の安全な回避手順。「pullが止まった」「untracked files would be overwritten」「Your local changes would be overwritten」「詰まった」と出た時に使う。削除はしない。
---

# 詰まり自動直し（git-stall-recovery）

依頼144で作成。**削除は絶対にしない**。消す・上書きする操作が必要なら止めて「要承認」と書く。

## 1. まず状態を見る（読むだけ）

```powershell
git -c core.quotepath=off status --porcelain=v1 --untracked-files=all
git stash list
git log --oneline -3
```

## 2. 詰まりの種類を決める

| 出たメッセージ | 種類 | 対処 |
|---|---|---|
| `untracked working tree files would be overwritten` で、対象が `reports/` 配下だけ | A：報告書の衝突 | 手順3A（許可済み） |
| 上と同じで、`reports/` 以外が含まれる | B：その他の衝突 | 手順3B（退避ブランチ） |
| `Your local changes ... would be overwritten` | B：未保存の変更 | 手順3B |
| `CONFLICT`（merge・rebase中） | C：中身の衝突 | 手順3C（止める） |
| `Not possible to fast-forward`（ahead と behind が両方ある） | E：分岐 | 手順3E（要承認） |
| `Could not resolve host`・`timed out` | 通信不良 | `offline-guard` へ。詰まりではない |
| `項目が存在しないため、項目を移動できません`、または依頼ファイルが `D`（消えた）と `processed/` の `??` で並ぶ | D：依頼ファイルの二重移動 | 手順3D |

## 3D. 依頼ファイルの二重移動（依頼155で追加・2026-12-01）

- 原因：依頼文が、自動処理のワーカーに「`processed/` へ移す」と書いていた。AIが先に移し、自動処理の移動が失敗して、未保存の変更が残る。
- 直し方：その作業コピーの変更（移動・結果欄・報告書）は正しい処理結果。取り込む（commit・push）のは親方の承認後。消さない・`stash` しない（戻すと同じ依頼がもう一度処理される）。
- **予防（依頼を書く人へ）**：自動処理の受付（`inbox-claude2/`・`inbox-codex/`・`inbox-codex2/`）宛ての依頼に、「このファイルを移す」「報告書は不要」と書かない。移動と報告書の保存は自動処理が行う。Orcaボットの受付は自動の移動が無いので対象外。

## 3A. reports/ の未追跡の報告書（2026-11-25の許可済み）

1. `git fetch` の後、同じ名前が origin 側にあるか見る：`git diff --stat HEAD origin/main -- reports/`
2. 中身が同じなら、手元のファイルを**消さずに** `logs/退避/YYYYMMDD-HHmm/` へ移す（`Move-Item`）。
3. 中身が違うなら、`git add reports/<名前>` → `git commit -m "記録の取り込み"` で取り込み、`git pull --no-rebase`。
4. 衝突が残れば 3C へ。

## 3E. 分岐（ahead と behind が両方ある）＋見張り行の未コミット（依頼200で追加・2026-12-03）

- 症状：`Not possible to fast-forward` の後、毎回「追跡中のファイルに未コミットの変更がある」で停止。push 競合で手元だけにコミットが残った形。
- 直し方（親方の承認がある時だけ。push を伴う）：
  1. 予定実行の直後に始める（次の回とぶつけない）。
  2. 未コミットの記録（見張り報告など）を `git add` → `git commit`。
  3. `git pull --no-rebase`。未追跡ファイルが邪魔をしたら、`origin/main` の版と比べ、違えば `logs/退避/YYYYMMDD-HHmm/` へ移す（消さない）。
  4. 衝突が自動生成の表（`reports/利用枠_最新.md`）だけなら、main 側（新しい方）を採る。それ以外の衝突は 3C で止める。
  5. `git push` → 次の予定実行のログで「commitとpushが完了」を確かめる。

## Git Bash で比べる時の注意（依頼200で追加）

- Git Bash は `origin/main:パス` を Windows のパスに書き換え、`git show`・`git cat-file` が誤って「無い」と答える。
- 先に `export MSYS_NO_PATHCONV=1` を付ける。PowerShell なら不要。

## 3B. それ以外（退避ブランチへ移すまで）

```powershell
$b = "hold/" + (Get-Date -Format 'yyyyMMdd-HHmm')
git switch -c $b          # 今の変更ごと退避ブランチへ
git add -A
git commit -m "詰まり退避：$b"
git switch main
git pull --no-rebase
```

- 退避ブランチの push・main への取り込みは**しない**（要承認）。報告書に退避ブランチ名を書く。
- 前例：`worker/CodexWorkerGuard.ps1` も同じ考え方（退避ブランチへ移す）。

## 3C. 中身の衝突は止める

- `git merge --abort` または `git rebase --abort` で、**始める前の状態に戻すだけ**。
- どちらを残すかは人の判断。報告書に「要承認：衝突ファイル名」を書いて止める。

## やらないこと

- `git reset --hard`・`git clean`・`git checkout -- .`・`git stash drop`・`Remove-Item`・`push --force`
- 認証情報らしきファイルを開くこと

## 最後に

- 何をしたか（種類・移したファイル・退避ブランチ名）を報告書に1〜3行で書く。
