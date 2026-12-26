# Third-party notices

The OpenCode Infinite plugin is distributed under GPL-3.0-only (see `LICENSE`).

The plugin release archive contains the plugin sources and two prebuilt binaries built from this
repository:

- `sidecar/bin/infinite-sidecar` (Rust engine, built from `plugin/sidecar` and its vendored crates)
- `native/deepai-machine-rs/deepai_machine_rs.node` (Rust native addon, built from
  `plugin/native/deepai-machine-rs`)

The following helper programs are **not** included in the plugin archive. `plugin/install.sh`
downloads them at install time from their official sources and verifies their checksums:

- **Tor Expert Bundle** (Tor, pluggable transports and GeoIP data) — The Tor Project —
  BSD-3-Clause — <https://www.torproject.org/> —
  <https://gitlab.torproject.org/tpo/core/tor>
- **wireproxy** — wireproxy contributors — ISC — <https://github.com/windtf/wireproxy>
- **Psiphon tunnel core** — Psiphon Inc. — GPL-3.0 — <https://github.com/Psiphon-Labs/psiphon-tunnel-core>

OpenCode itself is installed separately by its official installer and is not part of this plugin
release.
