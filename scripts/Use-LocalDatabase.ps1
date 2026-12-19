param([ValidateSet('reader', 'admin', 'environment')][string]$Role = 'reader')
# Dot-source this script in the shell used for the API or migrations.
$root = Split-Path $PSScriptRoot
$config = Get-Content -Raw -LiteralPath (Join-Path $root '.env') | ConvertFrom-StringData
if (!$config.DB_READER_PASSWORD -or !$config.DB_ADMIN_PASSWORD) {
    throw 'Generate local credentials with python scripts/configure_database.py first.'
}
$env:PGHOST = '127.0.0.1'
$env:PGPORT = if ($config.DB_PORT) { $config.DB_PORT } else { '55432' }
$env:PGDATABASE = 'urbantwin'
$env:DATABASE_URL = $null
$env:DB_ENV_WRITER_PASSWORD = $null
$env:URBANTWIN_SYNC_PASSWORD = $null
if ($Role -eq 'reader') {
    if ($config.WEATHERAPI_KEY -and !$env:WEATHERAPI_KEY) {
        $env:WEATHERAPI_KEY = $config.WEATHERAPI_KEY
    }
    if ($config.GOOGLE_WEATHER_API_KEY -and !$env:GOOGLE_WEATHER_API_KEY) {
        $env:GOOGLE_WEATHER_API_KEY = $config.GOOGLE_WEATHER_API_KEY
    }
    if ($config.TOMTOM_API_KEY -and !$env:TOMTOM_API_KEY) {
        $env:TOMTOM_API_KEY = $config.TOMTOM_API_KEY
    }
    $env:PGUSER = 'urbantwin_reader'
    $env:PGPASSWORD = $config.DB_READER_PASSWORD
    $syncPath = Join-Path $root '.local/city-sync.json'
    if (Test-Path -LiteralPath $syncPath) {
        try {
            $sync = Get-Content -Raw -LiteralPath $syncPath -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
            $env:URBANTWIN_SYNC_HOST = $sync.host
            $env:URBANTWIN_SYNC_REF = $sync.project
            $env:URBANTWIN_SYNC_CA = Join-Path $root '.local/supabase-ca.crt'
            $encrypted = Get-Content -Raw -LiteralPath (Join-Path $root '.local/sync-login.dpapi') -ErrorAction Stop
            $credential = ConvertTo-SecureString $encrypted.Trim() -ErrorAction Stop
            $env:URBANTWIN_SYNC_PASSWORD = [System.Net.NetworkCredential]::new('urbantwin_sync',$credential).Password
        } catch {
            Write-Warning 'City sync unavailable. Check the local Supabase settings and Windows account.'
        }
    }
} elseif ($Role -eq 'environment') {
    if (!$config.DB_ENV_WRITER_PASSWORD) { throw 'Run scripts/configure_database.py to provision the environment worker.' }
    $env:PGUSER = 'urbantwin_environment'
    $env:PGPASSWORD = $config.DB_ENV_WRITER_PASSWORD
} else {
    $env:DB_ENV_WRITER_PASSWORD = $config.DB_ENV_WRITER_PASSWORD
    $env:PGUSER = 'postgres'
    $env:PGPASSWORD = $config.DB_ADMIN_PASSWORD
}
