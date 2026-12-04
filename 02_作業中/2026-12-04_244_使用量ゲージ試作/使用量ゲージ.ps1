<#
.SYNOPSIS
  依頼244：プロジェクト別・ボット別の「使用量ゲージ」の試作。
  JSON（合成データ）を読み、報告書に貼れる表（Markdown）と画面用のHTMLを作る。
  外部への送信はしない。読むのは指定したJSONだけ。

.EXAMPLE
  pwsh -File 使用量ゲージ.ps1 -DataPath 合成データ.json -OutDir .
#>
param(
    [Parameter(Mandatory)] [string] $DataPath,
    [string] $OutDir = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'

function Get-GaugeLevel {
    param([double] $Percent)
    if ($Percent -ge 90) { return '止める目安' }
    if ($Percent -ge 70) { return '注意' }
    return '余裕'
}

function Get-GaugePercent {
    param([double] $Used, [double] $Limit)
    if ($Limit -le 0) { return 0 }
    $p = [math]::Round($Used / $Limit * 100)
    return [math]::Max(0, [math]::Min(100, $p))
}

function Get-GaugeBar {
    param([int] $Percent, [int] $Cells = 10)
    $filled = [math]::Round($Percent / 100 * $Cells)
    return ('■' * $filled) + ('□' * ($Cells - $filled))
}

function ConvertTo-GaugeRows {
    param($Items)
    foreach ($i in $Items) {
        $p = Get-GaugePercent -Used $i.使用 -Limit $i.上限
        [pscustomobject]@{
            名前 = $i.名前; 使用 = $i.使用; 上限 = $i.上限
            割合 = $p; 状態 = Get-GaugeLevel -Percent $p; 棒 = Get-GaugeBar -Percent $p
        }
    }
}

function ConvertTo-GaugeMarkdown {
    param([string] $Title, $Rows)
    $lines = @("### $Title", '', '| 名前 | ゲージ | 割合 | 使用／上限 | 状態 |', '|---|---|---|---|---|')
    foreach ($r in $Rows) {
        $state = if ($r.状態 -eq '余裕') { $r.状態 } else { "**$($r.状態)**" }
        $lines += "| $($r.名前) | $($r.棒) | $($r.割合)% | $($r.使用)／$($r.上限) | $state |"
    }
    return $lines -join "`n"
}

function ConvertTo-GaugeHtmlSection {
    param([string] $Title, $Rows)
    $color = @{ '余裕' = '#2e7d32'; '注意' = '#f9a825'; '止める目安' = '#c62828' }
    $enc = { param($s) [System.Net.WebUtility]::HtmlEncode([string]$s) }
    $html = "<h2>$(& $enc $Title)</h2><table>"
    foreach ($r in $Rows) {
        $html += "<tr><th>$(& $enc $r.名前)</th>" +
            "<td class='bar'><div style='width:$($r.割合)%;background:$($color[$r.状態])'></div></td>" +
            "<td>$($r.割合)%</td><td>$($r.使用)／$($r.上限)</td>" +
            "<td style='color:$($color[$r.状態]);font-weight:bold'>$(& $enc $r.状態)</td></tr>"
    }
    return $html + '</table>'
}

$data = Get-Content -LiteralPath $DataPath -Raw -Encoding utf8 | ConvertFrom-Json
$projects = @(ConvertTo-GaugeRows $data.プロジェクト別)
$bots = @(ConvertTo-GaugeRows $data.ボット別)

$md = @(
    "## 使用量ゲージ（取得：$($data.取得時刻)／単位：$($data.単位)）", '',
    (ConvertTo-GaugeMarkdown 'プロジェクト別' $projects), '',
    (ConvertTo-GaugeMarkdown 'ボット別' $bots), '',
    '目安：70%未満＝余裕、70〜89%＝注意、90%以上＝止める目安'
) -join "`n"

$css = 'body{font-family:"Yu Gothic UI",Meiryo,sans-serif;margin:24px;color:#222}' +
    'table{border-collapse:collapse;margin-bottom:16px}th{text-align:left;padding:6px 12px;min-width:140px}' +
    'td{padding:6px 12px}td.bar{width:320px}td.bar div{height:18px;border-radius:3px;min-width:2px}' +
    'td.bar{background:#eee;padding:0}.note{color:#666;font-size:13px}'
$htmlDoc = "<!DOCTYPE html><html lang='ja'><head><meta charset='utf-8'><title>使用量ゲージ（試作）</title><style>$css</style></head><body>" +
    "<h1>使用量ゲージ（試作・合成データ）</h1><p class='note'>取得：$([System.Net.WebUtility]::HtmlEncode($data.取得時刻))／単位：$([System.Net.WebUtility]::HtmlEncode($data.単位))</p>" +
    (ConvertTo-GaugeHtmlSection 'プロジェクト別' $projects) + (ConvertTo-GaugeHtmlSection 'ボット別' $bots) +
    "<p class='note'>目安：70%未満＝余裕（緑）、70〜89%＝注意（黄）、90%以上＝止める目安（赤）</p></body></html>"

$mdPath = Join-Path $OutDir '表示例.md'
$htmlPath = Join-Path $OutDir '使用量ゲージ.html'
Set-Content -LiteralPath $mdPath -Value $md -Encoding utf8
Set-Content -LiteralPath $htmlPath -Value $htmlDoc -Encoding utf8
Write-Output "作成: $mdPath"
Write-Output "作成: $htmlPath"
