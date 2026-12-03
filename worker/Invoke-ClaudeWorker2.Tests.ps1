$source = Join-Path $PSScriptRoot 'Invoke-ClaudeWorker2.ps1'
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($source, [ref]$tokens, [ref]$errors)
foreach ($name in @('Write-Log', 'Add-WatchReport', 'Test-WorkerHealth')) {
  $fn = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true) | Where-Object { $_.Name -eq $name }
  . ([scriptblock]::Create($fn.Extent.Text))
}
$catchIf = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.IfStatementAst] -and $n.Extent.Text -match "Exception.Message -match 'pull'" }, $true) | Select-Object -Last 1
Describe 'watch recovery' {
  BeforeEach {
    $script:oldProfile = $env:USERPROFILE
    $script:root = Join-Path $TestDrive ([guid]::NewGuid().ToString())
    $env:USERPROFILE = $script:root
    $script:reportsDir = Join-Path $script:root 'reports'
    New-Item -ItemType Directory -Force $script:reportsDir | Out-Null
    $script:logFile = Join-Path $script:root 'hachi.log'
    $script:utf8 = New-Object System.Text.UTF8Encoding($false)
    $script:StaleMinutes = 90
    $script:targetNames = @('ClaudeWorker（アント）','CodexWorker（オウル）','CodexWorker2')
    $dirs = @('first-pr-practice','first-pr-practice-codex-worker','first-pr-practice-codex-worker2')
    $patterns = @('worker','codex-worker','codex-worker2')
    for ($i=0; $i -lt 3; $i++) {
      $dir = Join-Path $script:root ("repos/" + $dirs[$i] + "/logs")
      New-Item -ItemType Directory -Force $dir | Out-Null
      for ($j=1; $j -le 3; $j++) { Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dir ($patterns[$i] + "-$j.log")) -Value '終了' }
    }
    $script:report = Join-Path $script:reportsDir ((Get-Date -Format 'yyyy-MM-dd') + '_見張り報告.md')
  }
  AfterEach { $env:USERPROFILE = $script:oldProfile }
  It 'writes one recovery after three successes' {
    Add-WatchReport $targetNames[0] '直近3回の実行がすべて失敗の記録あり（ログを確認）'
    Test-WorkerHealth; Test-WorkerHealth
    @(Get-Content -Encoding UTF8 $report | Where-Object { $_ -match '復旧：\d{2}:\d{2} 直近3回は成功' }).Count | Should Be 1
  }
  It 'does not recover without a failure' {
    Test-WorkerHealth
    Test-Path $report | Should Be $false
  }
  It 'does not recover with a failed log' {
    Add-WatchReport $targetNames[0] '直近3回の実行がすべて失敗の記録あり（ログを確認）'
    Set-Content -Encoding UTF8 (Join-Path $script:root 'repos/first-pr-practice/logs/worker-1.log') '停止: error'
    Test-WorkerHealth
    (Get-Content -Raw -Encoding UTF8 $report) | Should Not Match '復旧：'
  }
  It 'does not recover with fewer than three logs' {
    Add-WatchReport $targetNames[0] '直近3回の実行がすべて失敗の記録あり（ログを確認）'
    $dir = Join-Path $script:root 'repos/first-pr-practice/logs'
    Move-Item (Join-Path $dir 'worker-1.log') (Join-Path $script:root 'outside1')
    Test-WorkerHealth
    (Get-Content -Raw -Encoding UTF8 $report) | Should Not Match '復旧：'
  }
  It 'only logs pull failures' {
    [IO.File]::WriteAllText($report, 'existing', $utf8)
    try { throw 'git pull failed' } catch { . ([scriptblock]::Create($catchIf.Extent.Text)) }
    [IO.File]::ReadAllText($report, $utf8) | Should Be 'existing'
    (Get-Content -Raw -Encoding UTF8 $logFile) | Should Match '最新化'
  }
  It 'does not create a report on pull failure' {
    try { throw 'git pull failed' } catch { . ([scriptblock]::Create($catchIf.Extent.Text)) }
    Test-Path $report | Should Be $false
    (Get-Content -Raw -Encoding UTF8 $logFile) | Should Match '最新化'
  }
}
