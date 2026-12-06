# 健康診断.ps1（依頼144・worktree-health）
# 作業コピーの状態を読むだけで点検する。git の状態は一切変えない（fetch もしない）。
param([string]$RepoPath = (Get-Location).Path)

function Invoke-GitRead([string[]]$GitArgs) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = & git.exe -c core.quotepath=off -C $RepoPath @GitArgs 2>&1
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $previous }
  if ($code -ne 0) { throw "git $($GitArgs -join ' ') に失敗: $out" }
  return @($out | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" } | Where-Object { $_ -ne '' })
}

try {
  # 1行だけの結果は文字列に崩れるため、@() で配列に戻してから先頭を取る
  $branch = @(Invoke-GitRead @('rev-parse', '--abbrev-ref', 'HEAD'))[0]
  $status = Invoke-GitRead @('status', '--porcelain=v1', '--untracked-files=all')
  $stash  = Invoke-GitRead @('stash', 'list')
  $wts    = Invoke-GitRead @('worktree', 'list')
} catch {
  "診断できません: $($_.Exception.Message)"; exit 2
}
# 追跡先が無いブランチでは失敗するので、別に扱う
$ab = $null
try { $ab = @(Invoke-GitRead @('rev-list', '--left-right', '--count', 'HEAD...@{u}'))[0] } catch { $ab = $null }

function Get-TopGroup([string]$line) {
  $p = $line.Substring(3).Trim('"')
  $top = ($p -split '/')[0]
  if ($top -eq 'reports') { 'reports' } elseif ($top -like 'inbox*') { 'inbox' } elseif ($top -eq 'logs') { 'logs' } else { 'その他' }
}

$changed   = @($status | Where-Object { -not $_.StartsWith('??') })
$untracked = @($status | Where-Object { $_.StartsWith('??') })
$groups = [ordered]@{ reports = 0; inbox = 0; logs = 0; その他 = 0 }
foreach ($u in $untracked) { $groups[(Get-TopGroup $u)]++ }
$changedOther = @($changed | Where-Object { (Get-TopGroup $_) -notin @('reports', 'logs') })

"ブランチ: $branch"
if ($ab) { $p = $ab -split '\s+'; "origin との差: 先に $($p[0]) 件／後ろに $($p[1]) 件（最後の fetch 時点）" } else { 'origin との差: 追跡先なし' }
"変更ありファイル: $($changed.Count) 件（reports・logs 以外 $($changedOther.Count) 件）"
'未追跡ファイル: {0} 件（{1}）' -f $untracked.Count, (($groups.Keys | ForEach-Object { "$_ $($groups[$_])" }) -join '・')
"stash: $($stash.Count) 件"
"作業コピー: $($wts.Count) 個"
$wts | ForEach-Object { "  $_" }

if ($changed.Count -eq 0 -and $untracked.Count -eq 0 -and $stash.Count -eq 0) { $verdict = '健康' }
elseif ($stash.Count -gt 0 -or $changedOther.Count -gt 0 -or $groups['その他'] -gt 0 -or $groups.inbox -gt 0) { $verdict = '要確認' }
else { $verdict = '注意' }
"判定: $verdict"
