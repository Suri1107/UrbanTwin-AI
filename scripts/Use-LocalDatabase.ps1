param([ValidateSet('reader', 'admin')][string]$Role = 'reader')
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
if ($Role -eq 'reader') {
    $env:PGUSER = 'urbantwin_reader'
    $env:PGPASSWORD = $config.DB_READER_PASSWORD
} else {
    $env:PGUSER = 'postgres'
    $env:PGPASSWORD = $config.DB_ADMIN_PASSWORD
}
