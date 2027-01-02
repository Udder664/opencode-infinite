#!/usr/bin/env bash
# One-command Linux x64 / macOS installer for an OpenCode Infinite plugin release.
#
# OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite
# This plugin fork is maintained by Udder664 with AI assistance (OpenCode coding agents); the
# original author is not responsible for changes made in this fork.
#
#   1. resolves the latest plugin-v* GitHub release (or --version, or a local --archive),
#   2. downloads opencode-infinite-plugin-<version>-linux-x64.tar.gz (Linux) or
#      opencode-infinite-plugin-<version>-macos.tar.gz (macOS) and verifies its SHA-256,
#   3. installs OpenCode with its official installer when it is not already available,
#   4. extracts the plugin into ~/.local/share/opencode-infinite-plugin, keeping downloaded
#      helper binaries across upgrades,
#   5. runs plugin/install.sh (--skip-build on Linux; builds with cargo on macOS), which
#      stages Tor and Psiphon (Linux) from their official sources when missing, seeds the
#      default Infinite settings and registers the plugin in ~/.config/opencode/opencode.json.
#      WARP is built into the sidecar; no wireproxy binary is needed.
#
# Usage:
#   bash install-release.sh [--version X.Y.Z] [--dir PATH] [--run] [--smoke] [--skip-register]
#                            [--skip-opencode] [--update-helpers] [--archive FILE] [--checksum FILE]
#   bash install-release.sh --uninstall [--purge]
#
# Environment:
#   OPENCODE_INFINITE_REPO=owner/repo   GitHub repository (default Udder664/opencode-infinite)
#   GITHUB_TOKEN / GH_TOKEN             optional token for a private repository or API rate limits
#   OPENCODE_INSTALL_URL                override the official OpenCode installer URL
set -euo pipefail

repo="${OPENCODE_INFINITE_REPO:-Udder664/opencode-infinite}"
version=""
installDir="${XDG_DATA_HOME:-$HOME/.local/share}/opencode-infinite-plugin"
archivePath=""
checksumPath=""
runOpenCode=0
smoke=0
skipRegister=0
skipOpenCode=0
updateHelpers=0
uninstall=0
purge=0

usage() {
  cat <<'EOF'
One-command Linux x64 / macOS installer for an OpenCode Infinite plugin release.

OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite
This plugin fork is maintained by Udder664 with AI assistance (OpenCode coding agents); the original author is not responsible for changes in this fork.

Usage:
  bash install-release.sh [--version X.Y.Z] [--dir PATH] [--run] [--smoke] [--skip-register]
                          [--skip-opencode] [--update-helpers] [--archive FILE] [--checksum FILE]
  bash install-release.sh --uninstall [--purge]

With --uninstall, stops the sidecar, removes the plugin entry from opencode.json and deletes
--dir (default ~/.local/share/opencode-infinite-plugin). --purge also removes plugin state and
AGENTS.md data.

Environment:
  OPENCODE_INFINITE_REPO=owner/repo   GitHub repository (default Udder664/opencode-infinite)
  GITHUB_TOKEN / GH_TOKEN             optional token for a private repository or API rate limits
  OPENCODE_INSTALL_URL                override the official OpenCode installer URL
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --version)
      [ "$#" -ge 2 ] || { echo "error: --version needs a value" >&2; exit 2; }
      version="$2"
      shift 2
      ;;
    --dir)
      [ "$#" -ge 2 ] || { echo "error: --dir needs a value" >&2; exit 2; }
      installDir="$2"
      shift 2
      ;;
    --archive)
      [ "$#" -ge 2 ] || { echo "error: --archive needs a value" >&2; exit 2; }
      archivePath="$2"
      shift 2
      ;;
    --checksum)
      [ "$#" -ge 2 ] || { echo "error: --checksum needs a value" >&2; exit 2; }
      checksumPath="$2"
      shift 2
      ;;
    --run) runOpenCode=1; shift ;;
    --smoke) smoke=1; shift ;;
    --skip-register) skipRegister=1; shift ;;
    --skip-opencode) skipOpenCode=1; shift ;;
    --update-helpers) updateHelpers=1; shift ;;
    --uninstall) uninstall=1; shift ;;
    --purge) purge=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
done

step() { printf '\033[36m==> %s\033[0m\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

if [ "$purge" = 1 ] && [ "$uninstall" = 0 ]; then
  die '--purge needs --uninstall'
fi

if [ "$uninstall" = 1 ]; then
  command -v python3 >/dev/null 2>&1 || die 'missing required command: python3'
  configFile="${OPENCODE_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode/opencode.json}"
  stateDir="${INFINITE_STATE_DIR:-${HOME}/.config/opencode-infinite-plugin}"
  opencodeDataDir="${XDG_DATA_HOME:-$HOME/.local/share}/opencode"
  purged=0

  python3 - <<'PY'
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
if pids:
    print("==> Stopped running sidecar (pid: %s)" % " ".join(str(pid) for pid in pids))
PY

  CONFIG_FILE="$configFile" INSTALL_ROOT="$installDir" python3 - <<'PY'
import json, os, shutil, sys

config = os.environ["CONFIG_FILE"]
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
    if path == install_real or path.startswith(install_real + os.sep):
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

  if [ -n "$installDir" ] && [ "$installDir" != "/" ] && [ "$installDir" != "$HOME" ] && [ -e "$installDir" ]; then
    rm -rf -- "$installDir"
    step "Removed installed plugin folder: $installDir"
  else
    warn "installed plugin folder not found: $installDir"
  fi

  # Clear transient engine state (pending resumes, WARP profiles/cooldowns, limit events) so a
  # reinstall starts clean; keep infinite.json and the credential vault unless --purge is passed.
  if [ -n "$stateDir" ] && [ "$stateDir" != "/" ] && [ "$stateDir" != "$HOME" ] && [ -d "$stateDir" ]; then
    transient=""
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

  echo
  echo 'OpenCode Infinite plugin uninstalled. Restart OpenCode to unload it.'
  exit 0
fi

os="$(uname -s)"
arch_raw="$(uname -m)"
case "$os-$arch_raw" in
  Linux-x86_64|Linux-amd64) platform_tag="linux-x64" ;;
  Darwin-x86_64|Darwin-amd64|Darwin-arm64) platform_tag="macos" ;;
  Linux-aarch64|Linux-arm64) die "this release installer supports Linux x86_64 and macOS only (detected $os-$arch_raw)" ;;
  Darwin) platform_tag="macos" ;;
  *) die "this release installer supports Linux and macOS only (detected $os-$arch_raw)" ;;
esac
for cmd in curl tar python3; do
  command -v "$cmd" >/dev/null 2>&1 || die "missing required command: $cmd"
done
command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || die 'missing required command: sha256sum or shasum'

case "$version" in
  plugin-v*) version="${version#plugin-v}" ;;
  v*) version="${version#v}" ;;
esac

work="$(mktemp -d)"
stage=""
old=""
cleanup() {
  rm -rf "$work"
  if [ -n "$stage" ]; then rm -rf "$stage"; fi
  if [ -n "$old" ]; then rm -rf "$old"; fi
}
trap cleanup EXIT

githubToken="${GITHUB_TOKEN:-${GH_TOKEN:-}}"
apiCurl() {
  if [ -n "$githubToken" ]; then
    curl -fsSL -H "Accept: application/vnd.github+json" -H "Authorization: Bearer $githubToken" "$@"
  else
    curl -fsSL -H "Accept: application/vnd.github+json" "$@"
  fi
}
downloadAsset() {
  local browserUrl="$1" apiUrl="$2" dest="$3"
  if [ -n "$githubToken" ] && [ -n "$apiUrl" ]; then
    curl -fsSL -H "Authorization: Bearer $githubToken" -H "Accept: application/octet-stream" -o "$dest" "$apiUrl"
  else
    curl -fsSL -o "$dest" "$browserUrl"
  fi
}
verifySha256() {
  local archive="$1" checksum="$2" name expected actual
  name="$(basename "$archive")"
  expected="$(awk -v f="$name" '$2 == f || $2 == "*" f { print $1; exit }' "$checksum")"
  if [ -z "$expected" ]; then
    die "no checksum entry for $name in $checksum"
  fi
  if command -v sha256sum >/dev/null 2>&1; then actual="$(sha256sum "$archive" | awk '{ print $1 }')"; else actual="$(shasum -a 256 "$archive" | awk '{ print $1 }')"; fi
  if [ "$actual" != "$expected" ]; then
    die "checksum mismatch for $name: expected $expected, got $actual"
  fi
}

archiveName=""
archiveBrowserUrl=""
archiveApiUrl=""
checksumName=""
checksumBrowserUrl=""
checksumApiUrl=""

if [ -n "$archivePath" ]; then
  [ -f "$archivePath" ] || die "archive not found: $archivePath"
  archivePath="$(cd "$(dirname "$archivePath")" && pwd)/$(basename "$archivePath")"
  archiveName="$(basename "$archivePath")"
  if [ -n "$checksumPath" ]; then
    [ -f "$checksumPath" ] || die "checksum file not found: $checksumPath"
    checksumPath="$(cd "$(dirname "$checksumPath")" && pwd)/$(basename "$checksumPath")"
  fi
  step "Using local archive: $archivePath"
else
  if [ -n "$version" ]; then
    step "Resolving plugin v${version} from github.com/${repo}"
  else
    step "Resolving the latest plugin-v* release from github.com/${repo}"
  fi
  releases="$work/releases.json"
  if ! apiCurl -m 60 -o "$releases" "https://api.github.com/repos/${repo}/releases?per_page=100"; then
    die "could not query GitHub releases for ${repo}. Check the repository name and network (for a private repository set GITHUB_TOKEN or GH_TOKEN)."
  fi
  info="$(python3 - "$releases" "$version" "$platform_tag" <<'PY'
import json, sys
path, wanted, platform_tag = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    releases = json.load(open(path, encoding="utf-8"))
except Exception as e:
    print(f"ERR\tinvalid GitHub releases response: {e}")
    raise SystemExit(0)
if not isinstance(releases, list):
    print("ERR\tGitHub releases response is not a list")
    raise SystemExit(0)
release = None
for item in releases:
    if item.get("draft"):
        continue
    tag = item.get("tag_name") or ""
    if not tag.startswith("plugin-v"):
        continue
    if wanted and tag != "plugin-v" + wanted:
        continue
    if not wanted and item.get("prerelease"):
        continue
    release = item
    break
if release is None:
    print("ERR\tno matching plugin-v* release was found")
    raise SystemExit(0)
tag = release.get("tag_name") or ""
ver = tag[len("plugin-v"):]
archive = f"opencode-infinite-plugin-{ver}-{platform_tag}.tar.gz"
assets = release.get("assets") or []
by_name = {a.get("name"): a for a in assets if isinstance(a, dict)}
tar = by_name.get(archive)
sha = by_name.get(archive + ".sha256")
if not tar or not sha:
    print(f"ERR\t{tag} does not publish {archive} and {archive}.sha256")
    raise SystemExit(0)
print("\t".join([
    ver,
    archive,
    tar.get("browser_download_url") or "",
    tar.get("url") or "",
    archive + ".sha256",
    sha.get("browser_download_url") or "",
    sha.get("url") or "",
]))
PY
)"
  case "$info" in
    ERR$'\t'*) die "${info#ERR$'\t'}" ;;
    "") die "could not resolve a plugin-v* release" ;;
  esac
  IFS=$'\t' read -r version archiveName archiveBrowserUrl archiveApiUrl checksumName checksumBrowserUrl checksumApiUrl <<<"$info"
  [ -n "$version" ] && [ -n "$archiveBrowserUrl" ] && [ -n "$checksumBrowserUrl" ] || die "release asset metadata is incomplete"

  step "Downloading ${archiveName}"
  mkdir -p "$work/release"
  archivePath="$work/release/$archiveName"
  checksumPath="$work/release/$checksumName"
  if ! downloadAsset "$archiveBrowserUrl" "$archiveApiUrl" "$archivePath"; then
    die "could not download ${archiveName}"
  fi
  if ! downloadAsset "$checksumBrowserUrl" "$checksumApiUrl" "$checksumPath"; then
    die "could not download ${checksumName}"
  fi
fi

if [ -n "$checksumPath" ]; then
  verifySha256 "$archivePath" "$checksumPath"
  step "SHA-256 verified: $archiveName"
else
  warn 'installing a local archive without --checksum; integrity was not verified'
fi

OPENCODE_BIN=""
findOpenCode() {
  local found
  found="$(command -v opencode 2>/dev/null || true)"
  if [ -n "$found" ] && [ -x "$found" ]; then
    OPENCODE_BIN="$found"
    return 0
  fi
  if [ -x "$HOME/.opencode/bin/opencode" ]; then
    OPENCODE_BIN="$HOME/.opencode/bin/opencode"
    export PATH="$HOME/.opencode/bin:$PATH"
    return 0
  fi
  return 1
}
installOpenCode() {
  if findOpenCode; then
    step "OpenCode found: $OPENCODE_BIN"
    return
  fi
  if [ "$skipOpenCode" = 1 ]; then
    warn 'OpenCode was not found; skipping its installation (--skip-opencode)'
    return
  fi
  step 'OpenCode not found; installing it with the official installer'
  local url="${OPENCODE_INSTALL_URL:-https://opencode.ai/install}"
  local script="$work/opencode-install.sh"
  if ! curl -fsSL -m 120 -o "$script" "$url"; then
    die "could not download the OpenCode installer from $url"
  fi
  if ! bash "$script"; then
    die 'the OpenCode installer failed'
  fi
  if ! findOpenCode; then
    die 'OpenCode was installed but its binary was not found on PATH or in ~/.opencode/bin'
  fi
  local installedVersion
  installedVersion="$("$OPENCODE_BIN" --version 2>/dev/null | head -1 || true)"
  step "OpenCode installed: ${OPENCODE_BIN}${installedVersion:+ ($installedVersion)}"
}

installOpenCode

parent="$(dirname "$installDir")"
base="$(basename "$installDir")"
mkdir -p "$parent"
stage="$parent/.${base}.new.$$"
old="$parent/.${base}.old.$$"
rm -rf "$stage" "$old"
mkdir -p "$stage"
step "Extracting ${archiveName} to ${installDir}"
# The archive has one top-level directory; strip it so the layout is
# <installDir>/plugin, <installDir>/agents and <installDir>/LICENSE.
if ! tar -xzf "$archivePath" -C "$stage" --strip-components=1; then
  die 'could not extract the release archive'
fi
[ -f "$stage/plugin/install.sh" ] || die 'release archive is missing plugin/install.sh'
if [ "$platform_tag" = "linux-x64" ]; then
  [ -x "$stage/plugin/sidecar/bin/infinite-sidecar" ] || die 'release archive is missing the prebuilt infinite-sidecar'
fi

archiveVersion="$(python3 - "$stage/plugin/package.json" <<'PY'
import json, sys
try:
    print(json.load(open(sys.argv[1], encoding="utf-8")).get("version") or "")
except Exception:
    print("")
PY
)"
if [ -n "$version" ] && [ "$archiveVersion" != "$version" ]; then
  die "release archive version is '${archiveVersion}', expected '${version}'"
fi

# Keep helper binaries already downloaded by a previous install. The archive only carries
# the plugin sources, sidecar and DeepAI addon, so helpers are refreshed separately with
# --update-helpers instead of being bundled into every plugin release.
oldBin="$installDir/plugin/sidecar/bin"
newBin="$stage/plugin/sidecar/bin"
if [ -d "$oldBin" ]; then
  mkdir -p "$newBin"
  shopt -s nullglob
  for item in "$oldBin"/psiphon-tunnel-core "$oldBin"/tor "$oldBin"/data; do
    [ -e "$item" ] || continue
    cp -a "$item" "$newBin/"
  done
  shopt -u nullglob
fi

if [ -e "$installDir" ]; then
  if ! mv "$installDir" "$old"; then
    die "could not move the previous install aside: $installDir"
  fi
fi
if ! mv "$stage" "$installDir"; then
  if [ -n "$old" ] && [ -e "$old" ]; then mv "$old" "$installDir" || true; fi
  die "could not move the new release into $installDir"
fi
stage=""
rm -rf "$old"
old=""

if [ "$platform_tag" = "linux-x64" ]; then installArgs=(--skip-build); else installArgs=(); fi
if [ "$smoke" = 1 ]; then installArgs+=(--smoke); fi
if [ "$skipRegister" = 1 ]; then installArgs+=(--skip-register); fi
if [ "$updateHelpers" = 1 ]; then installArgs+=(--update-helpers); fi
if [ "$runOpenCode" = 1 ]; then installArgs+=(--run); fi

step "Running ${installDir}/plugin/install.sh"
bash "$installDir/plugin/install.sh" "${installArgs[@]}"

echo
echo 'OpenCode Infinite - original project by jeko (jeko1107): https://gitlab.com/jekooo/opencode-infinite'
echo 'This plugin fork is maintained by Udder664 with AI assistance (OpenCode coding agents); the original author is not responsible for changes in it.'
echo "Installation complete: $installDir"
echo 'Restart OpenCode if it was already running, then run /infinite status in a chat.'
