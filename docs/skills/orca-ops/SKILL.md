---
name: orca-ops
description: Orcaのボット（owl など）の作成・設定・試験の手順。ハチ・アントをOrcaへ移す時、ボットの権限や承認モードを変える時、「Orcaボットを作って」「ボットの試験」と言われた時に使う。
---

# Orcaボット操作（orca-ops）

依頼144で作成。前例：owl（依頼140〜142）。CLIの全体は `orca-cli` スキル、`orca bot --help` を見る。

## 1. 今の状態を見る（読むだけ）

```powershell
orca bot list          # 届くボットと用途
orca bot chats         # ボットのチャット一覧（最後のやり取り）
orca bot connectors    # サービスごとのサインイン状態
orca bot tools         # ボットが使える道具（MCP）
orca automations list  # 定期実行の一覧
```

- `orca bot show` は無い。ボットの状態は `bot list`／`bot chats --bot <名前>`、定期は `automations list` で見る（依頼217）。

## 2. 作る（ハチ・アント用）

1. `orca bot create` で**提案カード**を出す。作られるのは、持ち主（親方）が承認した時だけ。
2. 名前・用途・作業フォルダ（`inbox-orca-<名前>/`）・使うAI（Claude Code／Codex）を提案に書く。
3. 承認モードは「代わりに承認」を推奨（依頼141）。設定は親方の画面操作。
4. 受け取り用の `inbox-orca-<名前>/README.md` を、`inbox-orca-owl/README.md` を手本に作る。

## 3. 設定を変えたら

- **必ず新しいチャットを作る**（`fresh-session`）。古いチャットは古い権限のまま（依頼141）。

## 4. 試験する

1. `inbox-orca-<名前>/YYYY-MM-DD_001_一巡の試験.md` に小さな依頼を置く（手本：`inbox-orca-test/`）。
2. 合格の目安：報告書が依頼番号つきの名前で出る／許可カードで止まらない／`report-checker` がOK。
3. 止まった時は `failure-triage` で区分を決める。
4. 定期設定（automations）を試験する前に、そのボットの承認モードが「代わりに承認」かを確かめる。違えば最初の操作で承認待ちになる（依頼233：HACHIが停止）。

## 5. 仕事を渡す（送信）

```powershell
orca orchestration send --from ant-claude --to bot:<名前> --chat new --type handoff --subject "依頼NNN：件名" --body-file <本文ファイル>
```

- **既定は `--chat new`（1依頼＝新しいセッション1つ）。Home Chat へは送らない**（依頼222・224）。
- 本文（依頼文）には「## 往復」の行を入れる。往復が無い依頼は「なし」。書き忘れは「なし」とみなす（依頼222・224）。

```markdown
## 往復
- 往復の上限：なし（1回で最終報告）
  - 検収や相談がある時の例：「検収は2往復まで」「相談は1往復まで」
- 途中経過は日報に1行だけ。最終報告は報告書1通。
```

- `--from ant-claude` を必ず付ける。Orcaの端末の外（Claude Code など）から送ると、無い時に `no_active_sender_terminal` で失敗する（依頼140・157で発生）。
- 本文に、報告書の名前・上げ方（依頼169：報告書はPRなしで main へ直接）・やらないことを書く。
- Orcaの端末の外から送った時、ボットの返信は届かない（`terminal_not_found: Terminal ant-claude has no live pane`。依頼216）。返事は待たず、報告書のファイル名で受け取る。
- ボットの報告書が main に無い時は、作業コピーを探す：`git worktree list`、`~/.orca/bots/<名前>/`、`~/orca/workspaces/first-pr-practice/`（依頼216）。
- 送る前に、ボットの SOUL.md の許可（PRまでか、main へ直接か）と本文の上げ方が合っているかを確かめる（食い違うとボットは提出を保留する。依頼216）。
- 短い検収・質問は `--type question --chat new` で送り、「返信はチャットに1通・読むだけ」と書く。返事は `orca bot chats --bot <名前>` の last said（先頭だけ）と、`orca search "<件名の一部>"`（全文）で読む。再送はしない（依頼223：送信から約67秒で返事）。
- 返信の全文は `orca search "<件名の一部>" --json` を実行し、該当結果の `source.filePath` にある会話記録（.jsonl）を読む。`orca bot chats` の last said は先頭だけ表示される（依頼226・230）。
- ボットが止まった時は、まず `orca worktree ps --since 1d` で `blocked on an approval`（承認待ち）を探す。承認待ちなら再送せず、親方に承認カードの許可を頼む（依頼230：夜間4人が着手1分後から7時間停止）。
- 新しいチャット（`--chat new`）では、ボットの砂場（`~/.orca/bots/<名前>`）の外にあるリポジトリを**読むだけでも**承認待ちになることがある（依頼231：ANTが Glob/Read で送信9秒後に停止。Home Chat では通っていた）。本文の工夫では防げない。親方の承認設定が要る。
- 夜間・無人で動かす依頼の本文には「承認の要る操作（Orca CLI・砂場の外の読み書き・git pull）は使わない。書けない時は文案を返信に書く」を入れる（依頼230）。
- Run（返信の受け口）を作る `orca orchestration run-create` は、Orcaの端末の中でしか動かない。外からは `stable_pane_required` で失敗する（依頼223）。
- `@all` などのグループ宛ては、自分のRunの作業者（Dispatch）にしか届かない。ボットへは `bot:<名前>` で1体ずつ送る（依頼223）。

## 6. 担当の決め方（依頼227、2026-12-04）

- **Orcaの操作（`orca ...` の実行・試験）を含む依頼は、Codexワーカーへ渡さない**。
  - Codexの砂場からは `runtime_access_denied`（`orca-runtime.json` の読み取りが EPERM）で必ず失敗する。再試行では直らない（依頼221で3回連続失敗）。
  - Orca操作はアント（Claude Code）か親方へ。Codexには設計・文書だけを切り出して渡す。

## 線引き

- ボットの作成・承認モード・サインインは親方の承認と画面操作が要る（**要承認**）。AIは提案と手順まで。
- `orca bot tools rm`・チャットの削除はしない。
