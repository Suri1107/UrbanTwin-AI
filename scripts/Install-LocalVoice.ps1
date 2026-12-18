$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$speech = Get-ChildItem -LiteralPath "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL\System.Speech" -Recurse -Filter System.Speech.dll | Select-Object -First 1
if (!$speech) { throw 'Windows System.Speech is unavailable.' }
$folder = Join-Path $root '.local'
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$exe = Join-Path $folder 'UrbanTwinVoice.exe'
& $compiler /nologo /target:exe "/reference:$($speech.FullName)" "/out:$exe" (Join-Path $PSScriptRoot 'LocalVoice.cs')
if ($LASTEXITCODE) { throw 'Could not build local voice helper.' }
& $exe --check
if ($LASTEXITCODE) { throw 'Windows English recognition is unavailable.' }
Write-Output 'Local English voice commands ready.'
