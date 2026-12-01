[CmdletBinding()]
param([string]$Version = '2026.11.24-2')
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^[a-zA-Z0-9.-]+$') { throw 'Surum etiketi gecersiz.' }
$projectRoot = Split-Path -Parent $PSScriptRoot
$releaseRoot = Join-Path $projectRoot 'release'
New-Item -ItemType Directory -Path $releaseRoot -Force | Out-Null
$destination = Join-Path $releaseRoot "innovault-source-$Version.zip"
if (Test-Path -LiteralPath $destination) { throw 'Paket zaten var; yeni surum etiketi kullan.' }
$files = [System.Collections.Generic.List[string]]::new()
foreach ($relative in @('README.md','MIMARI.md',
    'server/package.json','server/package-lock.json','server/prisma.config.ts','server/tsconfig.json','server/Dockerfile','server/.dockerignore','server/.env.example',
    'client/package.json','client/package-lock.json','client/next.config.ts','client/tsconfig.json','client/Dockerfile','client/.dockerignore','client/.env.example',
    'deploy/compose.yaml','deploy/compose.build.yaml','deploy/.env.example','deploy/init-secrets.sh','deploy/prepare-secrets.py','deploy/postgres-init.sh','deploy/restrict-web-iptables.sh','deploy/nginx-location.conf.example','deploy/legatest.conf.snippet','deploy/KURULUM.md','deploy/package-source.ps1','deploy/package-deploy.ps1')) {
    $file = Join-Path $projectRoot $relative
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Gerekli kaynak eksik: $relative" }
    $files.Add($file)
}
foreach ($relative in @('server/src','server/prisma','server/ops','client/app','client/components','client/lib','client/public')) {
    $directory = Join-Path $projectRoot $relative
    if (-not (Test-Path -LiteralPath $directory)) { continue }
    foreach ($file in Get-ChildItem -LiteralPath $directory -Recurse -File -Force) {
        $path = [IO.Path]::GetRelativePath($projectRoot, $file.FullName).Replace('\','/')
        if ($path.StartsWith('server/src/generated/')) { continue }
        $files.Add($file.FullName)
    }
}
$archive = [IO.Compression.ZipFile]::Open($destination, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in ($files | Sort-Object -Unique)) {
        $relative = [IO.Path]::GetRelativePath($projectRoot, $file).Replace('\','/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file, $relative, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally { $archive.Dispose() }
Write-Output $destination
