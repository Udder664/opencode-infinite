# OpenCode Infinite

OpenCode Infinite keeps an OpenCode chat working when the free-tier allowance runs out. Instead of showing a visible `continue`, it changes the exit IP, checks the new route on a disposable session, and resumes the same conversation.

> **Origin:** OpenCode Infinite was originally created by **jeko (jeko1107)** at [gitlab.com/jekooo/opencode-infinite](https://gitlab.com/jekooo/opencode-infinite). This GitHub repository is a modified fork maintained by **Udder664**; the original author is not responsible for changes made in this fork.

There are **two desktop versions**. They share the same engine and the same recovery behaviour; they differ in how the window is built.

| | **Rune** (native) | **Electron** (classic) |
|---|---|---|
| Shell | Rust, drawn by `rune` | Chromium + Electron |
| Install | setup with in-app updates (Windows), one portable executable (Linux) | one-click installer (Windows), AppImage (Linux) |
| Current | **2.67.0** (release v2.67.0) | **2.66.1** (legacy, dropped in 2.67.0) |
| Package | [OpenCode Infinite (Rune) Setup.exe](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.67.0/OpenCode-Infinite-Rune-Setup.exe) | [OpenCode Infinite.exe](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite-desktop/2.66.1/OpenCode-Infinite.exe) |
| Unpacked | about 500 MB | about 1 GB |
| Terminal launchers | not shipped with it | [OpenCode Infinite.bat](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/OpenCode%20Infinite.bat?inline=false), [opencode-infinite.sh](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/opencode-infinite.sh?inline=false) |
| Guide | [docs/versions/rune.md](docs/versions/rune.md) | [docs/versions/electron.md](docs/versions/electron.md) |

Both versions talk to the same CLI sidecar and use the same connection modes, so a fix in the engine lands in both.

## Quick start

| I want… | Use… |
|---|---|
| The small, fast desktop app | **Rune**, run [OpenCode Infinite (Rune) Setup.exe](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.67.0/OpenCode-Infinite-Rune-Setup.exe) |
| The legacy Electron app (last release: 2.66.1) | **Electron desktop**, run [OpenCode Infinite.exe](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite-desktop/2.66.1/OpenCode-Infinite.exe) |
| A single file that runs in a terminal | [OpenCode Infinite.bat](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/OpenCode%20Infinite.bat?inline=false) on Windows or [opencode-infinite.sh](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/opencode-infinite.sh?inline=false) on Linux |
| To continue a chat after a free-tier limit | either desktop with **Auto** enabled |
| To use the same recovery engine inside normal OpenCode (CLI/TUI + Desktop) | the plugin release [plugin v0.6.1](https://gitlab.com/jekooo/opencode-infinite/-/releases/plugin-v0.6.1) (`powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install-release.ps1 -Run` from a clone, or the one-liner in [`plugin/README.md`](plugin/README.md)) |
| To use it inside normal OpenCode on Linux (x86_64) | the [plugin v0.7.2](https://github.com/Udder664/opencode-infinite/releases/tag/plugin-v0.7.2) one-line installer in [`plugin/README.md`](plugin/README.md) |

Verify a download against `SHA256SUMS` before running it.

The plugin is a standalone package inside this repository: it rotates the exit through the built-in
WARP tunnel, Tor or public proxies, auto-retries the same request on `provider.free-limit`, and
exposes `/infinite status | start | stop | new-ip | auto | warp | tor | proxy | direct | forget`,
with a live status block in the terminal's right sidebar. See
[`plugin/README.md`](plugin/README.md).

## What's new in 2.67.0

- **Upstream OpenCode `v2.6.2` sync (!134)**: `opencode-app` is unified on upstream OpenCode `v2.6.2` with the native Rune desktop shell (legacy Electron desktop package dropped). The bundled CLI sidecar ships as `opencode v2.6.2` (`latest` channel) to keep standard gateway formatting.
- **Classical TLS handshake fallback (!133)**: falls back to a classical TLS handshake on filtered networks that drop post-quantum handshakes, fixing connection drops.
- **Auto prompt toggle and resource path fixes (!134)**: turning off the Auto prompt toggle no longer injects an empty instruction, resource staging paths are aligned, and `sync-opencode.ts` is included for future upstream syncs.
- **In-app updater feed restored**: the Rune updater now checks `gitlab.com/jekooo/opencode-infinite/-/raw/main/release/opencode/desktop-rune/latest.json` (`channel: latest`, unsigned SHA-256 verification) so future releases update from this fork.
- **Linux CI script modes**: restored executable bits (`100755`) on repository scripts for the Linux runner.

Full notes: [release v2.67.0](https://gitlab.com/jekooo/opencode-infinite/-/releases/v2.67.0).

## Documentation

- [Repo map](docs/repo-map.md) — every top-level path, and which version it belongs to.
- [Rune version](docs/versions/rune.md) — install, the bottom bar, settings, troubleshooting.
- [Electron version](docs/versions/electron.md) — the installer, the terminal launchers, platforms.
- [Build from source](docs/build.md) — both versions, from one checkout.
- [Releases and update feeds](docs/releases.md) — why some files live at the repository root.

## Contents of the release

Each app is one file: click its name to download it, then run it. GitLab stores the files with dashes instead of spaces.

| System | File | Version |
|---|---|---|
| Windows 10/11 x64 (installer, updates itself) | [**OpenCode Infinite (Rune) Setup.exe**](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.67.0/OpenCode-Infinite-Rune-Setup.exe) | Rune **2.67.0** |
| Linux x64 | [**OpenCode Infinite (Rune)**](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.66.1/OpenCode-Infinite-Rune) | Rune **2.66.1** (previous release) |
| Windows 10/11 x64 | [**OpenCode Infinite.exe**](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite-desktop/2.66.1/OpenCode-Infinite.exe) | Electron **2.66.1** (legacy) |
| Linux x64 | [**OpenCode Infinite.AppImage**](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite-desktop/2.66.1/OpenCode-Infinite.AppImage) | Electron **2.66.1** (legacy) |
| Windows (terminal) | [**OpenCode Infinite.bat**](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/OpenCode%20Infinite.bat?inline=false) | launcher |
| Linux (terminal) | [**opencode-infinite.sh**](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/opencode-infinite.sh?inline=false) | launcher |
| macOS 13+ Apple Silicon | [`opencode-desktop-mac-arm64.app.tar`](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.60.31/opencode-desktop-mac-arm64.app.tar) | Electron **2.2.32** (previous release) |
| macOS 13+ Intel | [`opencode-desktop-mac-x64.app.tar`](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.60.31/opencode-desktop-mac-x64.app.tar) | Electron **2.2.32** (previous release) |

The Rune setup for Windows installs per user into `%LOCALAPPDATA%\Programs\OpenCode Rune`, with Start menu and desktop shortcuts. Rune for Linux is a portable executable: the first start unpacks the app into `~/.local/share/rune-opencode-portable` and every start after that opens it directly. The Electron installer for Windows installs per user without asking anything and opens the app. The AppImage runs as it is (`chmod +x` first). Both apps update themselves: Rune from `latest-rune.yml`, Electron from `latest.yml` (Windows) and `latest-linux.yml` (Linux).

macOS builds need a Mac to compile, so this release has none; the macOS Electron 2.2.32 above still works. Neither app is code-signed: verify the SHA-256 in `SHA256SUMS` before running it.

## Plugin release (plugin-v0.6.1 / v0.7.2)

Starting with **plugin v0.7.0** (current v0.7.2), the Linux x86_64 plugin ships through [GitHub Releases](https://github.com/Udder664/opencode-infinite/releases/tag/plugin-v0.7.2). No Rust, Cargo, Node or Git is needed: the one-line installer installs OpenCode with its official installer when it is missing, verifies the plugin archive SHA-256, downloads wireproxy, Psiphon and the Tor Expert Bundle from their official sources at install time, seeds the default Infinite configuration only when none exists and keeps existing settings. See [`plugin/README.md`](plugin/README.md#from-a-release-linux-x64-no-rust-toolchain-needed) for the one-line command and options (anonymous downloads require the repository or its release assets to be public; set `GITHUB_TOKEN` or `GH_TOKEN` for a private repository).

Windows x64 still uses the v0.6.1 plugin release below.

The plugin ships separately under the [`plugin-v0.6.1`](https://gitlab.com/jekooo/opencode-infinite/-/releases/plugin-v0.6.1) tag. The archive `opencode-infinite-plugin-0.6.1.zip` (plugin sources, prebuilt Windows x64 sidecar, DeepAI native addon, wireproxy, Tor with pluggable transports and Psiphon) lives in the package registry; the bootstrap installer verifies it against `SHA256SUMS`, extracts to `%LOCALAPPDATA%\Programs\opencode-infinite-plugin` and registers the plugin. 0.6.0 was a hardening release across the plugin, sidecar, recovery engine, token store, desktop Infinite feature, GUI/installer and terminal launchers: Stop now purges pending work and stale recovery is gated by stop generation, active-session and cleanup checks fail closed, credential/catalog lifecycles and routing state are synchronized, token/history/limit-event stores preserve and quarantine unreadable data instead of overwriting it, and async results are generation-guarded. 0.6.1 adds immediate auto-compact after a resume hits the free limit right away on the fresh IP, in both the Rust core and the plugin: the uncompacted session context is compacted before the next resume so the new IP is not burned again on the same bloated context (`OPENCODE_INFINITE_COMPACT_TOKENS` sets a minimum context-token threshold; `0` disables it):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "iwr https://gitlab.com/jekooo/opencode-infinite/-/raw/main/plugin/install-release.ps1 -UseBasicParsing -OutFile $env:TEMP\install-oc-infinite-plugin.ps1; & $env:TEMP\install-oc-infinite-plugin.ps1 -Run"
```

See [`plugin/README.md`](plugin/README.md) for options and source builds.

## Terminal launchers (legacy)

From before Rune existed: one file, no installation, the same recovery engine. `OpenCode Infinite.bat` is the Windows launcher, `opencode-infinite.sh` the Linux one; both pull in the normal OpenCode CLI themselves. The last build of each, and the Electron installer from that same release line, still work:

| System | File | Version |
|---|---|---|
| Windows | [`OpenCode Infinite.bat`](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/OpenCode%20Infinite.bat?inline=false) | latest, from the repository |
| Linux | [`opencode-infinite.sh`](https://gitlab.com/jekooo/opencode-infinite/-/raw/main/opencode-infinite.sh?inline=false) | latest, from the repository |
| Windows 10/11 x64 (previous Electron installer) | [`OpenCode-Infinite-Desktop.exe`](https://gitlab.com/api/v4/projects/88367491/packages/generic/opencode-infinite/2.60.31/OpenCode-Infinite-Desktop.exe) | Electron **2.2.32** (previous release) |

See [docs/versions/electron.md](docs/versions/electron.md#terminal-launchers) for the install commands.

## Security and privacy

Nothing is collected and nothing is phoned home. The app talks to the model providers you configure and, when a limit is hit, to the tunnel you picked. Credentials stay on disk in the OpenCode profile (`auth.json`, `service.json`) and are never sent anywhere else.

## Credits and origin

OpenCode Infinite was originally created by **jeko (jeko1107)** — [gitlab.com/jekooo/opencode-infinite](https://gitlab.com/jekooo/opencode-infinite). The original project, engine and desktop applications are theirs.

This GitHub repository is a modified fork maintained by **Udder664** (Linux plugin, TUI and release installer work). Changes made in this fork are not the responsibility of the original author.

- **jeko (jeko1107)** — original project author and maintainer.
- **Richard-NDC** — the Rune desktop integration, the shared recovery engine, provider fixes and releases.
- **S1lent** — the Windows terminal launcher.
- **Udder664** — Linux plugin fork, TUI and release installer.

Built around [OpenCode](https://github.com/anomalyco/opencode); the native shell is built on `rune`.

## License

GPL-3.0-only. See [LICENSE](LICENSE).
