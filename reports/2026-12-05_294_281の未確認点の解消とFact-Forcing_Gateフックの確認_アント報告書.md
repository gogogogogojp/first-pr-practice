判定：**一部未確認**（件2は完成。件1は3ファイル中2つを確認、1つ未確認）

結論1：依頼250-1の**全コマンド記録は、もともと保存されない設定**だった。ワーカーが `codex exec --ephemeral` で動かし、途中経過（`--json` の出力）も捨てていたため。
結論2：`~/.claude/CLAUDE.md` と `~/.codex/AGENTS.md` は**250-1より前から更新されていない**。書き込みは無かった。`~/.claude/settings.json` は**未確認**（250-1の終了後 20:26:25 に別の更新があり、時刻で判定できない）。
結論3：Fact-Forcing Gate は **ecc プラグイン（`ecc@ecc` 2.2.3）のフック**。`~/.claude/settings.json` の `enabledPlugins` で有効になっている。差し戻しは「セッションの最初の書き込み系シェル1回」と「ファイルごとの最初の書き込み1回」。

要承認：なし（確認だけ。変更はしていない）

# 依頼294 報告書：281の未確認点の解消とFact-Forcing Gateフックの確認

作成：2026-12-05 ／ アント（Claude Code、Sonnet 5.5）

## 件1：依頼250-1の全コマンド記録と、3ファイルへの書き込み有無

### 1-1. 全コマンド記録が無い理由（確認済み）

- 250-1 は CodexWorker2 が実行した（ログ `first-pr-practice-codex-worker2/logs/codex-worker2-20261204-2014.log`：処理開始 20:14:07、完了 20:16:17）。
- 起動コマンドは `worker/Invoke-CodexWorker2.ps1` の190行目。`exec --ignore-user-config --ephemeral --sandbox workspace-write --json ...` で呼ぶ。
  - `--ephemeral`：会話記録（`~/.codex/sessions` の JSONL）を**保存しない**設定。
  - `--json` の出力（各コマンドの記録）は、MCP呼び出しの検出に使うだけで**ファイルに保存していない**。
  - 残るのは最終回答（Codex出力.md）と警告（Codexエラー.txt）だけ。
- 当時もこの設定だった根拠：190行目の最後の変更は 2026-11-27（git log）。スクリプトの更新時刻は 2026-12-02 20:45:34 で、作業コピーに未保存の変更は無い。
- 念のため次も探したが、250-1 の実行記録は無かった。
  - `~/.codex/sessions/2026/12/04/`：20:14〜20:16 に作られた記録は無い（前後は 20:00:35 と 21:31:57）。21:31 の3件は Orca のハチ（`.orca/bots/hachi`）の会話で、別物。
  - `~/.codex/logs_2.sqlite`（読み取り専用で開いた）：20:14〜20:17 の123行は全部デスクトップアプリ（pid 8728）のもので、250-1 の実行は無い。
- **結論：全コマンド記録は「見つからない」のではなく「最初から作られていない」。** 今後も同じワーカーでは残らない。

### 1-2. 3ファイルへの書き込み有無

| 対象 | 最終更新（今回確認） | 判定 | 根拠 |
|---|---|---|---|
| `C:\Users\Admin\.claude\CLAUDE.md` | 2026-12-03 22:42:50 | **書き込みなし** | 250-1（12-04 20:14〜20:16）より前のまま |
| `C:\Users\Admin\.codex\AGENTS.md` | 2026-11-25 22:05:27 | **書き込みなし** | 同上 |
| `C:\Users\Admin\.claude\settings.json` | 2026-12-04 20:26:25 | **未確認** | 250-1終了の約10分後に更新あり。それ以前の書き込みは時刻で判定できない |

- 補足（設計上の根拠・事実）：250-1 は `--sandbox workspace-write` と `windows.sandbox='elevated'` で動いた。この設定では書き込みは作業フォルダ内に限られ、`~/.claude` は対象外。`--ignore-user-config` なので、書き込み先を広げる個人設定も読まない。
- そのため settings.json も**設計上は書けなかった可能性が高い**。ただし実行の記録で確かめたわけではないので「未確認」のままにする。
- 20:26:25 の更新が誰によるものかは**未確認**（今回の範囲外）。

## 件2：Fact-Forcing Gate フックの設定場所と仕組み

### 2-1. 設定場所（確認済み）

- 有効化：`C:\Users\Admin\.claude\settings.json` の `enabledPlugins` に `"ecc@ecc": true`。ユーザー全体の設定なので、Orca のボット（ELEPHANT など）にも効く。
- 導入：`C:\Users\Admin\.claude\plugins\installed_plugins.json` に `ecc@ecc` 2.2.3（導入 2026-11-30 11:51:38 UTC、scope=user）。
- フック定義：`C:\Users\Admin\.claude\plugins\cache\ecc\ecc\2.2.3\hooks\hooks.json` の PreToolUse。
  - `pre:powershell:gateguard-fact-force`（PowerShell 用）
  - `pre:edit-write:gateguard-fact-force`（Edit/Write 用）
  - Bash 用は `pre:bash:dispatcher` の中に入っている（hooks.metadata.json の説明）。
- 本体：同じ場所の `scripts/hooks/gateguard-fact-force.js`（2848行）。見出しは「GateGuard Fact-Forcing Gate」。
- `settings.json` の `hooks` 欄（Orca のフック）には無い。プロジェクトの `.claude` にも無い。

### 2-2. 「最初の操作を毎回1回差し戻す」仕組みか（確認済み）

**ほぼその通り。ただし「最初の操作」ではなく、次の2種類が対象。**

1. **シェル（Bash/PowerShell）**：セッションで最初の「読むだけでない」コマンドを1回だけ差し戻す。2回目からは通す（コードの `gateShell` → `gateRoutineShell`、印は `__bash_session__`）。読むだけのコマンドと `git status` などは差し戻さない。
2. **ファイルの書き込み（Edit/Write）**：**ファイルごと**に最初の1回を差し戻し、質問への回答を求める。同じ発言内で対象ファイルを検索済みなら通ることがある。
3. 消すなど危険なコマンドは、コマンドごとに1回差し戻す。

- 記録の場所：`C:\Users\Admin\.gateguard\state-<セッションID>.json`（今回65件）。
- 依頼283との照合：ELEPHANT のセッション `afa4c0cd-51f4-48e0-b75c-18ff9a6f64bc`（11:38:16 更新）の記録に、`__bash_session__`（シェル1回）と `tmp/283_権限テスト_ELEPHANT.txt`（書き込み1回、`fact_force_denials: 1`）がある。依頼283の「2回差し戻し」と一致した。
- 止める方法（参考・**未実施**）：環境変数 `ECC_GATEGUARD=off`（全体を止める）、`GATEGUARD_BASH_ROUTINE_DISABLED=1`（シェルの1回目だけ止める）、`GATEGUARD_EXEMPT_GLOBS`（場所を指定して除外）。いずれも現在の `settings.json` の `env` には設定されていない。設定を変えるかは親方の判断（保護設定の変更のため）。

## エラー・詰まり（AGENTS.md「エラーが起きた時」）

- 詰まり1件：ホーム全体（`.claude`・`.orca`・`AppData` など）への一括検索が120秒で終わらず、背景に回った。途中で止めた。
  - 原因：検索範囲が広すぎた（会話記録など大きなファイルを含む）。
  - 再発防止：既存の failure-triage の「詰まり」で扱える。範囲を絞って再検索し、すぐ解決した。新しいスキルは不要。
- それ以外のエラーは無し。

## 残る未確認

- `~/.claude/settings.json` に 250-1 が書き込んだか（実行の記録が作られない設定のため、記録からは確かめられない）。
- settings.json の 20:26:25 の更新が何によるものか。

## 次にやること（おすすめ）

- 今後の Codex ワーカーの記録を残したいなら、`--json` の出力をログに保存する改修を別依頼にする（ワーカーの変更なので要判断）。
- Fact-Forcing Gate を残すか止めるかは親方の判断。止めるなら `GATEGUARD_BASH_ROUTINE_DISABLED=1` が最小の変更。

確認基準チェック：全項目OK
