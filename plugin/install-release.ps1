#requires -Version 5.1
<#
One-command Windows x64 installer for an OpenCode Infinite plugin release.

Original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite
This plugin fork is maintained by Udder664 and is developed with AI assistance (OpenCode coding
agents); the original author is not responsible for changes made in this fork.

  1. resolves the latest plugin-v* GitHub release (or -Version, or a local -Archive),
  2. downloads opencode-infinite-plugin-<version>-windows-x64.zip and verifies its SHA-256,
  3. installs the official OpenCode standalone build when opencode is not already available,
  4. extracts the plugin into %LOCALAPPDATA%\Programs\opencode-infinite-plugin, keeping
     downloaded helper binaries and existing settings across upgrades,
  5. runs plugin\install.ps1 -SkipBuild, which downloads Tor and Psiphon from their official
     sources when missing (WARP is built into the sidecar), seeds the default Infinite settings
     and registers the plugin in %USERPROFILE%\.config\opencode\opencode.json,
  6. offers to install kitty (win-kitty, unofficial native Windows 11 port by ecstra, GPLv3)
     and creates Start menu/Desktop shortcuts that open OpenCode in kitty.

Usage:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install-release.ps1 -Run
  powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install-release.ps1 -Version 0.8.0
  powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install-release.ps1 -Archive .\opencode-infinite-plugin-0.8.0-windows-x64.zip -Checksum .\opencode-infinite-plugin-0.8.0-windows-x64.zip.sha256

Options:
  -Version X.Y.Z        install a specific fork plugin-v* release
  -InstallDir PATH      install folder (default %LOCALAPPDATA%\Programs\opencode-infinite-plugin)
  -Archive FILE         install a local release ZIP instead of downloading a GitHub release
  -Checksum FILE        optional .sha256 file for -Archive
  -Run                  open OpenCode in kitty after installing
  -Smoke                run the sidecar control API smoke test
  -SkipRegister         do not create Infinite settings or register the plugin
  -SkipOpenCode         do not install OpenCode when it is missing
  -UpdateHelpers        re-download Psiphon and Tor even when present
  -InstallTerminal      install kitty without asking when it is missing
  -SkipTerminal         do not offer or install kitty; keep the console fallback
  -NoPrompt             never ask questions (kitty is skipped unless -InstallTerminal)
  -SkipShortcuts        do not create the Start menu/Desktop shortcuts

Environment:
  OPENCODE_INFINITE_REPO=owner/repo   GitHub repository (default Udder664/opencode-infinite)
  GITHUB_TOKEN / GH_TOKEN             optional token for a private repository or API rate limits
  OPENCODE_UPDATE_API                 override https://opencode.ai/update/api/latest
#>
[CmdletBinding()]
param(
    [string]$Version,
    [string]$InstallDir,
    [string]$Archive,
    [string]$Checksum,
    [switch]$Run,
    [switch]$Smoke,
    [switch]$SkipRegister,
    [switch]$SkipOpenCode,
    [switch]$UpdateHelpers,
    [switch]$InstallTerminal,
    [switch]$SkipTerminal,
    [switch]$NoPrompt,
    [switch]$SkipShortcuts
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$repo = $env:OPENCODE_INFINITE_REPO
if (-not $repo) { $repo = 'Udder664/opencode-infinite' }
$token = if ($env:GITHUB_TOKEN) { $env:GITHUB_TOKEN } else { $env:GH_TOKEN }

function Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Warn([string]$Message) {
    Write-Warning $Message
}

function Get-Sha256([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-GitHubHeaders([string]$Accept = 'application/vnd.github+json') {
    $headers = @{
        'User-Agent' = 'opencode-infinite-installer'
        'Accept' = $Accept
    }
    if ($token) { $headers['Authorization'] = "Bearer $token" }
    return $headers
}

function Save-Url([string]$Uri, [string]$OutFile, [hashtable]$Headers = @{}) {
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -Headers $Headers -OutFile $OutFile -TimeoutSec 900
}

function ConvertTo-NormalizedVersion([string]$Value) {
    if (-not $Value) { return '' }
    $v = $Value.Trim()
    if ($v.StartsWith('plugin-v')) { return $v.Substring(8) }
    if ($v.StartsWith('v')) { return $v.Substring(1) }
    return $v
}

function Test-Sha256File([string]$FilePath, [string]$ChecksumFile) {
    $name = Split-Path -Leaf $FilePath
    $text = [IO.File]::ReadAllText($ChecksumFile)
    $pattern = "(?mi)^([0-9a-f]{64})\s+\*?" + [regex]::Escape($name) + "\s*$"
    $match = [regex]::Match($text, $pattern)
    if (-not $match.Success) { throw "no checksum entry for $name in $ChecksumFile" }
    $want = $match.Groups[1].Value.ToLowerInvariant()
    $have = Get-Sha256 $FilePath
    if ($have -ne $want) { throw "checksum mismatch for $name`: expected $want, got $have" }
}

function Find-OpenCode {
    foreach ($name in @('opencode.exe', 'opencode.cmd', 'opencode.bat')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd) { return $cmd.Source }
    }
    $candidates = @()
    if ($env:LOCALAPPDATA) {
        $candidates += (Join-Path $env:LOCALAPPDATA 'opencode\bin\opencode.exe')
    }
    if ($env:USERPROFILE) {
        $candidates += (Join-Path $env:USERPROFILE '.opencode\bin\opencode.exe')
    }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) { return $candidate }
    }
    return $null
}

function Add-UserPath([string]$Dir) {
    $dirNorm = $Dir.TrimEnd('\')
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if ($null -eq $userPath) { $userPath = '' }
    $present = $false
    foreach ($part in @($userPath -split ';')) {
        if ($part -and ($part.TrimEnd('\') -ieq $dirNorm)) { $present = $true; break }
    }
    if (-not $present) {
        if ($userPath.TrimEnd(';')) {
            $newPath = $userPath.TrimEnd(';') + ';' + $dirNorm
        } else {
            $newPath = $dirNorm
        }
        [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
        Step "Added $dirNorm to the user PATH"
    }

    # Make opencode available in this process and in new processes started from Explorer.
    $processPresent = $false
    foreach ($part in @($env:Path -split ';')) {
        if ($part -and ($part.TrimEnd('\') -ieq $dirNorm)) { $processPresent = $true; break }
    }
    if (-not $processPresent) { $env:Path = $env:Path.TrimEnd(';') + ';' + $dirNorm }

    try {
        if (-not ('OpenCodeInfinite.NativeMethods' -as [type])) {
            Add-Type -Namespace 'OpenCodeInfinite' -Name 'NativeMethods' -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto, SetLastError = true)]
public static extern System.IntPtr SendMessageTimeout(System.IntPtr hWnd, uint Msg, System.UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out System.UIntPtr lpdwResult);
'@
        }
        $result = [UIntPtr]::Zero
        [void][OpenCodeInfinite.NativeMethods]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result)
    } catch { }
}

function Install-OpenCode {
    $found = Find-OpenCode
    if ($found) {
        Step "OpenCode found: $found"
        return $found
    }
    if ($SkipOpenCode) {
        Warn 'OpenCode was not found; skipping its installation (-SkipOpenCode)'
        return $null
    }

    $arch = 'x64'
    if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') {
        $arch = 'arm64'
    } elseif ($env:PROCESSOR_ARCHITECTURE -eq 'x86') {
        throw 'OpenCode publishes no standalone 32-bit Windows build. Install 64-bit Windows, or install OpenCode with npm (@opencode/cli) and re-run with -SkipOpenCode.'
    }
    $fileName = "opencode-windows-$arch.zip"

    Step "OpenCode not found; installing the official standalone build ($fileName)"
    $apiUrl = $env:OPENCODE_UPDATE_API
    if (-not $apiUrl) { $apiUrl = 'https://opencode.ai/update/api/latest' }
    $info = Invoke-RestMethod -Uri $apiUrl -TimeoutSec 60
    $artifact = $null
    foreach ($candidate in @($info.artifacts)) {
        if ($candidate.name -eq 'cli' -and $candidate.distribution -eq 'opencode') { $artifact = $candidate; break }
    }
    if (-not $artifact -or -not $artifact.metadata -or -not $artifact.metadata.files) {
        throw "could not find the official OpenCode CLI build in $apiUrl"
    }
    $entryProp = $artifact.metadata.files.PSObject.Properties[$fileName]
    if (-not $entryProp) { throw "$apiUrl does not publish $fileName" }
    $entry = $entryProp.Value
    $url = [string]$entry.url
    $want = ([string]$entry.sha256).ToLowerInvariant()
    if (-not $url -or $want -notmatch '^[0-9a-f]{64}$') { throw "$apiUrl returned incomplete metadata for $fileName" }

    $work = Join-Path $env:TEMP ('oc-infinite-opencode-' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Force -Path $work | Out-Null
        $zip = Join-Path $work $fileName
        $extract = Join-Path $work 'extract'
        Step "Downloading OpenCode $($artifact.version) ($fileName, about 130 MB)"
        Save-Url $url $zip
        $have = Get-Sha256 $zip
        if ($have -ne $want) { throw "OpenCode checksum mismatch: expected $want, got $have" }
        Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force
        $exe = Get-ChildItem -LiteralPath $extract -Recurse -Filter 'opencode.exe' -File | Select-Object -First 1
        if (-not $exe) { throw 'opencode.exe was not found in the official OpenCode zip' }

        $bin = Join-Path $env:LOCALAPPDATA 'opencode\bin'
        New-Item -ItemType Directory -Force -Path $bin | Out-Null
        foreach ($item in (Get-ChildItem -LiteralPath $exe.DirectoryName -Force)) {
            Copy-Item -LiteralPath $item.FullName -Destination $bin -Recurse -Force
        }
        if (-not (Test-Path -LiteralPath (Join-Path $bin 'opencode.exe') -PathType Leaf)) {
            throw "OpenCode was extracted but $bin\opencode.exe is missing"
        }
        Add-UserPath $bin
        Step "OpenCode installed: $bin\opencode.exe ($($artifact.version))"
        Step 'Open a new terminal (or use the OpenCode Infinite shortcut) so the updated PATH is loaded'
        return (Join-Path $bin 'opencode.exe')
    } finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Stop-RunningSidecar {
    $running = @(Get-Process -Name 'infinite-sidecar' -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        $pids = ($running | ForEach-Object { $_.Id }) -join ', '
        Step "Stopping running sidecar (pid: $pids); the next OpenCode start will load the installed build"
        $running | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 400
    }
}

function Copy-ReleaseTree([string]$Source, [string]$Destination) {
    $root = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    foreach ($file in (Get-ChildItem -LiteralPath $root -Recurse -File -Force)) {
        $rel = $file.FullName.Substring($root.Length).TrimStart('\')
        $destFile = Join-Path $Destination $rel
        $destDir = Split-Path -Parent $destFile
        if ($destDir -and -not (Test-Path -LiteralPath $destDir)) {
            New-Item -ItemType Directory -Force -Path $destDir | Out-Null
        }
        $copy = $true
        if (Test-Path -LiteralPath $destFile -PathType Leaf) {
            if ((Get-Sha256 $destFile) -eq (Get-Sha256 $file.FullName)) { $copy = $false }
        }
        if ($copy) {
            try {
                Copy-Item -LiteralPath $file.FullName -Destination $destFile -Force
            } catch {
                throw "Could not replace $destFile ($($_.Exception.Message)). Close OpenCode and any running helper, then retry."
            }
        }
    }
}

if (-not $InstallDir) {
    $base = $env:LOCALAPPDATA
    if (-not $base) { $base = Join-Path $env:USERPROFILE 'AppData\Local' }
    $InstallDir = Join-Path $base 'Programs\opencode-infinite-plugin'
}
$Version = ConvertTo-NormalizedVersion $Version

$work = Join-Path $env:TEMP ('oc-infinite-release-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $work | Out-Null
try {
    $zipPath = $null
    $checksumPath = $null

    if ($Archive) {
        if (-not (Test-Path -LiteralPath $Archive -PathType Leaf)) { throw "archive not found: $Archive" }
        $zipPath = (Resolve-Path -LiteralPath $Archive).Path
        $archiveName = Split-Path -Leaf $zipPath
        if ($Checksum) {
            if (-not (Test-Path -LiteralPath $Checksum -PathType Leaf)) { throw "checksum file not found: $Checksum" }
            $checksumPath = (Resolve-Path -LiteralPath $Checksum).Path
        }
        Step "Using local archive: $zipPath"
    } else {
        $apiBase = "https://api.github.com/repos/$repo"
        if ($Version) {
            Step "Resolving plugin v$Version from github.com/$repo"
        } else {
            Step "Resolving the latest plugin-v* release from github.com/$repo"
        }
        $headers = Get-GitHubHeaders
        try {
            $releases = Invoke-RestMethod -Uri "$apiBase/releases?per_page=100" -Headers $headers -TimeoutSec 60
        } catch {
            throw "could not query GitHub releases for ${repo}: $($_.Exception.Message). Check the repository name and network (for a private repository set GITHUB_TOKEN or GH_TOKEN)."
        }
        $release = $null
        foreach ($item in @($releases)) {
            if ($item.draft) { continue }
            $tag = [string]$item.tag_name
            if (-not $tag.StartsWith('plugin-v')) { continue }
            if ($Version -and $tag -ne "plugin-v$Version") { continue }
            if (-not $Version -and $item.prerelease) { continue }
            $release = $item
            break
        }
        if (-not $release) {
            if ($Version) { throw "no plugin-v$Version release was found in $repo" }
            throw "no plugin-v* release was found in $repo"
        }
        $Version = ([string]$release.tag_name).Substring(8)
        $archiveName = "opencode-infinite-plugin-$Version-windows-x64.zip"
        $checksumName = "$archiveName.sha256"
        $asset = $null
        $checksumAsset = $null
        foreach ($candidate in @($release.assets)) {
            if ($candidate.name -eq $archiveName) { $asset = $candidate }
            if ($candidate.name -eq $checksumName) { $checksumAsset = $candidate }
        }
        if (-not $asset -or -not $checksumAsset) {
            throw "$($release.tag_name) does not publish $archiveName and $checksumName"
        }
        $releaseDir = Join-Path $work 'release'
        New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
        $zipPath = Join-Path $releaseDir $archiveName
        $checksumPath = Join-Path $releaseDir $checksumName

        Step "Downloading $archiveName"
        try {
            if ($token) {
                Save-Url ([string]$asset.url) $zipPath (Get-GitHubHeaders 'application/octet-stream')
                Save-Url ([string]$checksumAsset.url) $checksumPath (Get-GitHubHeaders 'application/octet-stream')
            } else {
                Save-Url ([string]$asset.browser_download_url) $zipPath
                Save-Url ([string]$checksumAsset.browser_download_url) $checksumPath
            }
        } catch {
            throw "could not download release assets: $($_.Exception.Message)"
        }
    }

    if ($checksumPath) {
        Test-Sha256File $zipPath $checksumPath
        Step "SHA-256 verified: $archiveName"
    } else {
        Warn 'installing a local archive without -Checksum; integrity was not verified'
    }

    $extractDir = Join-Path $work 'expanded'
    Step "Extracting $archiveName"
    Expand-Archive -LiteralPath $zipPath -DestinationPath $extractDir -Force
    $topDirs = @(Get-ChildItem -LiteralPath $extractDir -Directory)
    if ($topDirs.Count -eq 1) {
        $payload = $topDirs[0].FullName
    } else {
        $payload = $extractDir
    }
    $packageJson = Join-Path $payload 'plugin\package.json'
    if (-not (Test-Path -LiteralPath $packageJson -PathType Leaf)) { throw 'release archive is missing plugin\package.json' }
    $package = [IO.File]::ReadAllText($packageJson) | ConvertFrom-Json
    $archiveVersion = [string]$package.version
    if ($Version -and $archiveVersion -ne $Version) {
        throw "release archive version is '$archiveVersion', expected '$Version'"
    }
    $Version = $archiveVersion
    if (-not (Test-Path -LiteralPath (Join-Path $payload 'plugin\install.ps1') -PathType Leaf)) { throw 'release archive is missing plugin\install.ps1' }
    if (-not (Test-Path -LiteralPath (Join-Path $payload 'plugin\sidecar\bin\infinite-sidecar.exe') -PathType Leaf)) { throw 'release archive is missing the prebuilt infinite-sidecar.exe' }
    if (-not (Test-Path -LiteralPath (Join-Path $payload 'plugin\native\deepai-machine-rs\deepai_machine_rs.node') -PathType Leaf)) { throw 'release archive is missing the prebuilt DeepAI addon' }

    Install-OpenCode | Out-Null

    Stop-RunningSidecar
    Step "Installing plugin v$Version into $InstallDir"
    Copy-ReleaseTree $payload $InstallDir

    $installer = Join-Path $InstallDir 'plugin\install.ps1'
    $arguments = @{ SkipBuild = $true }
    if ($Run) { $arguments.Run = $true }
    if ($Smoke) { $arguments.Smoke = $true }
    if ($SkipRegister) { $arguments.SkipRegister = $true }
    if ($UpdateHelpers) { $arguments.UpdateHelpers = $true }
    if ($InstallTerminal) { $arguments.InstallTerminal = $true }
    if ($SkipTerminal) { $arguments.SkipTerminal = $true }
    if ($NoPrompt) { $arguments.NoPrompt = $true }
    if ($SkipShortcuts) { $arguments.SkipShortcuts = $true }

    Step "Running $installer"
    & $installer @arguments

    Write-Host ''
    Write-Host 'OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite'
    Write-Host 'Upstream contributors include Richard-NDC and S1lent.'
    Write-Host 'This plugin fork is maintained by Udder664 and developed with AI assistance; the original author is not responsible for changes in it.'
    Write-Host 'Windows terminal: kitty (win-kitty), Windows port by ecstra, based on kitty by Kovid Goyal - GPLv3.'
    Write-Host "Installation complete: $InstallDir" -ForegroundColor Green
    if (-not $Run) {
        Write-Host 'Open "OpenCode Infinite" from the Start menu or Desktop to open OpenCode in kitty.'
        Write-Host 'Restart OpenCode if it was already running, then run /infinite status in a chat.'
    }
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
