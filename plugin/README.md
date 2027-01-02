# OpenCode Infinite plugin

The full OpenCode Infinite engine, UI and feature set as an installable OpenCode plugin for the
CLI/TUI, the server and OpenCode Desktop. No patched fork: install the plugin and OpenCode keeps
its own UI plus every Infinite surface.

## Credits and origin

OpenCode Infinite was originally created by **jeko (jeko1107)** —
[gitlab.com/jekooo/opencode-infinite](https://gitlab.com/jekooo/opencode-infinite). This GitHub
plugin fork is maintained by **Udder664** and is **developed with AI assistance** (OpenCode coding
agents); the original author is not responsible for changes made in this fork. Changes made in
this fork are not the responsibility of the original author.

Other upstream contributors include **Richard-NDC** (Rune desktop integration, shared recovery
engine, provider fixes and releases) and **S1lent** (Windows terminal launcher).

The Windows installer offers to install **kitty** through **win-kitty**
([github.com/ecstra/win-kitty](https://github.com/ecstra/win-kitty)), an unofficial native Windows
11 port of [kitty](https://www.kovidgoyal.net/kitty/) by **Kovid Goyal**, created and maintained by
**ecstra** and licensed under GPLv3. win-kitty is not an official kitty project and is not
produced by Kovid Goyal; report win-kitty issues to
[ecstra/win-kitty](https://github.com/ecstra/win-kitty/issues), not to upstream kitty. Its
installer is unsigned and requires Windows 11; OpenCode Infinite still works without it in a
console window.

```text
infinite-sidecar.exe (Rust, plugin/sidecar)
  built from the vendored infinite-core + infinite-tokens engine
  control API 127.0.0.1:18130   <- plugin server, TUI and Desktop GUI
  gate proxy  127.0.0.1:18120   <- HTTP_PROXY / HTTPS_PROXY / ALL_PROXY

server half (src/index.ts)
  retry hook: provider.free-limit -> rotate (when auto is on) -> same request retries
  events: session.step.failed / session.execution.failed rotate early and auto-resume
          (synthetic "continue" marker, no visible user bubble)

TUI half (src/tui.tsx)
  footer status, right-sidebar Infinite panel (mode/exit/proxy/auto-rotate/burned/tokens),
  composer pill, /infinite main menu, described dialogs, mode picker, settings/providers/
  Auto JB/personalization menus, tokens/dashboard/export and update commands

Desktop GUI half (gui/plugin.toml + gui/init.js, CommonJS Psychoscript)
  bottom bar, status dialog/panel, token readout + usage dashboard dialog, composer pill,
  titlebar item, settings dialog (Basic, Advanced, Personalization, Providers, AGENTS.md),
  commands, Win+H voice dictation, signed updater UI
```

## Install

### Platform support

| Surface | Windows | Linux | macOS |
|---|---|---|---|
| Server / TUI (CLI) | tested live | tested live (CI + install smoke) | not tested live (no runner yet) |
| OpenCode Desktop GUI | tested live | updater via `/bin/sh` through the host Process service; panel untested live | same as Linux |
| Sidecar (Rust) | prebuilt `.exe` in the release zip | prebuilt binary in the release `.tar.gz` | `cargo build --release --locked` from the source archive |
| Installer | `install.ps1` / `install-release.ps1` | `install.sh` / `install-release.sh` | same POSIX scripts |
| Signed in-app updater | yes (PowerShell job) | yes (POSIX `sh` job) | not published as a prebuilt archive; update manually |
| Dictation (Win+H) | yes | no (Windows-only by design) | no |
| Psiphon helper | staged (official, verified) | staged on Linux x86_64 (official, verified) | not staged (mode reports it missing) |
| DeepAI native addon | prebuilt `.node` ships in the zip | prebuilt `.node` ships in the Linux archive | JS fallback shape is used |
| WARP | built into the sidecar | built into the sidecar | built into the sidecar |

Unix install layout (one convention): `${XDG_DATA_HOME:-~/.local/share}/opencode-infinite-plugin`;
state stays at `~/.config/opencode-infinite-plugin` (XDG), matching the sidecar. Windows is
unchanged: `%LOCALAPPDATA%\Programs\opencode-infinite-plugin`, state in `%APPDATA%`.

### From a release (Windows x64, no Rust toolchain needed)

Starting with **plugin v0.8.0**, Windows x64 ships through
[GitHub Releases](https://github.com/Udder664/opencode-infinite/releases) next to Linux. No Rust,
Cargo, Node or Git is needed and **no administrator rights are required**: everything installs per
user.

Download the script to a file first, then run it. Downloading separately keeps the terminal's
standard input available for the `kitty` prompt and `-Run`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "iwr https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.ps1 -UseBasicParsing -OutFile $env:TEMP\opencode-infinite-install.ps1; & $env:TEMP\opencode-infinite-install.ps1 -Run"
```

The bootstrap resolves the latest `plugin-v*` GitHub release (or `-Version <x.y.z>`), downloads
`opencode-infinite-plugin-<version>-windows-x64.zip` and its `.sha256`, verifies the archive, and
installs it under `%LOCALAPPDATA%\Programs\opencode-infinite-plugin` (the release folder contains
the plugin sources, the prebuilt `infinite-sidecar.exe`, the DeepAI native addon and the
`agents\*.md` presets; helper binaries are **not** bundled).

- If `opencode` is not already available, it installs the official standalone OpenCode build from
  the OpenCode update API (`opencode-windows-x64.zip`, or `opencode-windows-arm64.zip` on ARM64),
  verifies its SHA-256, extracts it to `%LOCALAPPDATA%\opencode\bin` and adds that folder to the
  user `PATH`. 32-bit Windows has no official standalone build; install OpenCode with npm there
  and use `-SkipOpenCode`.
- It offers to install **kitty** through **win-kitty**
  ([ecstra/win-kitty](https://github.com/ecstra/win-kitty), version pinned to `v0.51.1-win.3`,
  installer SHA-256 verified before running). The prompt defaults to **Y** and explains the
  recommendation: kitty gives a better terminal experience with copy and paste, mouse selection,
  images, tabs and GPU acceleration. The installer is unsigned, installs per user into
  `%LOCALAPPDATA%\Programs\kitty` and needs **Windows 11**. If kitty is already installed it is
  kept; if the user answers no, the system is older than Windows 11, or the install fails, the
  installer warns and falls back to the standard console window without aborting. Pass
  `-InstallTerminal` to install without asking, `-SkipTerminal` to never use kitty, or `-NoPrompt`
  for unattended runs (kitty is then skipped unless `-InstallTerminal` is given).
- It then runs `plugin\install.ps1 -SkipBuild`, which downloads the Tor Expert Bundle and the
  Psiphon tunnel core from their official sources into `plugin\sidecar\bin` with checksum
  verification (pinned fallback when a source cannot be resolved), copies the Auto JB
  `agents\*.md` presets, and creates `%APPDATA%\opencode-infinite-plugin\infinite.json` with the
  default Infinite settings (Mode Auto: built-in WARP -> Psiphon -> Tor -> Lantern, 20 attempts,
  rotate until it works, auto-resume goal) **only when no settings file exists yet**; existing
  settings are preserved. **WARP is built into the sidecar** and needs no external binary.
- It registers the plugin folder in `%USERPROFILE%\.config\opencode\opencode.json` without
  touching other settings (replacing an older registration of this plugin instead of duplicating
  it, and tolerating non-path plugin specs such as npm/git entries); one backup,
  `opencode.json.bak-opencode-infinite`, is written.
- It creates **`OpenCode Infinite.lnk`** in the Start menu and on the Desktop. The shortcut opens
  kitty in your user profile and runs `opencode` automatically, exactly as if you typed
  `opencode` and pressed Enter; the window stays open if `opencode` exits with an error. Without
  kitty the shortcut opens a console window (`cmd.exe /k opencode`) instead. Open it from the
  Start menu or Desktop after installation.
- Helpers (`tor\tor.exe` with `data\geoip*`, `psiphon-tunnel-core.exe`) and existing settings are
  kept across upgrades. They are **not** bundled in the release archive.

Options:

- `-Version X.Y.Z` installs a specific `plugin-v*` release.
- `-InstallDir PATH` changes the install folder (default `%LOCALAPPDATA%\Programs\opencode-infinite-plugin`).
- `-Archive FILE` (with optional `-Checksum FILE`) installs a local release ZIP instead of downloading one.
- `-Run` opens OpenCode in kitty after installing (or runs `opencode` in the current console when kitty is unavailable).
- `-Smoke` checks the sidecar control API (protocol 2, look persistence) with a temporary state directory first.
- `-SkipRegister` only stages the binaries without creating settings or registering the plugin.
- `-SkipOpenCode` does not install OpenCode when it is missing.
- `-UpdateHelpers` re-downloads helpers that are already present.
- `-InstallTerminal`, `-SkipTerminal`, `-NoPrompt` and `-SkipShortcuts` control kitty and shortcut creation.

Set `OPENCODE_INFINITE_REPO=owner/repo` for a fork, and `GITHUB_TOKEN` or `GH_TOKEN` when the
repository or its release assets are private. `OPENCODE_UPDATE_API` overrides the OpenCode update
API URL. These scripts are PowerShell 5.1 compatible.

Uninstall: remove `%LOCALAPPDATA%\Programs\opencode-infinite-plugin`, the `OpenCode Infinite.lnk`
shortcuts, and optionally `%APPDATA%\opencode-infinite-plugin`; remove the plugin folder entry from
`%USERPROFILE%\.config\opencode\opencode.json`.

### From a release (Linux x64, no Rust toolchain needed)

```bash
curl -fsSL -o /tmp/opencode-infinite-install.sh https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.sh && bash /tmp/opencode-infinite-install.sh --run
```

Downloading to a file before running keeps the terminal's standard input available for `--run` to
start the interactive OpenCode TUI.

The bootstrap resolves the latest `plugin-v*` GitHub release (or `--version <x.y.z>`), downloads
`opencode-infinite-plugin-<version>-linux-x64.tar.gz` and its `.sha256`, verifies the archive, and
installs the plugin in `~/.local/share/opencode-infinite-plugin`. If `opencode` is not already
available, it installs OpenCode with the official installer (`https://opencode.ai/install`). It
then runs `plugin/install.sh --skip-build`, which:

- downloads the Psiphon core (Linux x86_64) and the Tor Expert Bundle (with GeoIP data) from their
  official sources into `plugin/sidecar/bin` (checksum-verified, with a pinned fallback when a
  source cannot be resolved); these helpers are not bundled in the plugin archive, so a plugin
  release does not need to be republished when a helper updates,
- creates `~/.config/opencode-infinite-plugin/infinite.json` with the default Infinite settings
  (Mode Auto: WARP -> Psiphon -> Tor -> Lantern early failover, 20 attempts, bounded rotation with
  no infinite IP hunt, direct fallback, session ID rewrite off, warmup probes off, auto-resume
  goal, and 13 validated HTTP proxies in Custom proxies) only when no settings file exists yet;
  existing settings are preserved,
- registers the plugin in `~/.config/opencode/opencode.json` and replaces an older repo-path
  registration of this plugin instead of duplicating it.

Options: `--version X.Y.Z`, `--dir PATH`, `--run`, `--smoke`, `--skip-register`,
`--skip-opencode`, `--update-helpers`, `--uninstall`, `--purge`. `install-release.sh` also accepts
`--archive FILE` (`--checksum FILE` optional) to install a local build. Set
`OPENCODE_INFINITE_REPO=owner/repo` for a fork, and `GITHUB_TOKEN` or `GH_TOKEN` when the repository
or its release assets are private.

Uninstall (Linux / macOS):

```bash
bash ~/.local/share/opencode-infinite-plugin/plugin/install.sh --uninstall
# or from a clone: bash plugin/install.sh --uninstall
```

`--uninstall` stops the running sidecar, removes the plugin entry from
`~/.config/opencode/opencode.json` (backup: `opencode.json.bak-opencode-infinite-uninstall`),
deletes the installed plugin folder and clears transient engine state (`pending-resumes.json`,
recent status, WARP profiles/cooldowns, limit events). Settings (`infinite.json`), the credential
vault and Auto JB AGENTS.md data (`~/.local/share/opencode/agents-md`) are kept; add `--purge` to
remove them too.
`install-release.sh --uninstall [--purge]` does the same and respects `--dir`. OpenCode itself, its
config providers and other plugins, existing backups and the source folder are not touched.
Restart OpenCode afterwards.

### From a release (macOS, builds the sidecar with Cargo)

macOS is supported by the same POSIX scripts but has no prebuilt release sidecar yet. The macOS
source archive `opencode-infinite-plugin-<version>-macos.tar.gz` carries the plugin sources and
builds `infinite-sidecar` with Cargo (`rustup`, edition 2024 needs Rust >= 1.85) during
`install-release.sh`; without cargo the installer stops with a clear error. `install-release.sh`
selects the macOS archive automatically on Intel and Apple Silicon:

```bash
curl -fsSL -o /tmp/opencode-infinite-install.sh https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.sh && sh /tmp/opencode-infinite-install.sh --run
```

From a clone:

```sh
bash plugin/install.sh --run        # add --smoke to check the sidecar control API first
```

On macOS the Psiphon core and the prebuilt DeepAI addon are not staged; PSIPHON reports as
unavailable unless `OPENCODE_PSIPHON_CORE` points at a compatible core, and DeepAI falls back to
the JS machine shape. Tor is used from the Expert Bundle when a matching bundle exists or from
`tor` on `PATH` (`brew install tor`). macOS is not validated live in CI.

### From a clone of this repository (builds the sidecar with Cargo)

Windows:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install.ps1 -Run
```

Linux:

```bash
cd plugin
bash install.sh --smoke        # builds the sidecar (cargo), downloads helpers, seeds config, registers the plugin
bash install.sh --run          # same, then starts opencode
```

`install.ps1` and `install.sh` use Rust (`cargo`) when building from source: they build
`plugin/sidecar` (`cargo build --release --locked`) into `plugin/sidecar/bin/infinite-sidecar(.exe)`
and the DeepAI native addon (`native/deepai-machine-rs` -> `deepai_machine_rs.node`; if Cargo is
missing or the build fails they warn and DeepAI falls back to the random machine id without the
attribution headers). `-SkipBuild` / `--skip-build` reuses existing binaries.

`install.sh` builds the DeepAI native addon when building from source, downloads the latest
official `psiphon-tunnel-core` Linux x86_64 build with its commit metadata verified (falling back to
the pinned commit and SHA-256), and downloads the latest Tor Expert Bundle from
`dist.torproject.org` with its published SHA-256 checked (falling back to pinned 16.0.4) into
`plugin/sidecar/bin/tor/tor` plus `plugin/sidecar/bin/data`. If a helper download fails or its
checksum does not match, `install.sh` warns and keeps going; that mode then reports as unavailable
until the helper is placed there or its override variable points at one (`OPENCODE_PSIPHON_CORE`,
etc.). WARP requires no helper binary.

Options: `--skip-build` uses an existing `plugin/sidecar/bin/infinite-sidecar`, `--skip-register`
only stages binaries, `--smoke` checks the sidecar control API first, and `--update-helpers`
re-downloads helpers that are already present. Binaries are replaced by an atomic rename, and
`install.sh` stops a running `infinite-sidecar` process after staging so the next OpenCode launch
loads the new build (helpers still running keep their old inode safely); restart OpenCode afterwards
to load the new build.

The TUI half (`src/tui.tsx`) loads automatically in the OpenCode CLI/TUI: footer and right-sidebar
Infinite panel, the `/infinite` main menu, mode picker, history, diagnostics, and menu-driven
editors for settings, providers, Auto JB and Personalization/look
(`select`/`prompt`/`confirm`). Dialogs open wide so every option shows a short description in the
middle column, with the current value or state right-aligned and color-coded (green on, gray off,
yellow warning, blue info). `/infinite` is the only slash command in prompt autocomplete; it opens
the main menu when sent without arguments and accepts every subcommand as a pass-through (see
below). The direct actions stay in the command palette. Provider keys are typed visibly in the TUI
prompt and then stored in the OS credential vault.

On Linux, `install.sh` provisions the Psiphon core (x86_64 only; on arm64 `PSIPHON` stays
unavailable unless you supply a compatible core through `OPENCODE_PSIPHON_CORE`). Lantern is not
supported on Linux: the current `getlantern/radiance` project no longer ships the standalone
`lantern-radiance` binary with the flags the engine uses (Lantern v11 Linux runs a `lanternd`
daemon driven over IPC), so the `LANTERN` mode only works if `OPENCODE_LANTERN_CORE` points at a
compatible core. Mullvad and Windscribe are wired to their Linux CLIs (`mullvad` and
`windscribe-cli` on PATH or in `/usr/bin`/`/usr/local/bin`); the app switcher uses the CLI
`connect`/`disconnect`/`relay set location` commands. The `keyring` credential vault used by
providers runs on its own OS thread, so it can be called from the sidecar's Tokio tasks without
starting a nested runtime; if no Secret Service (gnome-keyring/KWallet) is reachable, provider key
operations return an error instead of panicking. WARP, Tor, HTTP/SOCKS proxies, Psiphon,
Mullvad/Windscribe CLIs, Auto JB and Personalization work. Win+H voice dictation remains
Windows-only (see Known limits).

The config backup is written once as `opencode.json.bak-opencode-infinite`.

### Updates

The settings sidebar shows the installed plugin version under the navigation groups. When a newer
release is announced by the signed `plugin-update.json` manifest on this fork's `main` branch, an
**Update available** control appears to its right. The manifest is verified against the RSA-3072
public key compiled into `gui/update.js`; a missing or invalid signature hides the control. Clicking
it opens a **Plugin update** dialog with the release notes from the GitHub Releases API; its
Install button starts a fixed POSIX `sh` updater job on Linux that downloads the fork release
archive (`linux-x64.tar.gz`) from GitHub
Releases, verifies its SHA-256 against the signed per-platform manifest, stages the release in
`versions\<version>` under the install folder (`%LOCALAPPDATA%\Programs\opencode-infinite-plugin`
on Windows, `${XDG_DATA_HOME:-~/.local/share}/opencode-infinite-plugin` on Unix), copies existing
Tor/Psiphon helpers into the staged version and runs the bundled installer
(`install.ps1 -SkipBuild -NoPrompt -SkipTerminal` / `install.sh --skip-build`) to switch the
`opencode.json` registration. Existing kitty/terminal choices and Infinite settings are preserved;
restart OpenCode when the job finishes to load the new version. The private signing key is
maintained offline and is not part of this repository; see `scripts/sign-update.mjs`.

The TUI/CLI half offers the same flow without Desktop: at startup and every 6 hours it checks the
same signed manifest in the background (silently, off the 4 s status poll), and the right-sidebar
Infinite panel shows `update <version> available — /infinite update` only when a newer verified
release exists. `/infinite update` (or the **Infinite: check for updates** palette command) reports
"up to date" when there is nothing new, or opens a dialog with the GitHub release notes and an
Install action that launches the same fixed updater job. Verification lives in `src/update.ts`
(node:crypto, same embedded RSA-3072 key and URLs as `gui/update.js`; keep the two in sync).
Restart OpenCode after installing, exactly as with Desktop. Prebuilt updater archives are published
for Linux x86_64 only; Windows and macOS releases are discontinued in this fork (no updates
offered there).

> **Upgrading from ≤ 0.8.0 or from an upstream build:** those builds do not verify this fork's
> manifest/key, so the in-app updater will not offer the fork build. Update manually **once** with
> `install-release.ps1` (Windows) or `install-release.sh` (Linux/macOS); from this fork release on,
> signed in-app updates follow the fork feed only and never install upstream GitLab builds.

## Modes

- `AUTO`: WARP, Psiphon, Tor and Lantern in order; the first that connects is the route and a
  spent route hands over to the next one. Default on a fresh state.
- `WARP`: built-in Cloudflare WARP tunnel (boringtun + smoltcp inside the sidecar); no external
  `wireproxy` binary is used. The Cloudflare app can still be selected as an alternative in
  Advanced settings.
- `TOR`: private Tor daemon on loopback (`SocksPort 19050`, `ControlPort 19051`).
- `PROXY`: your proxy list, or the public list when empty; optional Change-IP URL.
- `SOCKS`: your SOCKS5 servers through a local bridge.
- `MULLVAD`, `WINDSCRIBE`: installed app server switchers.
- `PSIPHON`, `LANTERN`, `URNETWORK`: bundled route adapters.
- `NONE`: direct connection, no proxy.

## `/infinite` commands

`/infinite` with no arguments opens the TUI main menu:

- **Connection**: Status, New exit IP, Connection mode, Fix connection, Check exit IP, Stop rotation
- **Usage**: Tokens, Dashboard, Export
- **Settings**: Settings, Providers, Auto JB, Personalization

Inside **Settings** are Rotation & retries, WARP & hardening, Proxies & routes, Personalization and
Restore defaults (with confirmation). **Personalization** edits the host look file (wallpaper path,
opacity, blur, fit and pause; advanced mode, full status detail, dialog opacity and window size;
theme colors, composer/recovery opacity and rainbow target) and can reset the look to defaults;
changes are merged through `POST /look` and take effect after restarting OpenCode Rune.

Every menu option shows its description inline and its current state in color. The same actions can
be run directly with subcommands:

| Command | Effect |
|---|---|
| `/infinite` | open the main menu |
| `/infinite status` | mode, route, exit IP, proxy, options, gate/control ports |
| `/infinite new-ip` | rotate the current route to a fresh exit IP |
| `/infinite check` | probe the live exit IP |
| `/infinite mode` | open the grouped connection mode picker |
| `/infinite fix` | run auto-connect and pick a working exit |
| `/infinite stop` / `cancel` | cancel an ongoing rotation |
| `/infinite stop-forever` | stop continuous rotation and turn the option off |
| `/infinite on` / `auto` | switch to AUTO |
| `/infinite off` / `direct` / `none` | switch to NONE |
| `/infinite warp` / `tor` / `proxy` / `socks` | switch to that mode |
| `/infinite mullvad` / `windscribe` / `psiphon` / `lantern` / `urnetwork` | switch to that mode |
| `/infinite forget` | forget used exit IPs |
| `/infinite force-unlock` / `lock-holder` | clear the rotation lock / show who holds it |
| `/infinite auto-route` | toggle automatic route selection |
| `/infinite history` | recent connection changes |
| `/infinite diagnostics` | print the engine log |
| `/infinite settings` / `options` / `config` | settings menu (auto-rotate, routes, WARP, proxies, country, personalization, restore defaults) |
| `/infinite look` / `personalization` / `appearance` | Personalization/look menu (wallpaper, colors, window, advanced mode) |
| `/infinite defaults` / `restore-defaults` | restore default rotation and route options (asks first) |
| `/infinite providers` | providers menu (status, DeepAI/OmniRoute keys, refresh, sign-in) |
| `/infinite agents [on\|off]` | Auto JB menu, or toggle it directly with `on`/`off` |
| `/infinite tokens` | token totals per IP, limit events, recovery times and exit health (dialog) |
| `/infinite dashboard` | dashboard summary of tokens, limit timeline and per-exit success rates |
| `/infinite export` | JSON export of token totals, connection history, limit events and exit stats |
| `/infinite dictate` | voice typing (Win+H), Windows only |
| `/infinite update` | check the signed manifest; offer Install when a newer verified release exists (restart OpenCode afterwards) |

`/infinite` is the only slash command registered in TUI prompt autocomplete. The individual actions
remain available from the command palette.

## Desktop settings dialog

The Infinite settings open in their own modal dialog (`Settings` button, composer pill, titlebar
commands, `/infinite settings` in the TUI), not in OpenCode's Settings page. All fork tabs live
there:

- **Basic**: Advanced mode (show every connection mode), Auto-rotate, Exit country, Reinforced
  WARP, Auto-rotate attempts 15-50, Rotate until it works, Goal auto-resume, Recent connection
  changes, Restore defaults, Status detail, Voice dictation.
- **Advanced**: Reinforced WARP, Fail closed, chain proxies via WARP, proxy list, Change-IP URL,
  SOCKS5 servers, forget used exits, VPN locations.
- **Personalization**: look settings persisted through the plugin Store (colors, fonts, zoom,
  sounds, window opacity/size, background path/opacity/blur/fit, rainbow target, export/import).
  Host-owned fields are also written to OpenCode Rune's `infinite-look.json` through the sidecar
  `/look` endpoint. Stock Rune 2.67.0 reads that file at launch only: close and reopen Rune to
  apply a change made here (Rune's own Personalization dialog applies its own edits immediately).
- **Providers**: DeepAI key + login, OmniRoute URL/key, ensure, refresh, status.
- **AGENTS.md**: Auto JB on/off, bundled and saved presets, instruction editor, save/reset/preset
  save/delete.

In the OpenCode TUI the Basic/Advanced options, Providers, Auto JB and Personalization/look editors
are available as menu-driven dialogs from the `/infinite` main menu, from `/infinite settings`,
`/infinite providers`, `/infinite agents` and `/infinite look`, or from the command palette. Restore
defaults is in the TUI Settings menu and under `/infinite defaults`; it resets rotation and route
options (auto-rotate on, rotate-until-it-works and goal auto-resume off, exit country and custom
proxies cleared). Voice dictation stays in the Desktop GUI and `/infinite dictate` on Windows.

## Wallpaper on Desktop and in Kitty

In **Settings -> Infinite -> Personalize -> Wallpaper · Desktop**, choose a local PNG or JPEG
file (up to 11 MiB) with **Choose image…**. The native file picker saves the path to the shared
look file (`%APPDATA%\rune-opencode\infinite\infinite-look.json`, stable channel
`%APPDATA%\rune-opencode.stable\infinite\infinite-look.json`) and turns the Desktop overlay on at
20%. Drag the opacity slider (0-60%) to change the overlay strength, **Cover**/**Fit** to change
how the desktop overlay scales, and **Clear** to remove the image and hide the overlay. The
settings preview always shows the whole image, and choosing a new image starts the overlay on
**Fit**. The overlay is painted above the interface via the `window.overlay` slot, so it works on
top of any host theme; keep the opacity low so the interface stays readable. The sidecar must
support `GET /look/wallpaper-data`.

The plugin also writes the host-owned look fields, so OpenCode Rune's own wallpaper still reads
them at launch. If Rune's Personalization tab edits the same fields, the last writer wins; pick one
place to manage the wallpaper. Official `ai.opencode.desktop` builds expose the same overlay slot,
so the plugin preview works there without a host wallpaper renderer.

From the plugin directory with Node 18+, run `node src/wallpaper.mjs check` to resolve the shared
PNG path, or `node src/wallpaper.mjs kitty --shared` to open OpenCode in a new Kitty window (the
Kitty launcher requires a PNG path). You can substitute an absolute PNG path for `--shared`. This
requires `kitty` and `opencode` on `PATH`; use a transparent TUI theme so the terminal background
is visible. Closing the window discards the terminal overrides and no terminal config files are
edited.

## Sidecar control API (127.0.0.1:18130)

Every request needs `Authorization: Bearer <token>`. The sidecar creates `control.token` (32 random
bytes as 64 lowercase hex characters) in its state directory on first start. The server plugin reads
the file and hands the token to the Desktop GUI over the `opencode.infinite` RPC (`control`),
because a Psychoscript GUI half has no filesystem access; the TUI and `install.ps1 -Smoke` read the
file.

`/status` reports `controlProtocol: 2`; the plugin only adopts a sidecar that answers with both the
token and that marker. If a legacy sidecar still owns port `18130`, the plugin waits briefly and
retires it before spawning the installed build (on Linux it finds the listener through `/proc`, so
`lsof` is not required). The Desktop GUI refreshes the control token once after a `401`/`403`.
The same RPC's `usage` method returns the last 30 days of requests and tokens (stacked by model)
aggregated read-only from local `opencode.db` history for the Desktop Usage dialog.

| Method | Path | Purpose |
|---|---|---|
| GET | `/status` | mode, active route, exit IP, proxy, rotating/recovering, burned count, options, `controlProtocol: 2` |
| GET/POST | `/options` | read or replace the full saved option set (POST merges omitted keys to defaults) |
| GET | `/env` | service env (proxy vars + Auto JB config content) |
| GET | `/tokens` | token stats (`allTime`, `ipTokens`, `ip`, `ipCount`), open limit events, recovery timings and per-exit success rates; totals reconcile from `opencode.db` every 15 s |
| GET | `/dashboard` | dashboard summary: token totals, limit events timeline, recovery timings and per-exit success rates |
| GET | `/export` | JSON export of token totals, last 100 connection changes, limit events and per-exit stats |
| GET | `/history` | last 100 connection changes |
| POST | `/defaults` | restore default options |
| POST | `/rotate`, `/new-ip` | find and apply a fresh exit IP |
| POST | `/mode?mode=...` | switch mode (AUTO calls auto-connect) |
| POST | `/clear-burned` | forget used exit IPs |
| POST | `/check-ip` | live exit IP check |
| GET | `/diagnostics` | engine log + route tails |
| POST | `/prepare`, `/cancel` | boot tunnel start, cancel running rotation |
| POST | `/auto-route?on=1\|0`, `/auto-connect` | Auto routing controls |
| POST | `/force-unlock`, GET `/lock-holder` | rotation lock controls |
| GET/POST | `/providers*` | provider status, ensure, save, DeepAI login |
| GET/POST | `/agents-md*` | Auto JB state, content, presets, enabled toggle |
| GET/POST | `/look` | read or merge/update OpenCode Rune's host `infinite-look.json` (clamped, unknown keys preserved) |
| POST | `/stop` | stop helper processes and the sidecar |

## State and logs

`%APPDATA%\opencode-infinite-plugin\` on Windows (`~/.config/opencode-infinite-plugin/`
elsewhere, `INFINITE_STATE_DIR` overrides all three paths for tests):

- `infinite.json`: options and spent exits
- `infinite-tokens.json`: token totals reconciled from `opencode.db`
- `infinite-history.json`: last 10 connection changes
- `control.token`: control API bearer token
- `state.json`, `warp.*`, `tor/`: route state, WARP profile/config/log, Tor config/data

## Build manually

```powershell
cd plugin\sidecar
cargo build --release --locked
copy target\release\infinite-sidecar.exe bin\
```

On Linux/macOS use `plugin/sidecar/target/release/infinite-sidecar`. The fork's release workflow
(`.github/workflows/plugin-release.yml`) builds the prebuilt sidecar and DeepAI addon, packages
`windows-x64.zip`, `linux-x64.tar.gz` and the macOS source archive, runs Bun tests, Cargo tests,
PowerShell/shell validation and installer smoke tests.

## Runtime refresh

The sidecar runs inside the host process, so the plugin re-syncs `/env` before each prompt, after
mode, rotation and Auto JB commands, and on the 10 s watchdog; unload or sidecar loss restores the
original process values. The host reads `OPENCODE_CONFIG_CONTENT` only at server start, so Auto JB
instructions are also carried into model requests through the session `context` hook, and skipped
when the host instruction loader already includes the same file.

## Known limits of the plugin API

- Desktop exposes `window.overlay` but no native wallpaper layer. Video and blur require the fork.
  The plugin's overlay is limited to PNG/JPEG images up to 11 MiB at 0-60% opacity.
- No window-backdrop hook in the plugin API, so the plugin writes the background image/video path,
  opacity, blur, fit and pause state into OpenCode Rune's host look file
  (`%APPDATA%\rune-opencode\infinite\infinite-look.json`, stable channel
  `%APPDATA%\rune-opencode.stable\infinite\infinite-look.json`; Linux:
  `${XDG_DATA_HOME:-~/.local/share}/rune-opencode/infinite/infinite-look.json` with the same
  `.stable`/`.beta` variants). Stock Rune 2.67.0 paints the wallpaper from that file at launch
  only: apply a plugin-side edit by closing and reopening Rune (Rune's own Personalization dialog
  edits live; its Import keeps the running window's background and rewrites the file). Live plugin
  writes would need a watcher in the Rune host.
- `Theme` is read-only and there is no global zoom or host-window opacity setter: theme choice,
  zoom percent and native window opacity are stored/summarized rather than applied host-wide.
- Token totals come from `opencode.db`; the per-IP bucket needs the fork host's SSE usage stream,
  which the plugin API does not expose, so `ipTokens` stays empty in the plugin build.
- Auto-resume of paused `/goal` chats is owned by the fork engine; the plugin's auto-resume runs
  on `session.execution.failed` after a successful rotation (when Auto-rotate is on). A synthetic
  `continue` (`ctx.session.synthetic`, `metadata.autoResume = true`) wakes the session without an
  extra user bubble. Rotation always skips the new-IP probe (about 3 to 4 s instead of about 7 s);
  if the new IP is already limited the next failure rotates again, and the retry hook still retries
  the same request immediately when the host invokes it. Trailing `continue` turns that failed
  without returning content are reverted back to the first barren `continue` before the next resume;
  a `continue` that produced output is never reverted. The engine waits for the session to go idle
  and retries `revert/stage` on HTTP 409 so cleanup is not skipped while the session is active.
- Win+H dictation is triggered through `Process.RunAsync` (`keybd_event`), so it needs Windows.
- The signed in-app updater publishes Linux x86_64 archives only; Windows and macOS releases are
  discontinued in this fork and no updates are offered on those platforms.
- OpenCode Rune 2.67.0 reads its look file at launch only; see the wallpaper section above.

## License

GPL-3.0-only, matching the engine it bundles.
