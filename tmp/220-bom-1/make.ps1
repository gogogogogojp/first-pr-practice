$d = (Resolve-Path "tmp/220-bom-1").Path
Set-Content -Path (Join-Path $d "bom.txt") -Value "日本語" -Encoding UTF8
[System.IO.File]::WriteAllText((Join-Path $d "nobom.txt"), "日本語", (New-Object System.Text.UTF8Encoding $false))
