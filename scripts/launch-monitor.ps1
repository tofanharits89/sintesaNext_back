param(
    [int]$Interval = 0,
    [string]$ServerUrl = "",
    [switch]$ExitWhenDown
)

# Path to monitor script
$monitorScript = Join-Path $PSScriptRoot "monitor-errors.ps1"

function Test-CommandExists {
    param([string]$Name)
    try { return [bool](Get-Command $Name -ErrorAction Stop) } catch { return $false }
}

# Build forward arguments string (robust for cmd)
$forwardStr = ""
if ($Interval -gt 0) { $forwardStr += " -Interval $Interval" }
if ($ServerUrl) { $forwardStr += " -ServerUrl `"$ServerUrl`"" }
if ($ExitWhenDown) { $forwardStr += " -ExitWhenDown" }

# Prefer Windows Terminal (wt.exe) new tab if available
if (Test-CommandExists -Name "wt") {
    Write-Host "Launching monitor in Windows Terminal new tab..."
    $monitorQuoted = '"' + $monitorScript + '"'
    $wtCmd = "wt -w 0 new-tab --title ""Sintesa Monitor"" -- powershell -NoProfile -ExecutionPolicy Bypass -File $monitorQuoted$forwardStr"
    # Use cmd.exe start to avoid argument parsing issues from npm/cmd
    $startArgs = "/c start """" " + $wtCmd
    Start-Process -FilePath "cmd.exe" -ArgumentList $startArgs | Out-Null
    exit 0
}

# Fallback to classic new window (PowerShell)
Write-Host "Windows Terminal not found. Launching monitor in a new window..."
$monitorQuoted = '"' + $monitorScript + '"'
$psCmd = "powershell -NoProfile -ExecutionPolicy Bypass -File $monitorQuoted$forwardStr"
$startArgs2 = "/c start ""Sintesa Monitor"" " + $psCmd
Start-Process -FilePath "cmd.exe" -ArgumentList $startArgs2 -WindowStyle Normal | Out-Null
exit 0
