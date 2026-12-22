# Usage: .\summary.ps1 [-From 2026-01-01] [-To 2026-12-31] [-Report]   (-Report writes reports\review-<from>_<to>.md)
param([string]$From = '0001-01-01', [string]$To = '9999-12-31', [switch]$Report)
$rows = Import-Csv (Join-Path $PSScriptRoot 'log.csv') | Where-Object { $_.date -ge $From -and $_.date -le $To }
if (-not $rows) { Write-Host 'No entries.'; return }
$rows | ForEach-Object { $_.hours = [double]$_.hours }
$days  = $rows | Group-Object date
$total = ($rows | Measure-Object hours -Sum).Sum
$avg   = [math]::Round($total / $days.Count, 2)
$weeks = $rows | Group-Object { $d=[datetime]$_.date; $d.AddDays(-(([int]$d.DayOfWeek+6)%7)).ToString('yyyy-MM-dd') }
$avgWeek = [math]::Round($total / $weeks.Count, 2)
function By($prop){ $rows | Group-Object $prop | ForEach-Object { [pscustomobject]@{ $prop=$_.Name; Hours=[math]::Round(($_.Group|Measure-Object hours -Sum).Sum,2); Pct=[math]::Round(100*($_.Group|Measure-Object hours -Sum).Sum/$total,1) } } | Sort-Object Hours -Descending }
$out = @()
$out += "# Work summary $($rows[0].date) to $($rows[-1].date)"
$out += "- Days logged: $($days.Count)  |  Total: $total h  |  Avg/day: $avg h  |  Avg/week: $avgWeek h"
foreach ($p in 'source','project','category') { $out += ''; $out += "## By $p"; $out += (By $p | Format-Table -AutoSize | Out-String).TrimEnd() }
$out += ''; $out += '## Highlights (entries with impact)'
$rows | Where-Object impact | ForEach-Object { $out += "- $($_.date) [$($_.project)] $($_.description) -> $($_.impact)" }
$text = $out -join "`n"
Write-Host $text
if ($Report) {
    $dir = Join-Path $PSScriptRoot 'reports'; New-Item -ItemType Directory -Force $dir | Out-Null
    $path = Join-Path $dir "review-$($rows[0].date)_$($rows[-1].date).md"
    $text | Set-Content $path -Encoding UTF8; Write-Host "`nSaved $path"
}
