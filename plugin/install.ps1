#requires -Version 5.1
<#
Installs the OpenCode Infinite plugin from this folder on Windows:

Original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite
This plugin fork is maintained by Udder664; the original author is not responsible for
changes made in this fork.

  1. offers to install kitty (win-kitty, the unofficial native Windows 11 port by ecstra,
     GPLv3) for the current user when it is missing and the user accepts (recommended),
  2. builds the Rust sidecar into plugin\sidecar\bin when building from source (uses cargo),
  3. builds the DeepAI native addon when building from source (uses cargo),
  4. stages wireproxy.exe, psiphon-tunnel-core.exe and the Tor Expert Bundle (tor\tor.exe,
     pluggable transports and data\geoip) beside the sidecar, downloading each helper from
     its official source with checksum verification when missing (or with -UpdateHelpers),
  5. stages the Auto JB presets from ..\agents,
  6. creates the default Infinite settings in %APPDATA%\opencode-infinite-plugin\infinite.json
     when no settings file exists (Mode Auto: WARP -> Psiphon -> Tor -> Lantern),
  7. adds this plugin folder to the global opencode.json without touching any other setting,
  8. creates the "OpenCode Infinite" shortcut in the Start menu and on the Desktop; it opens
     kitty (or the console fallback) and runs opencode automatically,
  9. with -Run, opens OpenCode in kitty (or in the current console when kitty is unavailable);
     with -Smoke, checks the local sidecar control API first.

Usage:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install.ps1 -Run
#>
[CmdletBinding()]
param(
    [switch]$Run,
    [switch]$Smoke,
    [switch]$SkipBuild,
    [switch]$SkipRegister,
    [switch]$UpdateHelpers,
    [switch]$InstallTerminal,
    [switch]$SkipTerminal,
    [switch]$NoPrompt,
    [switch]$SkipShortcuts
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

# Pinned helpers used when the upstream version/metadata cannot be resolved.
$KittyVersion = 'v0.51.1-win.3'
$KittyUrl = "https://github.com/ecstra/win-kitty/releases/download/$KittyVersion/kitty-setup.exe"
$KittySha256 = 'e61f4c3c4bd30d8fa630a61390a87a0eeef8a26ac0587d1965c4e1ac1976be8b'
$WireproxyFallbackVersion = 'v1.1.3'
$WireproxyFallbackSha256 = 'bce041ea9fe0f8a3351301dcbe29cdf6a523bb25cf9c62f17ebb5699a8051d0f'
$PsiphonPath = 'windows/psiphon-tunnel-core-i686.exe'
$PsiphonFallbackCommit = '5ef8dc79dc7cb19b0db998bbe6c595e856f49439'
$PsiphonFallbackUrl = "https://raw.githubusercontent.com/Psiphon-Labs/psiphon-tunnel-core-binaries/$PsiphonFallbackCommit/$PsiphonPath"
$PsiphonFallbackSha256 = '1e211bdd7a584faa9f9bad345595ed57249e6b867d17bb5da4c70a6f0e041db4'
$TorFallbackVersion = '16.0.4'
$TorFallbackSha256 = 'a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9'

$pluginDir = (Resolve-Path $PSScriptRoot).Path
$sidecarDir = Join-Path $pluginDir 'sidecar'
$binDir = Join-Path $sidecarDir 'bin'
$tarExe = Join-Path $env:SystemRoot 'System32\tar.exe'
if (-not (Test-Path -LiteralPath $tarExe)) { $tarExe = 'tar.exe' }
$githubToken = if ($env:GITHUB_TOKEN) { $env:GITHUB_TOKEN } else { $env:GH_TOKEN }

New-Item -ItemType Directory -Force -Path $binDir | Out-Null

function Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Warn([string]$Message) {
    Write-Warning $Message
}

function First-Existing([string[]]$Candidates) {
    foreach ($candidate in $Candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) { return $candidate }
    }
    return $null
}

function Get-GitHubHeaders([string]$Accept = 'application/vnd.github+json') {
    $headers = @{
        'User-Agent' = 'opencode-infinite-installer'
        'Accept' = $Accept
    }
    if ($githubToken) { $headers['Authorization'] = "Bearer $githubToken" }
    return $headers
}

function Invoke-GitHubApi([string]$Uri) {
    return Invoke-RestMethod -Uri $Uri -Headers (Get-GitHubHeaders) -TimeoutSec 30
}

function Get-Sha256([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Find-Kitty {
    $candidates = @()
    try {
        $appPath = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\kitty.exe' -ErrorAction Stop
        if ($appPath.'(default)') { $candidates += [string]$appPath.'(default)' }
    } catch { }
    if ($env:LOCALAPPDATA) {
        $candidates += (Join-Path $env:LOCALAPPDATA 'Programs\kitty\kitty\launcher\kitty.exe')
    }
    if ($env:ProgramFiles) {
        $candidates += (Join-Path $env:ProgramFiles 'kitty\kitty\launcher\kitty.exe')
    }
    $cmd = Get-Command kitty.exe -ErrorAction SilentlyContinue
    if ($cmd) { $candidates += $cmd.Source }
    return First-Existing $candidates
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
    return First-Existing $candidates
}

function Test-Windows11 {
    try { return ([Environment]::OSVersion.Version.Build -ge 22000) } catch { return $false }
}

function Install-Kitty {
    $existing = Find-Kitty
    if ($existing) {
        Step "kitty found: $existing"
        return $existing
    }
    if (-not (Test-Windows11)) {
        Warn 'kitty (win-kitty) requires Windows 11; skipping kitty and using the default terminal'
        return $null
    }
    $download = Join-Path $env:TEMP ('kitty-setup-' + [guid]::NewGuid().ToString('N') + '.exe')
    try {
        Step "Downloading kitty (win-kitty $KittyVersion, Windows port by ecstra, based on kitty by Kovid Goyal)"
        Invoke-WebRequest -UseBasicParsing -Uri $KittyUrl -OutFile $download -TimeoutSec 600
        $have = Get-Sha256 $download
        if ($have -ne $KittySha256) {
            Warn "kitty installer checksum mismatch ($have); skipping kitty"
            return $null
        }
        # The pinned hash above proves this is the exact expected build, so let the verified
        # unsigned installer run without the attachment-manager block.
        Unblock-File -LiteralPath $download -ErrorAction SilentlyContinue
        Step 'Installing kitty for the current user (no administrator rights needed)'
        $proc = Start-Process -FilePath $download -PassThru -Wait -ArgumentList '/CURRENTUSER /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /MERGETASKS=addtopath'
        if ($proc.ExitCode -ne 0) {
            Warn "kitty installer exited with code $($proc.ExitCode); the console fallback will be used"
            return $null
        }
    } catch {
        Warn "Could not install kitty: $($_.Exception.Message). The console fallback will be used."
        return $null
    } finally {
        Remove-Item -LiteralPath $download -Force -ErrorAction SilentlyContinue
    }
    $kitty = Find-Kitty
    if ($kitty) {
        Step "kitty installed: $kitty"
    } else {
        Warn 'kitty was installed but kitty.exe was not found; the console fallback will be used'
    }
    return $kitty
}

function Install-Sidecar {
    $binary = Join-Path $binDir 'infinite-sidecar.exe'
    $inputs = @()
    $inputs += Get-ChildItem -LiteralPath (Join-Path $sidecarDir 'src') -File
    $inputs += Get-ChildItem -LiteralPath (Join-Path $sidecarDir 'vendor') -Recurse -File -ErrorAction SilentlyContinue
    $inputs += Get-ChildItem -LiteralPath (Join-Path $sidecarDir 'resources') -Recurse -File -ErrorAction SilentlyContinue
    $inputs += Get-Item -LiteralPath (Join-Path $sidecarDir 'Cargo.toml')
    if (Test-Path -LiteralPath (Join-Path $sidecarDir 'Cargo.lock')) {
        $inputs += Get-Item -LiteralPath (Join-Path $sidecarDir 'Cargo.lock')
    }
    $needBuild = -not (Test-Path -LiteralPath $binary)
    if (-not $needBuild) {
        $stamp = (Get-Item -LiteralPath $binary).LastWriteTimeUtc
        $needBuild = [bool]($inputs | Where-Object { $_.LastWriteTimeUtc -gt $stamp })
    }
    if ($needBuild -and -not $SkipBuild) {
        $cargo = Get-Command cargo -ErrorAction SilentlyContinue
        if (-not $cargo) {
            throw 'cargo not found. Install Rust, or place a prebuilt infinite-sidecar.exe in plugin\sidecar\bin and use -SkipBuild.'
        }
        Step 'Building the Rust sidecar (cargo build --release --locked)'
        & cargo build --release --locked --manifest-path (Join-Path $sidecarDir 'Cargo.toml')
        if ($LASTEXITCODE -ne 0) { throw 'cargo build failed' }
        Copy-Item -LiteralPath (Join-Path $sidecarDir 'target\release\infinite-sidecar.exe') -Destination $binary -Force
    }
    if (-not (Test-Path -LiteralPath $binary)) { throw "sidecar binary missing: $binary" }
}

function Install-NativeAddon {
    $dir = Join-Path $pluginDir 'native\deepai-machine-rs'
    $target = Join-Path $dir 'deepai_machine_rs.node'
    if (-not (Test-Path -LiteralPath (Join-Path $dir 'Cargo.toml'))) { return }

    $needBuild = -not (Test-Path -LiteralPath $target -PathType Leaf)
    if (-not $needBuild) {
        $stamp = (Get-Item -LiteralPath $target).LastWriteTimeUtc
        $inputs = @()
        $inputs += Get-ChildItem -LiteralPath (Join-Path $dir 'src') -Recurse -File
        foreach ($name in @('Cargo.toml', 'Cargo.lock', 'build.rs')) {
            $item = Join-Path $dir $name
            if (Test-Path -LiteralPath $item -PathType Leaf) { $inputs += Get-Item -LiteralPath $item }
        }
        $needBuild = [bool]($inputs | Where-Object { $_.LastWriteTimeUtc -gt $stamp })
    }
    if ($needBuild) {
        if ($SkipBuild) {
            if (-not (Test-Path -LiteralPath $target -PathType Leaf)) {
                Warn 'DeepAI native addon not built (-SkipBuild); DeepAI will use the fallback headers.'
            }
            return
        }
        if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
            Warn 'cargo not found; skipping the DeepAI native addon. DeepAI will use the fallback headers.'
            return
        }
        Step 'Building the DeepAI native addon (cargo build --release --locked)'
        & cargo build --release --locked --manifest-path (Join-Path $dir 'Cargo.toml')
        if ($LASTEXITCODE -ne 0) {
            Warn 'DeepAI native addon build failed; DeepAI will use the fallback headers.'
            return
        }
        $built = First-Existing @(
            (Join-Path $dir 'target\release\deepai_machine_rs.dll'),
            (Join-Path $dir 'target\release\libdeepai_machine_rs.dll')
        )
        if (-not $built) {
            Warn "DeepAI native addon artifact missing under $dir\target\release; DeepAI will use the fallback headers."
            return
        }
        try {
            Copy-Item -LiteralPath $built -Destination $target -Force
        } catch {
            Warn "Could not replace the DeepAI native addon ($($_.Exception.Message)); close OpenCode and re-run the installer."
            return
        }
    }
    if (Test-Path -LiteralPath $target -PathType Leaf) {
        $node = Get-Command node -ErrorAction SilentlyContinue
        if ($node) {
            # Native commands that write to stderr abort the script under ErrorActionPreference=Stop
            # in Windows PowerShell 5.1, so run the check with Continue and capture its diagnostics.
            $previousEap = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            $nodeOutput = ''
            # Use single quotes inside the JavaScript: Windows PowerShell 5.1 strips embedded
            # double quotes from native command arguments.
            $nodeCheck = "const a=require(process.argv[1]); if(typeof a.headers!=='function'||typeof a.rotate!=='function') process.exit(1)"
            try {
                $nodeOutput = (& $node.Source -e $nodeCheck (Join-Path $dir 'index.cjs') 2>&1 | Out-String).Trim()
                $nodeExit = $LASTEXITCODE
            } catch {
                $nodeExit = 1
                $nodeOutput = $_.Exception.Message
            } finally {
                $ErrorActionPreference = $previousEap
            }
            if ($nodeExit -eq 0) {
                Step "DeepAI native addon ready: $target"
            } else {
                Warn "Node could not load the DeepAI native addon: $target. DeepAI will use the fallback headers."
                if ($nodeOutput) {
                    foreach ($line in ($nodeOutput -split "`r?`n")) {
                        if ($line.Trim()) { Write-Host "    $line" -ForegroundColor DarkGray }
                    }
                }
            }
        } else {
            Step "DeepAI native addon ready: $target"
        }
    }
}

function Install-Wireproxy {
    $target = Join-Path $binDir 'wireproxy.exe'
    if ((Test-Path -LiteralPath $target) -and -not $UpdateHelpers) {
        Step "wireproxy found: $target"
        return
    }
    if (-not $UpdateHelpers) {
        $candidates = @()
        if ($env:LOCALAPPDATA) {
            $candidates += (Join-Path $env:LOCALAPPDATA 'Programs\OpenCode Rune\resources\bin\wireproxy.exe')
            $portable = Join-Path $env:LOCALAPPDATA 'rune-opencode-portable'
            if (Test-Path -LiteralPath $portable) {
                foreach ($dir in (Get-ChildItem -LiteralPath $portable -Directory | Sort-Object Name -Descending)) {
                    $candidates += (Join-Path $dir.FullName 'resources\bin\wireproxy.exe')
                }
            }
        }
        $cmd = Get-Command wireproxy.exe -ErrorAction SilentlyContinue
        if ($cmd) { $candidates += $cmd.Source }
        $found = First-Existing $candidates
        if ($found) {
            Step "Staging wireproxy from $found"
            Copy-Item -LiteralPath $found -Destination $target -Force
            return
        }
    }

    $version = ''
    $url = ''
    $want = ''
    try {
        $release = Invoke-GitHubApi 'https://api.github.com/repos/windtf/wireproxy/releases/latest'
        foreach ($asset in @($release.assets)) {
            if ($asset.name -eq 'wireproxy_windows_amd64.tar.gz' -and ([string]$asset.digest).StartsWith('sha256:')) {
                $version = [string]$release.tag_name
                $url = [string]$asset.browser_download_url
                $want = ([string]$asset.digest).Substring(7).ToLowerInvariant()
                break
            }
        }
    } catch { }
    if (-not $version -or -not $url -or -not $want) {
        $version = $WireproxyFallbackVersion
        $url = "https://github.com/windtf/wireproxy/releases/download/$version/wireproxy_windows_amd64.tar.gz"
        $want = $WireproxyFallbackSha256
    }

    $tmp = Join-Path $env:TEMP ('oc-infinite-wireproxy-' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Force -Path $tmp | Out-Null
        $archive = Join-Path $tmp 'wireproxy.tar.gz'
        Step "Downloading wireproxy $version (windows-amd64, verified)"
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 180
        $have = Get-Sha256 $archive
        if ($have -ne $want) {
            Warn "wireproxy checksum mismatch ($have); WARP will be unavailable until it is installed"
            return
        }
        & $tarExe -xzf $archive -C $tmp wireproxy.exe
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $tmp 'wireproxy.exe'))) {
            Warn 'could not extract wireproxy.exe; WARP will be unavailable until it is installed'
            return
        }
        Copy-Item -LiteralPath (Join-Path $tmp 'wireproxy.exe') -Destination $target -Force
        Step "wireproxy ready: $target"
    } catch {
        Warn "Could not install wireproxy: $($_.Exception.Message). WARP will be unavailable until it is installed."
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Save-PsiphonCore([string]$Uri, [string]$Path, [string]$Mode, [string]$Blob, [int64]$Size) {
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $Path -TimeoutSec 180
    if ($Mode -eq 'git-blob') {
        $bytes = [IO.File]::ReadAllBytes($Path)
        if ($bytes.Length -ne $Size) { throw "size mismatch: expected $Size, got $($bytes.Length)" }
        if ($bytes.Length -lt 2 -or $bytes[0] -ne 0x4D -or $bytes[1] -ne 0x5A) { throw 'download is not a Windows PE binary' }
        $header = [Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)`0")
        $sha1 = [Security.Cryptography.SHA1]::Create()
        try {
            $buffer = New-Object IO.MemoryStream
            $buffer.Write($header, 0, $header.Length)
            $buffer.Write($bytes, 0, $bytes.Length)
            $buffer.Position = 0
            $hash = $sha1.ComputeHash($buffer)
        } finally {
            if ($buffer) { $buffer.Dispose() }
            $sha1.Dispose()
        }
        $got = ([BitConverter]::ToString($hash) -replace '-', '').ToLowerInvariant()
        if ($got -ne $Blob) { throw "git blob mismatch: expected $Blob, got $got" }
    } else {
        $have = Get-Sha256 $Path
        if ($have -ne $PsiphonFallbackSha256) { throw "checksum mismatch ($have)" }
    }
}

function Install-Psiphon {
    $target = Join-Path $binDir 'psiphon-tunnel-core.exe'
    if ((Test-Path -LiteralPath $target) -and -not $UpdateHelpers) {
        Step "Psiphon core found: $target"
        return
    }

    $mode = 'pinned'
    $url = $PsiphonFallbackUrl
    $blob = ''
    $size = 0
    $commit = ''
    try {
        $commits = Invoke-GitHubApi "https://api.github.com/repos/Psiphon-Labs/psiphon-tunnel-core-binaries/commits?path=$PsiphonPath&per_page=1"
        if (@($commits).Count -gt 0) { $commit = [string]$commits[0].sha }
        if ($commit) {
            $meta = Invoke-GitHubApi "https://api.github.com/repos/Psiphon-Labs/psiphon-tunnel-core-binaries/contents/$PsiphonPath`?ref=$commit"
            if ($meta.sha -and $meta.size -and $meta.download_url -and ([int64]$meta.size -gt 1000000)) {
                $blob = [string]$meta.sha
                $size = [int64]$meta.size
                $url = [string]$meta.download_url
                $mode = 'git-blob'
            }
        }
    } catch { }

    $tmp = Join-Path $env:TEMP ('oc-infinite-psiphon-' + [guid]::NewGuid().ToString('N') + '.exe')
    try {
        $downloaded = $false
        if ($mode -eq 'git-blob') {
            try {
                Step "Downloading latest official psiphon-tunnel-core.exe (windows-i686, $($commit.Substring(0, [Math]::Min(12, $commit.Length))))"
                Save-PsiphonCore $url $tmp 'git-blob' $blob $size
                $downloaded = $true
            } catch {
                Warn "Could not download the latest psiphon-tunnel-core.exe ($($_.Exception.Message)); trying the pinned verified build."
            }
        }
        if (-not $downloaded) {
            Step 'Downloading official psiphon-tunnel-core.exe (windows-i686, pinned and verified)'
            Save-PsiphonCore $PsiphonFallbackUrl $tmp 'pinned' '' 0
        }
        Copy-Item -LiteralPath $tmp -Destination $target -Force
        Step "Psiphon core ready: $target"
    } catch {
        Warn "Could not install psiphon-tunnel-core.exe ($($_.Exception.Message)). PSIPHON mode will be unavailable until it is installed."
    } finally {
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    }
}

function Install-Tor {
    $torDir = Join-Path $binDir 'tor'
    $target = Join-Path $torDir 'tor.exe'
    if ((Test-Path -LiteralPath $target) -and -not $UpdateHelpers) {
        Step "Tor found: $target"
        return
    }

    $version = ''
    try {
        $index = (Invoke-WebRequest -UseBasicParsing -Uri 'https://dist.torproject.org/torbrowser/' -TimeoutSec 30).Content
        foreach ($m in [regex]::Matches($index, 'href="(\d+\.\d+\.\d+)/"')) {
            $v = $m.Groups[1].Value
            if (-not $version -or ([version]$v) -gt ([version]$version)) { $version = $v }
        }
    } catch { }
    if (-not $version) { $version = $TorFallbackVersion }
    $name = "tor-expert-bundle-windows-x86_64-$version.tar.gz"
    $base = "https://dist.torproject.org/torbrowser/$version"
    $want = ''
    try {
        $sums = (Invoke-WebRequest -UseBasicParsing -Uri "$base/sha256sums-signed-build.txt" -TimeoutSec 30).Content
        $match = [regex]::Match($sums, "(?mi)^([0-9a-f]{64})\s+" + [regex]::Escape($name) + "\s*$")
        if ($match.Success) { $want = $match.Groups[1].Value.ToLowerInvariant() }
    } catch { }
    if (-not $want) {
        $version = $TorFallbackVersion
        $name = "tor-expert-bundle-windows-x86_64-$version.tar.gz"
        $base = "https://dist.torproject.org/torbrowser/$version"
        $want = $TorFallbackSha256
    }
    $url = "$base/$name"

    $tmp = Join-Path $env:TEMP ('oc-infinite-tor-' + [guid]::NewGuid().ToString('N'))
    $stage = Join-Path $binDir ('.tor-stage-' + [guid]::NewGuid().ToString('N'))
    $old = Join-Path $binDir ('.tor-old-' + [guid]::NewGuid().ToString('N'))
    $movedTor = $false
    $movedData = $false
    try {
        New-Item -ItemType Directory -Force -Path $tmp | Out-Null
        $archive = Join-Path $tmp $name
        Step "Downloading Tor Expert Bundle $version (windows-x86_64, verified)"
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 600
        $have = Get-Sha256 $archive
        if ($have -ne $want) {
            Warn "Tor Expert Bundle checksum mismatch ($have); TOR mode will be unavailable until Tor is installed"
            return
        }
        & $tarExe -xzf $archive -C $tmp tor data
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $tmp 'tor\tor.exe')) -or -not (Test-Path -LiteralPath (Join-Path $tmp 'data\geoip'))) {
            Warn 'could not extract the Tor Expert Bundle; TOR mode will be unavailable until Tor is installed'
            return
        }

        # Keep Tor and its GeoIP data together under sidecar\bin: the engine looks for
        # bin\tor\tor.exe and bin\data\geoip beside the running sidecar.
        New-Item -ItemType Directory -Force -Path $stage | Out-Null
        Move-Item -LiteralPath (Join-Path $tmp 'tor') -Destination (Join-Path $stage 'tor')
        Move-Item -LiteralPath (Join-Path $tmp 'data') -Destination (Join-Path $stage 'data')
        New-Item -ItemType Directory -Force -Path $old | Out-Null
        $swapped = $false
        try {
            if (Test-Path -LiteralPath (Join-Path $binDir 'tor')) {
                Move-Item -LiteralPath (Join-Path $binDir 'tor') -Destination (Join-Path $old 'tor')
                $movedTor = $true
            }
            if (Test-Path -LiteralPath (Join-Path $binDir 'data')) {
                Move-Item -LiteralPath (Join-Path $binDir 'data') -Destination (Join-Path $old 'data')
                $movedData = $true
            }
            Move-Item -LiteralPath (Join-Path $stage 'tor') -Destination (Join-Path $binDir 'tor')
            Move-Item -LiteralPath (Join-Path $stage 'data') -Destination (Join-Path $binDir 'data')
            $swapped = $true
        } catch {
            Remove-Item -LiteralPath (Join-Path $binDir 'tor') -Recurse -Force -ErrorAction SilentlyContinue
            Remove-Item -LiteralPath (Join-Path $binDir 'data') -Recurse -Force -ErrorAction SilentlyContinue
            if ($movedTor -and (Test-Path -LiteralPath (Join-Path $old 'tor'))) {
                Move-Item -LiteralPath (Join-Path $old 'tor') -Destination (Join-Path $binDir 'tor') -ErrorAction SilentlyContinue
            }
            if ($movedData -and (Test-Path -LiteralPath (Join-Path $old 'data'))) {
                Move-Item -LiteralPath (Join-Path $old 'data') -Destination (Join-Path $binDir 'data') -ErrorAction SilentlyContinue
            }
            throw
        }
        if ($swapped) {
            $movedTor = $false
            $movedData = $false
            Step "Tor ready: $target (with GeoIP data and pluggable transports)"
        }
    } catch {
        Warn "Could not install the Tor Expert Bundle ($($_.Exception.Message)). TOR mode will be unavailable until Tor is installed."
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Install-Agents {
    $source = Join-Path (Split-Path -Parent $pluginDir) 'agents'
    $target = Join-Path $binDir 'agents'
    if (-not (Test-Path -LiteralPath $source -PathType Container)) { return }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    $changed = $false
    $sourceNames = @{}
    foreach ($file in (Get-ChildItem -LiteralPath $source -File -Filter '*.md' -ErrorAction SilentlyContinue)) {
        $sourceNames[$file.Name] = $true
        $dest = Join-Path $target $file.Name
        $same = (Test-Path -LiteralPath $dest -PathType Leaf) -and
            ((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash)
        if (-not $same) {
            Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
            $changed = $true
        }
    }
    # The installer owns this agents directory; drop presets removed or renamed in the source.
    foreach ($stale in (Get-ChildItem -LiteralPath $target -File -Filter '*.md' -ErrorAction SilentlyContinue)) {
        if (-not $sourceNames.ContainsKey($stale.Name)) {
            Remove-Item -LiteralPath $stale.FullName -Force
            $changed = $true
        }
    }
    if ($changed) { Step "Staged Auto JB presets in $target" }
}

function Seed-DefaultConfig {
    $stateDir = $env:INFINITE_STATE_DIR
    if (-not $stateDir) {
        $base = if ($env:APPDATA) { $env:APPDATA } else { Join-Path $env:USERPROFILE 'AppData\Roaming' }
        $stateDir = Join-Path $base 'opencode-infinite-plugin'
    }
    $target = Join-Path $stateDir 'infinite.json'
    if (Test-Path -LiteralPath $target) {
        Step "Keeping existing Infinite settings: $target"
        return
    }
    New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
    $json = @'
{
  "mode": "WARP",
  "proxy": null,
  "socksCurrent": null,
  "custom": null,
  "auto": true,
  "country": "",
  "attempts": 20,
  "rotateUrl": "",
  "vpnLocations": "",
  "socks": "",
  "burned": [],
  "burnedAt": 0.0,
  "warpEngine": "auto",
  "autoRoute": true,
  "urnProxy": "",
  "urnClient": "",
  "warpStable": false,
  "failClosed": false,
  "chainProxiesViaWarp": false,
  "rotateForever": true,
  "autoResumeGoal": true
}
'@
    [IO.File]::WriteAllText($target, $json, (New-Object System.Text.UTF8Encoding($false)))
    Step "Seeded default Infinite settings: $target (Auto: WARP -> Psiphon -> Tor -> Lantern)"
}

function Test-OwnPluginPath([string]$Path) {
    if (-not $Path) { return $false }
    try {
        $pkg = Join-Path ($Path -replace '/', '\') 'package.json'
        if (-not (Test-Path -LiteralPath $pkg -PathType Leaf)) { return $false }
        $data = [IO.File]::ReadAllText($pkg) | ConvertFrom-Json
        return ($data.name -eq 'opencode-infinite-plugin')
    } catch {
        return $false
    }
}

function Register-Plugin {
    $config = $env:OPENCODE_CONFIG
    if (-not $config) { $config = Join-Path $env:USERPROFILE '.config\opencode\opencode.json' }
    $configDir = Split-Path -Parent $config
    if ($configDir -and -not (Test-Path -LiteralPath $configDir)) {
        New-Item -ItemType Directory -Force -Path $configDir | Out-Null
    }
    $pluginPath = ($pluginDir -replace '\\', '/').TrimEnd('/')

    if (Test-Path -LiteralPath $config) {
        $raw = [IO.File]::ReadAllText($config)
        try { $cfg = $raw | ConvertFrom-Json } catch { throw "cannot parse ${config}: $($_.Exception.Message)" }
        $backup = "$config.bak-opencode-infinite"
        if (-not (Test-Path -LiteralPath $backup)) { Copy-Item -LiteralPath $config -Destination $backup -Force }
    } else {
        $cfg = [pscustomobject]@{ '$schema' = 'https://opencode.ai/config.json'; plugins = @() }
    }

    $existing = @()
    if ($cfg.PSObject.Properties.Name -contains 'plugins' -and $null -ne $cfg.plugins) {
        $existing = @($cfg.plugins)
    }

    $kept = @()
    $seen = $false
    $replaced = $false
    foreach ($entry in $existing) {
        if ($entry -is [string]) {
            $entryNorm = $entry.TrimEnd('/', '\')
            if ($entryNorm -ieq $pluginPath) {
                if (-not $seen) { $kept += $pluginPath; $seen = $true }
                continue
            }
            if (Test-OwnPluginPath $entry) {
                if (-not $seen) { $kept += $pluginPath; $seen = $true; $replaced = $true }
                continue
            }
        }
        $kept += $entry
    }
    if (-not $seen) { $kept += $pluginPath }

    $changed = ($kept.Count -ne $existing.Count)
    if (-not $changed) {
        for ($i = 0; $i -lt $kept.Count; $i++) {
            if ($kept[$i] -is [string] -and $existing[$i] -is [string]) {
                if (-not ($kept[$i] -ieq $existing[$i])) { $changed = $true }
            } elseif (($kept[$i] | ConvertTo-Json -Depth 100 -Compress) -ne ($existing[$i] | ConvertTo-Json -Depth 100 -Compress)) {
                $changed = $true
            }
        }
    }
    if (-not $changed) {
        Step "Plugin already registered in $config"
        return
    }

    $pluginsValue = [object[]]$kept
    if ($cfg.PSObject.Properties.Name -contains 'plugins') {
        $cfg.plugins = $pluginsValue
    } else {
        $cfg | Add-Member -NotePropertyName plugins -NotePropertyValue $pluginsValue
    }
    $json = $cfg | ConvertTo-Json -Depth 100 -Compress
    [IO.File]::WriteAllText($config, $json, (New-Object System.Text.UTF8Encoding($false)))
    if ($replaced) {
        Step "Replaced previous plugin path with $pluginPath in $config"
    } else {
        Step "Registered $pluginPath in $config"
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

function New-ShortcutFile([string]$ShortcutPath, [string]$TargetPath, [string]$Arguments, [string]$WorkingDirectory, [string]$IconPath, [string]$Description) {
    $parent = Split-Path -Parent $ShortcutPath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($ShortcutPath)
    $shortcut.TargetPath = $TargetPath
    if ($Arguments) { $shortcut.Arguments = $Arguments }
    if ($WorkingDirectory) { $shortcut.WorkingDirectory = $WorkingDirectory }
    if ($IconPath) { $shortcut.IconLocation = "$IconPath,0" }
    if ($Description) { $shortcut.Description = $Description }
    $shortcut.Save()
}

function Install-Shortcuts {
    if ($SkipShortcuts) {
        Step 'Skipping Start menu and Desktop shortcuts (-SkipShortcuts)'
        return
    }
    $kitty = Find-Kitty
    $opencode = Find-OpenCode
    $homeDir = $env:USERPROFILE
    $target = $null
    $arguments = ''
    $icon = $null
    if ($kitty) {
        $target = $kitty
        $arguments = '--directory "' + $homeDir + '" cmd.exe /k opencode'
        $icon = $kitty
    } else {
        $comspec = $env:ComSpec
        if (-not $comspec) { $comspec = Join-Path $env:SystemRoot 'System32\cmd.exe' }
        $target = $comspec
        $arguments = '/k opencode'
        if ($opencode) { $icon = $opencode } else { $icon = $comspec }
    }
    $description = if ($kitty) { 'OpenCode Infinite - opens OpenCode in kitty' } else { 'OpenCode Infinite - opens OpenCode in a console' }

    $destinations = @()
    $programs = [Environment]::GetFolderPath('Programs')
    if (-not $programs -and $env:APPDATA) { $programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs' }
    if ($programs) { $destinations += (Join-Path $programs 'OpenCode Infinite.lnk') }
    $desktop = [Environment]::GetFolderPath('Desktop')
    if (-not $desktop -and $env:USERPROFILE) { $desktop = Join-Path $env:USERPROFILE 'Desktop' }
    if ($desktop) { $destinations += (Join-Path $desktop 'OpenCode Infinite.lnk') }

    foreach ($path in $destinations) {
        try {
            New-ShortcutFile $path $target $arguments $homeDir $icon $description
            Step "Shortcut created: $path"
        } catch {
            Warn "Could not create shortcut ${path}: $($_.Exception.Message)"
        }
    }
    if ($kitty) {
        Step 'The shortcut opens kitty and runs opencode automatically (like typing opencode and pressing Enter)'
    } elseif ($opencode) {
        Step "kitty was not installed; the shortcut opens the console fallback and runs opencode"
    } else {
        Step 'The shortcut runs opencode when it is available on PATH'
    }
}

function Get-FreeTcpPort {
    $listener = $null
    try {
        $listener = New-Object System.Net.Sockets.TcpListener -ArgumentList ([System.Net.IPAddress]::Loopback), 0
        $listener.Start()
        return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    } finally {
        if ($listener) { $listener.Stop() }
    }
}

function Invoke-Smoke {
    Step 'Smoke test: starting sidecar with a temporary state directory'
    $tmp = Join-Path $env:TEMP ('oc-infinite-smoke-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    [IO.File]::WriteAllText((Join-Path $tmp 'infinite.json'), '{"mode":"NONE","auto":true,"autoRoute":false,"attempts":15}', (New-Object System.Text.UTF8Encoding($false)))
    $oldState = $env:INFINITE_STATE_DIR
    $oldLookDir = $env:INFINITE_HOST_LOOK_DIR
    $oldPort = $env:INFINITE_CONTROL_PORT
    $port = Get-FreeTcpPort
    $env:INFINITE_STATE_DIR = $tmp
    $env:INFINITE_HOST_LOOK_DIR = $tmp
    $env:INFINITE_CONTROL_PORT = [string]$port
    $control = "http://127.0.0.1:$port"
    $auth = $null
    $proc = Start-Process -FilePath (Join-Path $binDir 'infinite-sidecar.exe') -PassThru -WindowStyle Hidden
    try {
        # The sidecar writes control.token before it binds the port; every control call needs it.
        $status = $null
        foreach ($i in 1..60) {
            Start-Sleep -Milliseconds 250
            try {
                $tokenFile = Join-Path $tmp 'control.token'
                if (-not (Test-Path -LiteralPath $tokenFile)) { continue }
                $token = ([IO.File]::ReadAllText($tokenFile)).Trim()
                if (-not $token) { continue }
                $auth = @{ Authorization = "Bearer $token" }
                $status = Invoke-RestMethod -Uri "$control/status" -Headers $auth -TimeoutSec 2
                if ($status.ok) { break }
            } catch { }
        }
        if (-not $status -or -not $status.ok) {
            $detail = if ($proc.HasExited) { " (sidecar exited with code $($proc.ExitCode))" } else { '' }
            throw "sidecar did not answer on $control$detail"
        }
        if ($status.controlProtocol -ne 2) {
            throw "sidecar controlProtocol is '$($status.controlProtocol)', expected 2"
        }
        $tokens = Invoke-RestMethod -Uri "$control/tokens" -Headers $auth -TimeoutSec 5
        $history = Invoke-RestMethod -Uri "$control/history" -Headers $auth -TimeoutSec 5
        $options = Invoke-RestMethod -Uri "$control/options" -Headers $auth -TimeoutSec 5
        $look = Invoke-RestMethod -Uri "$control/look" -Headers $auth -TimeoutSec 5
        if (-not $look.ok) { throw 'sidecar /look did not answer' }
        $saved = Invoke-RestMethod -Method Post -Uri "$control/look" -Headers $auth -ContentType 'application/json' -Body '{"bgOpacity":42}' -TimeoutSec 5
        if (-not $saved.ok -or $saved.look.bgOpacity -ne 42) { throw 'sidecar /look did not persist the test look' }
        Write-Host ("sidecar: mode={0} active={1} ip={2} controlProtocol={3} routes(wireproxy={4}, tor={5}, psiphon={6}) tokens_all={7} ip_buckets={8} history={9} auto={10} attempts={11} look={12}" -f `
            $status.mode, $status.active, $status.ip, $status.controlProtocol, $status.routes.wireproxy, $status.routes.tor, $status.routes.psiphon, $tokens.allTime.total, $tokens.ipCount, @($history.history).Count, $options.auto, $options.attempts, $look.path)
    } finally {
        if ($auth) {
            try { Invoke-RestMethod -Method Post -Uri "$control/stop" -Headers $auth -TimeoutSec 10 | Out-Null } catch { }
        }
        Start-Sleep -Milliseconds 300
        if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
        if ($null -eq $oldState) { Remove-Item Env:INFINITE_STATE_DIR -ErrorAction SilentlyContinue } else { $env:INFINITE_STATE_DIR = $oldState }
        if ($null -eq $oldLookDir) { Remove-Item Env:INFINITE_HOST_LOOK_DIR -ErrorAction SilentlyContinue } else { $env:INFINITE_HOST_LOOK_DIR = $oldLookDir }
        if ($null -eq $oldPort) { Remove-Item Env:INFINITE_CONTROL_PORT -ErrorAction SilentlyContinue } else { $env:INFINITE_CONTROL_PORT = $oldPort }
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# Ask about kitty before touching the installation, so the user sees the notice up front.
if (-not $SkipTerminal -and -not (Find-Kitty)) {
    if (-not (Test-Windows11)) {
        Warn 'kitty (win-kitty) requires Windows 11; the shortcut will use the console fallback'
    } elseif ($InstallTerminal) {
        Install-Kitty | Out-Null
    } elseif (-not $NoPrompt) {
        Write-Host ''
        Write-Host 'OpenCode Infinite recommends kitty (win-kitty, unofficial native Windows 11 port by ecstra).' -ForegroundColor Yellow
        Write-Host 'Better experience: copy and paste, mouse selection, images, tabs and GPU acceleration.'
        Write-Host 'Credits: kitty by Kovid Goyal (https://sw.kovidgoyal.net/kitty/); Windows port by ecstra (GPLv3):'
        Write-Host '         https://github.com/ecstra/win-kitty'
        $answer = Read-Host 'Install kitty now for the OpenCode terminal? [Y/n] (recommended)'
        $normalized = ''
        if ($null -ne $answer) { $normalized = $answer.Trim().ToLowerInvariant() }
        if ($normalized -eq '' -or $normalized -eq 'y' -or $normalized -eq 'yes' -or $normalized -eq 's' -or $normalized -eq 'si') {
            Install-Kitty | Out-Null
        } else {
            Step 'Skipping kitty; the shortcut will use the console fallback'
        }
    }
}

# Release the running sidecar before replacing binaries or helpers it may be using.
Stop-RunningSidecar

Install-Sidecar
Install-NativeAddon
Install-Wireproxy
Install-Psiphon
Install-Tor
Install-Agents
if (-not $SkipRegister) {
    Seed-DefaultConfig
    Register-Plugin
}
Install-Shortcuts
Stop-RunningSidecar
if ($Smoke) { Invoke-Smoke }

Write-Host ''
Write-Host 'OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite'
Write-Host 'This plugin fork is maintained by Udder664; the original author is not responsible for changes in it.'
Write-Host 'Windows terminal: kitty (win-kitty), Windows port by ecstra, based on kitty by Kovid Goyal - GPLv3.'
Write-Host "Plugin ready: $pluginDir" -ForegroundColor Green
Write-Host 'In OpenCode, run /infinite status or /infinite new-ip inside a chat.'
Write-Host 'Open "OpenCode Infinite" from the Start menu or Desktop to open OpenCode in kitty.'
Write-Host 'Restart OpenCode if it was already running before this install.'

if ($Run) {
    $kitty = Find-Kitty
    if ($kitty -and -not $SkipTerminal) {
        Step 'Opening OpenCode in kitty'
        $arguments = '--directory "' + $env:USERPROFILE + '" cmd.exe /k opencode'
        Start-Process -FilePath $kitty -ArgumentList $arguments
        exit 0
    }
    $opencode = Find-OpenCode
    if (-not $opencode) { throw 'opencode CLI not found on PATH; open a new terminal once installation finishes and run opencode' }
    Step 'Starting opencode'
    & $opencode
    exit $LASTEXITCODE
}
