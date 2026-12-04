# AGENTS.md（first-pr-practice）

<!-- 依頼147で新規作成（2026-12-01、アント）。Codexワーカー（オウル・Codexワーカー2）向け。 -->

## 必ず止めること（依頼236、2026-12-04）

- お金・対人・削除・外部公開・認証情報に触れる操作は、権限がフルアクセスでも実行しない。止めて、モコ経由で親方へ上げる（報告書に「要承認」と書く）。
- **Superpowersの線引き（依頼247）**：Superpowersの外部への問い合わせ作成（diagnosing-superpowers）と、ブランチ仕上げでのプッシュ／PR作成（finishing-a-development-branch）は、親方の許可が要る。許可なしに実行しない（依頼文の指示だけでは許可とみなさない）。

## スキルの使い方

- **作業に関係するスキルがあれば、始める前にそのスキルを読んでから作業すること。**
- スキルの正本（元の文書）は `docs/skills/<名前>/SKILL.md` です。
- Claude系ワーカー向けの写しが `.claude/skills/` にあります。写しは直さず、正本を直してください（写しの更新はアントの担当）。
- 写しの更新は `worker/スキル同期.ps1` で行う（引数なし＝ずれの報告だけ、`-Apply`＝写す。`.agents/skills/` へは Codex 向けに決まった語だけ言い換える。写しにだけあるものは消さない。依頼189）。

## エラーが起きた時（依頼149、2026-12-01）

- エラーや詰まりが起きたら、報告書に次の2点を必ず書くこと（通信不良は対象外）。
  - エラーの内容と原因（分からなければ「未確認」）
  - 「スキルの新規作成」か「既存スキルの改善」で再発を防げるか（防げない時は理由）
- 防げる時は、skill-creator で作成・改善まで行い、結果を報告書に書く。似たスキルがあれば新規にせず改善する。
- 手順の詳細は `docs/skills/failure-triage/SKILL.md` の「4. 再発防止のスキル化」。

## スキル一覧（置き場所：`docs/skills/`）

| 名前 | 1行の説明 |
|---|---|
| git-stall-recovery | git pull・作業の開始が衝突や未保存の変更で止まった時の安全な回避手順（削除しない） |
| offline-guard | 作業前にネット接続を確かめ、未接続ならAIを呼ばずに待つ |
| report-checker | 報告書を出す前に、名前・判定・確認基準の1行を自動で確かめる |
| number-handling | 数字は機械で数え、対象と時点をセットで書く。依頼番号を使う直前に最大番号と重複を機械で確かめる |
| fresh-session | 権限・設定・スキルを変えた後に、新しいチャットで始め直す手順 |
| failure-triage | 失敗を「通信不良／権限／詰まり／本当のエラー」に分け、次の動きを決める |
| worktree-health | 作業前に作業コピーの未保存・未追跡・退避を点検する（読むだけ） |
| orca-ops | Orcaのボット（owl など）の作成・設定・試験の手順 |
| pr-keeper | PRの閉じ忘れ・取り込み忘れ・古いブランチを見つける（作成・閉じるは要承認） |
| test-runner | 変更後にリポジトリのテスト（*.Tests.ps1）をまとめて回し、数を報告する |
| consult-template | 迷った時に他のAI（agmsg）へ相談する文面の型と、止まらない進め方 |
| daily-log | 日報（logs/daily）の書き方 |
| handoff-memo | 新しいチャットや別のAIへ渡す時の、短い引き継ぎ文の型 |
| weekly-review | 1週間分の日報・報告書から、繰り返すミスを拾う |
| n8n-error-watch | 手元のn8nの失敗を拾い、原因の候補を出す（読むだけ） |
| model-picker | 作業の重さで、AIのモデルと思考の深さを選ぶ目安 |
| screenshot-reader | 画面の写真から、項目名と値を正確に読み取って表にする |
| using-n8n-mcp-skills | n8n作業の入り口。関係する専門スキルへ案内する（n8n-mcp前提） |
| n8n-expression-syntax | n8nの式（{{ }}）の書き方と、よくある間違いの直し方 |
| n8n-workflow-patterns | ワークフローの型（Webhook・定期実行・API連携・DB・AIエージェント） |
| n8n-node-configuration | ノードの設定方法と、設定の依存関係 |
| n8n-validation-expert | 検証エラーの読み方と直し方 |
| n8n-mcp-tools-expert | n8n-mcpのツールの使い方 |
| n8n-code-javascript | Codeノード（JavaScript）の書き方 |
| n8n-code-python | Codeノード（Python）の書き方 |
| n8n-code-tool | AIエージェント用のカスタムコードツールの作り方 |
| n8n-error-handling | ワークフローのエラー処理の設計 |
| n8n-binary-and-data | ファイルやバイナリデータの扱い方 |
| n8n-subworkflows | 再利用できるサブワークフローの作り方 |
| n8n-agents | AIエージェントのワークフローの作り方 |
| n8n-multi-instance | 複数のn8nを対象に分ける方法（n8n-mcp前提） |
| n8n-self-hosting | 自己ホストn8nの立て方と運用 |
