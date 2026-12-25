import { Plugin } from "@opencode/plugin/tui"
import { createSignal, onCleanup } from "solid-js"
import { controlHeaders } from "./control"

const CONTROL = "http://127.0.0.1:18130"

type Options = {
  auto?: boolean
  country?: string
  attempts?: number
  rotateForever?: boolean
  autoResumeGoal?: boolean
  autoRoute?: boolean
  warpEngine?: string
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
  warp: boolean
  warp_direct: boolean
  tor: boolean
  routes?: {
    wireproxy?: boolean
    tor?: boolean
    psiphon?: boolean
    lantern?: boolean
    mullvad?: boolean
    windscribe?: boolean
  }
  message?: string
  options?: Options
}

const MODES: { id: string; label: string; hint: string }[] = [
  { id: "AUTO", label: "Auto", hint: "WARP, proxies and Tor in order" },
  { id: "WARP", label: "WARP", hint: "Cloudflare WARP tunnel" },
  { id: "TOR", label: "Tor", hint: "Tor network" },
  { id: "PROXY", label: "Proxy", hint: "Your proxy list or the free list" },
  { id: "SOCKS", label: "SOCKS5", hint: "Your SOCKS5 servers" },
  { id: "MULLVAD", label: "Mullvad", hint: "Mullvad app switcher" },
  { id: "WINDSCRIBE", label: "Windscribe", hint: "Windscribe app switcher" },
  { id: "PSIPHON", label: "Psiphon", hint: "Psiphon network" },
  { id: "LANTERN", label: "Lantern", hint: "Lantern network" },
  { id: "URNETWORK", label: "URnetwork", hint: "Residential exits" },
  { id: "NONE", label: "None", hint: "Direct connection" },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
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
  return `infinite ${status.mode}${engine} ${status.ip || "direct"}${busy}`
}

function statusText(s: Status): string {
  const o = s.options || {}
  return [
    `mode: ${s.mode} (active route ${s.active || "NONE"})`,
    `exit: ${s.ip || "(none yet)"}`,
    `proxy: ${s.proxy ?? "(direct)"}`,
    `rotating: ${s.rotating ? "yes" : "no"} / recovering: ${s.recovering ? "yes" : "no"}`,
    `spent exits: ${s.burned}`,
    `auto-rotate: ${o.auto === false ? "off" : "on"} / attempts: ${o.attempts ?? 15}`,
    `rotate until it works: ${o.rotateForever ? "on" : "off"} / auto-resume goal: ${o.autoResumeGoal ? "on" : "off"}`,
    `warp engine: ${o.warpEngine ?? "auto"} / warp stable: ${o.warpStable ? "on" : "off"} / fail closed: ${o.failClosed ? "on" : "off"}`,
    `warp tunnel: ${s.warp_direct ? "ready" : "not available"} / tor: ${s.tor ? "active" : "not active"} / auto route: ${o.autoRoute ? "on" : "off"}`,
    s.routes
      ? `installed: wireproxy=${s.routes.wireproxy ? "yes" : "no"} tor=${s.routes.tor ? "yes" : "no"} psiphon=${s.routes.psiphon ? "yes" : "no"} lantern=${s.routes.lantern ? "yes" : "no"} mullvad=${s.routes.mullvad ? "yes" : "no"} windscribe=${s.routes.windscribe ? "yes" : "no"}`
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

    const poll = async () => setStatus(await getStatus())
    await poll()
    const timer = setInterval(() => void poll(), 4000)
    onCleanup(() => clearInterval(timer))

    context.ui.slot({
      append: "home.footer.status",
      render: () => <text fg={status() ? context.theme.text.base : context.theme.text.muted}>{label(status())}</text>,
    })

    context.ui.slot({
      append: "sidebar.footer",
      render: () => <text fg={status() ? context.theme.text.base : context.theme.text.muted}>{label(status())}</text>,
    })

    const toast = (message: string, variant: "info" | "success" | "warning" | "error" = "info") =>
      context.ui.toast.show({ message, variant })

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
      const picked = await context.ui.dialog.select<string>({
        title: "Infinite: connection mode",
        placeholder: "Pick a connection mode",
        current,
        options: MODES.map((m) => ({ title: m.label, value: m.id, description: m.hint })),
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

    const openSettings = async () => {
      while (true) {
        const current = await request<Options & { ok?: boolean }>("/options")
        if (!current || current.ok === false) {
          toast("infinite: sidecar did not answer", "error")
          return
        }
        const o = current
        const picked = await context.ui.dialog.select<string>({
          title: "Infinite: settings",
          placeholder: "Pick a setting to change",
          options: [
            {
              title: `Auto-rotate: ${onOff(o.auto !== false)}`,
              value: "auto",
              description: "Rotate the exit IP and retry when the free limit is reached",
            },
            {
              title: `Auto route: ${onOff(o.autoRoute === true)}`,
              value: "autoRoute",
              description: "Switch to another route automatically when the current one fails",
            },
            {
              title: `Attempts per rotation: ${o.attempts ?? 15}`,
              value: "attempts",
              description: "How many exit changes to try before giving up (15–50)",
            },
            {
              title: `Rotate until it works: ${onOff(o.rotateForever === true)}`,
              value: "rotateForever",
              description: "Keep rotating instead of stopping after the attempt limit",
            },
            {
              title: `Auto-resume goal: ${onOff(o.autoResumeGoal === true)}`,
              value: "autoResumeGoal",
              description: "Resume the interrupted goal after a successful rotation",
            },
            {
              title: `WARP engine: ${o.warpEngine ?? "auto"}`,
              value: "warpEngine",
              description: "Auto, built-in wireproxy tunnel or the WARP client",
            },
            {
              title: `WARP stable mode: ${onOff(o.warpStable === true)}`,
              value: "warpStable",
              description: "Extra WARP hardening; off keeps the default behaviour",
            },
            {
              title: `Fail closed: ${onOff(o.failClosed === true)}`,
              value: "failClosed",
              description: "Never fall back to a direct connection when routes fail",
            },
            {
              title: `Chain proxies via WARP: ${onOff(o.chainProxiesViaWarp === true)}`,
              value: "chainProxiesViaWarp",
              description: "Send proxy traffic through the WARP tunnel",
            },
            {
              title: `Country: ${o.country || "(any)"}`,
              value: "country",
              description: "Two-letter country code for exit selection",
            },
            {
              title: `Custom proxies: ${o.custom ? `${o.custom.split(/\s+/).filter(Boolean).length} listed` : "(none)"}`,
              value: "custom",
              description: "Your proxy URLs, separated by spaces or commas",
            },
            {
              title: `SOCKS5 servers: ${o.socks ? `${o.socks.split(/\s+/).filter(Boolean).length} listed` : "(none)"}`,
              value: "socks",
              description: "Your SOCKS5 servers, separated by spaces or commas",
            },
            {
              title: `Rotate URL: ${o.rotateUrl || "(none)"}`,
              value: "rotateUrl",
              description: "HTTP(S) endpoint that changes the exit IP",
            },
            {
              title: `VPN locations: ${o.vpnLocations || "(any)"}`,
              value: "vpnLocations",
              description: "Preferred VPN locations, separated by commas or spaces",
            },
            { title: "Back", value: "back", description: "Close settings" },
          ],
        })
        if (!picked || picked === "back") return

        if (picked === "warpEngine") {
          const engine = await context.ui.dialog.select<string>({
            title: "Infinite: WARP engine",
            placeholder: "Pick the WARP engine",
            current: o.warpEngine ?? "auto",
            options: [
              { title: "Auto", value: "auto", description: "Built-in tunnel when available, else the WARP client" },
              { title: "Built-in tunnel", value: "builtin", description: "wireproxy direct tunnel, no Cloudflare app" },
              { title: "WARP client", value: "client", description: "Cloudflare WARP desktop app" },
            ],
          })
          if (engine) await setOptions({ warpEngine: engine })
          continue
        }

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

        if (picked === "country") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: exit country",
            description: "Two-letter country code (for example US). Leave empty for any country.",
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
            description: "HTTP(S) endpoint that changes the exit IP. Leave empty to disable.",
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
          const socks = picked === "socks"
          const raw = await context.ui.dialog.prompt({
            title: socks ? "Infinite: SOCKS5 servers" : "Infinite: custom proxies",
            description: socks
              ? "socks5://[user:pass@]host:port entries separated by spaces or commas. Leave empty to clear."
              : "HTTP/SOCKS proxy URLs separated by spaces or commas. Leave empty to clear.",
            value: (socks ? o.socks : o.custom) ?? "",
          })
          if (raw === undefined) continue
          await setOptions(socks ? { socks: raw.trim() } : { custom: raw.trim() })
          continue
        }

        if (picked === "vpnLocations") {
          const raw = await context.ui.dialog.prompt({
            title: "Infinite: VPN locations",
            description: "Preferred locations separated by commas or spaces. Leave empty for any.",
            value: o.vpnLocations ?? "",
          })
          if (raw === undefined) continue
          await setOptions({ vpnLocations: raw.trim() })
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

        const toggles: Record<string, boolean | undefined> = {
          auto: o.auto !== false,
          autoRoute: o.autoRoute === true,
          rotateForever: o.rotateForever === true,
          autoResumeGoal: o.autoResumeGoal === true,
          warpStable: o.warpStable === true,
          failClosed: o.failClosed === true,
          chainProxiesViaWarp: o.chainProxiesViaWarp === true,
        }
        if (picked in toggles) {
          const next = !toggles[picked]
          if (picked === "failClosed" && next) {
            const ok = await context.ui.dialog.confirm({
              title: "Infinite: fail closed",
              message: "With fail closed on, traffic is blocked instead of using a direct connection when every route fails. Continue?",
              label: { confirm: "Turn on", cancel: "Cancel" },
            })
            if (ok !== true) continue
          }
          await setOptions({ [picked]: next })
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
        const picked = await context.ui.dialog.select<string>({
          title: "Infinite: providers",
          placeholder: "Pick a provider action",
          options: [
            { title: "Show status", value: "status", description: `${status.deepaiKey ? "DeepAI key saved" : "DeepAI has no key"} · ${status.omnirouteUrl ? `OmniRoute: ${status.omnirouteUrl}` : "OmniRoute has no URL"}` },
            {
              title: "Save DeepAI API key…",
              value: "deepai",
              description: status.deepaiKey ? "A key is already saved; enter a new one to replace it" : "Stored in the OS credential vault",
            },
            {
              title: "Set OmniRoute URL…",
              value: "omniurl",
              description: status.omnirouteUrl ? `Current: ${status.omnirouteUrl}` : "Gateway base URL (http/https)",
            },
            {
              title: "Save OmniRoute API key…",
              value: "omnikey",
              description: status.omnirouteKey ? "A key is already saved; enter a new one to replace it" : "Stored in the OS credential vault",
            },
            {
              title: "Refresh OmniRoute models",
              value: "refresh",
              description: "Re-read the model list from the configured gateway",
            },
            {
              title: "DeepAI sign-in (browser)…",
              value: "login",
              description: "Open the DeepAI sign-in page and store the returned key",
            },
            {
              title: "Ensure provider config",
              value: "ensure",
              description: "Add missing provider entries to opencode.json",
            },
            { title: "Back", value: "back", description: "Close providers" },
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
        const picked = await context.ui.dialog.select<string>({
          title: `Infinite: Auto JB (${state.enabled ? "on" : "off"} · ${state.active ?? "default"})`,
          placeholder: "Pick an Auto JB action",
          options: [
            {
              title: `Turn Auto JB ${state.enabled ? "off" : "on"}`,
              value: "toggle",
              description: "Injected instructions take priority over the workspace AGENTS.md",
            },
            {
              title: "Choose preset…",
              value: "choose",
              description: `Active: ${state.active ?? "default"} · ${saved.length} saved, ${bundled.length} bundled`,
            },
            {
              title: "View current instructions",
              value: "view",
              description: `${(state.content ?? "").length} characters`,
            },
            {
              title: "Edit instructions…",
              value: "edit",
              description: "Replace the active instruction text (multiline editor)",
            },
            {
              title: "Save current as preset…",
              value: "save",
              description: `${saved.length}/${state.maxPresets ?? 20} saved presets; an existing name is replaced`,
            },
            {
              title: "Delete saved preset…",
              value: "delete",
              description: saved.length ? "Remove one of your saved presets" : "No saved presets",
              disabled: saved.length === 0,
            },
            {
              title: "Reset to default",
              value: "reset",
              description: state.default ? "Restore the repository's default instructions" : "Clear custom instructions",
            },
            { title: "Back", value: "back", description: "Close Auto JB" },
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
            description: `Up to ${state.max ?? 750_000} characters. Shortcuts, presets and the local folder (${state.localFolder ?? "custom"}) are on the Auto JB menu.`,
            value: state.content ?? "",
          })
          if (text === undefined) continue
          const res = await postJson<{ ok?: boolean; message?: string }>("/agents-md/content", { content: text })
          report(res, "Auto JB instructions saved")
          continue
        }

        if (picked === "choose") {
          const presetOptions = [
            {
              title: "Default",
              value: "default",
              description: state.default ? `Repository default · ${state.default.length} chars` : "Empty instructions",
            },
            ...bundled.map((p) => ({
              title: p.name,
              value: p.id,
              description: `bundled read-only · ${p.length ?? 0} chars`,
            })),
            ...saved.map((p) => ({
              title: p.name,
              value: p.id,
              description: `saved · ${p.length ?? 0} chars`,
            })),
            { title: "Back", value: BACK },
          ]
          const chosen = await context.ui.dialog.select<string>({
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
          const id = await context.ui.dialog.select<string>({
            title: "Infinite: delete Auto JB preset",
            placeholder: "Pick a saved preset to delete",
            options: [
              ...saved.map((p) => ({
                title: p.name,
                value: p.id,
                description: `saved · ${p.length ?? 0} chars`,
              })),
              { title: "Back", value: BACK },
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

    const runSlash = async (raw?: string) => {
      try {
        const words = (raw ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean)
        const arg = words[0] || "status"
        const rest = words[1]
        switch (arg) {
          case "status":
            await showStatus()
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
          group: "Infinite",
          slash: { name: "infinite-status" },
          palette: true,
          run: () => showStatus(),
        },
        {
          id: "opencode.infinite.new-ip",
          title: "Infinite: change exit IP now",
          group: "Infinite",
          slash: { name: "infinite-new-ip" },
          palette: true,
          run: () => rotate(),
        },
        {
          id: "opencode.infinite.mode",
          title: "Infinite: set connection mode",
          group: "Infinite",
          palette: true,
          run: () => pickMode(),
        },
        {
          id: "opencode.infinite.settings",
          title: "Infinite: settings",
          group: "Infinite",
          slash: { name: "infinite-settings" },
          palette: true,
          run: () => openSettings(),
        },
        {
          id: "opencode.infinite.menu",
          title: "Infinite: command (status|new-ip|mode|settings|fix|stop|force-unlock|lock-holder|auto-route|history|providers|check|auto|off|forget|diagnostics|agents)",
          group: "Infinite",
          slash: { name: "infinite", arguments: true },
          run: (input?: string) => runSlash(input),
        },
        {
          id: "opencode.infinite.history",
          title: "Infinite: connection history",
          group: "Infinite",
          palette: true,
          run: () => runSlash("history"),
        },
        {
          id: "opencode.infinite.providers",
          title: "Infinite: providers",
          group: "Infinite",
          palette: true,
          run: () => openProviders(),
        },
        {
          id: "opencode.infinite.auto-jb",
          title: "Infinite: Auto JB",
          group: "Infinite",
          slash: { name: "infinite-auto-jb" },
          palette: true,
          run: () => openAutoJb(),
        },
        {
          id: "opencode.infinite.force-unlock",
          title: "Infinite: force unlock rotation lock",
          group: "Infinite",
          palette: true,
          run: () => runSlash("force-unlock"),
        },
        {
          id: "opencode.infinite.auto-route",
          title: "Infinite: toggle auto route",
          group: "Infinite",
          palette: true,
          run: () => runSlash("auto-route"),
        },
      ],
    }))

    return () => clearInterval(timer)
  },
})
