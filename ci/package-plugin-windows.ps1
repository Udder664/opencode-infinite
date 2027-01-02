#requires -Version 5.1
<#
Builds and packages the Windows x64 plugin release asset:

  dist\release\opencode-infinite-plugin-<version>-windows-x64.zip
  dist\release\opencode-infinite-plugin-<version>-windows-x64.zip.sha256
  dist\release\install-release.ps1
  dist\release\THIRD-PARTY-NOTICES.md

The archive carries the plugin sources, Auto JB presets, LICENSE, third-party notices, the
prebuilt infinite-sidecar.exe and the prebuilt DeepAI native addon. Tor and Psiphon are
intentionally not bundled: plugin\install.ps1 downloads them from their official sources at
install time. WARP is built into the sidecar; no external wireproxy binary is used.

Usage:
  powershell -NoProfile -ExecutionPolicy Bypass -File ci\package-plugin-windows.ps1 [version]
Environment:
  DIST_DIR  output directory (default: <repo>\dist\release)
#>
[CmdletBinding()]
param(
    [string]$Version
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Version) {
    $package = [IO.File]::ReadAllText((Join-Path $repoRoot 'plugin\package.json')) | ConvertFrom-Json
    $Version = [string]$package.version
}
if ($Version.StartsWith('plugin-v')) { $Version = $Version.Substring(8) }
if ($Version.StartsWith('v')) { $Version = $Version.Substring(1) }
$package = [IO.File]::ReadAllText((Join-Path $repoRoot 'plugin\package.json')) | ConvertFrom-Json
if ([string]$package.version -ne $Version) {
    throw "package.json version is $($package.version), expected $Version"
}
$outDir = $env:DIST_DIR
if (-not $outDir) { $outDir = Join-Path $repoRoot 'dist\release' }

function Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Invoke-Cargo([string[]]$CargoArgs) {
    & cargo @CargoArgs
    if ($LASTEXITCODE -ne 0) { throw "cargo failed: $($CargoArgs -join ' ')" }
}

foreach ($tool in @('cargo')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is required to package the Windows release" }
}

$sidecarDir = Join-Path $repoRoot 'plugin\sidecar'
$addonDir = Join-Path $repoRoot 'plugin\native\deepai-machine-rs'

Step 'Building the Rust sidecar (cargo build --release --locked)'
Invoke-Cargo @('build', '--release', '--locked', '--manifest-path', (Join-Path $sidecarDir 'Cargo.toml'))

Step 'Building the DeepAI native addon (cargo build --release --locked)'
Invoke-Cargo @('build', '--release', '--locked', '--manifest-path', (Join-Path $addonDir 'Cargo.toml'))

$sidecar = Join-Path $sidecarDir 'target\release\infinite-sidecar.exe'
$addon = $null
foreach ($candidate in @(
        (Join-Path $addonDir 'target\release\deepai_machine_rs.dll'),
        (Join-Path $addonDir 'target\release\libdeepai_machine_rs.dll'))) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { $addon = $candidate; break }
}
if (-not (Test-Path -LiteralPath $sidecar -PathType Leaf)) { throw "sidecar artifact missing: $sidecar" }
if (-not $addon) { throw "DeepAI addon artifact missing under $addonDir\target\release" }

$name = "opencode-infinite-plugin-$Version-windows-x64"
$work = Join-Path $env:TEMP ('oc-infinite-package-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $work $name
$zipPath = $null

function Copy-FilteredTree([string]$Source, [string]$Destination) {
    $root = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
    foreach ($file in (Get-ChildItem -LiteralPath $root -Recurse -File -Force)) {
        $rel = $file.FullName.Substring($root.Length).TrimStart('\')
        $parts = @($rel -split '[\\/]')
        $skip = $false
        foreach ($part in $parts) {
            if ($part -eq 'target' -or $part -eq 'node_modules') { $skip = $true; break }
        }
        if ($parts.Count -ge 2 -and $parts[0] -eq 'sidecar' -and $parts[1] -eq 'bin') { $skip = $true }
        if ($rel -eq 'native\deepai-machine-rs\deepai_machine_rs.node') { $skip = $true }
        if ($skip) { continue }
        $destFile = Join-Path $Destination $rel
        $destDir = Split-Path -Parent $destFile
        if (-not (Test-Path -LiteralPath $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }
        Copy-Item -LiteralPath $file.FullName -Destination $destFile -Force
    }
}

try {
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    Step 'Staging plugin sources and Auto JB presets'
    Copy-FilteredTree (Join-Path $repoRoot 'plugin') (Join-Path $stage 'plugin')
    Copy-FilteredTree (Join-Path $repoRoot 'agents') (Join-Path $stage 'agents')

    $binDir = Join-Path $stage 'plugin\sidecar\bin'
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    Copy-Item -LiteralPath $sidecar -Destination (Join-Path $binDir 'infinite-sidecar.exe') -Force
    Copy-Item -LiteralPath $addon -Destination (Join-Path $stage 'plugin\native\deepai-machine-rs\deepai_machine_rs.node') -Force
    Copy-Item -LiteralPath (Join-Path $repoRoot 'LICENSE') -Destination (Join-Path $stage 'LICENSE') -Force

    foreach ($required in @(
            'plugin\install.ps1',
            'plugin\install-release.ps1',
            'plugin\THIRD-PARTY-NOTICES.md',
            'plugin\native\deepai-machine-rs\index.cjs',
            'plugin\sidecar\bin\infinite-sidecar.exe')) {
        if (-not (Test-Path -LiteralPath (Join-Path $stage $required) -PathType Leaf)) {
            throw "staged archive is missing $required"
        }
    }
    $stagedBin = @(Get-ChildItem -LiteralPath $binDir -Force)
    if ($stagedBin.Count -ne 1 -or $stagedBin[0].Name -ne 'infinite-sidecar.exe') {
        throw 'staged plugin\sidecar\bin must contain only infinite-sidecar.exe (helpers are downloaded at install time)'
    }

    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
    $zipPath = Join-Path $outDir "$name.zip"
    $checksumPath = "$zipPath.sha256"
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    if (Test-Path -LiteralPath $checksumPath) { Remove-Item -LiteralPath $checksumPath -Force }

    Step "Creating $name.zip"
    Compress-Archive -Path $stage -DestinationPath $zipPath -CompressionLevel Optimal
    $sha = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText($checksumPath, "$sha  $name.zip`n", (New-Object System.Text.UTF8Encoding($false)))
    Copy-Item -LiteralPath (Join-Path $repoRoot 'plugin\install-release.ps1') -Destination (Join-Path $outDir 'install-release.ps1') -Force
    Copy-Item -LiteralPath (Join-Path $repoRoot 'plugin\THIRD-PARTY-NOTICES.md') -Destination (Join-Path $outDir 'THIRD-PARTY-NOTICES.md') -Force

    Write-Host ''
    Write-Host 'Package ready:'
    Write-Host "  $zipPath"
    Write-Host "  $checksumPath"
    Write-Host "  $(Join-Path $outDir 'install-release.ps1')"
    Write-Host "  $(Join-Path $outDir 'THIRD-PARTY-NOTICES.md')"
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
