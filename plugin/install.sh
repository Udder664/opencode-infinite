#!/usr/bin/env bash
# Installs the OpenCode Infinite plugin from this folder on Linux:
#
#   1. builds the Rust sidecar into plugin/sidecar/bin (uses cargo),
#   2. builds the DeepAI native addon (deepai_machine_rs.node) with cargo when building,
#   3. stages wireproxy-linux-<arch> beside it (uses a prebuilt copy or downloads the pinned,
#      checksum-verified release), downloads the pinned, checksum-verified Psiphon Linux core
#      and checks that Tor is available,
#   4. stages the Auto JB presets from ../agents,
#   5. adds this plugin folder to the global opencode.json without touching any other setting,
#   6. with --run, starts `opencode`; with --smoke, checks the local sidecar control API first.
#
# Usage:
#   bash plugin/install.sh [--run] [--smoke] [--skip-build] [--skip-register]
set -euo pipefail

pluginDir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sidecarDir="$pluginDir/sidecar"
binDir="$sidecarDir/bin"
config="${OPENCODE_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode/opencode.json}"
runOpenCode=0
smoke=0
skipBuild=0
skipRegister=0

for arg in "$@"; do
  case "$arg" in
    --run) runOpenCode=1 ;;
    --smoke) smoke=1 ;;
    --skip-build) skipBuild=1 ;;
    --skip-register) skipRegister=1 ;;
    -h|--help)
      sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

step() { printf '\033[36m==> %s\033[0m\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

# Replace a binary in one rename so a running sidecar or helper keeps its old inode
# instead of failing with "Text file busy" while the installer upgrades it.
replaceFile() {
  local src="$1" dest="$2" mode="${3:-755}" tmp
  tmp="${dest}.new.$$"
  install -m "$mode" "$src" "$tmp"
  mv -f "$tmp" "$dest"
}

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

installWireproxy() {
  local target="$binDir/wireproxy-linux-$(engineArch)"
  if [ -x "$target" ]; then return; fi
  local found
  found="$(command -v wireproxy 2>/dev/null || true)"
  if [ -n "$found" ] && [ -x "$found" ]; then
    step "Copying wireproxy from $found"
    mkdir -p "$binDir"
    replaceFile "$found" "$target"
    return
  fi
  local a url sum tmp
  a="$(arch)"
  case "$a" in
    amd64) sum='e88c1d090740373fc606c1bafd81d9a5eadc642cce5667616e20e9d7a444f51c' ;;
    arm64) sum='370e00bd2167960d1ecd1c3c1439715bbaa94a0a110a2040468670c9af6021b6' ;;
  esac
  url="https://github.com/windtf/wireproxy/releases/download/v1.1.3/wireproxy_linux_${a}.tar.gz"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  step "Downloading wireproxy 1.1.3 (linux-$a, verified)"
  curl -fsSL -m 120 -o "$tmp/wireproxy.tar.gz" "$url"
  printf '%s  %s\n' "$sum" "$tmp/wireproxy.tar.gz" | sha256sum -c - >/dev/null
  tar -xzf "$tmp/wireproxy.tar.gz" -C "$tmp" wireproxy
  mkdir -p "$binDir"
  replaceFile "$tmp/wireproxy" "$target"
}

installPsiphon() {
  local target="$binDir/psiphon-tunnel-core"
  if [ -x "$target" ]; then
    step "Psiphon core found: $target"
    return
  fi
  if [ "$(arch)" != amd64 ]; then
    echo "warning: the pinned Psiphon Linux core is x86_64 only; PSIPHON mode will be unavailable on $(uname -m). Set OPENCODE_PSIPHON_CORE to use another core binary." >&2
    return
  fi
  local url sum tmp have
  sum='1bc1bffba94284562e3387e45be184ccfc9edbd753da6f9d058d4c9c167e3cfb'
  url='https://raw.githubusercontent.com/Psiphon-Labs/psiphon-tunnel-core-binaries/5ef8dc79dc7cb19b0db998bbe6c595e856f49439/linux/psiphon-tunnel-core-x86_64'
  mkdir -p "$binDir"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  step 'Downloading official psiphon-tunnel-core (linux-x86_64, pinned and verified)'
  if ! curl -fsSL -m 180 -o "$tmp/psiphon-tunnel-core" "$url"; then
    echo 'warning: could not download psiphon-tunnel-core; PSIPHON mode will be unavailable until you install it or set OPENCODE_PSIPHON_CORE.' >&2
    return
  fi
  have="$(sha256sum "$tmp/psiphon-tunnel-core" | awk '{print $1}')"
  if [ "$have" != "$sum" ]; then
    echo "warning: psiphon-tunnel-core checksum mismatch ($have); skipping install" >&2
    return
  fi
  replaceFile "$tmp/psiphon-tunnel-core" "$target"
}

installTor() {
  if command -v tor >/dev/null 2>&1 || [ -x /usr/sbin/tor ] || [ -x /usr/local/bin/tor ]; then
    step "Tor found: $(command -v tor || echo /usr/sbin/tor)"
    return
  fi
  if [ -x "$binDir/tor/tor" ]; then
    step "Tor found: $binDir/tor/tor"
    return
  fi
  echo 'warning: Tor was not found. The TOR mode will be unavailable until you install it (sudo apt install tor) or put a tor binary in plugin/sidecar/bin/tor/tor.' >&2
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

registerPlugin() {
  mkdir -p "$(dirname "$config")"
  if ! command -v python3 >/dev/null 2>&1; then
    die "python3 is required to edit $config; re-run with --skip-register to skip registration"
  fi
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
norm = lambda p: str(p).rstrip("/")
if any(isinstance(p, str) and norm(p) == want for p in plugins):
    print(f"==> Plugin already registered in {config}")
    sys.exit(0)
plugins.append(want)
cfg["plugins"] = plugins
with open(config, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, separators=(",", ":"))
    f.write("\n")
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
  local tokens options
  tokens="$(curl -fsS -m 5 -H "Authorization: Bearer $token" "$control/tokens")"
  options="$(curl -fsS -m 5 -H "Authorization: Bearer $token" "$control/options")"
  TOKENS="$tokens" OPTIONS="$options" STATUS="$status" python3 - <<'PY'
import json, os
s = json.loads(os.environ["STATUS"])
t = json.loads(os.environ["TOKENS"])
o = json.loads(os.environ["OPTIONS"])
print("sidecar: mode=%s active=%s ip=%s warp_tunnel=%s tor=%s psiphon=%s tokens_all=%s auto=%s attempts=%s" % (
    s.get("mode"), s.get("active"), s.get("ip") or "-", s.get("warp_direct"), s.get("tor"),
    (s.get("routes") or {}).get("psiphon"), (t.get("allTime") or {}).get("total"), o.get("auto"), o.get("attempts")))
PY
}

installSidecar
installNativeAddon
installWireproxy
installPsiphon
installTor
installAgents
[ "$skipRegister" = 1 ] || registerPlugin
[ "$smoke" = 1 ] && invokeSmoke

echo
echo "Plugin ready: $pluginDir"
echo 'In OpenCode, run /infinite status or /infinite new-ip inside a chat.'
echo 'Restart OpenCode if it was already running before this install.'

if [ "$runOpenCode" = 1 ]; then
  command -v opencode >/dev/null 2>&1 || die 'opencode CLI not found on PATH'
  step 'Starting opencode'
  exec opencode
fi
