import { Plugin } from "@opencode/plugin/tui"
import { createSignal, onCleanup } from "solid-js"
import { controlHeaders } from "./control"
import { panelLines, tokensText, type TokensPayload, type UsagePayloadLite } from "./panellines"
import {
  VERSION as PLUGIN_VERSION,
  checkForUpdate,
  fetchReleaseNotes,
  startUpdate,
  type UpdateCheck,
} from "./update"

const CONTROL = "http://127.0.0.1:18130"

type Options = {
  auto?: boolean
  country?: string
  attempts?: number
  rotateForever?: boolean
  autoResumeGoal?: boolean
  autoRoute?: boolean
  warpStable?: boolean
  failClosed?: boolean
  chainProxiesViaWarp?: boolean
  custom?: string
  socks?: string
  rotateUrl?: string
  vpnLocations?: string
}

type ProviderStatus = {
  ok?: boolean
  deepai?: boolean
  deepaiKey?: boolean
  deepaiKeyVaulted?: boolean
  omniroute?: boolean
  omnirouteKey?: boolean
  omnirouteKeyVaulted?: boolean
  omnirouteUrl?: string
  vaultService?: string
  message?: string
}

type PresetInfo = {
  id: string
  name: string
  length?: number
}

type AutoJbState = {
  ok?: boolean
  enabled?: boolean
  custom?: boolean
  active?: string
  content?: string
  default?: string
  max?: number
  maxPresets?: number
  file?: string
  localFolder?: string
  bundled?: PresetInfo[]
  presets?: PresetInfo[]
  message?: string
}

type Status = {
  ok: boolean
  mode: string
  active: string
  ip: string
  proxy: string | null
  rotating: boolean
  recovering: boolean
  burned: number
  blocked?: boolean
  warp: boolean
  tor: boolean
  routes?: {
    warp?: boolean
    tor?: boolean
    psiphon?: boolean
    lantern?: boolean
    mullvad?: boolean
    windscribe?: boolean
  }
  message?: string
  options?: Options
}

const MODES: {
  id: string
  label: string
  category: string
  footer: string
  tone: "on" | "off" | "info" | "warn"
  description: string
}[] = [
  { id: "AUTO", label: "Auto", category: "Automatic", footer: "recommended", tone: "on", description: "WARP, Psiphon, Tor and Lantern in order" },
  { id: "WARP", label: "WARP", category: "Tunnels", footer: "built-in", tone: "on", description: "Cloudflare WARP tunnel" },
  { id: "TOR", label: "Tor", category: "Tunnels", footer: "built-in", tone: "on", description: "Private Tor network" },
  { id: "PROXY", label: "Proxy", category: "Proxies", footer: "proxy list", tone: "info", description: "Your proxies or the free list" },
  { id: "SOCKS", label: "SOCKS5", category: "Proxies", footer: "socks list", tone: "info", description: "Your SOCKS5 servers" },
  { id: "MULLVAD", label: "Mullvad", category: "App switchers", footer: "app", tone: "info", description: "Mullvad app server switcher" },
  { id: "WINDSCRIBE", label: "Windscribe", category: "App switchers", footer: "app", tone: "info", description: "Windscribe server switcher" },
  { id: "PSIPHON", label: "Psiphon", category: "Networks", footer: "client", tone: "info", description: "Psiphon tunnel client" },
  { id: "LANTERN", label: "Lantern", category: "Networks", footer: "client", tone: "info", description: "Lantern network client" },
  { id: "URNETWORK", label: "URnetwork", category: "Networks", footer: "client", tone: "info", description: "Residential exits network" },
  { id: "NONE", label: "None", category: "Direct", footer: "no tunnel", tone: "off", description: "Direct connection, no proxy" },
]

type Look = {
  dialogOpacity?: number
  modalW?: number
  modalH?: number
  bgPath?: string
  bgOpacity?: number
  bgBlur?: number
  bgFit?: string
  bgPaused?: boolean
  accentColor?: string
  textColor?: string
  composerColor?: string
  composerOpacity?: number
  composerBorder?: string
  recoveryColor?: string
  recoveryOpacity?: number
  rainbowTarget?: string
  showAllModes?: boolean
  verboseStatus?: boolean
  winDictation?: boolean
}

type LookResponse = {
  ok?: boolean
  path?: string
  exists?: boolean
  look?: Look
  saved?: boolean
  message?: string
}

const DEFAULT_LOOK = {
  dialogOpacity: 95,
  modalW: 1120,
  modalH: 840,
  bgPath: "",
  bgOpacity: 78,
  bgBlur: 0,
  bgFit: "fill",
  bgPaused: false,
  accentColor: "",
  textColor: "",
  composerColor: "",
  composerOpacity: 100,
  composerBorder: "",
  recoveryColor: "",
  recoveryOpacity: 100,
  rainbowTarget: "text",
  showAllModes: false,
  verboseStatus: false,
  winDictation: false,
}

const BG_PATH_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|mp4|m4v|webm|mov)$/i

function isAbsoluteBackgroundPath(text: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(text) || text.startsWith("/") || text.startsWith("\\\\")
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function msLabel(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return "?"
  if (n < 1000) return `${Math.round(n)}ms`
  if (n < 60_000) return `${(n / 1000).toFixed(1)}s`
  return `${(n / 60_000).toFixed(1)}m`
}

function tokensText(t: Record<string, unknown>): string {
  const allTime = isRecord(t.allTime) ? t.allTime : {}
  const ipTokens = isRecord(t.ipTokens) ? t.ipTokens : {}
  const lines = [
    `tokens total=${String(allTime.total ?? 0)} input=${String(allTime.input ?? 0)} output=${String(allTime.output ?? 0)} reasoning=${String(allTime.reasoning ?? 0)}`,
    `ip=${String(t.ip ?? "")} ipTotal=${String(ipTokens.total ?? 0)} ipChanges=${String(t.ipCount ?? 0)}`,
    `openLimitEvents=${String(t.openLimitEvents ?? 0)} latestRecovery=${msLabel(t.latestRecoveryMs)} avgRecovery=${msLabel(t.avgRecoveryMs)}`,
  ]
  const perExit = Array.isArray(t.perExit) ? t.perExit : []
  if (perExit.length) {
    const rows = perExit.slice(0, 8).map((raw) => {
      const e = isRecord(raw) ? raw : {}
      const rate = Number(e.successRate)
      return `  ${String(e.ip ?? "?")} ok=${String(e.ok ?? 0)}/${String(e.total ?? 0)} rate=${Number.isFinite(rate) ? `${Math.round(rate * 100)}%` : "?"}`
    })
    lines.push("perExit:", ...rows)
  }
  const events = Array.isArray(t.limitEvents) ? t.limitEvents : []
  if (events.length) {
    const rows = events.slice(-5).reverse().map((raw) => {
      const e = isRecord(raw) ? raw : {}
      const state = e.recoveredAt
        ? `recovered in ${msLabel(e.recoveryMs)}${e.reason ? ` (${String(e.reason)})` : ""}`
        : "open"
      return `  ${String(e.kind ?? "limit")} ${new Date(Number(e.at) || 0).toISOString()} ${state}`
    })
    lines.push("recentLimitEvents:", ...rows)
  }
  return lines.join("\n")
}

async function request<T>(route: string, init?: RequestInit, timeoutMs = 1500): Promise<T | null> {
  try {
    let auth: Record<string, string>
    try {
      auth = controlHeaders()
    } catch {
      // the sidecar writes the token before it binds; no token means no sidecar yet
      return null
    }
    const headers = new Headers(init?.headers)
    for (const [key, value] of Object.entries(auth)) headers.set(key, value)
    const res = await fetch(`${CONTROL}${route}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    })
    let body: unknown = undefined
    try {
      body = await res.json()
    } catch {
      body = undefined
    }
    if (!isRecord(body)) return null
    if (body.ok === false) return body as T
    if (!res.ok && res.status >= 500) {
      return { ok: false, ...(typeof body.message === "string" ? { message: body.message } : {}) } as T
    }
    if (!res.ok) return null
    return body as T
  } catch {
    return null
  }
}

const getStatus = async (): Promise<Status | null> => {
  const res = await request<Status & { ok?: unknown }>("/status", undefined, 1200)
  if (!res || res.ok === false || typeof res.mode !== "string") return null
  return res
}
const post = <T = Record<string, unknown>>(route: string, timeoutMs = 300_000) =>
  request<T>(route, { method: "POST" }, timeoutMs)

function label(status: Status | null): string {
  if (!status) return "infinite: sidecar down"
  const engine = status.active && status.active !== status.mode ? `/${status.mode.toLowerCase()}` : ""
  const busy = status.rotating ? " rotating" : status.recovering ? " changing IP" : ""
  const exit = status.blocked ? "blocked" : status.ip || (status.active === "NONE" ? "direct" : "no exit")
  return `infinite ${status.mode}${engine} ${exit}${busy}`
}

function statusText(s: Status): string {
  const o = s.options || {}
  return [
    `mode: ${s.mode} (active route ${s.active || "NONE"})`,
    `exit: ${s.ip || "(none yet)"}`,
    `proxy: ${s.proxy ?? "(direct)"}`,
    `rotating: ${s.rotating ? "yes" : "no"} / recovering: ${s.recovering ? "yes" : "no"} / blocked: ${s.blocked ? "yes" : "no"}`,
    `spent exits: ${s.burned}`,
    `auto-rotate: ${o.auto === false ? "off" : "on"} / attempts: ${o.attempts ?? 15}`,
    `rotate until it works: ${o.rotateForever ? "on" : "off"} / auto-resume goal: ${o.autoResumeGoal ? "on" : "off"}`,
    `warp stable: ${o.warpStable ? "on" : "off"} / fail closed: ${o.failClosed ? "on" : "off"}`,
    `warp tunnel: ${s.warp ? "ready" : "not available"} / tor: ${s.tor ? "active" : "not active"} / auto route: ${o.autoRoute ? "on" : "off"}`,
    s.routes
      ? `installed: warp=${s.routes.warp ? "yes" : "no"} tor=${s.routes.tor ? "yes" : "no"} psiphon=${s.routes.psiphon ? "yes" : "no"} lantern=${s.routes.lantern ? "yes" : "no"} mullvad=${s.routes.mullvad ? "yes" : "no"} windscribe=${s.routes.windscribe ? "yes" : "no"}`
      : "",
    s.message ? `message: ${s.message}` : "",
  ]
    .filter(Boolean)
    .join("\n")
}

export default Plugin.define({
  id: "opencode.infinite.tui",
  async setup(context) {
    const [status, setStatus] = createSignal<Status | null>(null)
    const [totalTokens, setTotalTokens] = createSignal<number | undefined>(undefined)
    // Signed-manifest update state, cached in memory. Checked in the background at startup and
    // every 6h (same cadence as Desktop, gui/init.js) — never on the 4s status poll, and silent
    // on failure: a bad network or signature simply shows nothing.
    const [updateInfo, setUpdateInfo] = createSignal<UpdateCheck | null>(null)
    let updateChecking = false
    const refreshUpdate = async (force = false) => {
      if (updateChecking) return
      const cached = updateInfo()
      if (!force && cached) return
      updateChecking = true
      try {
        const res = await checkForUpdate(fetch, PLUGIN_VERSION)
        setUpdateInfo(res)
      } catch {
        // checkForUpdate already folds failures into { ok:false }; stay silent regardless.
      } finally {
        updateChecking = false
      }
    }
    void refreshUpdate(true)
    const updateTimer = setInterval(() => void refreshUpdate(true), 6 * 60 * 60 * 1000)
    onCleanup(() => clearInterval(updateTimer))

    const poll = async () => {
      setStatus(await getStatus())
      const t = await request<TokensPayload>("/tokens", undefined, 1200).catch(() => null)
      if (t && typeof t.allTime?.total === "number") setTotalTokens(t.allTime.total)
    }
    await poll()
    const timer = setInterval(() => void poll(), 4000)
    onCleanup(() => clearInterval(timer))

    context.ui.slot({
      append: "home.footer.status",
      render: () => <text fg={status() ? context.theme.text.base : context.theme.text.muted}>{label(status())}</text>,
    })

    // Right sidebar panel, inside the scroll area after Context/MCP (host slot
    // "sidebar.content", confirmed present in opencode v2.6.7). The old
    // "sidebar.footer" line was pinned outside the scroll box and got cut off
    // at the bottom of the screen, so it is gone.
    context.ui.slot({
      append: "sidebar.content",
      render: () => (
        <box flexDirection="column" paddingLeft={1} paddingRight={1} paddingTop={1} paddingBottom={1} gap={0}>
          <text fg={context.theme.text.base}>Infinite</text>
          {panelLines(status(), totalTokens(), updateInfo()?.ok && updateInfo()?.available ? { available: true, version: (updateInfo() as { version: string }).version } : null).map((line) => (
            <text fg={context.theme.text.muted}>{line}</text>
          ))}
        </box>
      ),
    })

    context.ui.slot({
      append: "session.composer.top",
      render: () => <text fg={status() ? context.theme.text.muted : context.theme.text.muted}>{label(status())}</text>,
    })

    const toast = (message: string, variant: "info" | "success" | "warning" | "error" = "info") =>
      context.ui.toast.show({ message, variant })

    // /infinite update and the palette command: re-check the signed manifest (or reuse the
    // background result), then offer Install only for a verified newer version. Release notes
    // are display-only; install authority always comes from the signed manifest (src/update.ts).
    const showUpdate = async () => {
      let res = updateInfo()
      if (!res || !res.ok) {
        res = await checkForUpdate(fetch, PLUGIN_VERSION)
        setUpdateInfo(res)
      }
      if (!res.ok) {
        await context.ui.dialog.alert({
          title: "Infinite: update",
          message: `Could not verify the signed update manifest (${res.error}).\n\nInstalled version: ${PLUGIN_VERSION}`,
        })
        return
      }
      if (!res.available) {
        await context.ui.dialog.alert({
          title: "Infinite: update",
          message: `Plugin is up to date (${PLUGIN_VERSION}).`,
        })
        return
      }
      const notes = await fetchReleaseNotes(fetch, res.version).catch(() => null)
      const notesText =
        notes && notes.ok
          ? `\n\n${notes.notes.name}${notes.notes.releasedAt ? ` (${notes.notes.releasedAt})` : ""}\n${notes.notes.description}`
          : ""
      const picked = await context.ui.dialog.select<string>({
        title: `Infinite: update ${res.version} available`,
        placeholder: `Installed ${PLUGIN_VERSION} · ${res.archiveName} (${(res.size / 1024 / 1024).toFixed(1)} MB)${notesText}`,
        options: [
          {
            title: `Install v${res.version}`,
            value: "install",
            description: "Download, verify SHA-256 against the signed manifest, then install. Restart OpenCode when it finishes.",
          },
          { title: "Not now", value: "cancel", description: "Keep the current version" },
        ],
      })
      if (picked !== "install") return
      try {
        startUpdate(res.version, res.sha256)
      } catch (error) {
        toast(`infinite: update failed to start (${error instanceof Error ? error.message : String(error)})`, "error")
        return
      }
      toast(`infinite: updating to v${res.version} in the background — restart OpenCode when it finishes`, "success")
    }

    const showStatus = async () => {
      const s = await getStatus()
      if (!s) {
        await context.ui.toast.show({ message: "infinite: sidecar is not running", variant: "error" })
        return
      }
      const tokens = await request<{ allTime?: { total: number }; ipTokens?: { total: number }; ip?: string }>("/tokens")
      const extra = tokens
        ? `\ntokens: total ${tokens.allTime?.total ?? 0} / IP ${tokens.ipTokens?.total ?? 0}${tokens.ip ? ` (${tokens.ip})` : ""}`
        : ""
      await context.ui.dialog.alert({ title: "OpenCode Infinite", message: `${statusText(s)}${extra}` })
    }

    const pickMode = async () => {
      const current = status()?.mode
      const picked = await selectMenu({
        title: "Infinite: connection mode",
        placeholder: "Pick a connection mode",
        current,
        options: MODES.map((m) =>
          menuOption({
            title: m.label,
            value: m.id,
            category: m.category,
            description: m.description,
            footer: m.footer,
            tone: m.tone,
          }),
        ),
      })
      if (!picked) return
      const res = await post<{ ok?: boolean; mode?: string; ip?: string; message?: string }>(
        `/mode?mode=${encodeURIComponent(picked)}`,
      )
      if (!res) {
        toast("infinite: sidecar did not answer", "error")
        return
      }
      toast(
        res.ok === false ? `infinite: ${res.message ?? "mode failed"}` : `infinite: ${res.mode ?? picked}${res.ip ? ` ${res.ip}` : ""}`,
        res.ok === false ? "error" : "success",
      )
      await poll()
    }

    const rotate = async () => {
      const res = await post<{ ok?: boolean; ip?: string; message?: string }>("/new-ip")
      if (!res) {
        toast("infinite: sidecar did not answer", "error")
        return
      }
      toast(res.ok ? `infinite: new exit ${res.ip ?? "(unknown)"} — ${res.message ?? ""}` : `infinite: ${res.message ?? "rotation failed"}`, res.ok ? "success" : "error")
      await poll()
    }

    const postJson = <T = Record<string, unknown>>(route: string, body: unknown, timeoutMs = 20_000) =>
      request<T>(
        route,
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
        timeoutMs,
      )

    const report = (res: { ok?: boolean; message?: string } | null, fallback: string): boolean => {
      if (!res) {
        toast("infinite: sidecar did not answer", "error")
        return false
      }
      if (res.ok === false) {
        toast(`infinite: ${res.message ?? "request failed"}`, "error")
        return false
      }
      toast(`infinite: ${res.message || fallback}`, "success")
      return true
    }

    const setOptions = async (patch: Record<string, unknown>): Promise<Options | null> => {
      const current = await request<Options & { ok?: boolean }>("/options")
      if (!current || current.ok === false) {
        toast("infinite: sidecar did not answer", "error")
        return null
      }
      const saved = await request<{ ok?: boolean; message?: string; options?: Options }>("/options", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...current, ...patch }),
      })
      if (!saved) {
        toast("infinite: sidecar did not answer", "error")
        return null
      }
      if (saved.ok === false) {
        toast(`infinite: ${saved.message ?? "save failed"}`, "error")
        return null
      }
      toast("infinite: options saved", "success")
      await poll()
      return saved.options ?? null
    }

    const onOff = (value: boolean) => (value ? "on" : "off")
    type Tone = "on" | "off" | "info" | "warn"
    const toneColor = (tone: Tone) => {
      if (tone === "on") return context.theme.text.feedback.success.base
      if (tone === "off") return context.theme.text.muted
      if (tone === "warn") return context.theme.text.feedback.warning.base
      return context.theme.hue.accent[300]
    }
    type MenuOption = {
      title: string
      value: string
      description?: string
      footer?: string
      category?: string
      disabled?: boolean
    }
    const TITLE_WIDTH = 24
    const clip = (text: string, max = 24) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
    // OpenCode's DialogSelect draws footerColor; the plugin type omits it, so keep it hidden from TS.
    const menuOption = (option: MenuOption & { tone?: Tone }): MenuOption => {
      const { tone, ...rest } = option
      const description = rest.description ? clip(rest.description, 30) : undefined
      return {
        ...rest,
        ...(description ? { title: rest.title.padEnd(TITLE_WIDTH), description } : {}),
        ...(rest.footer ? { footer: clip(rest.footer) } : {}),
        ...(tone ? { footerColor: toneColor(tone) } : {}),
      } as MenuOption
    }
    // Plugin dialogs open at medium width and reset it on every show; resize right after opening.
    const selectMenu = async (options: {
      title: string
      placeholder?: string
      current?: string
      options: MenuOption[]
    }): Promise<string | undefined> => {
      const pending = context.ui.dialog.select<string>(options)
      context.ui.dialog.set({ size: "large" })
      return pending
    }
    const toggleOption = (key: string, title: string, value: boolean, category?: string, description?: string) =>
      menuOption({ title, value: key, category, description, footer: onOff(value), tone: value ? "on" : "off" })
    const textOption = (
      key: string,
      title: string,
      value: string,
      category?: string,
      tone: Tone = "info",
      description?: string,
    ) => menuOption({ title, value: key, category, description, footer: value, tone })
    const countList = (value?: string) => (value ? value.split(/[\s,;]+/).filter(Boolean).length : 0)
    const keyShort = (has?: boolean, vaulted?: boolean): [string, Tone] =>
      vaulted ? ["in vault", "on"] : has ? ["in config", "warn"] : ["not set", "off"]
    const urlHost = (url?: string) => {
      if (!url) return "not set"
      try {
        return new URL(url).host || url
      } catch {
        return url
      }
    }

    const loadOptions = async () => {
      const current = await request<Options & { ok?: boolean }>("/options")
      if (!current || current.ok === false) {
        toast("infinite: sidecar did not answer", "error")
        return null
      }
      return current
    }

    const editRotationSettings = async () => {
      while (true) {
        const o = await loadOptions()
        if (!o) return
        const picked = await selectMenu({
          title: "Infinite: rotation & retries",
          placeholder: "Pick a setting to change",
          options: [
            toggleOption("auto", "Auto-rotate", o.auto !== false, "Automation", "Rotate when the free limit is hit"),
            toggleOption("autoRoute", "Auto route", o.autoRoute === true, "Automation", "Route each request automatically"),
            textOption("attempts", "Attempts per rotation", String(o.attempts ?? 15), "Retries", "info", "Tries before giving up"),
            toggleOption("rotateForever", "Rotate until it works", o.rotateForever === true, "Retries", "Keep trying until an exit works"),
            toggleOption("autoResumeGoal", "Auto-resume goal", o.autoResumeGoal === true, "Retries", "Resume the goal after rotating"),
            menuOption({ title: "Back", value: "back", description: "Return to settings" }),
          ],
        })
        if (!picked || picked === "back") return

        if (picked === "attempts") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: attempts per rotation",
            description: "Whole number from 15 to 50.",
            placeholder: "15",
            value: String(o.attempts ?? 15),
          })
          if (raw === undefined) continue
          const n = Number(raw.trim())
          if (!Number.isInteger(n) || n < 15 || n > 50) {
            toast("infinite: attempts must be a whole number from 15 to 50", "error")
            continue
          }
          await setOptions({ attempts: n })
          continue
        }

        if (picked === "auto" && o.auto !== false) {
          const off = await context.ui.dialog.confirm({
            title: "Infinite: auto-rotate",
            message: "Turn auto-rotate off? The plugin will stop rotating and retrying when the free limit is reached.",
            label: { confirm: "Turn off", cancel: "Keep on" },
          })
          if (off !== true) continue
          await setOptions({ auto: false })
          continue
        }

        const toggles: Record<string, boolean> = {
          auto: o.auto !== false,
          autoRoute: o.autoRoute === true,
          rotateForever: o.rotateForever === true,
          autoResumeGoal: o.autoResumeGoal === true,
        }
        if (picked in toggles) await setOptions({ [picked]: !toggles[picked] })
      }
    }

    const editWarpSettings = async () => {
      while (true) {
        const o = await loadOptions()
        if (!o) return
        const picked = await selectMenu({
          title: "Infinite: WARP & hardening",
          placeholder: "Pick a setting to change",
          options: [
            textOption("warpEngine", "WARP engine", o.warpEngine ?? "auto", "Engine", "info", "Tunnel engine to use with WARP"),
            toggleOption("warpStable", "WARP stable mode", o.warpStable === true, "Engine", "Prefer stable WARP endpoints"),
            toggleOption("failClosed", "Fail closed", o.failClosed === true, "Safety", "Block traffic if every route fails"),
            toggleOption("chainProxiesViaWarp", "Chain proxies via WARP", o.chainProxiesViaWarp === true, "Safety", "Send proxies through WARP"),
            menuOption({ title: "Back", value: "back", description: "Return to settings" }),
          ],
        })
        if (!picked || picked === "back") return

        if (picked === "warpEngine") {
          const engine = await selectMenu({
            title: "Infinite: WARP engine",
            placeholder: "Pick the WARP engine",
            current: o.warpEngine ?? "auto",
            options: [
              menuOption({ title: "Auto", value: "auto", description: "Pick the best engine", footer: "default", tone: "info" }),
              menuOption({ title: "Built-in tunnel", value: "builtin", description: "Built-in WARP tunnel inside the sidecar", footer: "builtin", tone: "info" }),
              menuOption({ title: "WARP client", value: "client", description: "Use the desktop WARP app", footer: "desktop app", tone: "info" }),
            ],
          })
          if (engine) await setOptions({ warpEngine: engine })
          continue
        }

        if (picked === "failClosed" && o.failClosed !== true) {
          const ok = await context.ui.dialog.confirm({
            title: "Infinite: fail closed",
            message: "With fail closed on, traffic is blocked instead of using a direct connection when every route fails. Continue?",
            label: { confirm: "Turn on", cancel: "Cancel" },
          })
          if (ok !== true) continue
          await setOptions({ failClosed: true })
          continue
        }

        const toggles: Record<string, boolean> = {
          warpStable: o.warpStable === true,
          failClosed: o.failClosed === true,
          chainProxiesViaWarp: o.chainProxiesViaWarp === true,
        }
        if (picked in toggles) await setOptions({ [picked]: !toggles[picked] })
      }
    }

    const editRouteSettings = async () => {
      while (true) {
        const o = await loadOptions()
        if (!o) return
        const proxies = countList(o.custom)
        const socks = countList(o.socks)
        const picked = await selectMenu({
          title: "Infinite: proxies & routes",
          placeholder: "Pick a setting to change",
          options: [
            textOption("country", "Exit country", o.country || "any", "Location", o.country ? "info" : "off", "Preferred two-letter country code"),
            textOption("vpnLocations", "VPN locations", o.vpnLocations || "any", "Location", o.vpnLocations ? "info" : "off", "Preferred VPN server locations"),
            textOption("custom", "Custom proxies", proxies ? `${proxies} listed` : "none", "Proxies", proxies ? "on" : "off", "Your own HTTP/SOCKS proxy list"),
            textOption("socks", "SOCKS5 servers", socks ? `${socks} listed` : "none", "Proxies", socks ? "on" : "off", "Your own SOCKS5 servers"),
            textOption("rotateUrl", "Rotate URL", o.rotateUrl ? "set" : "none", "Proxies", o.rotateUrl ? "on" : "off", "Endpoint called to rotate the IP"),
            menuOption({ title: "Back", value: "back", description: "Return to settings" }),
          ],
        })
        if (!picked || picked === "back") return

        if (picked === "country") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: exit country",
            description: "Two-letter country code, or empty for any.",
            placeholder: "US",
            value: o.country ?? "",
          })
          if (raw === undefined) continue
          const code = raw.trim().toUpperCase()
          if (code && !/^[A-Z]{2}$/.test(code)) {
            toast("infinite: country must be a two-letter code or empty", "error")
            continue
          }
          await setOptions({ country: code })
          continue
        }

        if (picked === "rotateUrl") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: rotate URL",
            description: "HTTP(S) rotate endpoint. Empty disables it.",
            placeholder: "https://example.com/rotate",
            value: o.rotateUrl ?? "",
          })
          if (raw === undefined) continue
          const url = raw.trim()
          if (url) {
            try {
              const parsed = new URL(url)
              if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("protocol")
            } catch {
              toast("infinite: rotate URL must be an http:// or https:// URL", "error")
              continue
            }
          }
          await setOptions({ rotateUrl: url })
          continue
        }

        if (picked === "custom" || picked === "socks") {
          const isSocks = picked === "socks"
          const raw = await context.ui.dialog.prompt({
            title: isSocks ? "Infinite: SOCKS5 servers" : "Infinite: custom proxies",
            description: isSocks
              ? "SOCKS5 URLs separated by spaces or commas. Empty clears."
              : "Proxy URLs separated by spaces or commas. Empty clears.",
            value: (isSocks ? o.socks : o.custom) ?? "",
          })
          if (raw === undefined) continue
          await setOptions(isSocks ? { socks: raw.trim() } : { custom: raw.trim() })
          continue
        }

        if (picked === "vpnLocations") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: VPN locations",
            description: "Locations separated by commas or spaces. Empty for any.",
            value: o.vpnLocations ?? "",
          })
          if (raw === undefined) continue
          await setOptions({ vpnLocations: raw.trim() })
        }
      }
    }

    const openLook = async () => {
      const loadLook = async (): Promise<LookResponse | null> => {
        const res = await request<LookResponse>("/look", undefined, 15_000)
        if (!res || res.ok === false) {
          await context.ui.dialog.alert({
            title: "Infinite: personalization",
            message: res?.message ?? "Look file unavailable.",
          })
          return null
        }
        return res
      }

      const saveLook = async (patch: Look, note = "look saved — restart OpenCode Rune to apply"): Promise<boolean> => {
        const res = await postJson<LookResponse>("/look", patch, 15_000)
        if (!res) {
          toast("infinite: sidecar did not answer", "error")
          return false
        }
        if (res.ok === false) {
          toast(`infinite: ${res.message ?? "look was not saved"}`, "error")
          return false
        }
        if (res.saved === false) {
          toast(`infinite: ${res.message ?? "nothing changed"}`)
          return false
        }
        toast(`infinite: ${note}`, "success")
        return true
      }

      const askNumber = async (
        title: string,
        description: string,
        value: number,
        min: number,
        max: number,
      ): Promise<number | undefined> => {
        const raw = await context.ui.dialog.prompt({
          title,
          description,
          placeholder: String(value),
          value: String(value),
        })
        if (raw === undefined) return undefined
        const text = raw.trim()
        const n = Number(text)
        if (!text || !Number.isInteger(n) || n < min || n > max) {
          toast(`infinite: enter a whole number from ${min} to ${max}`, "error")
          return undefined
        }
        return n
      }

      const askColor = async (title: string, current?: string): Promise<string | undefined> => {
        const raw = await context.ui.dialog.prompt({
          title,
          description: "Hex color like #38bdf8, or empty for the theme default.",
          placeholder: "#38bdf8",
          value: current ?? "",
        })
        if (raw === undefined) return undefined
        const color = raw.trim()
        if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
          toast("infinite: color must be #rrggbb or empty", "error")
          return undefined
        }
        return color
      }

      const bgName = (path?: string) => (path ? path.split(/[\\/]/).pop() || path : "none")

      const editWallpaper = async (): Promise<void> => {
        while (true) {
          const res = await loadLook()
          if (!res) return
          const look = res.look ?? {}
          const picked = await selectMenu({
            title: "Infinite: wallpaper",
            placeholder: "Pick a wallpaper setting",
            options: [
              textOption(
                "bgPath",
                "Background file",
                bgName(look.bgPath),
                "Wallpaper",
                look.bgPath ? "on" : "off",
                "Absolute image or video path",
              ),
              textOption(
                "bgOpacity",
                "Background opacity",
                `${look.bgOpacity ?? DEFAULT_LOOK.bgOpacity}%`,
                "Wallpaper",
                "info",
                "Wallpaper opacity 0-100",
              ),
              textOption(
                "bgBlur",
                "Background blur",
                `${look.bgBlur ?? DEFAULT_LOOK.bgBlur}%`,
                "Wallpaper",
                "info",
                "Wallpaper blur 0-100",
              ),
              textOption(
                "bgFit",
                "Background fit",
                look.bgFit ?? DEFAULT_LOOK.bgFit,
                "Wallpaper",
                "info",
                "Crop or show the whole image",
              ),
              toggleOption("bgPaused", "Pause background video", look.bgPaused === true, "Wallpaper", "Freeze animated wallpapers"),
              menuOption({ title: "Back", value: "back", description: "Return to personalization" }),
            ],
          })
          if (!picked || picked === "back") return

          if (picked === "bgPath") {
            const raw = await context.ui.dialog.prompt({
              title: "Infinite: background file",
              description:
                "Absolute path to an image or video (PNG, JPG, GIF, WebP, BMP, SVG, MP4, WebM, MOV). Empty clears it.",
              placeholder: "/home/user/Pictures/wallpaper.png",
              value: look.bgPath ?? "",
            })
            if (raw === undefined) continue
            const path = raw.trim()
            if (path && (!isAbsoluteBackgroundPath(path) || !BG_PATH_EXT.test(path))) {
              toast("infinite: background must be an absolute image or video path", "error")
              continue
            }
            await saveLook({ bgPath: path })
            continue
          }

          if (picked === "bgOpacity" || picked === "bgBlur") {
            const blur = picked === "bgBlur"
            const current = blur ? look.bgBlur ?? DEFAULT_LOOK.bgBlur : look.bgOpacity ?? DEFAULT_LOOK.bgOpacity
            const n = await askNumber(
              `Infinite: background ${blur ? "blur" : "opacity"}`,
              "Whole number from 0 to 100.",
              current,
              0,
              100,
            )
            if (n !== undefined) await saveLook(blur ? { bgBlur: n } : { bgOpacity: n })
            continue
          }

          if (picked === "bgFit") {
            const fit = await selectMenu({
              title: "Infinite: background fit",
              placeholder: "Pick how the background fits",
              current: look.bgFit ?? DEFAULT_LOOK.bgFit,
              options: [
                menuOption({ title: "Fill", value: "fill", description: "Crop to cover the window", footer: "default", tone: "info" }),
                menuOption({ title: "Fit", value: "fit", description: "Show the whole background", footer: "letterbox", tone: "info" }),
              ],
            })
            if (fit) await saveLook({ bgFit: fit })
            continue
          }

          if (picked === "bgPaused") await saveLook({ bgPaused: look.bgPaused !== true })
        }
      }

      const editInterface = async (): Promise<void> => {
        while (true) {
          const res = await loadLook()
          if (!res) return
          const look = res.look ?? {}
          const picked = await selectMenu({
            title: "Infinite: window & interface",
            placeholder: "Pick a look setting",
            options: [
              toggleOption("showAllModes", "Advanced mode", look.showAllModes === true, "Interface", "Show every connection mode"),
              toggleOption("verboseStatus", "Full status detail", look.verboseStatus === true, "Interface", "Show IP, timings and resumed state"),
              textOption(
                "dialogOpacity",
                "Dialog opacity",
                `${look.dialogOpacity ?? DEFAULT_LOOK.dialogOpacity}%`,
                "Window",
                "info",
                "Dialog opacity 0-100",
              ),
              textOption(
                "modalW",
                "Window width",
                String(look.modalW ?? DEFAULT_LOOK.modalW),
                "Window",
                "info",
                "Width from 420 to 1280",
              ),
              textOption(
                "modalH",
                "Window height",
                String(look.modalH ?? DEFAULT_LOOK.modalH),
                "Window",
                "info",
                "Height from 320 to 960",
              ),
              menuOption({ title: "Back", value: "back", description: "Return to personalization" }),
            ],
          })
          if (!picked || picked === "back") return

          if (picked === "showAllModes") {
            await saveLook({ showAllModes: look.showAllModes !== true })
            continue
          }
          if (picked === "verboseStatus") {
            await saveLook({ verboseStatus: look.verboseStatus !== true })
            continue
          }
          if (picked === "dialogOpacity") {
            const n = await askNumber(
              "Infinite: dialog opacity",
              "Whole number from 0 to 100.",
              look.dialogOpacity ?? DEFAULT_LOOK.dialogOpacity,
              0,
              100,
            )
            if (n !== undefined) await saveLook({ dialogOpacity: n })
            continue
          }
          if (picked === "modalW" || picked === "modalH") {
            const width = picked === "modalW"
            const min = width ? 420 : 320
            const max = width ? 1280 : 960
            const current = width ? look.modalW ?? DEFAULT_LOOK.modalW : look.modalH ?? DEFAULT_LOOK.modalH
            const n = await askNumber(
              `Infinite: window ${width ? "width" : "height"}`,
              `Whole number from ${min} to ${max}.`,
              current,
              min,
              max,
            )
            if (n !== undefined) await saveLook(width ? { modalW: n } : { modalH: n })
          }
        }
      }

      const editColors = async (): Promise<void> => {
        while (true) {
          const res = await loadLook()
          if (!res) return
          const look = res.look ?? {}
          const picked = await selectMenu({
            title: "Infinite: colors",
            placeholder: "Pick a color setting",
            options: [
              textOption(
                "accentColor",
                "Primary color",
                look.accentColor || "theme",
                "Colors",
                look.accentColor ? "on" : "off",
                "Infinite Custom theme accent",
              ),
              textOption(
                "textColor",
                "Text color",
                look.textColor || "theme",
                "Colors",
                look.textColor ? "on" : "off",
                "Infinite Custom theme ink",
              ),
              textOption(
                "composerColor",
                "Composer color",
                look.composerColor || "theme",
                "Colors",
                look.composerColor ? "on" : "off",
                "Composer background color",
              ),
              textOption(
                "composerBorder",
                "Composer border",
                look.composerBorder || "theme",
                "Colors",
                look.composerBorder ? "on" : "off",
                "Composer border color",
              ),
              textOption(
                "recoveryColor",
                "Recovery color",
                look.recoveryColor || "theme",
                "Colors",
                look.recoveryColor ? "on" : "off",
                "Recovery indicator color",
              ),
              textOption(
                "composerOpacity",
                "Composer opacity",
                `${look.composerOpacity ?? DEFAULT_LOOK.composerOpacity}%`,
                "Opacity",
                "info",
                "Composer opacity 0-100",
              ),
              textOption(
                "recoveryOpacity",
                "Recovery opacity",
                `${look.recoveryOpacity ?? DEFAULT_LOOK.recoveryOpacity}%`,
                "Opacity",
                "info",
                "Recovery opacity 0-100",
              ),
              textOption(
                "rainbowTarget",
                "Rainbow target",
                look.rainbowTarget ?? DEFAULT_LOOK.rainbowTarget,
                "Effects",
                "info",
                "Where the rainbow accent paints",
              ),
              menuOption({ title: "Back", value: "back", description: "Return to personalization" }),
            ],
          })
          if (!picked || picked === "back") return

          if (picked === "accentColor" || picked === "textColor" || picked === "composerColor" || picked === "composerBorder" || picked === "recoveryColor") {
            const color = await askColor(`Infinite: ${picked.replace(/([A-Z])/g, " $1").toLowerCase()}`, look[picked] ?? "")
            if (color === undefined) continue
            if (picked === "accentColor") await saveLook({ accentColor: color })
            else if (picked === "textColor") await saveLook({ textColor: color })
            else if (picked === "composerColor") await saveLook({ composerColor: color })
            else if (picked === "composerBorder") await saveLook({ composerBorder: color })
            else await saveLook({ recoveryColor: color })
            continue
          }

          if (picked === "composerOpacity" || picked === "recoveryOpacity") {
            const recovery = picked === "recoveryOpacity"
            const current = recovery ? look.recoveryOpacity ?? DEFAULT_LOOK.recoveryOpacity : look.composerOpacity ?? DEFAULT_LOOK.composerOpacity
            const n = await askNumber(
              `Infinite: ${recovery ? "recovery" : "composer"} opacity`,
              "Whole number from 0 to 100.",
              current,
              0,
              100,
            )
            if (n !== undefined) await saveLook(recovery ? { recoveryOpacity: n } : { composerOpacity: n })
            continue
          }

          if (picked === "rainbowTarget") {
            const target = await selectMenu({
              title: "Infinite: rainbow target",
              placeholder: "Pick what the rainbow paints",
              current: look.rainbowTarget ?? DEFAULT_LOOK.rainbowTarget,
              options: [
                menuOption({ title: "Text", value: "text", description: "Paint rainbow colors on text", footer: "default", tone: "info" }),
                menuOption({ title: "Background", value: "background", description: "Paint rainbow colors behind text", footer: "background", tone: "info" }),
              ],
            })
            if (target) await saveLook({ rainbowTarget: target })
          }
        }
      }

      while (true) {
        const res = await loadLook()
        if (!res) return
        const look = res.look ?? {}
        const bg = look.bgPath || ""
        const customColors = [look.accentColor, look.textColor, look.composerColor, look.composerBorder, look.recoveryColor].filter(Boolean).length
        const picked = await selectMenu({
          title: "Infinite: personalization",
          placeholder: "Pick a look section",
          options: [
            menuOption({
              title: "Wallpaper",
              value: "wallpaper",
              category: "Host look",
              description: "Background image or video",
              footer: bgName(bg),
              tone: bg ? "on" : "off",
            }),
            menuOption({
              title: "Window & interface",
              value: "interface",
              category: "Host look",
              description: "Opacity, window size, advanced mode",
              footer: look.showAllModes ? "advanced" : "basic",
              tone: "info",
            }),
            menuOption({
              title: "Colors",
              value: "colors",
              category: "Host look",
              description: "Theme colors and effects",
              footer: customColors ? `${customColors} custom` : "theme",
              tone: customColors ? "on" : "off",
            }),
            menuOption({
              title: "Reset look to defaults",
              value: "reset",
              category: "Host look",
              description: "Restore the default look file",
              footer: "defaults",
              tone: "warn",
            }),
            menuOption({ title: "Back", value: "back", description: "Return to settings" }),
          ],
        })
        if (!picked || picked === "back") return
        if (picked === "reset") {
          const ok = await context.ui.dialog.confirm({
            title: "Infinite: reset look",
            message: "Restore the host look file to the plugin defaults? This clears the wallpaper and custom colors; restart OpenCode Rune to apply.",
            label: { confirm: "Reset look", cancel: "Cancel" },
          })
          if (ok !== true) continue
          await saveLook({ ...DEFAULT_LOOK }, "look reset — restart OpenCode Rune to apply")
          continue
        }
        if (picked === "wallpaper") await editWallpaper()
        else if (picked === "interface") await editInterface()
        else if (picked === "colors") await editColors()
      }
    }

    const openSettings = async () => {
      while (true) {
        const o = await loadOptions()
        if (!o) return
        const proxies = countList(o.custom) + countList(o.socks)
        const picked = await selectMenu({
          title: "Infinite: settings",
          placeholder: "Pick a section",
          options: [
            menuOption({
              title: "Rotation & retries",
              value: "rotation",
              category: "Connection",
              description: "Auto-rotate, attempts, resume",
              footer: `${o.auto !== false ? "auto on" : "auto off"} · ${o.attempts ?? 15} tries`,
              tone: o.auto !== false ? "on" : "off",
            }),
            menuOption({
              title: "WARP & hardening",
              value: "warp",
              category: "Connection",
              description: "WARP engine and hardening",
              footer: o.warpEngine ?? "auto",
              tone: "info",
            }),
            menuOption({
              title: "Proxies & routes",
              value: "routes",
              category: "Routing",
              description: "Country, proxies and VPN",
              footer: `${o.country || "any"} · ${proxies ? `${proxies} proxies` : "no proxies"}`,
              tone: proxies ? "info" : "off",
            }),
            menuOption({
              title: "Personalization",
              value: "look",
              category: "Appearance",
              description: "Wallpaper, colors, advanced mode",
              footer: "look file",
              tone: "info",
            }),
            menuOption({
              title: "Restore defaults",
              value: "defaults",
              category: "Maintenance",
              description: "Reset rotation and route options",
              footer: "defaults",
              tone: "warn",
            }),
            menuOption({ title: "Back", value: "back", description: "Return to the main menu" }),
          ],
        })
        if (!picked || picked === "back") return
        if (picked === "rotation") await editRotationSettings()
        else if (picked === "warp") await editWarpSettings()
        else if (picked === "routes") await editRouteSettings()
        else if (picked === "look") await openLook()
        else if (picked === "defaults") {
          const ok = await context.ui.dialog.confirm({
            title: "Infinite: restore defaults",
            message:
              "Restore default options? This turns auto-rotate on, turns off rotate-until-it-works and goal auto-resume, and clears exit country and custom proxies.",
            label: { confirm: "Restore defaults", cancel: "Cancel" },
          })
          if (ok !== true) continue
          const res = await post<{ ok?: boolean; message?: string }>("/defaults", 20_000)
          if (report(res, "defaults restored")) await poll()
        }
      }
    }


    const keyState = (has: boolean | undefined, vaulted: boolean | undefined) =>
      vaulted ? "key in OS vault" : has ? "key in config (migrates on next save)" : "no key"

    const providerSummary = (r: ProviderStatus) =>
      [
        `DeepAI: ${r.deepai ? "configured" : "not configured"} — ${keyState(r.deepaiKey, r.deepaiKeyVaulted)}`,
        `OmniRoute: ${r.omniroute ? "configured" : "not configured"} — ${keyState(r.omnirouteKey, r.omnirouteKeyVaulted)}${r.omnirouteUrl ? `\n  URL: ${r.omnirouteUrl}` : ""}`,
        r.vaultService ? `Credential vault: ${r.vaultService}` : "",
        r.message ?? "",
      ]
        .filter(Boolean)
        .join("\n")

    const openProviders = async () => {
      while (true) {
        const status = await request<ProviderStatus>("/providers", undefined, 15_000)
        if (!status || status.ok === false) {
          await context.ui.dialog.alert({
            title: "Infinite providers",
            message: status?.message ?? "Provider status unavailable.",
          })
          return
        }
        const [deepaiKeyLabel, deepaiKeyTone] = keyShort(status.deepaiKey, status.deepaiKeyVaulted)
        const [omniKeyLabel, omniKeyTone] = keyShort(status.omnirouteKey, status.omnirouteKeyVaulted)
        const picked = await selectMenu({
          title: "Infinite: providers",
          placeholder: "Pick a provider action",
          options: [
            menuOption({
              title: "DeepAI API key",
              value: "deepai",
              category: "Credentials",
              description: "Set or replace the DeepAI key",
              footer: deepaiKeyLabel,
              tone: deepaiKeyTone,
            }),
            menuOption({
              title: "OmniRoute URL",
              value: "omniurl",
              category: "Credentials",
              description: "Gateway URL used for OmniRoute",
              footer: urlHost(status.omnirouteUrl),
              tone: status.omnirouteUrl ? "info" : "off",
            }),
            menuOption({
              title: "OmniRoute API key",
              value: "omnikey",
              category: "Credentials",
              description: "Set the OmniRoute key",
              footer: omniKeyLabel,
              tone: omniKeyTone,
            }),
            menuOption({
              title: "DeepAI sign-in (browser)",
              value: "login",
              category: "Setup",
              description: "DeepAI browser sign-in",
              footer: "browser",
              tone: "info",
            }),
            menuOption({
              title: "Ensure provider config",
              value: "ensure",
              category: "Setup",
              description: "Update opencode.json providers",
              footer: "opencode.json",
              tone: "info",
            }),
            menuOption({
              title: "Refresh OmniRoute models",
              value: "refresh",
              category: "Setup",
              description: "Refresh models from the URL",
              footer: status.omnirouteUrl ? "available" : "no URL",
              tone: status.omnirouteUrl ? "info" : "off",
            }),
            menuOption({
              title: "Show full status",
              value: "status",
              category: "Setup",
              description: "Show keys and vault state",
              footer: "details",
              tone: "info",
            }),
            menuOption({ title: "Back", value: "back", description: "Return to the main menu" }),
          ],
        })
        if (!picked || picked === "back") return

        if (picked === "status") {
          await context.ui.dialog.alert({ title: "Infinite providers", message: providerSummary(status) })
          continue
        }

        if (picked === "deepai") {
          const key = await context.ui.dialog.prompt({
            title: "Infinite: DeepAI API key",
            description: "Stored in the OS credential vault. Input is visible in this terminal.",
            placeholder: status.deepaiKey ? "Leave empty to keep the saved key" : "Paste the DeepAI API key",
          })
          if (key === undefined) continue
          if (!key.trim()) {
            toast("infinite: no key entered; nothing saved")
            continue
          }
          const res = await postJson<{ ok?: boolean; message?: string }>("/providers/save", { deepaiKey: key.trim() }, 30_000)
          report(res, "DeepAI key saved")
          continue
        }

        if (picked === "omniurl") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: OmniRoute URL",
            description: "Gateway base URL (http/https). Leave empty to keep the current URL.",
            placeholder: "http://127.0.0.1:4000/v1",
            value: status.omnirouteUrl ?? "",
          })
          if (raw === undefined) continue
          const url = raw.trim()
          if (!url) {
            toast("infinite: no URL entered; nothing changed")
            continue
          }
          let refresh = false
          if (status.omnirouteKey || url !== (status.omnirouteUrl ?? "")) {
            const asked = await context.ui.dialog.confirm({
              title: "Infinite: OmniRoute",
              message: `Fetch the model list from ${url} now?`,
              label: { confirm: "Refresh", cancel: "Save only" },
            })
            if (asked === undefined) continue
            refresh = asked
          }
          const res = await postJson<{ ok?: boolean; message?: string }>(
            "/providers/save",
            { omnirouteUrl: url, refreshOmni: refresh },
            45_000,
          )
          report(res, "OmniRoute URL saved")
          continue
        }

        if (picked === "omnikey") {
          const key = await context.ui.dialog.prompt({
            title: "Infinite: OmniRoute API key",
            description: "Stored in the OS credential vault. Input is visible in this terminal.",
            placeholder: status.omnirouteKey ? "Leave empty to keep the saved key" : "Paste the OmniRoute API key",
          })
          if (key === undefined) continue
          if (!key.trim()) {
            toast("infinite: no key entered; nothing saved")
            continue
          }
          let refresh = false
          if (status.omnirouteUrl) {
            const asked = await context.ui.dialog.confirm({
              title: "Infinite: OmniRoute",
              message: `Fetch the model list from ${status.omnirouteUrl} now?`,
              label: { confirm: "Refresh", cancel: "Save only" },
            })
            if (asked === undefined) continue
            refresh = asked
          }
          const res = await postJson<{ ok?: boolean; message?: string }>(
            "/providers/save",
            { omnirouteKey: key.trim(), refreshOmni: refresh },
            45_000,
          )
          report(res, "OmniRoute key saved")
          continue
        }

        if (picked === "refresh") {
          if (!status.omnirouteUrl) {
            toast("infinite: set the OmniRoute URL first", "error")
            continue
          }
          const res = await postJson<{ ok?: boolean; message?: string }>(
            "/providers/save",
            { omnirouteUrl: status.omnirouteUrl, refreshOmni: true },
            45_000,
          )
          report(res, "OmniRoute models refreshed")
          continue
        }

        if (picked === "login") {
          const go = await context.ui.dialog.confirm({
            title: "Infinite: DeepAI sign-in",
            message: "Open the DeepAI sign-in page in your browser? The terminal waits up to five minutes for the callback.",
            label: { confirm: "Open browser", cancel: "Cancel" },
          })
          if (go !== true) continue
          const res = await post<{ ok?: boolean; message?: string }>("/providers/deepai-login", 330_000)
          report(res, "DeepAI connected")
          continue
        }

        if (picked === "ensure") {
          const res = await post<{ ok?: boolean; message?: string; migrationNotice?: string }>("/providers/ensure", 20_000)
          if (res && res.ok !== false && res.migrationNotice) {
            await context.ui.dialog.alert({ title: "Infinite providers", message: res.migrationNotice })
          } else {
            report(res, "provider config ensured")
          }
        }
      }
    }

    const truncate = (text: string, max = 4000) =>
      text.length > max ? `${text.slice(0, max)}\n… (${text.length} characters total)` : text

    const fetchAutoJb = async (): Promise<AutoJbState | null> => {
      const res = await request<AutoJbState>("/agents-md", undefined, 15_000)
      if (!res || res.ok === false) {
        await context.ui.dialog.alert({
          title: "Infinite: Auto JB",
          message: res?.message ?? "Auto JB state unavailable.",
        })
        return null
      }
      return res
    }

    const openAutoJb = async () => {
      const BACK = "__back__"
      while (true) {
        const state = await fetchAutoJb()
        if (!state) return
        const saved = state.presets ?? []
        const bundled = state.bundled ?? []
        const chars = `${(state.content ?? "").length} chars`
        const picked = await selectMenu({
          title: "Infinite: Auto JB",
          placeholder: "Pick an Auto JB action",
          options: [
            toggleOption("toggle", "Auto JB", state.enabled === true, "Status", "Inject text into AGENTS.md"),
            menuOption({
              title: "Choose preset…",
              value: "choose",
              category: "Presets",
              description: "Apply a saved preset",
              footer: state.active ?? "default",
              tone: "info",
            }),
            menuOption({
              title: "Save current as preset…",
              value: "save",
              category: "Presets",
              description: "Save current text as preset",
              footer: `${saved.length}/${state.maxPresets ?? 20} saved`,
              tone: "info",
            }),
            menuOption({
              title: "Delete saved preset…",
              value: "delete",
              category: "Presets",
              description: "Delete a saved preset",
              footer: saved.length ? `${saved.length} saved` : "none",
              tone: saved.length ? "info" : "off",
            }),
            menuOption({
              title: "Reset to default",
              value: "reset",
              category: "Presets",
              description: "Return to default text",
              footer: state.default ? "repo default" : "empty",
              tone: "info",
            }),
            menuOption({
              title: "View instructions",
              value: "view",
              category: "Instructions",
              description: "Read the active Auto JB text",
              footer: chars,
              tone: "info",
            }),
            menuOption({
              title: "Edit instructions…",
              value: "edit",
              category: "Instructions",
              description: "Replace the active text",
              footer: chars,
              tone: "info",
            }),
            menuOption({ title: "Back", value: "back", description: "Return to the main menu" }),
          ],
        })
        if (!picked || picked === "back") return

        if (picked === "toggle") {
          const next = !state.enabled
          const res = await post<{ ok?: boolean; message?: string }>(`/agents-md/enabled?value=${next ? 1 : 0}`, 20_000)
          if (res && res.ok !== false) toast(`infinite: Auto JB ${next ? "on" : "off"}`)
          else report(res, "Auto JB updated")
          continue
        }

        if (picked === "view") {
          await context.ui.dialog.alert({
            title: "Infinite: Auto JB instructions",
            message: truncate(state.content ?? "") || "(empty)",
          })
          continue
        }

        if (picked === "edit") {
          const text = await context.ui.dialog.prompt({
            title: "Infinite: Auto JB instructions",
            description: `Up to ${state.max ?? 750_000} characters. Replaces the active instructions.`,
            value: state.content ?? "",
          })
          if (text === undefined) continue
          const res = await postJson<{ ok?: boolean; message?: string }>("/agents-md/content", { content: text })
          report(res, "Auto JB instructions saved")
          continue
        }

        if (picked === "choose") {
          const presetOptions = [
            menuOption({
              title: "Default",
              value: "default",
              category: "Default",
              description: "Built-in default instructions",
              footer: state.default ? `${state.default.length} chars` : "empty",
              tone: state.default ? "info" : "off",
            }),
            ...bundled.map((p) =>
              menuOption({
                title: p.name,
                value: p.id,
                category: "Bundled",
                description: "Bundled preset",
                footer: `${p.length ?? 0} chars`,
                tone: "info",
              }),
            ),
            ...saved.map((p) =>
              menuOption({
                title: p.name,
                value: p.id,
                category: "Saved",
                description: "Your saved preset",
                footer: `${p.length ?? 0} chars`,
                tone: "info",
              }),
            ),
            menuOption({ title: "Back", value: BACK, description: "Return to Auto JB" }),
          ]
          const chosen = await selectMenu({
            title: "Infinite: Auto JB preset",
            placeholder: "Pick a preset to apply",
            current: presetOptions.some((option) => option.value === state.active) ? state.active : undefined,
            options: presetOptions,
          })
          if (!chosen || chosen === BACK) continue
          if (chosen === "default") {
            const ok = await context.ui.dialog.confirm({
              title: "Infinite: Auto JB",
              message: "Use the default instructions? Your current custom text is replaced.",
              label: { confirm: "Use default", cancel: "Cancel" },
            })
            if (ok !== true) continue
            const res = await post<{ ok?: boolean; message?: string }>("/agents-md/reset")
            report(res, "Auto JB reset to default")
            continue
          }
          const preset = await request<{ ok?: boolean; content?: string; message?: string }>(
            `/agents-md/preset?id=${encodeURIComponent(chosen)}`,
            undefined,
            15_000,
          )
          if (!preset || preset.ok === false || typeof preset.content !== "string") {
            await context.ui.dialog.alert({
              title: "Infinite: Auto JB",
              message: preset?.message ?? "Preset content unavailable.",
            })
            continue
          }
          const name = [...saved, ...bundled].find((p) => p.id === chosen)?.name ?? chosen
          const ok = await context.ui.dialog.confirm({
            title: "Infinite: Auto JB",
            message: `Apply preset "${name}"? Your current instructions are replaced.`,
            label: { confirm: "Apply", cancel: "Cancel" },
          })
          if (ok !== true) continue
          const res = await postJson<{ ok?: boolean; message?: string }>("/agents-md/content", { content: preset.content })
          report(res, `preset "${name}" applied`)
          continue
        }

        if (picked === "save") {
          const name = await context.ui.dialog.prompt({
            title: "Infinite: save Auto JB preset",
            description: "Name for the current instructions. An existing saved preset with the same name is replaced.",
            placeholder: "My preset",
          })
          if (name === undefined) continue
          if (!name.trim()) {
            toast("infinite: preset name is required", "error")
            continue
          }
          const res = await postJson<{ ok?: boolean; message?: string }>("/agents-md/preset", {
            name: name.trim(),
            content: state.content ?? "",
          })
          report(res, `preset "${name.trim()}" saved`)
          continue
        }

        if (picked === "delete") {
          if (!saved.length) {
            toast("infinite: no saved presets to delete")
            continue
          }
          const id = await selectMenu({
            title: "Infinite: delete Auto JB preset",
            placeholder: "Pick a saved preset to delete",
            options: [
              ...saved.map((p) =>
                menuOption({
                  title: p.name,
                  value: p.id,
                  category: "Saved",
                  description: "Delete this saved preset",
                  footer: `${p.length ?? 0} chars`,
                  tone: "info",
                }),
              ),
              menuOption({ title: "Back", value: BACK, description: "Keep all saved presets" }),
            ],
          })
          if (!id || id === BACK) continue
          const name = saved.find((p) => p.id === id)?.name ?? id
          const ok = await context.ui.dialog.confirm({
            title: "Infinite: delete preset",
            message: `Delete saved preset "${name}"? This cannot be undone.`,
            label: { confirm: "Delete", cancel: "Cancel" },
          })
          if (ok !== true) continue
          const res = await post<{ ok?: boolean; message?: string }>(
            `/agents-md/preset/delete?id=${encodeURIComponent(id)}`,
          )
          report(res, `preset "${name}" deleted`)
          continue
        }

        if (picked === "reset") {
          const ok = await context.ui.dialog.confirm({
            title: "Infinite: reset Auto JB",
            message: "Clear your custom instructions and return to the default preset?",
            label: { confirm: "Reset", cancel: "Cancel" },
          })
          if (ok !== true) continue
          const res = await post<{ ok?: boolean; message?: string }>("/agents-md/reset")
          report(res, "Auto JB reset to default")
        }
      }
    }

    const openMainMenu = async () => {
      while (true) {
        const current = status()
        const picked = await selectMenu({
          title: "Infinite",
          placeholder: "Pick an action",
          options: [
            menuOption({
              title: "Status",
              value: "status",
              category: "Connection",
              description: "Connection status and exit IP",
              footer: current ? current.mode : "down",
              tone: current ? "on" : "off",
            }),
            menuOption({
              title: "New exit IP",
              value: "new-ip",
              category: "Connection",
              description: "Rotate to a fresh exit IP",
              footer: "rotate",
              tone: "info",
            }),
            menuOption({
              title: "Connection mode",
              value: "mode",
              category: "Connection",
              description: "Pick Auto, WARP, Tor or direct",
              footer: current?.mode ?? "pick",
              tone: "info",
            }),
            menuOption({
              title: "Fix connection",
              value: "fix",
              category: "Connection",
              description: "Auto-connect to a working exit",
              footer: "auto-connect",
              tone: "info",
            }),
            menuOption({
              title: "Check exit IP",
              value: "check",
              category: "Connection",
              description: "Verify the current exit IP",
              footer: "probe",
              tone: "info",
            }),
            menuOption({
              title: "Stop rotation",
              value: "stop",
              category: "Connection",
              description: "Cancel an ongoing rotation",
              footer: current?.rotating ? "rotating" : "idle",
              tone: current?.rotating ? "warn" : "off",
            }),
            menuOption({
              title: "Tokens",
              value: "tokens",
              category: "Usage",
              description: "Token totals, limits and exit health",
              footer: "usage",
              tone: "info",
            }),
            menuOption({
              title: "Dashboard",
              value: "dashboard",
              category: "Usage",
              description: "Token summary, recovery times and exit rates",
              footer: "summary",
              tone: "info",
            }),
            menuOption({
              title: "Export",
              value: "export",
              category: "Usage",
              description: "JSON export of token and connection stats",
              footer: "json",
              tone: "info",
            }),
            menuOption({
              title: "Settings",
              value: "settings",
              category: "Settings",
              description: "Rotate, WARP, proxies, routes",
              footer: "configure",
              tone: "info",
            }),
            menuOption({
              title: "Providers",
              value: "providers",
              category: "Settings",
              description: "DeepAI and OmniRoute setup",
              footer: "keys & setup",
              tone: "info",
            }),
            menuOption({
              title: "Auto JB",
              value: "agents",
              category: "Settings",
              description: "Text injected into AGENTS.md",
              footer: "presets",
              tone: "info",
            }),
            menuOption({
              title: "Personalization",
              value: "look",
              category: "Settings",
              description: "Wallpaper, colors, advanced mode",
              footer: "look file",
              tone: "info",
            }),
          ],
        })
        if (!picked) return
        if (picked === "settings") {
          await openSettings()
          continue
        }
        if (picked === "providers") {
          await openProviders()
          continue
        }
        if (picked === "agents") {
          await openAutoJb()
          continue
        }
        if (picked === "look") {
          await openLook()
          continue
        }
        if (picked === "status") await showStatus()
        else if (picked === "new-ip") await rotate()
        else if (picked === "mode") await pickMode()
        else if (picked === "fix") await runSlash("fix")
        else if (picked === "check") await runSlash("check")
        else if (picked === "stop") await runSlash("stop")
        else if (picked === "tokens" || picked === "dashboard" || picked === "export") await runSlash(picked)
        return
      }
    }

    const showTokens = async () => {
      const [tokens, usage] = await Promise.all([
        request<TokensPayload>("/tokens"),
        request<UsagePayloadLite>("/usage", undefined, 5000).catch(() => null),
      ])
      await context.ui.dialog.alert({ title: "Infinite: tokens", message: tokensText(tokens, usage) })
    }

    const runDictate = async () => {
      // Voice typing (Win+H) is Windows only, same gate as Desktop (init.js).
      if (typeof process !== "undefined" && process.platform !== "win32") {
        toast("infinite: voice typing (Win+H) is Windows only", "error")
        return
      }
      const res = await post<{ ok?: boolean; message?: string }>("/dictate", 15_000).catch(() => null)
      if (!res) {
        toast("infinite: sidecar did not answer", "error")
        return
      }
      toast(
        res.ok === false
          ? `infinite: ${res.message ?? "could not trigger Win+H"}`
          : "infinite: voice typing triggered (Win+H). Press Enter yourself to send.",
        res.ok === false ? "error" : "success",
      )
    }

    const showSettings = async () => {
      const s = await getStatus()
      if (!s) {
        toast("infinite: sidecar is not running", "error")
        return
      }
      const o = s.options || {}
      const on = (v?: boolean) => (v ? "on" : "off")
      type Opt = { value: string; label: string; hint?: string }
      const opts: Opt[] = [
        ...MODES.map((m) => ({ value: `mode:${m.id}`, label: `Mode: ${m.label}`, hint: m.hint })),
        { value: "opt:auto", label: `Auto-rotate: ${o.auto === false ? "off" : "on"}` },
        { value: "opt:autoRoute", label: `Auto route: ${on(o.autoRoute)}` },
        { value: "opt:rotateForever", label: `Rotate until it works: ${on(o.rotateForever)}` },
        { value: "opt:autoResumeGoal", label: `Auto-resume goal: ${on(o.autoResumeGoal)}` },
        { value: "opt:warpStable", label: `Warp stable: ${on(o.warpStable)}` },
        { value: "opt:failClosed", label: `Fail closed: ${on(o.failClosed)}` },
        { value: "opt:chainProxiesViaWarp", label: `Chain proxies via WARP: ${on(o.chainProxiesViaWarp)}` },
      ]
      const picked = await context.ui.dialog.select({ title: "Infinite settings", options: opts })
      if (!picked) return
      if (picked.startsWith("mode:")) {
        const mode = picked.slice(5)
        const res = await request<{ ok?: boolean; message?: string }>("/mode", { method: "POST", body: JSON.stringify({ mode }) }, 30_000)
        toast(res && res.ok !== false ? `infinite: switched to ${mode}` : `infinite: ${res?.message ?? "mode change failed"}`, res && res.ok !== false ? "success" : "error")
        await poll()
        return
      }
      const key = picked.slice(4) as keyof Options
      const current = s.options?.[key]
      const next = !(current === true)
      await setOptions({ [key]: next } as Partial<Options>)
    }

    const runSlash = async (raw?: string) => {
      try {
        const words = (raw ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean)
        const arg = words[0]
        const rest = words[1]
        if (!arg) {
          await openMainMenu()
          return
        }
        switch (arg) {
          case "status":
            await showStatus()
            break
          case "tokens":
            await showTokens()
            break
          case "dictate":
            await runDictate()
            break
          case "settings":
            await showSettings()
            break
          case "update":
            await showUpdate()
            break
          case "new-ip":
            await rotate()
            break
          case "mode":
            await pickMode()
            break
          case "fix": {
            const res = await post<{ ok?: boolean; message?: string; ip?: string }>("/auto-connect")
            toast(
              res
                ? res.ok === false
                  ? `infinite: ${res.message ?? "failed"}`
                  : `infinite: ${res.ip ?? ""} ${res.message ?? ""}`.trim()
                : "infinite: sidecar did not answer",
              res?.ok === false ? "error" : "success",
            )
            await poll()
            break
          }
          case "stop":
          case "cancel": {
            const res = await post<{ message?: string }>("/cancel", 10_000)
            toast(
              res ? `infinite: ${res.message ?? "rotation stopped"}` : "infinite: sidecar did not answer",
              res ? "info" : "error",
            )
            await poll()
            break
          }
          case "stop-forever": {
            const res = await post<{ ok?: boolean; message?: string }>("/stop-forever", 10_000)
            toast(
              res
                ? `infinite: ${res.ok === false ? res.message ?? "stop failed" : res.message ?? "continuous rotation stopped"}`
                : "infinite: sidecar did not answer",
              res?.ok === false ? "error" : "info",
            )
            await poll()
            break
          }
          case "force-unlock": {
            const res = await post<{ result?: string; message?: string }>("/force-unlock", 10_000)
            toast(
              res
                ? `infinite: ${res.message ?? (res.result ? `unlocked (${res.result})` : "lock cleared")}`
                : "infinite: sidecar did not answer",
              res ? "info" : "error",
            )
            await poll()
            break
          }
          case "lock-holder": {
            const res = await request<{ result?: string; message?: string }>("/lock-holder", undefined, 10_000)
            if (!res) {
              toast("infinite: sidecar did not answer", "error")
              break
            }
            const holder = res.result || res.message || ""
            toast(holder ? `infinite: lock held by ${holder}` : "infinite: lock is free")
            break
          }
          case "auto-route": {
            const current = status()?.options?.autoRoute === true
            const next = rest === "on" ? true : rest === "off" ? false : !current
            const res = await post<{ ok?: boolean; message?: string }>(`/auto-route?on=${next ? 1 : 0}`, 30_000)
            if (!res) {
              toast("infinite: sidecar did not answer", "error")
              break
            }
            toast(`infinite: Auto route ${next ? "on" : "off"}${res.ok === false && res.message ? ` (${res.message})` : ""}`, res.ok === false ? "error" : "success")
            await poll()
            break
          }
          case "history": {
            const res = await request<{ ok?: boolean; history?: { at?: number; mode?: string; ok?: boolean; ip?: string }[] }>("/history", undefined, 10_000)
            if (!res || !Array.isArray(res.history)) {
              await context.ui.dialog.alert({ title: "Infinite history", message: res?.ok === false ? res.message ?? "History unavailable." : "History unavailable." })
              break
            }
            const items = res.history
            const text = items.length
              ? items
                  .slice()
                  .reverse()
                  .map((h) => `${h.at ? new Date(h.at).toLocaleTimeString() : "--:--"} · ${h.mode ?? "?"} · ${h.ok ? "ok" : "failed"}${h.ip ? ` · ${h.ip}` : ""}`)
                  .join("\n")
              : "No changes yet."
            await context.ui.dialog.alert({ title: "Infinite history", message: text })
            break
          }
          case "providers":
            await openProviders()
            break
          case "settings":
          case "options":
          case "config":
            await openSettings()
            break
          case "look":
          case "personalization":
          case "appearance":
            await openLook()
            break
          case "defaults":
          case "restore-defaults": {
            const ok = await context.ui.dialog.confirm({
              title: "Infinite: restore defaults",
              message:
                "Restore default options? This turns auto-rotate on, turns off rotate-until-it-works and goal auto-resume, and clears exit country and custom proxies.",
              label: { confirm: "Restore defaults", cancel: "Cancel" },
            })
            if (ok !== true) break
            const res = await post<{ ok?: boolean; message?: string }>("/defaults", 20_000)
            if (report(res, "defaults restored")) await poll()
            break
          }
          case "check": {
            const res = await post<{ ok?: boolean; ip?: string; message?: string }>("/check-ip", 30_000)
            if (!res) {
              toast("infinite: sidecar did not answer", "error")
              break
            }
            toast(res.ok ? `infinite: exit ${res.ip ?? "(unknown)"}` : `infinite: ${res.message ?? "check failed"}`, res.ok ? "success" : "error")
            break
          }
          case "on":
          case "auto":
          case "off":
          case "none":
          case "direct":
          case "warp":
          case "tor":
          case "proxy":
          case "socks":
          case "mullvad":
          case "windscribe":
          case "psiphon":
          case "lantern":
          case "urnetwork": {
            const mode = arg === "off" || arg === "direct" || arg === "none" ? "NONE" : arg === "on" ? "AUTO" : arg.toUpperCase()
            const res = await post<{ ok?: boolean; mode?: string; ip?: string; message?: string }>(`/mode?mode=${encodeURIComponent(mode)}`)
            toast(
              res
                ? `infinite: ${res.ok === false ? res.message ?? "failed" : `${res.mode ?? mode}${res.ip ? ` ${res.ip}` : ""}`}`
                : "infinite: sidecar did not answer",
              res?.ok === false ? "error" : "success",
            )
            await poll()
            break
          }
          case "forget": {
            const res = await post<{ message?: string }>("/clear-burned", 20_000)
            toast(
              res ? `infinite: ${res.message ?? "used exits forgotten"}` : "infinite: sidecar did not answer",
              res ? "info" : "error",
            )
            await poll()
            break
          }
          case "diagnostics":
          case "diag": {
            const res = await request<{ ok?: boolean; result?: string; message?: string }>("/diagnostics", undefined, 15_000)
            const text = res ? (res.ok === false ? res.message ?? "diagnostics failed" : res.result ?? "(empty)") : "sidecar did not answer"
            await context.ui.dialog.alert({ title: "Infinite diagnostics", message: text })
            break
          }
          case "tokens":
          case "token":
          case "dashboard": {
            const route = arg === "dashboard" ? "/dashboard" : "/tokens"
            const res = await request<Record<string, unknown>>(route, undefined, 15_000)
            if (!res || res.ok === false) {
              const message = res && typeof res.message === "string" ? res.message : "Token stats unavailable."
              await context.ui.dialog.alert({ title: "Infinite tokens", message })
              break
            }
            await context.ui.dialog.alert({
              title: arg === "dashboard" ? "Infinite dashboard" : "Infinite tokens",
              message: tokensText(res),
            })
            break
          }
          case "export": {
            const res = await request<Record<string, unknown>>("/export", undefined, 15_000)
            if (!res || res.ok === false) {
              const message = res && typeof res.message === "string" ? res.message : "Export unavailable."
              await context.ui.dialog.alert({ title: "Infinite export", message })
              break
            }
            await context.ui.dialog.alert({
              title: "Infinite export",
              message: truncate(JSON.stringify(res, null, 2), 8000),
            })
            break
          }
          case "agents": {
            if (rest === "on" || rest === "off") {
              const res = await post<{ ok?: boolean; state?: { enabled?: boolean; active?: string }; message?: string }>(
                `/agents-md/enabled?value=${rest === "on" ? 1 : 0}`,
                20_000,
              )
              if (!res || res.ok === false) {
                toast(`infinite: ${res?.message ?? "Auto JB request failed"}`, "error")
                break
              }
              toast(`infinite: Auto JB ${res.state?.enabled ? "on" : "off"} (${res.state?.active ?? "default"})`)
            } else {
              await openAutoJb()
            }
            break
          }
          case "auto-rotate": {
            const current = status()?.options?.auto !== false
            await setOptions({ auto: !current })
            break
          }
          default:
            await showStatus()
        }
      } catch (error) {
        toast(`infinite: ${error instanceof Error ? error.message : "command failed"}`, "error")
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "opencode.infinite.status",
          title: "Infinite: status",
          description: "Connection status and exit IP",
          group: "Infinite",
          palette: true,
          run: () => showStatus(),
        },
        {
          id: "opencode.infinite.new-ip",
          title: "Infinite: new exit IP",
          description: "Rotate to a fresh exit IP",
          group: "Infinite",
          palette: true,
          run: () => rotate(),
        },
        {
          id: "opencode.infinite.mode",
          title: "Infinite: connection mode",
          description: "Pick WARP, Tor, direct or another route",
          group: "Infinite",
          palette: true,
          run: () => pickMode(),
        },
        {
          id: "opencode.infinite.settings",
          title: "Infinite: settings",
          description: "Rotation, WARP hardening, proxies and routes",
          group: "Infinite",
          palette: true,
          run: () => openSettings(),
        },
        {
          id: "opencode.infinite.menu",
          title: "Infinite: menu and commands",
          description: "Open the main menu, or pass status, new-ip, mode, fix, stop, look, defaults, tokens, dashboard, export and more",
          group: "Infinite",
          slash: { name: "infinite", arguments: true },
          run: (input?: string) => runSlash(input),
        },
        {
          id: "opencode.infinite.history",
          title: "Infinite: history",
          description: "Recent exit changes and their results",
          group: "Infinite",
          palette: true,
          run: () => runSlash("history"),
        },
        {
          id: "opencode.infinite.providers",
          title: "Infinite: providers",
          description: "DeepAI and OmniRoute keys and configuration",
          group: "Infinite",
          palette: true,
          run: () => openProviders(),
        },
        {
          id: "opencode.infinite.auto-jb",
          title: "Infinite: Auto JB",
          description: "Presets and instructions injected into AGENTS.md",
          group: "Infinite",
          palette: true,
          run: () => openAutoJb(),
        },
        {
          id: "opencode.infinite.look",
          title: "Infinite: personalization",
          description: "Wallpaper, colors, window look and advanced mode",
          group: "Infinite",
          palette: true,
          run: () => openLook(),
        },
        {
          id: "opencode.infinite.restore-defaults",
          title: "Infinite: restore defaults",
          description: "Reset rotation and route options",
          group: "Infinite",
          palette: true,
          run: () => runSlash("defaults"),
        },
        {
          id: "opencode.infinite.fix",
          title: "Infinite: fix connection",
          description: "Auto-connect to a working exit",
          group: "Infinite",
          palette: true,
          run: () => runSlash("fix"),
        },
        {
          id: "opencode.infinite.check",
          title: "Infinite: check exit IP",
          description: "Check the current exit IP",
          group: "Infinite",
          palette: true,
          run: () => runSlash("check"),
        },
        {
          id: "opencode.infinite.stop",
          title: "Infinite: stop rotation",
          description: "Cancel an ongoing rotation",
          group: "Infinite",
          palette: true,
          run: () => runSlash("stop"),
        },
        {
          id: "opencode.infinite.force-unlock",
          title: "Infinite: force unlock",
          description: "Clear the rotation lock",
          group: "Infinite",
          palette: true,
          run: () => runSlash("force-unlock"),
        },
        {
          id: "opencode.infinite.lock-holder",
          title: "Infinite: lock holder",
          description: "Show which process holds the rotation lock",
          group: "Infinite",
          palette: true,
          run: () => runSlash("lock-holder"),
        },
        {
          id: "opencode.infinite.auto-route",
          title: "Infinite: auto route",
          description: "Toggle automatic route selection",
          group: "Infinite",
          palette: true,
          run: () => runSlash("auto-route"),
        },
        {
          id: "opencode.infinite.forget",
          title: "Infinite: forget used exits",
          description: "Clear the list of burned exits",
          group: "Infinite",
          palette: true,
          run: () => runSlash("forget"),
        },
        {
          id: "opencode.infinite.diagnostics",
          title: "Infinite: diagnostics",
          description: "Show sidecar diagnostics",
          group: "Infinite",
          palette: true,
          run: () => runSlash("diagnostics"),
        },
        {
          id: "opencode.infinite.tokens",
          title: "Infinite: tokens",
          description: "Token totals, limit events and exit health",
          group: "Infinite",
          palette: true,
          run: () => runSlash("tokens"),
        },
        {
          id: "opencode.infinite.dashboard",
          title: "Infinite: dashboard",
          description: "Token summary, recovery times and exit rates",
          group: "Infinite",
          palette: true,
          run: () => runSlash("dashboard"),
        },
        {
          id: "opencode.infinite.export",
          title: "Infinite: export",
          description: "JSON export of tokens, history and exit stats",
          group: "Infinite",
          palette: true,
          run: () => runSlash("export"),
        },
        {
          id: "opencode.infinite.dictate",
          title: "Infinite: voice typing (Win+H)",
          description: "Start Windows voice typing",
          group: "Infinite",
          palette: true,
          run: () => runDictate(),
        },
        {
          id: "opencode.infinite.update",
          title: "Infinite: check for updates",
          description: "Check the signed release manifest and install a newer version",
          group: "Infinite",
          palette: true,
          run: () => showUpdate(),
        },
      ],
    }))

    return () => clearInterval(timer)
  },
})
