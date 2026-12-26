# OpenCode Infinite plugin

The full OpenCode Infinite engine, UI and feature set as an installable OpenCode plugin for the
CLI/TUI, the server and OpenCode Desktop. No patched fork: install the plugin and OpenCode keeps
its own UI plus every Infinite surface.

## Credits and origin

OpenCode Infinite was originally created by **jeko (jeko1107)** — [gitlab.com/jekooo/opencode-infinite](https://gitlab.com/jekooo/opencode-infinite). This Linux plugin fork is maintained by **Udder664**; the original author is not responsible for changes made in this fork.

Other contributors include **Richard-NDC** (Rune desktop integration, shared recovery engine, provider fixes and releases) and **S1lent** (Windows terminal launcher).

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
  footer + sidebar status, /infinite main menu, described dialogs, mode picker and commands

Desktop GUI half (gui/plugin.toml + gui/init.js, CommonJS Psychoscript)
  bottom bar, status dialog/panel, token readout + dialog, composer pill, titlebar item,
  settings dialog (Basic, Advanced, Personalization, Providers, AGENTS.md), commands,
  Win+H voice dictation
```

## Install

### From a release (Windows x64, no Rust toolchain needed)

The release archive `opencode-infinite-plugin-<version>.zip` ships the plugin sources, the
prebuilt `infinite-sidecar.exe`, the DeepAI native addon, and the helper binaries (`wireproxy.exe`,
`tor.exe` with its pluggable transports, `psiphon-tunnel-core.exe`). The bootstrap installer resolves the
latest `plugin-v*` release, checks the archive's SHA-256 against `SHA256SUMS` at the release tag,
extracts to `%LOCALAPPDATA%\Programs\opencode-infinite-plugin` and runs
`plugin\install.ps1 -SkipBuild`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "iwr https://gitlab.com/jekooo/opencode-infinite/-/raw/main/plugin/install-release.ps1 -UseBasicParsing -OutFile $env:TEMP\install-oc-infinite-plugin.ps1; & $env:TEMP\install-oc-infinite-plugin.ps1 -Run"
```

Or download `opencode-infinite-plugin-<version>.zip` from the
[plugin v0.6.1 release](https://gitlab.com/jekooo/opencode-infinite/-/releases/plugin-v0.6.1),
extract it and run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install.ps1 -Run
```

The prebuilt sidecar is already newer than the shipped sources, so `install.ps1` skips the Cargo
build (pass `-SkipBuild` to force it). Both scripts keep the bundled `wireproxy.exe`, `tor.exe`,
its pluggable transports, `psiphon-tunnel-core.exe` and the Auto JB `agents\*.md` presets beside the
sidecar; when a helper is missing (source installs), wireproxy and Tor are copied from an installed
OpenCode Rune or downloaded checksum-verified, and Psiphon is downloaded from its pinned release.
The scripts add the plugin folder to
`%USERPROFILE%\.config\opencode\opencode.json` without touching other settings, and with `-Run`
start `opencode`.

Options:

- `-Smoke` checks the sidecar control API before launching.
- `-SkipBuild` uses an existing `plugin\sidecar\bin\infinite-sidecar.exe`.
- `-SkipRegister` only builds and stages the binaries.

`install-release.ps1` also accepts `-Version <x.y.z>` and `-InstallDir <path>`; the default install
folder is `%LOCALAPPDATA%\Programs\opencode-infinite-plugin`.

### From a release (Linux x64, no Rust toolchain needed)

```bash
curl -fsSL -o /tmp/opencode-infinite-install.sh https://raw.githubusercontent.com/Udder664/opencode-infinite/main/plugin/install-release.sh && bash /tmp/opencode-infinite-install.sh --run
```

Downloading to a file before running keeps the terminal's standard input available for `--run` to
start the interactive OpenCode TUI.

The bootstrap resolves the latest `plugin-v*` GitHub release (or `--version <x.y.z>`), downloads
`opencode-infinite-plugin-<version>-linux-x64.tar.gz` and its `.sha256`, verifies the archive, and
installs the plugin in `~/.local/share/opencode-infinite-plugin`. If `opencode` is not already
available, it installs OpenCode with the official installer (`https://opencode.ai/install`). It then
runs `plugin/install.sh --skip-build`, which:

- downloads wireproxy, Psiphon and the Tor Expert Bundle from their official sources into
  `plugin/sidecar/bin` (checksum-verified, with a pinned fallback when a source cannot be resolved);
  these helpers are not bundled in the plugin archive, so a plugin release does not need to be
  republished when a helper updates,
- creates `~/.config/opencode-infinite-plugin/infinite.json` with the default Infinite settings
  (Auto: WARP -> Psiphon -> Tor -> Lantern, 20 attempts, rotate until it works, auto-resume goal)
  only when no settings file exists yet; existing settings are preserved,
- registers the plugin in `~/.config/opencode/opencode.json` and replaces an older repo-path
  registration of this plugin instead of duplicating it.

Options: `--version X.Y.Z`, `--dir PATH`, `--run`, `--smoke`, `--skip-register`,
`--skip-opencode`, `--update-helpers`. `install-release.sh` also accepts `--archive FILE`
(`--checksum FILE` optional) to install a local build. Set `OPENCODE_INFINITE_REPO=owner/repo` for a
fork, and `GITHUB_TOKEN` or `GH_TOKEN` when the repository or its release assets are private.

### From a clone of this repository on Linux

```bash
cd plugin
bash install.sh --smoke        # builds the sidecar (cargo), downloads helpers, seeds config, registers the plugin
bash install.sh --run          # same, then starts opencode
```

`install.sh` needs Rust (`rustup`, edition 2024 needs Rust >= 1.85) only when building from source.
It builds the DeepAI native addon (`native/deepai-machine-rs` -> `deepai_machine_rs.node`; if Cargo
is missing, the build fails or `--skip-build` is used, it warns and DeepAI falls back to the random
machine id without the attribution headers). It uses a `wireproxy` binary already on PATH or
downloads the latest official wireproxy release (falling back to pinned v1.1.3) with its SHA-256
checked, downloads the latest official `psiphon-tunnel-core` Linux x86_64 build with its commit
metadata verified (falling back to the pinned commit and SHA-256), and downloads the latest Tor
Expert Bundle from `dist.torproject.org` with its published SHA-256 checked (falling back to pinned
16.0.4) into `plugin/sidecar/bin/tor/tor` plus `plugin/sidecar/bin/data`. If a helper download fails
or its checksum does not match, `install.sh` warns and keeps going; that mode then reports as
unavailable until the helper is placed there or its override variable points at one
(`OPENCODE_PSIPHON_CORE`, etc.).

Options: `--skip-build` uses an existing `plugin/sidecar/bin/infinite-sidecar`, `--skip-register`
only stages binaries, `--smoke` checks the sidecar control API first, and `--update-helpers`
re-downloads helpers that are already present. Binaries are replaced by an atomic rename, and
`install.sh` stops a running `infinite-sidecar` process after staging so the next OpenCode launch
loads the new build (helpers still running keep their old inode safely); restart OpenCode afterwards
to load the new build.

The TUI half (`src/tui.tsx`) loads automatically in the OpenCode CLI/TUI: footer and sidebar status, the
`/infinite` main menu, mode picker, history, diagnostics, and menu-driven editors for settings, providers,
Auto JB and Personalization/look (`select`/`prompt`/`confirm`). Dialogs open wide so every option shows a short
description in the middle column, with the current value or state right-aligned and color-coded (green on,
gray off, yellow warning, blue info). `/infinite` is the only slash command in prompt autocomplete; it opens
the main menu when sent without arguments and accepts every subcommand as a pass-through (see below). The
direct actions stay in the command palette. Provider keys are typed visibly in the TUI prompt and then stored
in the OS credential vault.

On Linux, `install.sh` provisions the Psiphon core (x86_64 only; on arm64 `PSIPHON` stays unavailable unless
you supply a compatible core through `OPENCODE_PSIPHON_CORE`). Lantern is not supported on Linux: the current
`getlantern/radiance` project no longer ships the standalone `lantern-radiance` binary with the flags the
engine uses (Lantern v11 Linux runs a `lanternd` daemon driven over IPC), so the `LANTERN` mode only works if
`OPENCODE_LANTERN_CORE` points at a compatible core. Mullvad and Windscribe are wired to their Linux CLIs
(`mullvad` and `windscribe-cli` on PATH or in `/usr/bin`/`/usr/local/bin`); the app switcher uses the CLI
`connect`/`disconnect`/`relay set location` commands. The `keyring` credential vault used by providers runs on
its own OS thread, so it can be called from the sidecar's Tokio tasks without starting a nested runtime; if no
Secret Service (gnome-keyring/KWallet) is reachable, provider key operations return an error instead of
panicking. WARP direct (`wireproxy`), Tor, HTTP/SOCKS proxies, Psiphon, Mullvad/Windscribe CLIs, Auto JB and
Personalization work. Win+H voice dictation remains Windows-only (see Known limits).

### From a clone of this repository (builds the sidecar with Cargo)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install.ps1 -Run
```

The script builds `plugin\sidecar` with Cargo (`cargo build --release --locked`) and stages it as
`plugin\sidecar\bin\infinite-sidecar.exe` before the shared staging and registration steps above.

The config backup is written once as `opencode.json.bak-opencode-infinite`.

## Modes

- `AUTO`: WARP, Psiphon, Tor and Lantern in order; the first that connects is the route and a
  spent route hands over to the next one. Default on a fresh state.
- `WARP`: built-in Cloudflare WARP tunnel, or the Cloudflare app when selected in Advanced.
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
opacity, blur, fit and pause; advanced mode, full status detail, dialog opacity and window size; theme
colors, composer/recovery opacity and rainbow target) and can reset the look to defaults; changes are
merged through `POST /look` and take effect after restarting OpenCode Rune.

Every menu option shows its description inline and its current state in color. The same actions can be run
directly with subcommands:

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
| `/infinite tokens` | token totals per IP, limit events, recovery times and exit health |
| `/infinite dashboard` | dashboard summary of tokens, limit timeline and per-exit success rates |
| `/infinite export` | JSON export of token totals, connection history, limit events and exit stats |

`/infinite` is the only slash command registered in TUI prompt autocomplete. The individual actions remain
available from the command palette. The server-side `/infinite` command from earlier versions was removed so
the TUI keymap is the single owner of the slash entry.

## Desktop settings dialog

The Infinite settings open in their own modal dialog (`Settings` button, composer pill, titlebar
commands, `/infinite settings` in the TUI), not in OpenCode's Settings page. All fork tabs live there:

- **Basic**: Advanced mode (show every connection mode), Auto-rotate, Exit country, Reinforced
  WARP, Auto-rotate attempts 15-50, Rotate until it works, Goal auto-resume, Recent connection
  changes, Restore defaults, Status detail, Voice dictation.
- **Advanced**: WARP engine auto/builtin/client, Reinforced WARP, Fail closed, chain proxies via
  WARP, proxy list, Change-IP URL, SOCKS5 servers, forget used exits, VPN locations.
- **Personalization**: look settings persisted through the plugin Store (colors, fonts, zoom,
  sounds, window opacity/size, background path/opacity/blur/fit, rainbow target, export/import).
  Host-owned fields are also written to OpenCode Rune's `infinite-look.json` through the sidecar
  `/look` endpoint. Stock Rune 2.67.0 reads that file at launch only: close and reopen Rune to
  apply a change made here (Rune's own Personalization dialog applies its own edits immediately).
- **Providers**: DeepAI key + login, OmniRoute URL/key, ensure, refresh, status.
- **AGENTS.md**: Auto JB on/off, bundled and saved presets, instruction editor, save/reset/preset
  save/delete.

In the OpenCode TUI the Basic/Advanced options, Providers, Auto JB and Personalization/look editors are
available as menu-driven dialogs from the `/infinite` main menu, from `/infinite settings`,
`/infinite providers`, `/infinite agents` and `/infinite look`, or from the command palette. Restore defaults
is in the TUI Settings menu and under `/infinite defaults`; it resets rotation and route options (auto-rotate
on, rotate-until-it-works and goal auto-resume off, exit country and custom proxies cleared). Voice dictation
stays in the Desktop GUI on Windows only.

## Wallpaper with stock OpenCode Rune 2.67.0

The wallpaper is a host feature: OpenCode Rune paints the picture or video behind the window from
its own look file. The plugin cannot paint behind the window itself, so it writes the host fields
into that file and lets Rune read them:

1. In **Settings -> Infinite -> Personalization** (Desktop GUI) or the TUI's **Personalization** menu
   set the background path, interface opacity, blur, fit and pause state. Each change is merged into
   `%APPDATA%\rune-opencode\infinite\infinite-look.json` on Windows (stable channel
   `%APPDATA%\rune-opencode.stable\infinite\infinite-look.json`), and on Linux into
   `${XDG_DATA_HOME:-~/.local/share}/rune-opencode/infinite/infinite-look.json` (same `.stable`/`.beta`
   channel variants); unknown keys are preserved and values are clamped like the host's `load_look`.
2. **Close and reopen OpenCode Rune.** Stock Rune reads the look file once at launch and has no
   watcher, so the new background appears on the next start.
3. Rune's own **Personalization** tab still applies its edits live. Do not touch those controls
   between a plugin-side write and the restart: Rune saves its in-memory look on each of its own
   edits and would overwrite the pending plugin values.
4. Rune's own **Import** button preserves the background path the running window already has and
   rewrites the look file, so it cannot apply a pending background path — restart for that.
5. Official `ai.opencode.desktop` 2.6.6 has no native infinite wallpaper renderer. The file is
   still written there, but nothing paints it.

An `/look` write returns the exact path in `path`, so the plugin panel shows which Rune profile
it wrote.

## Sidecar control API (127.0.0.1:18130)

Every request needs `Authorization: Bearer <token>`. The sidecar creates `control.token` (32 random
bytes as 64 lowercase hex characters) in its state directory on first start. The server plugin reads
the file and hands the token to the Desktop GUI over the `opencode.infinite` RPC (`control`), because
a Psychoscript GUI half has no filesystem access; the TUI and `install.ps1 -Smoke` read the file.
`/status` reports `controlProtocol: 2`; the plugin only adopts a sidecar that answers with both the
token and that marker. If a legacy sidecar still owns port `18130`, the plugin waits briefly and
retires it before spawning the installed build (on Linux it finds the listener through `/proc`, so
`lsof` is not required). The Desktop GUI refreshes the control token once after a `401`/`403`.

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
- `state.json`, `warp-direct.*`, `tor/`: route state, WARP profile/config/log, Tor config/data

## Build manually

```powershell
cd plugin\sidecar
cargo build --release --locked
copy target\release\infinite-sidecar.exe bin\
```

Environment overrides: `INFINITE_SIDECAR` (binary path), `INFINITE_STATE_DIR` (isolated state),
`INFINITE_WIREPROXY`, `INFINITE_TOR`.

## Runtime refresh

The sidecar runs inside the host process, so the plugin re-syncs `/env` before each prompt, after
mode, rotation and Auto JB commands, and on the 10 s watchdog; unload or sidecar loss restores the
original process values. The host reads `OPENCODE_CONFIG_CONTENT` only at server start, so Auto JB
instructions are also carried into model requests through the session `context` hook, and skipped
when the host instruction loader already includes the same file.

## Known limits of the plugin API

- No window-backdrop hook in the plugin API, so the plugin writes the background image/video
  path, opacity, blur, fit and pause state into OpenCode Rune's host look file
  (`%APPDATA%\rune-opencode\infinite\infinite-look.json`, stable channel
  `%APPDATA%\rune-opencode.stable\infinite\infinite-look.json`; Linux:
  `${XDG_DATA_HOME:-~/.local/share}/rune-opencode/infinite/infinite-look.json` with the same
  `.stable`/`.beta` variants). Stock Rune 2.67.0 paints the
  wallpaper from that file at launch only: apply a plugin-side edit by closing and reopening
  Rune (Rune's own Personalization dialog edits live; its Import keeps the running window's
  background and rewrites the file). Live plugin writes would need a watcher in the Rune host.
  Official `ai.opencode.desktop` 2.6.6 has no native infinite wallpaper renderer, so the file is
  written but not painted there.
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

## License

GPL-3.0-only, matching the engine it bundles.
