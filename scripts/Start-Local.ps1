# Run in a fresh pwsh process. Reuse the existing Windows installation.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
foreach ($file in '.local/pgdata/PG_VERSION','.venv/Scripts/python.exe','frontend/dist/index.html','frontend/node_modules/vite/bin/vite.js','.env') {
    if (!(Test-Path -LiteralPath $file)) { throw "Missing $file. Complete the native setup first." }
}
$python = (Resolve-Path '.venv/Scripts/python.exe').Path
$env:PROJ_DATA = (Resolve-Path '.local/pgsql/share/contrib/postgis-3.7/proj').Path
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
function Start-UrbanTwinProcess($name, $program, $arguments, $directory) {
    Start-Process -FilePath $program -ArgumentList $arguments -WorkingDirectory (Resolve-Path $directory).Path -WindowStyle Hidden -RedirectStandardError ".local/$name-$stamp.err" -RedirectStandardOutput ".local/$name-$stamp.log"
}
function Test-UrbanTwinUrl($url) {
    try { return (Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 3).StatusCode -eq 200 }
    catch { return $false }
}
. ./scripts/Use-LocalDatabase.ps1 -Role environment
& .local/pgsql/bin/pg_ctl.exe -D .local/pgdata status | Out-Null
if ($LASTEXITCODE -ne 0) {
    & .local/pgsql/bin/pg_ctl.exe -D .local/pgdata -l .local/postgres.log -o "-h 127.0.0.1 -p $env:PGPORT" -w start
    if ($LASTEXITCODE) { throw 'PostgreSQL startup failed. Check .local/postgres.log.' }
}
$workers = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Select-Object -ExpandProperty CommandLine
foreach ($worker in 'environment_ingest','sensor_engine','pipeline.recovery') {
    if (!($workers -match "-m app\.$worker --watch")) {
        Start-UrbanTwinProcess $worker $python "-m app.$worker --watch" backend
    }
}
$env:PGPASSWORD = $null
if (!(Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | Where-Object { $_.CommandLine -match 'Watch-Backups\.ps1' })) {
    Start-UrbanTwinProcess backups pwsh '-NoProfile -File scripts/Watch-Backups.ps1' .
}
if (!(Test-UrbanTwinUrl 'http://127.0.0.1:5173/workspace')) {
    Start-UrbanTwinProcess dashboard node 'node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5173 --strictPort' frontend
}
if (!(Test-UrbanTwinUrl 'http://127.0.0.1:8000/api/v1/health')) {
    . ./scripts/Use-LocalDatabase.ps1 -Role reader
    Start-UrbanTwinProcess api $python '-m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000' .
}
foreach ($attempt in 1..20) {
    if (Test-UrbanTwinUrl 'http://127.0.0.1:5173/api/v1/ready') {
        Write-Output 'Dashboard and database ready at http://127.0.0.1:5173/workspace'
        exit 0
    }
    Start-Sleep -Seconds 1
}
throw 'Dashboard readiness failed. Inspect the latest .local/*.err logs.'
