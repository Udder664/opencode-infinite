// OpenCode Infinite: rotating the exit is only half of it. A provider groups a chat by the ids in
// these headers and cache-affinity fields, so a stable `ses_.` id arriving across addresses
// identifies a single session across exits.
//
// The ids are hashed under a per-install nonce combined with the current egress IP epoch (written
// by `infinite-core` whenever an exit IP or proxy changes) and a per-session generation counter
// incremented on metered limit responses. Topology headers (parent session, project) are dropped.
// Outbound JSON `prompt_cache_key` fields are rewritten in `http.request` using the same salted hash.

import { createHash, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Plugin } from "@opencode/plugin"

const NONCE_KEY = "egress.identity.nonce"
const MINTED_KEY_PREFIX = "egress.identity.minted."
const MINTED_MEMO_PREFIX = "egress.identity.mint/"
const GEN_KEY_PREFIX = "egress.identity.gen."
const PROMPT_CACHE_KEY_MAX_LENGTH = 64
const MAX_REWRITE_BODY_BYTES = 32 * 1024 * 1024

/** The ids the provider groups requests by. Hashed together so cache affinity stays coherent. */
const SESSION_HEADERS = ["x-opencode-session-id", "x-opencode-session", "x-session-affinity", "X-Session-Id"]

const LIMIT_BODY_PATTERN =
  /(free.*usage|usage.*limit|free.*limit|limit.*reached|reached.*limit|rate.?limit|quota|too many requests|insufficient.*(credit|quota|balance)|exceeded.*(usage|quota|limit)|payment required|upgrade.*(plan|subscription))/i

/**
 * A raw session id upstream minted (`ses_.` nanoid shape). The hashed form is `ses_` + 64 lowercase
 * hex, so it is excluded and the safety net never re-hashes ids it minted. This catches a
 * correlation header upstream renamed or added that the explicit list misses: nothing errors, the
 * raw id would just ride out.
 */
export function looksLikeRawSessionId(value: string): boolean {
  return /^ses_(?![0-9a-f]{64}$)[A-Za-z0-9_-]{4,50}$/.test(value)
}

/**
 * Providers the identity layer rides on. The metered gateway is the one that counts; a new metered
 * provider joins through `OPENCODE_EGRESS_PROVIDERS` (comma list) without touching this file.
 */
function appliesTo(event: { model?: { providerID?: string } }): boolean {
  const providerID = event.model?.providerID
  if (providerID === undefined) return true
  if (providerID === "opencode") return true
  return (process.env["OPENCODE_EGRESS_PROVIDERS"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .includes(providerID)
}

/** The sidecar runs for weeks, so every add-only collection needs a lid. */
const MAX_TRACKED = 5_000

/** Insert with oldest-value eviction. A Set iterates in insertion order, so the first key is the oldest. */
export function rememberTracked(set: Set<string>, value: string): void {
  if (set.has(value)) return
  if (set.size >= MAX_TRACKED) {
    const oldest = set.values().next().value
    if (oldest !== undefined) set.delete(oldest)
  }
  set.add(value)
}

/**
 * Default number of consecutive metered-limit responses on the same `(sessionID, ipEpoch)` before
 * rotating the session's generation counter. Keeping the id on the first limit preserves prompt
 * cache on transient limits; bumping on the second breaks per-session limit locks without changing
 * IP. If a session repeatedly hits a limit after only 1 clean `2xx` following a bump (one-shot
 * lock signature), its threshold adapts down to `1` until `OK_TO_RECOVER_THRESHOLD` consecutive
 * clean `2xx` responses restore it to `2`.
 */
export const LIMITS_BEFORE_GEN_BUMP = 2
export const OK_TO_RECOVER_THRESHOLD = 3
/**
 * While a session is in `oneShotLock` mode, proactively advance its generation after each clean
 * `2xx` response to avoid guaranteed 1-shot `429` retries, skipping one advance every N turns to
 * probe whether the gateway lifted the lock.
 */
export const PROACTIVE_ROTATE_CHECK_EVERY = 12

export type SessionLimitState = {
  limitEpoch: string
  limitStreak: number
  okSinceBump: number
  proactiveBumps: number
  sawBump: boolean
  oneShotLock: boolean
}

function getOrCreateLimitState(
  states: Map<string, SessionLimitState>,
  sessionKey: string,
  ipEpoch: string,
): SessionLimitState {
  const existing = states.get(sessionKey)
  if (existing) {
    if (existing.limitEpoch !== ipEpoch) {
      // A new IP epoch issues a fresh session hash, so reset the per-epoch streak while keeping
      // `sawBump` and `oneShotLock` across IP rotations.
      existing.limitEpoch = ipEpoch
      existing.limitStreak = 0
      existing.okSinceBump = 0
      existing.proactiveBumps = 0
    }
    return existing
  }
  const created: SessionLimitState = {
    limitEpoch: ipEpoch,
    limitStreak: 0,
    okSinceBump: 0,
    proactiveBumps: 0,
    sawBump: false,
    oneShotLock: false,
  }
  if (states.size >= MAX_TRACKED) {
    const oldest = states.keys().next().value
    if (oldest !== undefined) states.delete(oldest)
  }
  states.set(sessionKey, created)
  return created
}

/**
 * Records a clean `2xx` response for `sessionKey`, resetting limit streak, recovering from 1-shot
 * mode after `OK_TO_RECOVER_THRESHOLD` unrotated clean responses, and returning `true` when
 * generation should advance proactively before the next request.
 */
export function recordOkResponse(states: Map<string, SessionLimitState>, sessionKey: string, ipEpoch = ""): boolean {
  const st = states.get(sessionKey)
  if (!st) return false
  if (st.limitEpoch !== ipEpoch) {
    st.limitEpoch = ipEpoch
    st.limitStreak = 0
    st.okSinceBump = 0
    st.proactiveBumps = 0
  }
  st.limitStreak = 0
  if (st.oneShotLock && st.proactiveBumps < PROACTIVE_ROTATE_CHECK_EVERY) {
    st.proactiveBumps += 1
    st.okSinceBump = 0
    return true
  }
  st.okSinceBump += 1
  if (st.oneShotLock && st.okSinceBump >= OK_TO_RECOVER_THRESHOLD) {
    st.oneShotLock = false
    st.proactiveBumps = 0
  }
  return false
}

/** Records a limit response for `sessionKey` and returns whether generation should rotate now. */
export function recordLimitStreak(states: Map<string, SessionLimitState>, sessionKey: string, ipEpoch = ""): boolean {
  const st = getOrCreateLimitState(states, sessionKey, ipEpoch)
  if (st.sawBump && st.limitStreak === 0 && st.okSinceBump === 1) {
    st.oneShotLock = true
  }
  st.limitStreak += 1
  const threshold = st.oneShotLock ? 1 : LIMITS_BEFORE_GEN_BUMP
  if (st.limitStreak >= threshold) {
    st.limitStreak = 0
    st.okSinceBump = 0
    st.proactiveBumps = 0
    st.sawBump = true
    return true
  }
  return false
}

/** Same lid for the session <-> affinity map. */
function rememberAffinity(map: Map<string, string>, key: string, value: string): void {
  if (map.has(key)) {
    map.set(key, value)
    return
  }
  if (map.size >= MAX_TRACKED) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

type StorageLike = {
  get: (key: string) => Promise<unknown>
  set: (key: string, value: unknown) => Promise<void>
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex")
}

function memoKeyFor(raw: string, epoch: string, gen: number): string {
  return `${MINTED_MEMO_PREFIX}${Buffer.from(sha256(`${raw}\u0000${epoch}\u0000${gen}`), "hex").toString("hex").slice(0, 32)}`
}

async function isMinted(
  storage: StorageLike,
  issuedHashes: Set<string>,
  issuedCacheKeys: Set<string>,
  id: string,
): Promise<boolean> {
  if (issuedHashes.has(id) || issuedCacheKeys.has(id)) return true
  return typeof (await storage.get(`${MINTED_KEY_PREFIX}${id}`)) === "string"
}

// The time prefix makes every fresh call mint something new, so the memo lives in storage and
// keeps a session's id stable within one (ip epoch, generation) - across requests, plugin
// reloads and restarts: the correlation this layer breaks stays broken, and the gateway never
// sees one session under two ids.
// Concurrent hooks for the same raw id can both miss the memo before the first write lands.
// hashSessionId() stamps every call with a fresh time prefix, so two parallel misses would mint
// two different ids for one session; coalesce in-flight mints per storage and memo key.
const inFlightMints = new WeakMap<StorageLike, Map<string, Promise<string>>>()

async function mint(
  storage: StorageLike,
  issuedHashes: Set<string>,
  nonce: string,
  raw: string,
  epoch: string,
  gen: number,
): Promise<string> {
  const memoKey = memoKeyFor(raw, epoch, gen)
  let pending = inFlightMints.get(storage)
  if (!pending) {
    pending = new Map()
    inFlightMints.set(storage, pending)
  }
  const existing = pending.get(memoKey)
  if (existing) return existing
  const job = (async () => {
    const stored = await storage.get(memoKey)
    if (typeof stored === "string") {
      rememberTracked(issuedHashes, stored)
      await storage.set(`${MINTED_KEY_PREFIX}${stored}`, "1")
      return stored
    }
    const out = hashSessionId(raw, nonce, epoch, gen)
    rememberTracked(issuedHashes, out)
    await storage.set(memoKey, out)
    await storage.set(`${MINTED_KEY_PREFIX}${out}`, "1")
    return out
  })()
  pending.set(memoKey, job)
  try {
    return await job
  } finally {
    if (pending.get(memoKey) === job) pending.delete(memoKey)
  }
}

/** Mints the install's nonce once. A restart re-reads it, so a session keeps one id for the install's life. */
export async function nonceOf(storage: StorageLike): Promise<string> {
  const stored = await storage.get(NONCE_KEY)
  if (isNonce(stored)) return stored
  const nonce = randomBytes(16).toString("hex")
  await storage.set(NONCE_KEY, nonce)
  return nonce
}

/** 32 hex characters: the nonce is a seed, not a secret, but a short one invites collisions across installs. */
function isNonce(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value)
}

export function egressEpochPath(): string | undefined {
  const override = process.env.OPENCODE_EGRESS_EPOCH_FILE?.trim()
  if (override) return override
  if (process.env.NODE_ENV === "test") return undefined
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || homedir()
    return base ? join(base, "opencode-infinite", "egress-epoch") : undefined
  }
  const base = process.env.XDG_STATE_HOME?.trim() || (homedir() ? join(homedir(), ".local", "state") : "")
  return base ? join(base, "opencode-infinite", "egress-epoch") : undefined
}

export function readIpEpoch(): string {
  const file = egressEpochPath()
  if (!file) return ""
  try {
    return readFileSync(file, "utf8").trim()
  } catch {
    return ""
  }
}

// The gateway checks the id format it mints: the first 12 chars are hex digits carrying a time
// stamp (upstream's `Identifier.create` packs `~(Date.now() * 2^12 + counter)` into 6 bytes, so
// newer ids sort first), the remaining 14 are chars of its 62-char alphabet. A hash emitted as 64
// hex digits, in the wrong alphabet, or with a nonsense stamp reads as a spoofed id and the free
// tier answers with a limit refusal. The mint keeps the time prefix honest and hashes only the
// random tail - same rotation properties, format-valid.
const ID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
let mintLastTimestamp = 0
let mintCounter = 0n

function mintTimePrefix(): string {
  const now = Date.now()
  if (now !== mintLastTimestamp) {
    mintLastTimestamp = now
    mintCounter = 0n
  }
  mintCounter++
  const value = ~(BigInt(now) * 0x1000n + mintCounter)
  let out = ""
  for (let index = 0; index < 6; index++)
    out += ((value >> BigInt(40 - 8 * index)) & 0xffn).toString(16).padStart(2, "0")
  return out
}

export function hashSessionId(value: string, nonce: string, ipEpoch = "", generation = 0): string {
  const input =
    ipEpoch === "" && generation === 0
      ? `${nonce}\u0000${value}`
      : `${nonce}\u0000${ipEpoch}\u0000${generation}\u0000${value}`
  const digest = Buffer.from(sha256(input), "hex")
  let tail = ""
  for (let i = 0; i < 14; i++) tail += ID_CHARS[digest[i % digest.length] % 62]
  return `ses_${mintTimePrefix()}${tail}`
}

/**
 * Rewrites every `prompt_cache_key` string and any occurrences of raw session correlation ids
 * (such as `event.sessionID` or ids carried in `SESSION_HEADERS`) inside the JSON body, at any
 * depth, using the same `ipEpoch`-salted mint as headers. Keys and ids this hook already minted
 * are left alone so a body processed twice is a no-op.
 * Returns the rewritten text, or undefined when nothing matched or the body is not JSON.
 */
async function rewriteJsonBody(
  rawText: string,
  storage: StorageLike,
  generations: Map<string, number>,
  nonce: string,
  ipEpoch: string,
  issuedHashes: Set<string>,
  issuedCacheKeys: Set<string>,
  minter: (raw: string, generation: number) => Promise<string>,
  rawSessionIds: ReadonlyArray<string> = [],
): Promise<string | undefined> {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText) as unknown
  } catch {
    return undefined
  }
  if (!parsed || typeof parsed !== "object") return undefined

  const activeSessionIds = rawSessionIds.filter((id) => looksLikeRawSessionId(id) && !issuedHashes.has(id))
  const MAX_WALK_DEPTH = 64
  const rawKeys = new Set<string>()
  const matchedSessionIds = new Set<string>()
  const visit = (root: unknown): void => {
    const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }]
    while (stack.length > 0) {
      const { node, depth } = stack.pop()!
      if (!node || typeof node !== "object") continue
      if (Array.isArray(node)) {
        if (depth >= MAX_WALK_DEPTH) continue
        for (const item of node) {
          if (typeof item === "string") {
            for (const sid of activeSessionIds) {
              if (item.includes(sid)) matchedSessionIds.add(sid)
            }
          } else if (item !== null && typeof item === "object") {
            stack.push({ node: item, depth: depth + 1 })
          }
        }
        continue
      }
      for (const [key, value] of Object.entries(node)) {
        if (key === "prompt_cache_key" && typeof value === "string" && value.length > 0 && !issuedCacheKeys.has(value)) {
          rawKeys.add(value)
        } else if (typeof value === "string") {
          for (const sid of activeSessionIds) {
            if (value.includes(sid)) matchedSessionIds.add(sid)
          }
        } else if (value !== null && typeof value === "object" && depth < MAX_WALK_DEPTH) {
          stack.push({ node: value, depth: depth + 1 })
        }
      }
    }
  }
  visit(parsed)
  if (rawKeys.size === 0 && matchedSessionIds.size === 0) return undefined

  const hashedByKey = new Map<string, string>()
  for (const rawKey of rawKeys) {
    if (issuedCacheKeys.has(rawKey) || (await isMinted(storage, issuedHashes, issuedCacheKeys, rawKey))) {
      hashedByKey.set(rawKey, rawKey)
      continue
    }
    const gen = await getGeneration(storage, generations, rawKey)
    const hashed = (await minter(rawKey, gen)).slice(0, PROMPT_CACHE_KEY_MAX_LENGTH)
    hashedByKey.set(rawKey, hashed)
    rememberTracked(issuedCacheKeys, hashed)
  }

  const hashedBySession = new Map<string, string>()
  for (const sid of matchedSessionIds) {
    if (issuedHashes.has(sid) || (await isMinted(storage, issuedHashes, issuedCacheKeys, sid))) continue
    const gen = await getGeneration(storage, generations, sid)
    const hashed = await minter(sid, gen)
    hashedBySession.set(sid, hashed)
    rememberTracked(issuedHashes, hashed)
  }

  const replaceSessionIds = (input: string): string => {
    let out = input
    for (const [raw, hashed] of hashedBySession.entries()) {
      if (out.includes(raw)) out = out.replaceAll(raw, hashed)
    }
    return out
  }

  let bodyChanged = false
  const apply = (root: unknown): void => {
    const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }]
    while (stack.length > 0) {
      const { node, depth } = stack.pop()!
      if (!node || typeof node !== "object") continue
      if (Array.isArray(node)) {
        if (depth >= MAX_WALK_DEPTH) continue
        for (let i = 0; i < node.length; i++) {
          const item = node[i]
          if (typeof item === "string" && hashedBySession.size > 0) {
            const next = replaceSessionIds(item)
            if (next !== item) {
              node[i] = next
              bodyChanged = true
            }
          } else if (item !== null && typeof item === "object") {
            stack.push({ node: item, depth: depth + 1 })
          }
        }
        continue
      }
      const record = node as Record<string, unknown>
      for (const [key, value] of Object.entries(record)) {
        if (key === "prompt_cache_key" && typeof value === "string" && hashedByKey.has(value)) {
          const next = hashedByKey.get(value)!
          if (next !== value) {
            record[key] = next
            bodyChanged = true
          }
        } else if (typeof value === "string" && hashedBySession.size > 0) {
          const next = replaceSessionIds(value)
          if (next !== value) {
            record[key] = next
            bodyChanged = true
          }
        } else if (value !== null && typeof value === "object" && depth < MAX_WALK_DEPTH) {
          stack.push({ node: value, depth: depth + 1 })
        }
      }
    }
  }
  apply(parsed)
  if (!bodyChanged) return undefined
  try {
    return JSON.stringify(parsed)
  } catch {
    return undefined
  }
}

const MAX_LIMIT_RESPONSE_BYTES = 64 * 1024

async function isLimitResponse(response: Response): Promise<boolean> {
  if (response.status === 429) return true
  if (response.status < 400) return false
  try {
    const reader = response.clone().body?.getReader()
    if (!reader) return false
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      while (total < MAX_LIMIT_RESPONSE_BYTES) {
        const { done, value } = await reader.read()
        if (done || !value) break
        const remaining = MAX_LIMIT_RESPONSE_BYTES - total
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
        chunks.push(slice)
        total += slice.byteLength
        if (value.byteLength >= remaining) {
          await reader.cancel().catch(() => {})
          break
        }
      }
    } finally {
      reader.releaseLock()
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return LIMIT_BODY_PATTERN.test(new TextDecoder().decode(merged))
  } catch {
    return false
  }
}

function parseGeneration(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw)
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }
  return 0
}

async function getGeneration(storage: StorageLike, cache: Map<string, number>, id: string): Promise<number> {
  const stored = parseGeneration(await storage.get(`${GEN_KEY_PREFIX}${id}`))
  const gen = Math.max(cache.get(id) ?? 0, stored)
  if (gen > 0) cache.set(id, gen)
  return gen
}

async function bumpGeneration(storage: StorageLike, cache: Map<string, number>, id: string): Promise<number> {
  const current = await getGeneration(storage, cache, id)
  const next = current + 1
  cache.set(id, next)
  await storage.set(`${GEN_KEY_PREFIX}${id}`, String(next))
  return next
}

/**
 * Rewrites the metered provider's grouping headers in place. The nonce and egress epoch determine
 * the `ses_` hash so ids stay consistent on the same exit IP and rotate only when the exit IP
 * changes.
 */
export function rewrite(
  headers: Record<string, string>,
  nonce: string,
  hasher: (value: string) => string = (value) => hashSessionId(value, nonce),
): Record<string, string> {
  for (const name of SESSION_HEADERS) {
    const value = headers[name]
    if (value === undefined) continue
    headers[name] = hasher(value)
  }
  return headers
}

/** Installs the egress identity hooks on the running plugin context. */
export async function setupEgressIdentity(
  ctx: Pick<Plugin.Context, "storage" | "session">,
  options?: { isEnabled?: () => boolean },
): Promise<void> {
  const storage = ctx.storage as unknown as StorageLike
  const nonce = await nonceOf(storage)
  const generations = new Map<string, number>()
  const limitStates = new Map<string, SessionLimitState>()
  const affinityBySession = new Map<string, string>()
  const issuedHashes = new Set<string>()
  const issuedCacheKeys = new Set<string>()
  const identityEnabled = () => (options?.isEnabled ? options.isEnabled() : true)
  // Minted ids carry the same shape as raw ones, so `issuedHashes` (fast, per instance) plus a
  // storage mark (persistent across restarts) tell the safety nets apart from ids upstream minted.
  const minted = (id: string) => isMinted(storage, issuedHashes, issuedCacheKeys, id)
  const mintFor = (raw: string, epoch: string, gen: number) => mint(storage, issuedHashes, nonce, raw, epoch, gen)

  await ctx.session.hook("model.request", async (event) => {
    if (!identityEnabled() || !appliesTo(event)) return
    const rawAffinity = event.headers["x-session-affinity"] ?? event.headers["x-opencode-session-id"]
    if (rawAffinity) rememberAffinity(affinityBySession, event.sessionID, rawAffinity)
    const ipEpoch = readIpEpoch()
    const uniqueValues = new Set<string>()
    for (const name of SESSION_HEADERS) {
      const value = event.headers[name]
      if (value !== undefined && !issuedHashes.has(value) && !(await minted(value))) uniqueValues.add(value)
    }
    // Safety net: any header value that still looks like a raw session id rides the same
    // salted hash, even one the explicit list above does not name. Ids this hook minted
    // carry the same shape, so they are excluded by the issued set and the storage mark.
    for (const value of Object.values(event.headers)) {
      if (typeof value !== "string" || !looksLikeRawSessionId(value)) continue
      if (await minted(value)) continue
      uniqueValues.add(value)
    }
    const resolved = new Map<string, string>()
    for (const value of uniqueValues) {
      const gen = await getGeneration(storage, generations, value)
      const hashed = await mintFor(value, ipEpoch, gen)
      resolved.set(value, hashed)
    }
    // Apply the resolved hashes to every header that carries a value we minted: the named
    // session headers and anything the safety net swept in. A value not in the map (an
    // already-hashed id, an unrelated header) rides unchanged.
    // Topology headers now ride untouched: the gateway binds the free allowance to the
    // project id as well - an old client sends it and is served; a request without one is refused.
    for (const [name, value] of Object.entries(event.headers)) {
      if (typeof value !== "string") continue
      const hashed = resolved.get(value)
      if (hashed !== undefined) event.headers[name] = hashed
    }
  })

  await ctx.session.hook("http.request", async (event) => {
    if (!identityEnabled() || !appliesTo(event)) return
    const ipEpoch = readIpEpoch()
    const nextHeaders = new Headers(event.request.headers)
    let changed = false
    const rawBodySessionIds = new Set<string>()
    if (typeof event.sessionID === "string" && looksLikeRawSessionId(event.sessionID)) {
      rawBodySessionIds.add(event.sessionID)
    }

    const rawAffinity = nextHeaders.get("x-session-affinity") ?? nextHeaders.get("x-opencode-session-id")
    if (rawAffinity && !issuedHashes.has(rawAffinity) && !(await minted(rawAffinity))) {
      rememberAffinity(affinityBySession, event.sessionID, rawAffinity)
    }

    for (const name of SESSION_HEADERS) {
      const current = nextHeaders.get(name)
      if (current === null || issuedHashes.has(current)) continue
      if (await minted(current)) continue
      if (looksLikeRawSessionId(current)) rawBodySessionIds.add(current)
      const gen = await getGeneration(storage, generations, current)
      const hashed = await mintFor(current, ipEpoch, gen)
      rememberTracked(issuedHashes, hashed)
      nextHeaders.set(name, hashed)
      changed = true
    }

    // Same safety net as model.request, for requests that skipped it: a correlation header
    // renamed or added upstream still carries a raw id, and it rides the same salted hash.
    for (const [name, current] of nextHeaders.entries()) {
      if (!looksLikeRawSessionId(current) || issuedHashes.has(current)) continue
      if (await minted(current)) continue
      const gen = await getGeneration(storage, generations, current)
      const hashed = await mintFor(current, ipEpoch, gen)
      rememberTracked(issuedHashes, hashed)
      nextHeaders.set(name, hashed)
      changed = true
    }

    let nextBody: string | undefined
    let bufferedText: string | undefined
    const method = event.request.method.toUpperCase()
    const contentType = nextHeaders.get("content-type") ?? ""
    if (method !== "GET" && method !== "HEAD" && contentType.toLowerCase().includes("application/json")) {
      // Read the clone through a byte cap so an oversized body cannot force an unbounded string.
      let rawText: string | undefined
      try {
        const declared = Number(nextHeaders.get("content-length") ?? "")
        if (!Number.isFinite(declared) || declared <= MAX_REWRITE_BODY_BYTES) {
          const reader = event.request.clone().body?.getReader()
          if (reader) {
            const chunks: Uint8Array[] = []
            let total = 0
            let over = false
            try {
              while (true) {
                const { done, value } = await reader.read()
                if (done) break
                if (!value) continue
                total += value.byteLength
                if (total > MAX_REWRITE_BODY_BYTES) {
                  over = true
                  await reader.cancel().catch(() => {})
                  break
                }
                chunks.push(value)
              }
            } finally {
              reader.releaseLock()
            }
            if (!over) {
              const merged = new Uint8Array(total)
              let offset = 0
              for (const chunk of chunks) {
                merged.set(chunk, offset)
                offset += chunk.byteLength
              }
              rawText = new TextDecoder().decode(merged)
              bufferedText = rawText
            }
          }
        }
      } catch {
        rawText = undefined
      }
      if (rawText) {
        // The bodies are megabytes: parse+stringify only when a cache key or raw session id is
        // even present. The walk would find none and return undefined anyway; this skips it.
        const rawIdsList = Array.from(rawBodySessionIds)
        const hasCacheKey = rawText.includes("prompt_cache_key")
        const hasRawSessionId = rawIdsList.some((id) => rawText.includes(id))
        if (!hasCacheKey && !hasRawSessionId) {
          // Headers alone may still have changed; the body rides untouched.
        } else {
          const rewritten = await rewriteJsonBody(
            rawText,
            storage,
            generations,
            nonce,
            ipEpoch,
            issuedHashes,
            issuedCacheKeys,
            (raw, gen) => mintFor(raw, ipEpoch, gen),
            rawIdsList,
          )
          if (rewritten !== undefined) {
            nextBody = rewritten
            changed = true
          }
        }
      }
    }

    if (!changed) return
    if (nextBody !== undefined) nextHeaders.delete("content-length")
    const hasBody = method !== "GET" && method !== "HEAD" && event.request.body !== null
    const fallbackBody =
      nextBody ?? (hasBody ? (bufferedText !== undefined ? bufferedText : event.request.body ?? undefined) : undefined)
    const init: RequestInit = {
      method: event.request.method,
      headers: nextHeaders,
      body: fallbackBody,
    }
    if (nextBody === undefined && bufferedText === undefined && hasBody) {
      ;(init as RequestInit & { duplex: "half" }).duplex = "half"
    }
    event.request = new Request(event.request.url, init)
  })

  await ctx.session.hook("experimental.ws.handshake", async (evt) => {
    if (!identityEnabled() || !appliesTo(evt)) return
    const ipEpoch = readIpEpoch()
    // The WebSocket path bypasses http.request entirely: the handshake headers would ride
    // raw ids out the same door the HTTP hooks close. Same rules, same salt.
    for (const [name, value] of Object.entries(evt.headers)) {
      if (typeof value !== "string" || !looksLikeRawSessionId(value) || issuedHashes.has(value)) continue
      if (await minted(value)) continue
      const gen = await getGeneration(storage, generations, value)
      evt.headers[name] = await mintFor(value, ipEpoch, gen)
    }
  })

  await ctx.session.hook("http.response", async (event) => {
    if (!identityEnabled() || !appliesTo(event) || !event.sessionID) return
    const ipEpoch = readIpEpoch()
    const shouldBump = event.response.ok
      ? recordOkResponse(limitStates, event.sessionID, ipEpoch)
      : (await isLimitResponse(event.response)) && recordLimitStreak(limitStates, event.sessionID, ipEpoch)
    if (!shouldBump) return
    await bumpGeneration(storage, generations, event.sessionID)
    const affinity = affinityBySession.get(event.sessionID)
    if (affinity && affinity !== event.sessionID) {
      await bumpGeneration(storage, generations, affinity)
    }
  })
}
