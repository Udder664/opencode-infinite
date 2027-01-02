# OpenCode Infinite plugin

The OpenCode Infinite recovery engine as an installable OpenCode plugin. When a free-tier model
answers `provider.free-limit`, the plugin changes the exit IP, checks the new route and retries the
same request inside the running session — in normal OpenCode, for the CLI/TUI, the server and
OpenCode Desktop. No patched OpenCode fork is needed.

It rotates through the built-in WARP tunnel (boringtun + smoltcp inside the sidecar; no external
`wireproxy` binary), Tor, Psiphon, Lantern or public proxies, and exposes
`/infinite` plus subcommands such as `status`, `new-ip`, `mode`, `fix`, `stop`, `auto`, `warp`,
`tor`, `proxy`, `direct`, `forget`, `settings`, `dashboard`, `export` and `update`.

## Credits and origin

OpenCode Infinite was originally created by **jeko (jeko1107)** —
[gitlab.com/jekooo/opencode-infinite](https://gitlab.com/jekooo/opencode-infinite). The original
project, engine and desktop applications are theirs.

This GitHub repository is a modified plugin fork maintained by **Udder664** and **developed with
AI assistance** (OpenCode coding agents). Changes made in this fork are not the responsibility of
the original author.

Upstream contributors include **Richard-NDC** (Rune desktop integration, shared recovery engine,
provider fixes and releases) and **S1lent** (Windows terminal launcher). The Windows installer's
optional terminal is **win-kitty** by **ecstra**
([github.com/ecstra/win-kitty](https://github.com/ecstra/win-kitty)), an unofficial native
Windows 11 port of **kitty** by **Kovid Goyal** (GPLv3). See
[`plugin/THIRD-PARTY-NOTICES.md`](plugin/THIRD-PARTY-NOTICES.md).

## Install

Platform support and the full option list live in
[`plugin/README.md`](plugin/README.md#platform-support): **Linux x86_64 is the only actively
published release from v0.9.5 onward**; the Windows x64 and macOS installers from earlier releases
remain in the tree but are no longer built, updated or offered by the signed update feed.

### Windows x64 (no Rust toolchain needed, no administrator rights)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "iwr https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.ps1 -UseBasicParsing -OutFile $env:TEMP\opencode-infinite-install.ps1; & $env:TEMP\opencode-infinite-install.ps1 -Run"
```

The installer verifies the plugin archive SHA-256, installs OpenCode standalone when it is
missing, offers to install **kitty** through **win-kitty** (default **Y**, Windows 11, per user),
downloads Tor Expert Bundle and Psiphon from their official sources with checksum verification,
seeds the default Infinite settings only when none exist, registers the plugin in
`opencode.json` without touching other settings, and creates **`OpenCode Infinite.lnk`** in the
Start menu and on the Desktop. Helpers and settings are not bundled in the archive and are kept
across upgrades.

### Linux x64 (no Rust toolchain needed)

```bash
curl -fsSL -o /tmp/opencode-infinite-install.sh https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.sh && bash /tmp/opencode-infinite-install.sh --run
```

### macOS (builds the sidecar with Cargo)

```bash
curl -fsSL -o /tmp/opencode-infinite-install.sh https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.sh && sh /tmp/opencode-infinite-install.sh --run
```

### From a clone of this repository

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install.ps1 -Run   # Windows
```

```sh
cd plugin && bash install.sh --run                                             # Linux
cd plugin && bash install.sh --run                                             # macOS
```

Set `OPENCODE_INFINITE_REPO=owner/repo` for another fork, and `GITHUB_TOKEN` or `GH_TOKEN` when
the repository or its release assets are private.

## Updates

The plugin checks the signed `plugin-update.json` manifest on this fork's `main` branch against an
RSA-3072 key compiled into the plugin and verifies each release archive against the per-platform
SHA-256. Updates are served only from this fork's GitHub Releases (`plugin-v*` tags); the upstream
GitLab updater is never used. Until a valid signed fork manifest exists, the update UI stays
hidden. The private signing key is kept offline and is not part of this repository; see
`plugin/scripts/sign-update.mjs`.

If you are upgrading from an upstream build or from ≤ 0.8.0, update manually once with
`install-release.ps1`/`install-release.sh`; later versions update in-app.

## Layout

| Path | What it is |
|---|---|
| `plugin/` | the plugin package: server/TUI/Desktop halves (`src/`, `gui/`), Rust sidecar with the vendored engine (`sidecar/`), installers, tests, scripts |
| `agents/` | `AGENTS.md` presets the plugin installer ships |
| `plugin-update.json`, `plugin-update.json.sig` | the signed auto-update manifest the plugin checks from `main` |
| `ci/`, `.github/workflows/` | fork build/packaging and release workflow for Linux x64 (Windows/macOS scripts kept for reference only) |

The upstream Rune and Electron desktop apps are frozen on the upstream `desktop` branch (last
desktop release: v2.67.0); upstream `main` carries the plugin only. This fork keeps its
pre-integration desktop tree on the `desktop-legacy` branch for reference.

## Security and privacy

Nothing is collected and nothing is phoned home. The plugin talks to the model providers you
configure and, when a limit is hit, to the tunnel you picked. Credentials stay on disk in the
OpenCode profile and the OS credential vault is used where available.

## License

GPL-3.0-only, matching the engine it bundles. See [LICENSE](LICENSE).
