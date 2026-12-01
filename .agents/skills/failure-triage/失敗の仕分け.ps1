# 失敗の仕分け.ps1（依頼144・failure-triage）
# エラー文を「通信不良／権限／詰まり／本当のエラー」に分ける。読むだけ。
# 使い方：-Path ログファイル または -Text 文字列。区分名を1行出す。
param(
  [string]$Path,
  [string]$Text
)

function Get-FailureCategory([string]$Message) {
  # 上から順に判定（通信不良を最優先：ミスに数えないため）。
  # 通信の目印は worker/Watch-ClaudeWorker.ps1 の $isNetwork と合わせている。
  $rules = [ordered]@{
    '通信不良' = 'Could not resolve host|unable to access|Failed to connect|timed? ?out|タイムアウト|オフライン|Connection (refused|reset)|ECONNRESET|ENOTFOUND|\b50[234]\b'
    '権限'     = 'permission|denied|許可|approval|承認待ち|\b40[13]\b|unauthorized|forbidden'
    '詰まり'   = 'would be overwritten|CONFLICT|index\.lock|detached HEAD|unmerged|not possible to fast-forward'
  }
  foreach ($k in $rules.Keys) {
    if ($Message -match $rules[$k]) { return $k }
  }
  return '本当のエラー'
}

if ($Path) {
  if (-not (Test-Path -LiteralPath $Path)) { "ファイルがありません: $Path"; exit 2 }
  $Text = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
}
if (-not $Text) { '入力がありません（-Path か -Text を指定）'; exit 2 }

$cat = Get-FailureCategory $Text
$count = if ($cat -eq '通信不良') { 'ミスに数えない' } else { 'ミスに数える' }
"$cat（$count）"
