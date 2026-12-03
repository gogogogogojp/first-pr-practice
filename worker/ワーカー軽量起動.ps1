# ワーカー軽量起動.ps1
# ワーカーの claude -p に付ける「軽い起動」の引数を返す（依頼219）。
# 外すもの：MCP（外部の道具の接続口）・ユーザー設定のプラグイン・フック。
# 残すもの：CLAUDE.md（指示書）・スキル・リポジトリの設定。ワーカーは --model と --allowedTools を自分で渡すので、ユーザー設定は要らない。
# 計測（2026-12-03、Haikuで「OK」と返すだけ）：通常 約70,900 → 軽い起動 約37,300トークン（CLAUDE.mdの章移しを含む）。
# 元に戻す時：環境変数 CLAUDE_WORKER_FULL_LAUNCH=1 を置くと、空の引数を返す（通常の起動に戻る）。
# 使い方：. "$PSScriptRoot\ワーカー軽量起動.ps1" の後に、& claude -p ... @(Get-WorkerLightLaunchArgs -WorkerDir $PSScriptRoot)

function Get-WorkerLightLaunchArgs {
  param([Parameter(Mandatory)][string]$WorkerDir)
  if ($env:CLAUDE_WORKER_FULL_LAUNCH -eq '1') { return @() }
  $settings = Join-Path $WorkerDir 'worker-light-settings.json'
  # 設定ファイルが無い時は、フックだけ残して他は軽くする（起動そのものは止めない）
  $launchArgs = @('--strict-mcp-config', '--setting-sources', 'project,local')
  if (Test-Path -LiteralPath $settings) { $launchArgs += @('--settings', $settings) }
  return $launchArgs
}
