# Keep this worker separate from the web login. Retry failures hourly.
$ErrorActionPreference = 'Stop'
$base = Join-Path (Split-Path $PSScriptRoot) '.local'
while ($true) {
    Set-Content -LiteralPath (Join-Path $base 'backup-worker.txt') -Value $PID
    $last = Get-ChildItem -Path (Join-Path $base 'backups/*/verified.sha256') -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if (!$last -or $last.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddDays(-1)) {
        try { & (Join-Path $PSScriptRoot 'Backup-LocalDatabase.ps1') }
        catch { Write-Warning 'Verification failed. Retrying in one hour.' }
    }
    Start-Sleep -Seconds 3600
}
