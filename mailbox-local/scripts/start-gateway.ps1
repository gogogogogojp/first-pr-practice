# 鍵つき窓口を起動する。鍵は ~/.mailbox-secrets/gateway.env（1行：MAILBOX_GATEWAY_TOKENS=名前=鍵,...）から読む。
# このスクリプトには鍵を書かない。表示もしない。
$ErrorActionPreference = 'Stop'
$envFile = Join-Path $env:USERPROFILE '.mailbox-secrets\gateway.env'
if (-not (Test-Path $envFile)) { Write-Error "鍵のファイルがありません: $envFile"; exit 1 }
foreach ($line in Get-Content $envFile) {
  $i = $line.IndexOf('=')
  if ($i -gt 0) { [Environment]::SetEnvironmentVariable($line.Substring(0, $i).Trim(), $line.Substring($i + 1).Trim(), 'Process') }
}
Set-Location (Split-Path $PSScriptRoot -Parent)
& node --disable-warning=ExperimentalWarning src/gateway.mjs
