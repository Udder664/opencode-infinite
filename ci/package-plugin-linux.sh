#!/usr/bin/env bash
# Builds and packages the Linux x64 plugin release asset:
#
#   dist/release/opencode-infinite-plugin-<version>-linux-x64.tar.gz
#   dist/release/opencode-infinite-plugin-<version>-linux-x64.tar.gz.sha256
#   dist/release/install-release.sh
#   dist/release/THIRD-PARTY-NOTICES.md
#
# The archive carries the plugin sources, Auto JB presets, LICENSE, third-party notices, the
# prebuilt infinite-sidecar and the prebuilt DeepAI native addon. Tor and Psiphon are
# intentionally not bundled: plugin/install.sh downloads them from their official sources at
# install time. WARP is built into the sidecar; no external wireproxy binary is used.
#
# Usage:
#   bash ci/package-plugin-linux.sh [version]
# Environment:
#   DIST_DIR  output directory (default: <repo>/dist/release)
set -euo pipefail

repoRoot="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="${1:-}"
if [ -z "$version" ]; then
  version="$(python3 - "$repoRoot/plugin/package.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])
PY
)"
fi
outDir="${DIST_DIR:-$repoRoot/dist/release}"

step() { printf '\033[36m==> %s\033[0m\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

packageVersion="$(python3 - "$repoRoot/plugin/package.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])
PY
)"
[ "$version" = "$packageVersion" ] || die "package.json version is ${packageVersion}, expected ${version}"

command -v cargo >/dev/null 2>&1 || die 'cargo is required to package the Linux release'
command -v python3 >/dev/null 2>&1 || die 'python3 is required'
command -v tar >/dev/null 2>&1 || die 'tar is required'

step 'Building the Rust sidecar (cargo build --release --locked)'
cargo build --release --locked --manifest-path "$repoRoot/plugin/sidecar/Cargo.toml"

step 'Building the DeepAI native addon (cargo build --release --locked)'
cargo build --release --locked --manifest-path "$repoRoot/plugin/native/deepai-machine-rs/Cargo.toml"

sidecar="$repoRoot/plugin/sidecar/target/release/infinite-sidecar"
addon="$repoRoot/plugin/native/deepai-machine-rs/target/release/libdeepai_machine_rs.so"
[ -x "$sidecar" ] || die "sidecar artifact missing: $sidecar"
[ -f "$addon" ] || die "DeepAI addon artifact missing: $addon"

name="opencode-infinite-plugin-${version}-linux-x64"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
stage="$work/$name"
mkdir -p "$stage"

step "Staging plugin sources and Auto JB presets"
tar -C "$repoRoot" \
  --exclude='plugin/sidecar/target' \
  --exclude='plugin/sidecar/vendor/*/target' \
  --exclude='plugin/native/deepai-machine-rs/target' \
  --exclude='plugin/sidecar/bin' \
  --exclude='plugin/native/deepai-machine-rs/deepai_machine_rs.node' \
  --exclude='plugin/node_modules' \
  -cf - plugin agents | tar -C "$stage" -xf -

mkdir -p "$stage/plugin/sidecar/bin"
install -m 755 "$sidecar" "$stage/plugin/sidecar/bin/infinite-sidecar"
install -m 755 "$addon" "$stage/plugin/native/deepai-machine-rs/deepai_machine_rs.node"
install -m 644 "$repoRoot/LICENSE" "$stage/LICENSE"
[ -f "$stage/plugin/install.sh" ] || die 'staged archive is missing plugin/install.sh'
[ -f "$stage/plugin/install-release.sh" ] || die 'staged archive is missing plugin/install-release.sh'
[ -f "$stage/plugin/THIRD-PARTY-NOTICES.md" ] || die 'staged archive is missing third-party notices'
[ -f "$stage/plugin/native/deepai-machine-rs/index.cjs" ] || die 'staged archive is missing the DeepAI addon loader'
binEntries="$(find "$stage/plugin/sidecar/bin" -mindepth 1 -maxdepth 1 -printf '%f\n')"
if [ "$binEntries" != 'infinite-sidecar' ]; then
  die "staged plugin/sidecar/bin must contain only infinite-sidecar (helpers are downloaded at install time)"
fi

mkdir -p "$outDir"
archive="$outDir/${name}.tar.gz"
checksum="${archive}.sha256"
step "Creating ${name}.tar.gz"
tar --sort=name --mtime='UTC 2020-01-01' --owner=0 --group=0 --numeric-owner \
  -C "$work" -cf - "$name" | gzip -n > "$archive"
sha="$(sha256sum "$archive" | awk '{ print $1 }')"
printf '%s  %s\n' "$sha" "$(basename "$archive")" > "$checksum"
install -m 755 "$repoRoot/plugin/install-release.sh" "$outDir/install-release.sh"
install -m 644 "$repoRoot/plugin/THIRD-PARTY-NOTICES.md" "$outDir/THIRD-PARTY-NOTICES.md"

printf '\nPackage ready:\n  %s\n  %s\n  %s\n  %s\n' \
  "$archive" "$checksum" "$outDir/install-release.sh" "$outDir/THIRD-PARTY-NOTICES.md"
