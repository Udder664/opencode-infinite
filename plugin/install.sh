#!/usr/bin/env bash
# Installs the OpenCode Infinite plugin from this folder on Linux or macOS:
#
# OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite
# This plugin fork is maintained by Udder664 with AI assistance (OpenCode coding agents); the
# original author is not responsible for changes made in this fork.
#
#   1. builds the Rust sidecar into plugin/sidecar/bin (uses cargo, skipped with --skip-build),
#   2. builds the DeepAI native addon (deepai_machine_rs.node) with cargo when building,
#   3. stages the Psiphon core (Linux x86_64) and the Tor Expert Bundle (with GeoIP data) beside
#      the sidecar; each helper is downloaded from its official source (latest release when it
#      can be resolved, otherwise a pinned checksum-verified fallback) and replaced atomically.
#      WARP is built into the sidecar and needs no external binary.
#   4. stages the Auto JB presets from ../agents,
#   5. creates the default infinite.json when it does not exist yet: Mode Auto with early
#      WARP->Psiphon->Tor->Lantern failover, 20 attempts, bounded rotation (no infinite IP
#      hunt), auto-resume goal, fail-closed off (direct fallback instead of stalling),
#      session ID rewrite off, warmup probes off, and a validated HTTP proxy list ready
#      for /infinite proxy,
#   6. adds this plugin folder to the global opencode.json without touching any other setting,
#   7. with --run, starts `opencode`; with --smoke, checks the local sidecar control API first.
#   8. with --uninstall, stops the sidecar, removes the plugin entry from opencode.json,
#      deletes the installed plugin folder and clears transient engine state (pending
#      resumes, WARP profile/status caches); --purge also removes all state and AGENTS.md
#      data. The source folder that holds this script is never deleted.
#
# Usage:
#   bash plugin/install.sh [--run] [--smoke] [--skip-build] [--skip-register] [--update-helpers]
#   bash plugin/install.sh --uninstall [--purge]
set -euo pipefail

pluginDir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sidecarDir="$pluginDir/sidecar"
binDir="$sidecarDir/bin"
config="${OPENCODE_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode/opencode.json}"
runOpenCode=0
smoke=0
skipBuild=0
skipRegister=0
updateHelpers=0
uninstall=0
purge=0

usage() {
  awk 'NR > 1 { if ($0 == "set -euo pipefail") exit; sub(/^# ?/, ""); print }' "${BASH_SOURCE[0]}"
}

for arg in "$@"; do
  case "$arg" in
    --run) runOpenCode=1 ;;
    --smoke) smoke=1 ;;
    --skip-build) skipBuild=1 ;;
    --skip-register) skipRegister=1 ;;
    --update-helpers) updateHelpers=1 ;;
    --uninstall) uninstall=1 ;;
    --purge) purge=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

step() { printf '\033[36m==> %s\033[0m\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

if [ "$purge" = 1 ] && [ "$uninstall" = 0 ]; then
  die '--purge needs --uninstall'
fi

os="$(uname -s)"
case "$os" in
  Linux|Darwin) ;;
  *) die "install.sh supports Linux and macOS only (got: $os); use install.ps1 on Windows" ;;
esac

sha256Of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

# API calls get the optional token so private mirrors and higher rate limits work. Public
# helper downloads remain token-free.
githubCurl() {
  local token="${GITHUB_TOKEN:-${GH_TOKEN:-}}"
  if [ -n "$token" ]; then
    curl -fsSL -H "Accept: application/vnd.github+json" -H "Authorization: Bearer $token" "$@"
  else
    curl -fsSL -H "Accept: application/vnd.github+json" "$@"
  fi
}

# Replace a binary in one rename so a running sidecar or helper keeps its old inode
# instead of failing with "Text file busy" while the installer upgrades it.
replaceFile() {
  local src="$1" dest="$2" mode="${3:-755}" tmp
  tmp="${dest}.new.$$"
  install -m "$mode" "$src" "$tmp"
  mv -f "$tmp" "$dest"
}

# Stop any running sidecar after the new files are staged so the next OpenCode launch loads
# the installed build. Linux /proc is used so lsof/pkill are not required.
stopRunningSidecar() {
  local stopped
  stopped="$(python3 - <<'PY'
import os, signal, time

pids = []
try:
    entries = os.listdir("/proc")
except OSError:
    entries = []
for entry in entries:
    if not entry.isdigit():
        continue
    pid = int(entry)
    if pid == os.getpid():
        continue
    try:
        exe = os.readlink(f"/proc/{pid}/exe")
    except OSError:
        continue
    if exe.endswith(" (deleted)"):
        exe = exe[:-10]
    if os.path.basename(exe) == "infinite-sidecar":
        pids.append(pid)

for pid in pids:
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        pass
deadline = time.time() + 3
alive = list(pids)
while alive and time.time() < deadline:
    time.sleep(0.1)
    alive = [pid for pid in alive if os.path.exists(f"/proc/{pid}")]
for pid in alive:
    try:
        os.kill(pid, signal.SIGKILL)
    except OSError:
        pass
print(" ".join(str(pid) for pid in pids))
PY
)"
  if [ -n "$stopped" ]; then
    step "Stopped running sidecar (pid: $stopped); the next OpenCode start will load the installed build"
  fi
}

# Removes the plugin registration from opencode.json without touching other settings,
# providers or plugins. A copy of opencode.json is saved once as
# opencode.json.bak-opencode-infinite-uninstall.
unregisterPlugin() {
  CONFIG_FILE="$config" PLUGIN_PATH="$pluginDir" \
    INSTALL_ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/opencode-infinite-plugin" python3 - <<'PY'
import json, os, shutil, sys

config = os.environ["CONFIG_FILE"]
script_real = os.path.realpath(os.environ["PLUGIN_PATH"].rstrip("/"))
install_real = os.path.realpath(os.environ["INSTALL_ROOT"].rstrip("/"))

if not os.path.exists(config):
    print(f"==> No OpenCode config found: {config}")
    sys.exit(0)
try:
    with open(config, encoding="utf-8") as f:
        cfg = json.load(f)
except Exception as e:
    sys.exit(f"cannot parse {config}: {e}")
if not isinstance(cfg, dict):
    sys.exit(f"{config} is not a JSON object")
plugins = cfg.get("plugins") or []
if not isinstance(plugins, list):
    sys.exit(f"{config}: 'plugins' is not a list")

def is_this_plugin(p):
    if not isinstance(p, str) or not p:
        return False
    path = os.path.realpath(p)
    if path == script_real or path == install_real or path.startswith(install_real + os.sep):
        return True
    try:
        with open(os.path.join(p, "package.json"), encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return False
    return isinstance(data, dict) and data.get("name") == "opencode-infinite-plugin"

kept = [p for p in plugins if not is_this_plugin(p)]
if len(kept) == len(plugins):
    print(f"==> Plugin not registered in {config}")
    sys.exit(0)

backup = config + ".bak-opencode-infinite-uninstall"
if not os.path.exists(backup):
    shutil.copy2(config, backup)
cfg["plugins"] = kept
with open(config, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, separators=(",", ":"))
    f.write("\n")
print(f"==> Removed plugin entry from {config} (backup: {backup})")
PY
}

uninstallPlugin() {
  local installRoot="${XDG_DATA_HOME:-$HOME/.local/share}/opencode-infinite-plugin"
  local stateDir="${INFINITE_STATE_DIR:-${HOME}/.config/opencode-infinite-plugin}"
  local opencodeDataDir="${XDG_DATA_HOME:-$HOME/.local/share}/opencode"
  local purged=0

  command -v python3 >/dev/null 2>&1 || die "python3 is required to edit $config"

  stopRunningSidecar
  unregisterPlugin

  if [ -n "$installRoot" ] && [ "$installRoot" != "/" ] && [ "$installRoot" != "$HOME" ] && [ -e "$installRoot" ]; then
    rm -rf -- "$installRoot"
    step "Removed installed plugin folder: $installRoot"
  else
    warn "installed plugin folder not found: $installRoot"
  fi

  # Clear transient v1.3.0 engine state so a reinstall cannot resume stale pending sessions
  # or reuse a cached WARP profile/registration cooldown. User settings (infinite.json,
  # credential vault) are kept unless --purge is passed.
  if [ -n "$stateDir" ] && [ "$stateDir" != "/" ] && [ "$stateDir" != "$HOME" ] && [ -d "$stateDir" ]; then
    local transient=""
    for name in pending-resumes.json recent-status.json warp.json warp.conf warp.log \
                warp-direct.json warp-direct.conf warp-direct.log infinite-limit-events.json; do
      if [ -e "$stateDir/$name" ]; then
        rm -f -- "$stateDir/$name"
        transient="$transient $name"
      fi
    done
    if [ -n "$transient" ]; then
      step "Cleared transient engine state:${transient}"
    fi
  fi

  if [ "$purge" = 1 ]; then
    if [ -n "$stateDir" ] && [ "$stateDir" != "/" ] && [ "$stateDir" != "$HOME" ] && [ -e "$stateDir" ]; then
      rm -rf -- "$stateDir"
      purged=1
      step "Removed plugin state: $stateDir"
    fi
    if [ -n "$opencodeDataDir" ] && [ "$opencodeDataDir" != "/" ] && [ "$opencodeDataDir" != "$HOME" ] && [ -e "$opencodeDataDir/agents-md.json" ]; then
      rm -f -- "$opencodeDataDir/agents-md.json"
      purged=1
    fi
    if [ -n "$opencodeDataDir" ] && [ "$opencodeDataDir" != "/" ] && [ "$opencodeDataDir" != "$HOME" ] && [ -e "$opencodeDataDir/agents-md" ]; then
      rm -rf -- "$opencodeDataDir/agents-md"
      purged=1
    fi
    if [ "$purged" = 1 ]; then
      step "Removed state and Auto JB AGENTS.md data"
    else
      warn "no state or AGENTS.md data to remove"
    fi
  else
    step "Kept settings and AGENTS.md data (use --purge to remove them too)"
  fi

  if [ "$pluginDir" != "$installRoot/plugin" ]; then
    echo "Source folder not touched: $pluginDir"
  fi

  echo
  echo 'OpenCode Infinite plugin uninstalled. Restart OpenCode to unload it.'
}

if [ "$uninstall" = 1 ]; then
  uninstallPlugin
  exit 0
fi

arch() {
  case "$(uname -m)" in
    x86_64|amd64) echo amd64 ;;
    aarch64|arm64) echo arm64 ;;
    *) die "unsupported architecture: $(uname -m)" ;;
  esac
}
engineArch() {
  case "$(uname -m)" in
    x86_64|amd64) echo x64 ;;
    aarch64|arm64) echo arm64 ;;
    *) die "unsupported architecture: $(uname -m)" ;;
  esac
}

installSidecar() {
  local binary="$binDir/infinite-sidecar"
  local needBuild=0
  if [ ! -x "$binary" ]; then
    needBuild=1
  elif [ -n "$(find "$sidecarDir/src" "$sidecarDir/vendor" "$sidecarDir/Cargo.toml" "$sidecarDir/Cargo.lock" -newer "$binary" -print -quit 2>/dev/null)" ]; then
    needBuild=1
  fi
  if [ "$needBuild" = 1 ] && [ "$skipBuild" = 0 ]; then
    command -v cargo >/dev/null 2>&1 || die "cargo not found. Install Rust (https://rustup.rs), or place a prebuilt infinite-sidecar in plugin/sidecar/bin and use --skip-build."
    step 'Building the Rust sidecar (cargo build --release --locked)'
    cargo build --release --locked --manifest-path "$sidecarDir/Cargo.toml"
    mkdir -p "$binDir"
    replaceFile "$sidecarDir/target/release/infinite-sidecar" "$binary"
  fi
  [ -x "$binary" ] || die "sidecar binary missing: $binary"
}

installNativeAddon() {
  local dir="$pluginDir/native/deepai-machine-rs"
  local target="$dir/deepai_machine_rs.node"
  [ -f "$dir/Cargo.toml" ] || return 0
  local needBuild=0
  if [ ! -f "$target" ]; then
    needBuild=1
  elif [ -n "$(find "$dir/src" "$dir/Cargo.toml" "$dir/Cargo.lock" "$dir/build.rs" -newer "$target" -print -quit 2>/dev/null)" ]; then
    needBuild=1
  fi
  if [ "$needBuild" = 1 ]; then
    if [ "$skipBuild" = 1 ]; then
      if [ ! -f "$target" ]; then
        echo 'warning: DeepAI native addon not built (--skip-build); DeepAI will use the fallback headers.' >&2
      fi
      return 0
    fi
    if ! command -v cargo >/dev/null 2>&1; then
      echo 'warning: cargo not found; skipping the DeepAI native addon. DeepAI will use the fallback headers.' >&2
      return 0
    fi
    step 'Building the DeepAI native addon (cargo build --release --locked)'
    if ! cargo build --release --locked --manifest-path "$dir/Cargo.toml"; then
      echo 'warning: DeepAI native addon build failed; DeepAI will use the fallback headers.' >&2
      return 0
    fi
    local built="$dir/target/release/libdeepai_machine_rs.so"
    if [ ! -f "$built" ]; then
      echo "warning: DeepAI native addon artifact missing: $built" >&2
      return 0
    fi
    replaceFile "$built" "$target"
  fi
  if command -v node >/dev/null 2>&1; then
    if node -e 'const a=require(process.argv[1]); if (typeof a.headers!=="function"||typeof a.rotate!=="function") process.exit(1)' "$dir/index.cjs" >/dev/null 2>&1; then
      step "DeepAI native addon ready: $target"
    else
      echo "warning: Node could not load the DeepAI native addon: $target" >&2
    fi
  else
    step "DeepAI native addon ready: $target"
  fi
}

installPsiphon() {
  local target="$binDir/psiphon-tunnel-core"
  if [ -x "$target" ] && [ "$updateHelpers" = 0 ]; then
    step "Psiphon core found: $target"
    return
  fi
  if [ "$os" != "Linux" ]; then
    warn "the official Psiphon helper is Linux/Windows only and is not staged on $os; PSIPHON mode will report it missing. Set OPENCODE_PSIPHON_CORE to use another core binary."
    return
  fi
  if [ "$(arch)" != amd64 ]; then
    warn "the official Psiphon Linux core is x86_64 only; PSIPHON mode will be unavailable on $(uname -m). Set OPENCODE_PSIPHON_CORE to use another core binary."
    return
  fi
  local tmp commit meta blob size url mode sum have
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN

  # Psiphon publishes rolling binaries in a GitHub repository. Resolve the newest commit
  # touching the Linux x86_64 core, then its git blob SHA-1 and size from the GitHub API so
  # the downloaded ELF can be verified without pinning an ever-changing checksum here.
  # If the API is unavailable, fall back to the pinned commit and SHA-256.
  commit=""
  commit="$(githubCurl -m 30 'https://api.github.com/repos/Psiphon-Labs/psiphon-tunnel-core-binaries/commits?path=linux/psiphon-tunnel-core-x86_64&per_page=1' 2>/dev/null | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    raise SystemExit(0)
if isinstance(d, list) and d:
    print(d[0].get("sha") or "")
' 2>/dev/null || true)"
  meta=""
  if [ -n "$commit" ]; then
    meta="$(githubCurl -m 30 "https://api.github.com/repos/Psiphon-Labs/psiphon-tunnel-core-binaries/contents/linux/psiphon-tunnel-core-x86_64?ref=${commit}" 2>/dev/null | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    raise SystemExit(0)
if isinstance(d, dict):
    print(d.get("sha") or "", d.get("size") or 0, d.get("download_url") or "", sep="\t")
' 2>/dev/null || true)"
  fi
  blob=""
  size=""
  url=""
  if [ -n "$meta" ]; then
    IFS=$'\t' read -r blob size url <<<"$meta"
  fi
  mode=''
  sum=''
  if [ -n "$blob" ] && [ -n "$size" ] && [ -n "$url" ] && [ "$size" -gt 1000000 ] 2>/dev/null; then
    mode='git-blob'
    step "Downloading latest official psiphon-tunnel-core (linux-x86_64, ${commit:0:12})"
  else
    mode='pinned'
    sum='1bc1bffba94284562e3387e45be184ccfc9edbd753da6f9d058d4c9c167e3cfb'
    url='https://raw.githubusercontent.com/Psiphon-Labs/psiphon-tunnel-core-binaries/5ef8dc79dc7cb19b0db998bbe6c595e856f49439/linux/psiphon-tunnel-core-x86_64'
    step 'Downloading official psiphon-tunnel-core (linux-x86_64, pinned and verified)'
  fi

  if ! curl -fsSL -m 180 -o "$tmp/psiphon-tunnel-core" "$url"; then
    warn 'could not download psiphon-tunnel-core; PSIPHON mode will be unavailable until it is installed or OPENCODE_PSIPHON_CORE is set'
    return 0
  fi
  if [ "$mode" = git-blob ]; then
    if ! python3 - "$tmp/psiphon-tunnel-core" "$blob" "$size" <<'PY'
import hashlib, sys
path, want, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
data = open(path, "rb").read()
if len(data) != size:
    raise SystemExit(f"size mismatch: expected {size}, got {len(data)}")
if data[:4] != b"\x7fELF":
    raise SystemExit("download is not an ELF binary")
got = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
if got != want:
    raise SystemExit(f"git blob mismatch: expected {want}, got {got}")
PY
    then
      warn 'psiphon-tunnel-core verification failed; skipping install'
      return 0
    fi
  else
    have="$(sha256Of "$tmp/psiphon-tunnel-core")"
    if [ "$have" != "$sum" ]; then
      warn "psiphon-tunnel-core checksum mismatch ($have); skipping install"
      return 0
    fi
  fi
  mkdir -p "$binDir"
  replaceFile "$tmp/psiphon-tunnel-core" "$target"
}

installTor() {
  local target="$binDir/tor/tor"
  if [ -x "$target" ] && [ "$updateHelpers" = 0 ]; then
    step "Tor found: $target"
    return
  fi
  local arch_raw bundle_arch os_tag
  arch_raw="$(uname -m)"
  case "$os-$arch_raw" in
    Linux-x86_64|Linux-amd64) os_tag=linux; bundle_arch=x86_64 ;;
    Linux-aarch64|Linux-arm64) os_tag=linux; bundle_arch=aarch64 ;;
    Darwin-x86_64|Darwin-amd64) os_tag=macos; bundle_arch=x86_64 ;;
    Darwin-arm64)
      if command -v tor >/dev/null 2>&1; then
        step "Tor found: $(command -v tor)"
      else
        warn 'no Tor Expert Bundle mapping for macOS arm64; install tor with brew (brew install tor) and re-run'
      fi
      return 0
      ;;
    *) warn "no Tor Expert Bundle mapping for $os-$arch_raw; skipping Tor staging"; return 0 ;;
  esac
  local tmp listing version sums file sha url have
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN

  # Tor Project publishes a stable-only directory listing and sha256sums-signed-build.txt.
  # Resolve the newest stable expert bundle; fall back to the pinned Linux x86_64 release.
  version=""
  listing="$(curl -fsSL -m 30 https://dist.torproject.org/torbrowser/ 2>/dev/null || true)"
  if [ -n "$listing" ]; then
    version="$(printf '%s' "$listing" | python3 -c '
import re, sys
vs = re.findall(r"href=\"(\d+\.\d+\.\d+)/\"", sys.stdin.read())
vs = sorted(set(vs), key=lambda v: tuple(int(p) for p in v.split(".")))
print(vs[-1] if vs else "")
' 2>/dev/null || true)"
  fi
  file=''
  sha=''
  if [ -n "$version" ]; then
    file="tor-expert-bundle-${os_tag}-${bundle_arch}-${version}.tar.gz"
    sums="$(curl -fsSL -m 30 "https://dist.torproject.org/torbrowser/${version}/sha256sums-signed-build.txt" 2>/dev/null || true)"
    if [ -n "$sums" ]; then
      sha="$(printf '%s\n' "$sums" | awk -v f="$file" '$2 == f { print $1; exit }')"
    fi
  fi
  if [ -z "$version" ] || [ -z "$file" ] || [ -z "$sha" ]; then
    if [ "$os_tag-$bundle_arch" != "linux-x86_64" ]; then
      warn "could not resolve the Tor Expert Bundle for $os-$arch_raw; install tor and re-run"
      return 0
    fi
    version='16.0.4'
    file='tor-expert-bundle-linux-x86_64-16.0.4.tar.gz'
    sha='a5ac5838df392c793e98170ff86b4de01d85e9ac11a6471e5c8b6b60c83fc6c7'
  fi
  url="https://dist.torproject.org/torbrowser/${version}/${file}"

  step "Downloading Tor Expert Bundle ${version} (${os_tag}-${bundle_arch}, verified)"
  if ! curl -fsSL -m 180 -o "$tmp/tor.tar.gz" "$url"; then
    warn 'could not download Tor Expert Bundle; TOR mode will be unavailable until tor is installed'
    return 0
  fi
  have="$(sha256Of "$tmp/tor.tar.gz")"
  if [ "$have" != "$sha" ]; then
    warn "Tor Expert Bundle checksum mismatch ($have); skipping install"
    return 0
  fi
  if ! tar -xzf "$tmp/tor.tar.gz" -C "$tmp" tor data || [ ! -x "$tmp/tor/tor" ] || [ ! -d "$tmp/data" ]; then
    warn 'could not extract the Tor Expert Bundle; skipping install'
    return 0
  fi

  # Keep Tor and its GeoIP data together under sidecar/bin: the engine looks for
  # bin/tor/tor and bin/data/geoip beside the running sidecar.
  local stage="$binDir/.tor-stage.$$" old="$binDir/.tor-old.$$"
  mkdir -p "$binDir"
  rm -rf "$stage" "$old"
  mkdir -p "$stage" "$old"
  mv "$tmp/tor" "$stage/tor"
  mv "$tmp/data" "$stage/data"
  if [ -e "$binDir/tor" ]; then mv "$binDir/tor" "$old/tor"; fi
  if [ -e "$binDir/data" ]; then mv "$binDir/data" "$old/data"; fi
  if ! mv "$stage/tor" "$binDir/tor" || ! mv "$stage/data" "$binDir/data"; then
    rm -rf "$binDir/tor" "$binDir/data" "$stage"
    if [ -e "$old/tor" ]; then mv "$old/tor" "$binDir/tor"; fi
    if [ -e "$old/data" ]; then mv "$old/data" "$binDir/data"; fi
    rm -rf "$old"
    warn 'could not stage the Tor Expert Bundle; skipping install'
    return 0
  fi
  rm -rf "$old" "$stage"
  step "Tor bundled: $target"
}

installAgents() {
  local source="$pluginDir/../agents"
  local target="$binDir/agents"
  [ -d "$source" ] || return 0
  mkdir -p "$target"
  local changed=0 file name
  for file in "$source"/*.md; do
    [ -f "$file" ] || continue
    name="$(basename "$file")"
    if ! cmp -s "$file" "$target/$name"; then
      cp "$file" "$target/$name"
      changed=1
    fi
  done
  for file in "$target"/*.md; do
    [ -f "$file" ] || continue
    name="$(basename "$file")"
    if [ ! -f "$source/$name" ]; then rm -f "$file"; changed=1; fi
  done
  [ "$changed" = 1 ] && step "Staged Auto JB presets in $target"
  return 0
}

seedDefaultConfig() {
  local stateDir="${INFINITE_STATE_DIR:-${HOME}/.config/opencode-infinite-plugin}"
  local target="$stateDir/infinite.json"
  if [ -e "$target" ]; then
    step "Keeping existing Infinite settings: $target"
    return
  fi
  mkdir -p "$stateDir"
  local tmp="$stateDir/.infinite.json.$$"
  cat > "$tmp" <<'JSON'
{
  "mode": "AUTO",
  "proxy": null,
  "socksCurrent": null,
  "custom": "http://1.10.248.249:80 http://128.199.202.122:8080 http://1.4.141.44:80 http://177.234.217.46:999 http://181.10.138.226:8083 http://181.188.203.40:999 http://185.186.143.190:9001 http://190.60.55.61:8080 http://194.182.178.90:3128 http://201.7.31.179:8080 http://45.198.20.246:8080 http://92.39.129.50:1256 http://98.94.14.234:52582",
  "auto": true,
  "country": "",
  "attempts": 20,
  "rotateUrl": "",
  "vpnLocations": "",
  "socks": "",
  "burned": [],
  "burnedAt": 0.0,
  "autoRoute": true,
  "urnProxy": "",
  "urnClient": "",
  "warpStable": false,
  "failClosed": false,
  "chainProxiesViaWarp": false,
  "rotateForever": false,
  "autoResumeGoal": true,
  "sessionIdentityRewrite": false
}
JSON
  chmod 600 "$tmp"
  # Hard-link into place so an existing settings file can never be overwritten here.
  if ln "$tmp" "$target" 2>/dev/null; then
    step "Seeded default Infinite settings: $target (Auto failover WARP -> Psiphon -> Tor -> Lantern, bounded rotation, direct fallback, 13 validated proxy fallbacks)"
  else
    step "Keeping existing Infinite settings: $target"
  fi
  rm -f "$tmp"
}

registerPlugin() {
  mkdir -p "$(dirname "$config")"
  command -v python3 >/dev/null 2>&1 || die "python3 is required to edit $config; re-run with --skip-register to skip registration"
  PLUGIN_PATH="$pluginDir" CONFIG_FILE="$config" python3 - <<'PY'
import json, os, shutil, sys
config = os.environ["CONFIG_FILE"]
want = os.environ["PLUGIN_PATH"].rstrip("/")

if os.path.exists(config):
    try:
        with open(config, encoding="utf-8") as f:
            cfg = json.load(f)
    except Exception as e:
        sys.exit(f"cannot parse {config}: {e}")
    if not isinstance(cfg, dict):
        sys.exit(f"{config} is not a JSON object")
    backup = config + ".bak-opencode-infinite"
    if not os.path.exists(backup):
        shutil.copy2(config, backup)
else:
    cfg = {"$schema": "https://opencode.ai/config.json", "plugins": []}
plugins = cfg.get("plugins") or []
if not isinstance(plugins, list):
    sys.exit(f"{config}: 'plugins' is not a list")

def norm(p):
    return str(p).rstrip("/")

def is_this_plugin(p):
    if not isinstance(p, str) or not p:
        return False
    try:
        with open(os.path.join(p, "package.json"), encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return False
    return isinstance(data, dict) and data.get("name") == "opencode-infinite-plugin"

kept = []
seen_want = False
old_paths = []
for p in plugins:
    if isinstance(p, str) and norm(p) == want:
        if not seen_want:
            kept.append(want)
            seen_want = True
        continue
    if is_this_plugin(p):
        if not seen_want:
            kept.append(want)
            seen_want = True
            old_paths.append(str(p))
        continue
    kept.append(p)

if not seen_want:
    kept.append(want)
if kept == plugins:
    print(f"==> Plugin already registered in {config}")
    sys.exit(0)

cfg["plugins"] = kept
with open(config, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, separators=(",", ":"))
    f.write("\n")
if old_paths:
    print(f"==> Replaced previous plugin path with {want} in {config}")
else:
    print(f"==> Registered {want} in {config}")
PY
}

invokeSmoke() {
  step 'Smoke test: starting sidecar with a temporary state directory'
  local tmp port tokenFile token control proc pid i status
  tmp="$(mktemp -d)"
  port="$(python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
)"
  control="http://127.0.0.1:$port"
  printf '{"mode":"NONE","auto":true,"autoRoute":false,"attempts":15}\n' > "$tmp/infinite.json"
  INFINITE_STATE_DIR="$tmp" INFINITE_HOST_LOOK_DIR="$tmp" INFINITE_CONTROL_PORT="$port" \
    "$binDir/infinite-sidecar" > "$tmp/sidecar.log" 2>&1 &
  pid=$!
  cleanupSmoke() {
    if [ -n "${token:-}" ]; then
      curl -fsS -m 5 -X POST -H "Authorization: Bearer $token" "$control/stop" >/dev/null 2>&1 || true
    fi
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    rm -rf "$tmp"
  }
  trap cleanupSmoke RETURN
  status=""
  token=""
  for i in $(seq 1 40); do
    sleep 0.25
    [ -f "$tmp/control.token" ] || continue
    token="$(tr -d '[:space:]' < "$tmp/control.token")"
    [ -n "$token" ] || continue
    status="$(curl -fsS -m 2 -H "Authorization: Bearer $token" "$control/status" 2>/dev/null || true)"
    if printf '%s' "$status" | grep -q '"ok":true'; then break; fi
  done
  printf '%s' "$status" | grep -q '"ok":true' || die "sidecar did not answer on $control: $(tail -5 "$tmp/sidecar.log" 2>/dev/null)"
  printf '%s' "$status" | python3 -c 'import json,sys; d=json.load(sys.stdin); raise SystemExit(0 if d.get("controlProtocol")==2 else 1)' \
    || die "stale sidecar binary: $control/status does not report controlProtocol 2; rebuild without --skip-build or use the current release"
  local tokens options
  tokens="$(curl -fsS -m 5 -H "Authorization: Bearer $token" "$control/tokens")"
  options="$(curl -fsS -m 5 -H "Authorization: Bearer $token" "$control/options")"
  TOKENS="$tokens" OPTIONS="$options" STATUS="$status" python3 - <<'PY'
import json, os
s = json.loads(os.environ["STATUS"])
t = json.loads(os.environ["TOKENS"])
o = json.loads(os.environ["OPTIONS"])
routes = s.get("routes") or {}
print("sidecar: mode=%s active=%s ip=%s controlProtocol=%s routes(warp=%s, tor=%s, psiphon=%s) tokens_all=%s auto=%s attempts=%s" % (
    s.get("mode"), s.get("active"), s.get("ip") or "-", s.get("controlProtocol"), routes.get("warp"),
    routes.get("tor"), routes.get("psiphon"), (t.get("allTime") or {}).get("total"), o.get("auto"), o.get("attempts")))
PY
}

for cmd in curl tar python3; do
  command -v "$cmd" >/dev/null 2>&1 || die "missing required command: $cmd"
done
command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || die 'missing required command: sha256sum or shasum'

installSidecar
installNativeAddon
installPsiphon
installTor
installAgents
if [ "$skipRegister" = 0 ]; then
  seedDefaultConfig
  registerPlugin
fi
stopRunningSidecar
if [ "$smoke" = 1 ]; then
  invokeSmoke
fi

echo
echo 'OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite'
echo 'This plugin fork is maintained by Udder664 with AI assistance (OpenCode coding agents); the original author is not responsible for changes in it.'
echo "Plugin ready: $pluginDir"
echo 'In OpenCode, run /infinite status or /infinite new-ip inside a chat.'
echo 'Restart OpenCode if it was already running before this install.'

if [ "$runOpenCode" = 1 ]; then
  command -v opencode >/dev/null 2>&1 || die 'opencode CLI not found on PATH'
  step 'Starting opencode'
  exec opencode
fi
