# Third-party notices

The OpenCode Infinite plugin is distributed under GPL-3.0-only (see `LICENSE`).

The plugin release archives (`opencode-infinite-plugin-<version>-linux-x64.tar.gz` and
`opencode-infinite-plugin-<version>-windows-x64.zip`) contain the plugin sources and two prebuilt
binaries built from this repository:

- `sidecar/bin/infinite-sidecar` on Linux, `sidecar/bin/infinite-sidecar.exe` on Windows (Rust
  engine, built from `plugin/sidecar` and its vendored crates)
- `native/deepai-machine-rs/deepai_machine_rs.node` (Rust native addon, built from
  `plugin/native/deepai-machine-rs`)

The following helper programs are **not** included in the plugin archives. `plugin/install.sh`
(Linux) and `plugin/install.ps1` / `plugin/install-release.ps1` (Windows) download them at install
time from their official sources and verify their checksums:

- **Tor Expert Bundle** (Tor, pluggable transports and GeoIP data) — The Tor Project —
  BSD-3-Clause — <https://www.torproject.org/> —
  <https://gitlab.torproject.org/tpo/core/tor>
- **Psiphon tunnel core** — Psiphon Inc. — GPL-3.0 — <https://github.com/Psiphon-Labs/psiphon-tunnel-core>


Built-in WARP support in the sidecar uses **boringtun** (BSD-3-Clause,
<https://github.com/cloudflare/boringtun>) and **smoltcp** (0BSD,
<https://github.com/smoltcp-rs/smoltcp>), together with their transitive dependencies
(permissively licensed under MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause or 0BSD). No external
`wireproxy` binary is downloaded or required.

OpenCode itself is installed separately by its official installer or standalone build and is not
part of this plugin release.

## Windows terminal: kitty via win-kitty

On Windows, the installer offers to install **kitty** through **win-kitty**
(<https://github.com/ecstra/win-kitty>), an unofficial native port of kitty to Windows 11 created
and maintained by **ecstra**. win-kitty is licensed under GPLv3 and is based on **kitty**
(<https://sw.kovidgoyal.net/kitty/>), Copyright **Kovid Goyal** and kitty contributors, also
licensed under GPLv3. win-kitty is not an official kitty release and is not endorsed by or
affiliated with Kovid Goyal or the kitty project; report win-kitty problems to
<https://github.com/ecstra/win-kitty/issues>.

The win-kitty installer (`kitty-setup.exe`, pinned release `v0.51.1-win.3`) is **not bundled**
with this plugin. The Windows installer downloads it from the win-kitty GitHub release, verifies
its SHA-256, and runs it silently for the current user only after the user accepts (default Yes).
The win-kitty installer is unsigned and requires Windows 11. If the user declines, the system is
not Windows 11, or the install fails, OpenCode Infinite falls back to a console window and kitty
is not required.
