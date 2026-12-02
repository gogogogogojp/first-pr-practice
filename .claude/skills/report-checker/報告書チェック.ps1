# 報告書チェック.ps1（依頼144・report-checker）
# 報告書の名前と書式を、確認基準.md の機械で見られる項目だけ確かめる。読むだけで書き換えない。
# 終了コード：0＝全部OK／1＝NGあり／2＝ファイルが無い
param([Parameter(Mandatory)][string]$Path)

if (-not (Test-Path -LiteralPath $Path)) { "NG: ファイルがありません: $Path"; exit 2 }

$name = Split-Path -Leaf $Path
$lines = @(Get-Content -LiteralPath $Path -Encoding UTF8)
$text = $lines -join "`n"
$head = ($lines | Select-Object -First 10) -join "`n"
$last = ($lines | Where-Object { $_.Trim() -ne '' } | Select-Object -Last 1)

$results = @(
  [pscustomobject]@{ 項目 = '名前に日付と依頼番号'; OK = ($name -match '^\d{4}-\d{2}-\d{2}_\d{3}(-\d{1,2})?_.+\.md$') }
  [pscustomobject]@{ 項目 = '先頭10行に判定'; OK = ($head -match '判定') }
  [pscustomobject]@{ 項目 = '未確認の書き方'; OK = ($text -match '未確認|分からない') }
  [pscustomobject]@{ 項目 = '末尾に確認基準チェック'; OK = ([string]$last -match '^確認基準チェック：') }
)

foreach ($r in $results) { '{0}: {1}' -f $(if ($r.OK) { 'OK' } else { 'NG' }), $r.項目 }
if ($results | Where-Object { -not $_.OK }) { exit 1 } else { exit 0 }
