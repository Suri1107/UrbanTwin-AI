# Run this script in its own PowerShell process. No credentials go on the command line.
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$folder = Join-Path $project ('.local\backups\' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $folder | Out-Null
# Restrict the new directory before writing any private records.
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
    $sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
Set-Acl -LiteralPath $folder -AclObject $acl
. (Join-Path $PSScriptRoot 'Use-LocalDatabase.ps1') -Role admin
& (Join-Path $project '.venv\Scripts\python.exe') (Join-Path $PSScriptRoot 'backup_local.py') $folder
if ($LASTEXITCODE -ne 0) { throw 'Backup verification failed. Keep the last verified archive.' }
