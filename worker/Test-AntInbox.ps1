# Test-AntInbox.ps1
# ANT（Orcaボット）の定期実行の事前確認（依頼318）。読むだけ。
# inbox/ に未着手の依頼（「## 結果」欄が空）があれば exit 0（実行する）、無ければ exit 1（今回は休む）。
# 依頼が無い回にClaudeの利用枠を使わないためのもの。リポジトリは書き換えない（git fetch のみ）。
param(
  [string]$RepoPath = "$env:USERPROFILE\repos\first-pr-practice"
)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8  # git の出力（UTF-8）を正しく読む

function Test-Pending([string]$Text) {
  if (-not $Text) { return $false }
  $m = [regex]::Match($Text, '(?m)^##\s*結果\s*$')
  if (-not $m.Success) { return $true }   # 結果欄が無い依頼も未着手とみなす
  $after = $Text.Substring($m.Index + $m.Length)
  return [string]::IsNullOrWhiteSpace($after)
}

$names = @()
# 1. GitHub側（origin/main）の inbox を見る。通信できない時は手元だけで判断する。
& git -C $RepoPath fetch -q origin main 2>$null
if ($LASTEXITCODE -eq 0) {
  $names += @(& git -c core.quotepath=false -C $RepoPath ls-tree --name-only origin/main inbox/ 2>$null |
    Where-Object { $_ -match '^inbox/[^/]+\.md$' -and $_ -notmatch '^inbox/README' })
  foreach ($n in $names) {
    $text = (& git -c core.quotepath=false -C $RepoPath show "origin/main:$n" 2>$null) -join "`n"
    if (Test-Pending $text) { Write-Output "pending (origin): $n"; exit 0 }
  }
}
# 2. 手元の inbox を見る。
$local = Get-ChildItem -LiteralPath (Join-Path $RepoPath 'inbox') -Filter '*.md' -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -notlike 'README*' }
foreach ($f in $local) {
  $text = Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8
  if (Test-Pending $text) { Write-Output "pending (local): inbox/$($f.Name)"; exit 0 }
}
Write-Output 'no pending requests'
exit 1
