# テスト実行.ps1（依頼144・test-runner）
# リポジトリの *.Tests.ps1 を Pester で回し、ファイルごとと合計の 合格／不合格 を出す。
# 結果は画面に出すだけで、ファイルには書かない。終了コード：0＝全部合格／1＝不合格あり／2＝テストが無い
param(
  [string]$RepoPath = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path,
  [string]$Path
)

Import-Module Pester -ErrorAction Stop

if ($Path) {
  $files = @(Get-Item -LiteralPath $Path)
} else {
  # 対象はルートと worker/ のテストだけ（作業コピーや n8n のデータは見ない）
  $files = @(Get-ChildItem -LiteralPath $RepoPath -Filter *.Tests.ps1 -File) +
           @(Get-ChildItem -LiteralPath (Join-Path $RepoPath 'worker') -Filter *.Tests.ps1 -File)
}
if ($files.Count -eq 0) { 'テストが見つかりません'; exit 2 }

$totalPass = 0; $totalFail = 0; $failed = @()
foreach ($f in $files) {
  $r = Invoke-Pester -Path $f.FullName -PassThru -Quiet
  $totalPass += $r.PassedCount
  $totalFail += $r.FailedCount
  if ($r.TotalCount -eq 0) {
    # Pester の形でないテスト（例：CodexWorkerGuard.Tests.ps1 は独自の Assert-Test 方式）。結果は数えられない
    '{0}: Pester形式でないため数えられず（未確認。直接実行して確かめる）' -f $f.Name
    continue
  }
  '{0}: 合格 {1}／不合格 {2}' -f $f.Name, $r.PassedCount, $r.FailedCount
  foreach ($t in @($r.TestResult | Where-Object { $_.Name -and -not $_.Passed })) { $failed += "$($f.Name)：$($t.Describe) / $($t.Name)" }
}

'合計：合格 {0}／不合格 {1}（{2}）' -f $totalPass, $totalFail, (Get-Date -Format 'yyyy-MM-dd HH:mm')
$failed | ForEach-Object { "不合格：$_" }
if ($totalFail -gt 0) { exit 1 } else { exit 0 }
