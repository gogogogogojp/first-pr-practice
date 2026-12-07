# 配達係を起動する。鍵は使わない。ログは data/dispatcher.log に追記する。
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
& node --disable-warning=ExperimentalWarning src/dispatcher.mjs 2>> data/dispatcher.log
