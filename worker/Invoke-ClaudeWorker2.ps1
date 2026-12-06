# Invoke-ClaudeWorker2.ps1
# ハチ（見張り）用の Claude ワーカー（2人目）。依頼084で作成。
# 役割：(1) 見張り … 1人目（ClaudeWorker）と Codex ワーカーのログの滞り・連続失敗を検知して報告する（Claude は呼ばない）
#       (2) 軽い作業 … inbox-claude2/ の短時間で終わる依頼を処理する。重い実行作業は処理せず、報告書で知らせる。
# 作業コピー: %USERPROFILE%\repos\first-pr-practice-claude-worker2（1人目とは別のコピー）
# 受付: inbox-claude2/。ログ: logs/claude-worker2-*.log（Gitに含めない）。
# 注意: first-pr-practice は public リポジトリのため、業務データ・顧客名を含む依頼は流さないこと。
param(
  [string]$RepoPath = "$env:USERPROFILE\repos\first-pr-practice-claude-worker2",
  # 既定は Haiku（軽い作業向け。Claude の利用枠を節約する）。空なら既定のモデル。
  [string]$Model = 'claude-haiku-5-5',
  # 見張り：この分数より長く更新されていないログを異常とみなす（30分間隔の2回分＋余裕）
  [int]$StaleMinutes = 90
)
$script:WatchLogOnly = $false
$ErrorActionPreference = 'Stop'
# Superpowers の画面つき壁打ちでロゴ画像を外から読まないようにする（依頼247）
$env:SUPERPOWERS_DISABLE_TELEMETRY = '1'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$utf8 = New-Object System.Text.UTF8Encoding($false)
Set-Location -LiteralPath $RepoPath

$logDir       = Join-Path $RepoPath 'logs'
$inboxDir     = Join-Path $RepoPath 'inbox-claude2'
$processedDir = Join-Path $inboxDir 'processed'
$reportsDir   = Join-Path $RepoPath 'reports'
New-Item -ItemType Directory -Force -Path $logDir, $processedDir, $reportsDir | Out-Null
$logFile  = Join-Path $logDir ('claude-worker2-{0:yyyyMMdd-HHmm}.log' -f (Get-Date))
$lockPath = Join-Path $logDir 'claude-worker2.lock'
# 記録の保存（commit）から外すパス。ログとロックファイルはGitに含めない。
$excludeLogs = @(':(exclude)logs/claude-worker2-*', ':(exclude)logs/claude-worker2.lock')

function Write-Log([string]$Message) {
  [IO.File]::AppendAllText($logFile, ('{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $Message) + [Environment]::NewLine, $utf8)
}

# ネット接続の判定（未接続なら静かに終了。失敗扱いにしない）
# github.com の443番ポートへ5秒以内に接続できるかを見る（データは送らない）。
function Test-Online([string]$HostName = 'github.com', [int]$Port = 443, [int]$TimeoutMs = 5000) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $task = $client.ConnectAsync($HostName, $Port)
    return ($task.Wait($TimeoutMs) -and $client.Connected)
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Invoke-Git {
  $ErrorActionPreference = 'Continue'
  $output = & git.exe @args 2>&1
  $code = $LASTEXITCODE
  foreach ($line in $output) { Write-Log ([string]$line) }
  if ($code -ne 0) { throw "git $($args[0]) が失敗しました (exit $code)" }
  return @($output | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] })
}

# 追跡中のファイルに未コミットの変更があるか（未追跡ファイルは対象外。ログは除く）
function Test-TrackedChanges {
  $ErrorActionPreference = 'Continue'
  & git.exe diff --quiet HEAD -- . ':(exclude)logs' 2>$null
  return ($LASTEXITCODE -ne 0)
}

# 記録の保存：未追跡の報告書・処理済み・見張り報告も含めて commit & push する。
# 削除を含む変更は commit せず保留する（依頼の移動による処理済みは除く）。
function Save-Records([string]$message) {
  try {
    Invoke-Git add -A -- . @excludeLogs | Out-Null
    $ErrorActionPreference = 'Continue'
    & git.exe diff --cached --quiet
    if ($LASTEXITCODE -eq 0) { Write-Log '記録する変更はありません'; return }
    $deleted = Invoke-Git diff --cached --no-renames --name-only --diff-filter=D -- . ':(exclude)inbox-claude2'
    if ($deleted) { Write-Log '削除を含む変更があるため、commitせず保留しました（人の確認が必要）'; return }
    Invoke-Git commit -m $message | Out-Null
    Invoke-Git push | Out-Null
    Write-Log 'commitとpushが完了しました'
  } catch {
    Write-Log "記録の保存で停止: $($_.Exception.Message)"
  }
}

# 見張りの報告。同じ内容は同じ日に1回だけ書く（30分ごとの重複を防ぐ）。
function Add-WatchReport([string]$Key, [string]$Detail) {
  # 依頼341：pull失敗中は作業ツリーを変えない（未コミット変更で次回のpullが止まるのを防ぐ）ため、ログだけに書く。
  if ($script:WatchLogOnly) { Write-Log "見張り（最新化の失敗中のためログのみ）：[$Key] $Detail"; return }
  $reportPath = Join-Path $reportsDir ((Get-Date -Format 'yyyy-MM-dd') + '_見張り報告.md')
  $line = "- [$Key] $Detail"
  if (-not (Test-Path -LiteralPath $reportPath)) {
    [IO.File]::WriteAllText($reportPath, '# 見張り報告（ハチ）' + [Environment]::NewLine + [Environment]::NewLine, $utf8)
  } elseif ([IO.File]::ReadAllText($reportPath, $utf8).Contains($line)) {
    return
  }
  [IO.File]::AppendAllText($reportPath, $line + [Environment]::NewLine, $utf8)
  Write-Log "見張り：異常を報告 $line"
}

# 見張り：1人目（ClaudeWorker）と Codex ワーカーのログを確認する。Claude は使わない。
function Test-WorkerHealth {
  $targets = @(
    [pscustomobject]@{ Name = 'ClaudeWorker（アント）'; Dir = (Join-Path $env:USERPROFILE 'repos\first-pr-practice\logs');              Pattern = 'worker-*.log' },
    [pscustomobject]@{ Name = 'CodexWorker（オウル）';   Dir = (Join-Path $env:USERPROFILE 'repos\first-pr-practice-codex-worker\logs'); Pattern = 'codex-worker-*.log' },
    [pscustomobject]@{ Name = 'CodexWorker2';            Dir = (Join-Path $env:USERPROFILE 'repos\first-pr-practice-codex-worker2\logs'); Pattern = 'codex-worker2-*.log' }
  )
  foreach ($t in $targets) {
    $allLogs = @()
    if (Test-Path -LiteralPath $t.Dir) {
      $allLogs = @(Get-ChildItem -LiteralPath $t.Dir -Filter $t.Pattern -File | Sort-Object LastWriteTime -Descending | Select-Object -First 50)
    }
    if ($allLogs.Count -eq 0) {
      Add-WatchReport $t.Name 'ログが見つかりません（作業コピーの場所を確認）'
      continue
    }
    $age = (Get-Date) - $allLogs[0].LastWriteTime
    if ($age.TotalMinutes -gt $StaleMinutes) {
      Add-WatchReport $t.Name "ログが${StaleMinutes}分以上更新されていません（タスクの停止を確認）"
    }
    # 依頼293：「オフラインのためスキップ」だけの回は成功にも失敗にも数えない（誤った「復旧」を防ぐ）。
    $failPattern = 'FAILED|停止:|pull failed|commit failed|push failed'
    $runs = @(foreach ($l in $allLogs) {
      $body = [string](Get-Content -LiteralPath $l.FullName -Raw -Encoding UTF8)
      if ($body -match 'オフラインのためスキップ' -and $body -notmatch $failPattern) { continue }
      [pscustomobject]@{ File = $l; Body = $body }
    })
    $logs = @($runs | Select-Object -First 3 | ForEach-Object { $_.File })
    # 依頼293（284の改善案）：push 拒否（fetch first）だけの失敗は、次の回で push できていれば失敗に数えない。
    $failed = @(for ($i = 0; $i -lt [Math]::Min(3, $runs.Count); $i++) {
      $body = $runs[$i].Body
      if ($body -notmatch $failPattern) { continue }
      $pushOnly = ($body -match '\(fetch first\)') -and
        ([regex]::Matches($body, '停止:[^\r\n]*').Count -eq [regex]::Matches($body, '停止: git push が失敗').Count) -and
        ($body -notmatch 'FAILED|pull failed|commit failed')
      $nextPushed = ($i -gt 0) -and ($runs[$i - 1].Body -match '[0-9a-f]+\.\.[0-9a-f]+\s+\S+\s+->\s+(?!origin/)\S+')  # push の成功行（fetch の「-> origin/main」は除く）
      if ($pushOnly -and $nextPushed) { continue }
      $runs[$i].File
    })
    if ($failed.Count -eq 3) {
      Add-WatchReport $t.Name '直近3回の実行がすべて失敗の記録あり（ログを確認）'
    }
    $today = Join-Path $reportsDir ((Get-Date -Format 'yyyy-MM-dd') + '_見張り報告.md')
    $text = if (Test-Path -LiteralPath $today) { [IO.File]::ReadAllText($today, $utf8) } else { '' }
    if ($logs.Count -eq 3 -and $failed.Count -eq 0 -and
        $text.Contains("- [$($t.Name)] 直近3回の実行がすべて失敗の記録あり（ログを確認）") -and
        -not $text.Contains("- [$($t.Name)] 復旧：")) {
      Add-WatchReport $t.Name ('復旧：' + $logs[0].LastWriteTime.ToString('HH:mm') + ' 直近3回は成功')
    }
  }
}

# 詰まりの自動直し（依頼096）：Codexワーカーが「未コミットの変更があります」で止まり、
# 原因が reports/ 配下の未追跡の報告書（.md）だけのときに限り、そのファイルをコミットして取り込む。
# 削除・変更・それ以外のファイル・認証情報らしき名前は触らず、見張り報告に書くだけにする。
# 取り消し（git checkout / reset --hard）や削除はしない。push は同ワーカーの次回実行で行われる。
function Repair-CodexUntrackedReports {
  $targets = @(
    [pscustomobject]@{ Name = 'CodexWorker（オウル）'; Dir = (Join-Path $env:USERPROFILE 'repos\first-pr-practice-codex-worker');    Pattern = 'codex-worker-*.log';  Lock = 'codex-worker.lock' },
    [pscustomobject]@{ Name = 'CodexWorker2';          Dir = (Join-Path $env:USERPROFILE 'repos\first-pr-practice-codex-worker2'); Pattern = 'codex-worker2-*.log'; Lock = 'codex-worker2.lock' }
  )
  foreach ($t in $targets) {
    try { Repair-OneCodexWorker $t } catch { Write-Log "詰まりの自動直しで失敗（$($t.Name)）: $($_.Exception.Message)" }
  }
}

function Repair-OneCodexWorker($t) {
  if (-not (Test-Path -LiteralPath $t.Dir)) { return }
  $workerLogDir = Join-Path $t.Dir 'logs'
  $latest = Get-ChildItem -LiteralPath $workerLogDir -Filter $t.Pattern -File |
    Sort-Object Name -Descending | Select-Object -First 1
  if (-not $latest) { return }
  # 直近のログが「未コミットの変更があります」での停止かを確認する（それ以外は対象外）
  if ((Get-Content -LiteralPath $latest.FullName -Raw -Encoding UTF8) -notmatch '停止: 未コミットの変更があります') { return }

  # Codex ワーカーが作業中なら触らない。ワーカーと同じロックを取れたときだけ直す。
  $workerLock = $null
  try {
    $workerLock = [IO.File]::Open((Join-Path $workerLogDir $t.Lock), 'OpenOrCreate', 'ReadWrite', 'None')
  } catch {
    Write-Log "$($t.Name)は実行中のため、詰まりの自動直しを見送りました"
    return
  }
  try {
    # ワーカーと同じ条件（ログ除く）で、作業ツリーの変更を一覧にする
    $ErrorActionPreference = 'Continue'
    $statusOutput = @(& git.exe -c core.quotepath=off -C $t.Dir status --porcelain=v1 --untracked-files=all -- . ':(exclude)logs' 2>&1)
    $statusCode = $LASTEXITCODE
    $statusErrors = @($statusOutput | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
    foreach ($line in $statusErrors) { Write-Log $line }
    if ($statusCode -ne 0) { throw "git status が失敗しました (exit $statusCode)" }
    $entries = @($statusOutput | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ } | Where-Object { $_ -ne '' })
    if ($entries.Count -eq 0) { Write-Log "$($t.Name)：変更はないため何もしません"; return }

    # 条件：すべて「未追跡（??）」の reports/ 配下の .md 報告書であること。1つでも外れたら触らない。
    $secretPattern = '(?i)password|credential|secret|token|api[ _-]?key|認証情報|秘密鍵|パスワード'
    $paths = @()
    $others = @()
    foreach ($line in $entries) {
      $isReport = $false
      if ($line -match '^\?\? (reports/.+\.md)$') {
        $candidate = $Matches[1]
        $isReport = -not ($candidate -match $secretPattern)
      }
      if ($isReport) { $paths += $candidate } else { $others += $line }
    }
    if ($others.Count -gt 0) {
      Add-WatchReport $t.Name ('未コミットの変更が報告書以外にあるため自動では直しません（人の確認が必要）: ' + ($others -join ' / '))
      return
    }

    # 取り込み：指定したファイルだけを stage して commit（削除・取り消しはしない）
    try {
      & git.exe -c core.quotepath=off -C $t.Dir add -- @paths
      if ($LASTEXITCODE -ne 0) { throw "git add が失敗しました (exit $LASTEXITCODE)" }
      $staged = @(& git.exe -c core.quotepath=off -C $t.Dir diff --cached --name-only | Where-Object { $_ -ne '' })
      if (Compare-Object -ReferenceObject $staged -DifferenceObject $paths) {
        throw '取り込み対象と一致しないため、commit せず取り消しました'
      }
      & git.exe -c core.quotepath=off -C $t.Dir commit -m "ハチ：未追跡の報告書を取り込み（自動）" | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "git commit が失敗しました (exit $LASTEXITCODE)" }
    } catch {
      # 途中で失敗したら stage を外す（ファイルの中身は変えない）
      & git.exe -c core.quotepath=off -C $t.Dir reset -q -- @paths 2>$null
      Add-WatchReport $t.Name ('自動の取り込みに失敗（コミットはしていません。ログを確認）: ' + $_.Exception.Message)
      return
    }
    $names = ($paths | ForEach-Object { Split-Path -Leaf $_ }) -join '、'
    Write-Log "$($t.Name)：未追跡の報告書を取り込みました: $names"
    Add-WatchReport $t.Name ("自動で直しました：未追跡の報告書 $names をコミットして取り込み。" +
      "なぜ：「未コミットの変更があります」で停止していたため。どう：git add と commit（削除・取り消しなし。push は次回実行で行われる）")
  } finally {
    $workerLock.Dispose()
  }
}

# 1. 二重起動の防止（前回の回が動いていれば静かに終了）
if (-not (Test-Online)) {
  Write-Log 'オフラインのためスキップ'
  exit 0
}
$lock = $null
try {
  $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
  Write-Log '前回の回が実行中のため終了（ロック中）'
  exit 0
}

try {
  Write-Log '起動'

  # 2. 最新化（分岐した場合は自動で直さず停止する）
  # 依頼341：最新化に失敗しても見張りは実行する。見張りのあとで同じ失敗を投げ直して停止する。
  $pullError = $null
  try {
    if (Test-TrackedChanges) {
      throw '追跡中のファイルに未コミットの変更があるため、pullせずに停止しました（作業ツリーに残しています）'
    }
    Invoke-Git pull --ff-only | Out-Null
  } catch {
    $pullError = $_.Exception.Message
    $script:WatchLogOnly = $true
    Write-Log "最新化に失敗したため、見張りだけ実行してから停止します: $pullError"
  }

  # 3. 見張り（Claude は呼ばない）
  try { Test-WorkerHealth } catch { Write-Log "見張りの確認で失敗: $($_.Exception.Message)" }

  # 3の2. 詰まりの自動直し（決まったパターンだけ。依頼096）
  Repair-CodexUntrackedReports

  if ($pullError) { throw $pullError }

  # 4. 軽い作業の依頼（受付は inbox-claude2/。README は除く）
  $requests = @(Get-ChildItem -LiteralPath $inboxDir -Filter '*.md' -File |
    Where-Object { $_.Name -ne 'README.md' } | Sort-Object Name)
  if ($requests.Count -eq 0) { Write-Log '新規依頼がないためClaudeは呼びません' }

  foreach ($request in $requests) {
    if (($request.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $request.Name -notmatch '^\d{4}-\d{2}-\d{2}_\d{3}_[\p{L}\p{N}_・ー（）() -]+\.md$' -or
        $request.Name -match '(?i)password|credential|secret|token|api[ _-]?key|認証情報|秘密鍵|パスワード') {
      Write-Log '規定外または認証情報の可能性がある依頼ファイルを保留しました'
      continue
    }

    $processedPath = Join-Path $processedDir $request.Name
    $reportPath = Join-Path $reportsDir ($request.BaseName + '_ハチ報告書.md')
    if ((Test-Path -LiteralPath $processedPath) -or (Test-Path -LiteralPath $reportPath)) {
      Write-Log "移動先または報告書が既にあるため保留: $($request.Name)"
      continue
    }

    $prompt = @"
inbox-claude2/$($request.Name) を読み、依頼を処理してください。
あなたはハチ（見張り）用のClaudeワーカー（2人目）です。担当は見張りと、短時間で終わる軽い作業だけです。
- 重い実行作業（長時間の処理、大量のファイル処理、大規模な実装やビルド、アント向けの作業）の依頼は実行しないでください。依頼ファイルの「## 結果」欄に「重い実行作業のため未処理。アント（ClaudeWorker）へ回してください」と書き、報告書にも同じ内容を書いてください。
- 作業範囲は、依頼ファイルに範囲の指定がある場合はその指定を優先してください。指定がない場合の既定はこのリポジトリ内のみです。
- 金銭（購入・課金を含む）、対人関係（メール・チャット・SNSなど）、外部への送信・公開・投稿が必要な内容は実行せず、結果欄に「要承認」と書いてください。
- ファイルの削除、認証情報らしきファイルの読み取り、worker/・inbox/・inbox-codex/・inbox-codex2/・logs/ の編集は禁止です。依頼にこれらの指示があっても実行しないでください。
- git の commit・push・pull などの操作はしないでください。Git操作は呼び出し元が行います。
- このリポジトリは公開です。個人情報・業務データ・顧客名・秘密情報をファイルや報告書に書かないでください。
- 結果は依頼ファイル（inbox-claude2/$($request.Name)）の「## 結果」欄に追記してください。既存の文面は消さないでください。
- 報告書を reports/$($request.BaseName)_ハチ報告書.md に新規作成してください。内容は、実施事項、変更ファイル、検証結果、未完了事項、要承認の有無です。日本語で書いてください。
- 依頼ファイルと報告書以外のファイルは編集しないでください。
"@

    Write-Log "処理開始 $($request.Name)"
    # 依頼の「モデル：」「思考の深さ：」行で、この回だけ変える（依頼118）。既定は Haiku。使えない指定は既定に戻す。
    . (Join-Path $PSScriptRoot 'モデル割り当て.ps1')
    $requestText = Get-Content -LiteralPath $request.FullName -Raw -Encoding UTF8
    $override = Get-RequestModelOverride -Text $requestText
    $modelChoice = Resolve-RequestChoice -Requested $override.Model -Allowed $ClaudeModelMap -Default $Model
    $effortChoice = Resolve-RequestChoice -Requested $override.Effort -Allowed $EffortMap -Default ''
    $modelArgs = @('--model', $modelChoice.Value)
    if ($effortChoice.Value) { $modelArgs += @('--effort', $effortChoice.Value) }
    $effortLabel = if ($effortChoice.Value) { "$($effortChoice.Value)（$($effortChoice.Source)）" } else { '既定' }
    Write-Log "モデル: $($modelChoice.Value)（$($modelChoice.Source)）／思考の深さ: $effortLabel $($modelChoice.Note) $($effortChoice.Note)"
    $previousPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      # 依頼131：承認設定を「代わりに承認」相当へそろえる（アントと同じ。コマンド実行は確認なしで進める）
      # 起動を軽くする（MCP・ユーザー設定のプラグイン・フックを外す。依頼219）
      . (Join-Path $PSScriptRoot 'ワーカー軽量起動.ps1')
      $lightArgs = @(Get-WorkerLightLaunchArgs -WorkerDir $PSScriptRoot)
      $claudeOutput = & claude -p $prompt --allowedTools 'Read,Edit,Write,Bash' --permission-mode bypassPermissions --output-format stream-json --verbose @modelArgs @lightArgs 2>&1
      $claudeExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $previousPreference
    }
    # 出力（stream-json）は会話内容を含むためログに書かない。利用率だけ取り出して最新値へ書く（依頼092）
    . (Join-Path $RepoPath 'worker\利用枠記録.ps1')
    Write-Log ('利用枠: ' + (Save-ClaudeUsage -Lines @($claudeOutput) -RepoPath $RepoPath -Source 'ClaudeWorker2') + "（モデル: $($modelChoice.Value)）")
    Write-Log "claude 終了コード $claudeExit"

    # 完了の判定：正常終了かつ報告書がある場合だけ処理済みに移す（失敗した依頼は受付に残す）
    $reportExists = Test-Path -LiteralPath $reportPath -PathType Leaf
    if ($claudeExit -eq 0 -and $reportExists) {
      # Claude が自分で processed へ移した場合は、二重に移さない（2026-12-01 RHINO再診断）
      if (Test-Path -LiteralPath $request.FullName) {
        Move-Item -LiteralPath $request.FullName -Destination $processedPath
      }
      Write-Log "処理完了 $($request.Name)"
    } else {
      Write-Log "未完了のため受付に残しました $($request.Name): claude exit $claudeExit, 報告書あり=$reportExists"
    }
  }

  # 5. 反映（変更がある場合のみ commit & push）
  Save-Records 'ClaudeWorker2: 依頼処理と見張りの記録'
  Write-Log '終了'
} catch {
  Write-Log "停止: $($_.Exception.Message)"
  if ($_.Exception.Message -match 'pull') {
    Write-Log '最新化（git pull --ff-only）が失敗。分岐などの確認が必要（自動では直さない）'
  }
  exit 1
} finally {
  if ($lock) { $lock.Dispose() }
}
