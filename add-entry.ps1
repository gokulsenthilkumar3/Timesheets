# Usage: .\add-entry.ps1 -Hours 2.5 -Source AzureDevOps -Project EverGreen -Category Dev -Description "Fixed stock posting bug #1234" -Impact "Unblocked release"
# Run without parameters to be prompted.
param(
    [string]$Date = (Get-Date -Format 'yyyy-MM-dd'),
    [double]$Hours,
    [string]$Source,       # AzureDevOps, GrowthTrack, Teams, OneNote, Email, Meeting, Other
    [string]$Project,
    [string]$Category,     # Dev, Review, Meeting, Learning, Support, Planning, Docs
    [string]$Description,
    [string]$Impact = ''
)
if (-not $Hours)       { $Hours = [double](Read-Host 'Hours') }
if (-not $Source)      { $Source = Read-Host 'Source (AzureDevOps/GrowthTrack/Teams/OneNote/...)' }
if (-not $Project)     { $Project = Read-Host 'Project' }
if (-not $Category)    { $Category = Read-Host 'Category (Dev/Review/Meeting/Learning/Support/Planning/Docs)' }
if (-not $Description) { $Description = Read-Host 'What did you do' }
$file = Join-Path $PSScriptRoot 'log.csv'
[pscustomobject]@{date=$Date;hours=$Hours;source=$Source;project=$Project;category=$Category;description=$Description;impact=$Impact} |
    Export-Csv -Path $file -Append -NoTypeInformation -Encoding UTF8
Write-Host "Logged $Hours h on $Date."
