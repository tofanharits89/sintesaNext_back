# ============================================================================
# Error Monitoring Script for Sintesa Backend
# ============================================================================
# This script monitors error logs in real-time and alerts when issues occur
#
# Usage:
#   .\scripts\monitor-errors.ps1
#   .\scripts\monitor-errors.ps1 -Interval 30 -AlertThreshold 5
#
# ============================================================================

param(
    [int]$Interval = 60,        # Check interval in seconds (default: 60)
    [int]$AlertThreshold = 10,  # Alert if more than N errors in interval
    [string]$ServerUrl = "",    # Optional: health endpoint to check e.g., http://localhost:88/health
    [switch]$ExitWhenDown,       # If provided, auto-exit when server is down
    [switch]$Verbose             # Show all logs, not just errors
)

# Configuration
$LogPath = "$PSScriptRoot\..\logs"
$Today = Get-Date -Format "yyyy-MM-dd"
$ErrorLogFile = Join-Path $LogPath "error-$Today.log"
$CombinedLogFile = Join-Path $LogPath "combined-$Today.log"

# Colors for output
$Colors = @{
    Error = "Red"
    Warn = "Yellow"
    Info = "Green"
    Success = "Cyan"
}

# ============================================================================
# FUNCTIONS
# ============================================================================

function Write-ColoredOutput {
    param(
        [string]$Message,
        [string]$Level = "Info"
    )
    
    $color = $Colors[$Level]
    if (-not $color) { $color = "White" }
    
    $timestamp = Get-Date -Format "HH:mm:ss"
    Write-Host "[$timestamp] " -NoNewline -ForegroundColor Gray
    Write-Host $Message -ForegroundColor $color
}

function Get-RecentErrors {
    param([datetime]$Since)
    
    if (-not (Test-Path $ErrorLogFile)) {
        return @()
    }
    
    try {
        $errors = Get-Content $ErrorLogFile -ErrorAction SilentlyContinue |
            Where-Object { $_.Trim() } |
            ForEach-Object {
                try {
                    $_ | ConvertFrom-Json
                } catch {
                    # If not JSON, create simple object
                    @{
                        timestamp = (Get-Date).ToString("o")
                        message = $_
                        level = "error"
                    }
                }
            } |
            Where-Object { 
                $timestamp = [datetime]$_.timestamp
                $timestamp -gt $Since 
            }
        
        return $errors
    } catch {
        Write-ColoredOutput "Failed to read error log: $_" -Level Error
        return @()
    }
}

function Get-ErrorSummary {
    param([array]$Errors)
    
    if ($Errors.Count -eq 0) {
        return $null
    }
    
    $summary = @{
        Total = $Errors.Count
        Types = @{}
        Recent = $Errors | Select-Object -First 5
    }
    
    foreach ($error in $Errors) {
        $type = $error.metadata.type
        if (-not $type) { $type = "unknown" }
        
        if (-not $summary.Types.ContainsKey($type)) {
            $summary.Types[$type] = 0
        }
        $summary.Types[$type]++
    }
    
    return $summary
}

function Show-Dashboard {
    param(
        [int]$ErrorCount,
        [hashtable]$Summary,
        [timespan]$Uptime
    )
    
    Clear-Host
    
    # Header
    Write-Host ""
    Write-Host "==============================================================" -ForegroundColor Cyan
    Write-Host "  SINTESA BACKEND - ERROR MONITORING DASHBOARD" -ForegroundColor Cyan
    Write-Host "==============================================================" -ForegroundColor Cyan
    Write-Host ""
    
    # Status
    $status = if ($ErrorCount -eq 0) {
        "HEALTHY"
    } elseif ($ErrorCount -lt $AlertThreshold) {
        "WARNING"
    } else {
        "CRITICAL"
    }
    
    $statusColor = if ($ErrorCount -eq 0) { "Green" } elseif ($ErrorCount -lt $AlertThreshold) { "Yellow" } else { "Red" }
    
    Write-Host "Status:        " -NoNewline -ForegroundColor Gray
    Write-Host $status -ForegroundColor $statusColor
    
    Write-Host "Uptime:        " -NoNewline -ForegroundColor Gray
    Write-Host ("{0:hh\:mm\:ss}" -f $Uptime) -ForegroundColor White
    
    Write-Host "Monitoring:    " -NoNewline -ForegroundColor Gray
    Write-Host "$ErrorLogFile" -ForegroundColor White
    
    Write-Host "Interval:      " -NoNewline -ForegroundColor Gray
    Write-Host "$Interval seconds" -ForegroundColor White
    
    Write-Host "Threshold:     " -NoNewline -ForegroundColor Gray
    Write-Host "$AlertThreshold errors" -ForegroundColor White
    
    Write-Host ""
    Write-Host "--------------------------------------------------------------" -ForegroundColor Gray
    Write-Host ""
    
    # Error summary
    if ($Summary) {
        $totalErrors = $Summary.Total
        Write-Host ("RECENT ERRORS - total: " + $totalErrors) -ForegroundColor Yellow
        Write-Host ""
        
        # Group by type
        if ($Summary.Types.Count -gt 0) {
            Write-Host "  By Type:" -ForegroundColor Gray
            foreach ($type in $Summary.Types.Keys) {
                $count = $Summary.Types[$type]
                Write-Host "    - $type" -NoNewline -ForegroundColor White
                Write-Host " ($count)" -ForegroundColor Gray
            }
            Write-Host ""
        }
        
        # Show recent errors
        Write-Host "  Recent errors:" -ForegroundColor Gray
        foreach ($error in $Summary.Recent) {
            $time = ([datetime]$error.timestamp).ToString("HH:mm:ss")
            $msg = $error.message
            if ($msg.Length -gt 60) {
                $msg = $msg.Substring(0, 57) + "..."
            }
            
            Write-Host "    [$time] " -NoNewline -ForegroundColor DarkGray
            Write-Host $msg -ForegroundColor Red
        }
    } else {
        Write-Host "No errors detected" -ForegroundColor Green
    }
    
    Write-Host ""
    Write-Host "--------------------------------------------------------------" -ForegroundColor Gray
    Write-Host ""
    Write-Host "Press Ctrl+C to stop monitoring..." -ForegroundColor DarkGray
}

function Send-Alert {
    param(
        [string]$Message,
        [hashtable]$Summary
    )
    
    # Visual alert
    Write-Host ""
    Write-Host "ALERT: " -NoNewline -ForegroundColor Red
    Write-Host $Message -ForegroundColor Red
    Write-Host ""
    
    # Could add email/webhook notification here
    # Example:
    # Invoke-WebRequest -Uri "https://your-webhook-url" -Method POST -Body (ConvertTo-Json $Summary)
}

# ============================================================================
# MAIN MONITORING LOOP
# ============================================================================

Write-ColoredOutput "Starting error monitoring..." -Level Success
Write-ColoredOutput "Log path: $LogPath" -Level Info
Write-ColoredOutput "Check interval: $Interval seconds" -Level Info
Write-ColoredOutput "Alert threshold: $AlertThreshold errors" -Level Info
if ($ServerUrl) { Write-ColoredOutput "Server health URL: $ServerUrl" -Level Info }
Write-Host ""

# Initialize
$lastCheck = Get-Date
$startTime = Get-Date

# Main loop
try {
    while ($true) {
        Start-Sleep -Seconds $Interval
        
        # Get new errors since last check
        $newErrors = @(Get-RecentErrors -Since $lastCheck)
        $errorCount = $newErrors.Count
        $uptime = (Get-Date) - $startTime
        # Optional: Health check of server URL
        if ($ServerUrl) {
            try {
                $resp = Invoke-WebRequest -Uri $ServerUrl -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
                $downCount = 0
            } catch {
                $downCount = if ($downCount) { $downCount + 1 } else { 1 }
                Write-ColoredOutput "Health check failed ($downCount) for $ServerUrl" -Level Warn
                if ($ExitWhenDown -and $downCount -ge 2) {
                    Write-ColoredOutput "Server appears down. Exiting monitor." -Level Error
                    break
                }
            }
        }
        
        # Get summary
        $summary = Get-ErrorSummary -Errors $newErrors
        
        # Show dashboard
        Show-Dashboard -ErrorCount $errorCount -Summary $summary -Uptime $uptime
        
        # Alert if threshold exceeded
        if ($errorCount -gt $AlertThreshold) {
            Send-Alert -Message "$errorCount errors detected in last $Interval seconds!" -Summary $summary
        }
        
        # Update last check time
        $lastCheck = Get-Date
    }
}
catch {
    Write-ColoredOutput "Monitoring stopped: $_" -Level Error
}
finally {
    Write-ColoredOutput "Monitoring ended" -Level Info
}
