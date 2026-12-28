# Contributing to the OpenCode Infinite plugin

This repository is the OpenCode Infinite plugin: the recovery engine (WARP, Tor, proxies, Auto)
packaged for a normal OpenCode install — CLI/TUI, server and Desktop. The Rune and Electron
desktop apps live frozen on the [`desktop`](../../-/tree/desktop) branch and are not developed here.

## Layout

| Path | What it is |
|---|---|
| `plugin/src/` | server half (retry hook, events, `/infinite`) and TUI half |
| `plugin/gui/` | OpenCode Desktop GUI half — CommonJS, described by `plugin.toml` |
| `plugin/sidecar/` | `infinite-sidecar`: the Rust sidecar, plus the engine vendored in `vendor/infinite-core` and `vendor/infinite-tokens` |
| `plugin/native/` | DeepAI native addon |
| `plugin/test/` | bun tests |
| `plugin/install.ps1`, `plugin/install-release.ps1` | installers (`-Run` starts opencode afterwards) |
| `agents/` | `AGENTS.md` presets the installer ships |
| `plugin-update.json`, `.sig` | signed auto-update manifest; fetched by the plugin from `main` |

## Before opening a merge request

```sh
cd plugin && bun test                          # plugin half
cd plugin/sidecar && cargo test --locked      # sidecar
```

A full source install (builds the sidecar in release mode and registers the plugin) is:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\plugin\install.ps1 -Run
```

Both checks run in CI on merge requests (`bun test` and `cargo test --locked`).

## What a merge request needs

- The change and the reason, in the description.
- A README update when a command, mode, port or behaviour changes.
- Do not bump the version or touch `plugin-update.json` by hand: the manifest is signed by the
  release key, and `plugin/scripts/sign-update.mjs` writes both files at release time.
- Keep lines in `.ps1` files PowerShell 5.1 compatible (`#requires -Version 5.1`).

## Reporting bugs

Use the issue template. A report without the plugin version, the connection mode (`/infinite status`
shows it) and the sidecar log is hard to act on:

- state and logs: `%APPDATA%\opencode-infinite-plugin` on Windows, `~/.config/opencode-infinite-plugin` elsewhere
- the same action without the plugin (or with `/infinite off`) tells us whether the plugin is involved

## License

GPL-3.0-only. By contributing you agree that your contribution is licensed the same way.
