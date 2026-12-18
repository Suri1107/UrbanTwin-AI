# Keep this worker separate from the web login. Retry failures hourly.
$ErrorActionPreference = 'Stop'
$base = Join-Path (Split-Path $PSScriptRoot) '.local'
while ($true) {
    Set-Content -LiteralPath (Join-Path $base 'backup-worker.txt') -Value $PID
    try {
        $project = Split-Path $PSScriptRoot
        & (Join-Path $project '.venv/Scripts/python.exe') (Join-Path $project 'backend/app/backup_status.py')
        if ($LASTEXITCODE -eq 1) {
            # Keep database credentials out of the long-running worker.
            & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'Backup-LocalDatabase.ps1')
        }
        if ($LASTEXITCODE -ne 0) { throw 'Backup check failed.' }
    } catch {
        Set-Content -LiteralPath (Join-Path $base 'backup-failed.txt') -Value 'Verification failed'
        Write-Warning 'Verification failed. Retrying in one hour.'
    }
    Start-Sleep -Seconds 3600
}
