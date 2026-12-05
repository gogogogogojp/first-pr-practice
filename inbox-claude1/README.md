# inbox-claude1/ の使い方（旧アント＝予備役の受付）

- 依頼318（2026-12-05、親方承認 21:17）で、本隊の受付 `inbox/` はANT（Orcaボット）の定期実行へ切り替えた。
- 旧アント（タスクスケジューラの `worker/Invoke-ClaudeWorker.ps1`）は予備役。この `inbox-claude1/` だけを見る。
- ANTが止まった時など、旧アントに処理させたい依頼だけをここに置く。書式は `inbox/README.md` と同じ。
- 処理済みは `inbox-claude1/processed/` へ移る。失敗した依頼はここに残る。
