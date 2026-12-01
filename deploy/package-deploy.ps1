[CmdletBinding()]
param([string]$Version = '2026.11.24-3')
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^[a-zA-Z0-9.-]+$') { throw 'Surum etiketi gecersiz.' }
$releaseRoot = Join-Path (Split-Path -Parent $PSScriptRoot) 'release'
New-Item -ItemType Directory -Path $releaseRoot -Force | Out-Null
$destination = Join-Path $releaseRoot "innovault-deploy-root-vault-$Version.zip"
if (Test-Path -LiteralPath $destination) { throw 'Paket zaten var; yeni surum etiketi kullan.' }
$archive = [IO.Compression.ZipFile]::Open($destination, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in @('compose.yaml','.env.example','init-secrets.sh','prepare-secrets.py','postgres-init.sh','restrict-web-iptables.sh','nginx-location.conf.example','legatest.conf.snippet','KURULUM.md')) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $PSScriptRoot $name), $name, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally { $archive.Dispose() }
Write-Output $destination
