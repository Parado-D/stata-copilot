/**
 * The Stata panel — the host half.
 *
 * The MCP row in `cordis.patch.yml` gives an *agent* Stata tools. This plugin
 * gives the *person* a panel: the same detection, policy and ledger, served
 * over one prefix route under `/stata-copilot/api`, which the browser half
 * (`client.js`) reads on the same origin.
 *
 * Why a separate plugin and not a second concern of the MCP server: the server
 * is a child process that speaks JSON-RPC on stdin/stdout and may not exist on
 * a machine without Stata. The panel must still load, still show "Stata not
 * found, here is where I looked", and still list the runs of an older session.
 * A panel that dies with its engine is worse than no panel.
 *
 * The run path deliberately goes through `Session`: the policy gate, the
 * `set varabbrev off` bootstrap and the ledger come for free, and the panel can
 * never do something a tool call would have refused.
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { VERSION } from '../src/version.mjs'
import { createEngine, detectPystata, ENGINE_DRIVERS, describeStata } from '../src/engines/index.mjs'
import { Session } from '../src/session.mjs'

export const name = 'stata-copilot-panel'

/**
 * `webServer` is what the panel registers on, so it must be resolved before
 * `apply` runs: a bare `ctx.get('webServer')` at load time can still be empty
 * (the service is composed in dependency order), and the panel would then exit
 * with a warning and serve nothing. Declaring the dependency makes the loader
 * wait for it instead of racing it.
 */
export const inject = ['webServer']

const PREFIX = '/stata-copilot'
const MAX_BODY = 1_000_000
const GRAPH_TYPES = { '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }
/** One idle Stata worth of memory is not free; let a quiet panel give it back. */
const IDLE_SHUTDOWN_MS = 10 * 60_000

function send(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

async function readJson(req) {
  const declared = Number(req.headers['content-length'] ?? 0)
  if (Number.isFinite(declared) && declared > MAX_BODY) throw new Error('request body too large')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new Error('request body too large')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw.trim() ? JSON.parse(raw) : {}
}

/** Newest `limit` ledger rows for one project directory. */
async function readHistory(cwd, limit) {
  const file = path.join(cwd, '.stata-copilot', 'runs.jsonl')
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch {
    return { file, entries: [], missing: true }
  }
  const lines = raw.split(/\r?\n/).filter((line) => line.trim())
  const entries = []
  for (const line of lines.slice(-Math.max(1, Math.min(limit, 500)))) {
    try {
      entries.push(JSON.parse(line))
    } catch {
      // A half-written last line is normal when a run is in flight; skip it.
    }
  }
  return { file, entries, missing: false }
}

export function apply(ctx, config = {}) {
  const logger = ctx?.logger
  const webServer = ctx.webServer ?? ctx.get?.('webServer')
  const mode = config.mode ?? 'guarded'
  const defaultCwd = config.cwd ? path.resolve(config.cwd) : process.cwd()
  const roots = Array.isArray(config.roots) ? config.roots.map((r) => path.resolve(r)) : []
  const defaultTimeout = Number(config.timeoutMs ?? 120_000) / 1000

  let session = null
  let driver = null
  let lastUsed = 0
  let timer = null

  function getSession() {
    if (!session) {
      // Only forward settings that were actually configured: `createEngine`
      // spreads its options into the engine, so an explicit `python: null`
      // would override the engine's own default instead of meaning "discover".
      const engine = createEngine({
        driver: config.driver ?? 'auto',
        ...(config.stataHome ? { stataHome: config.stataHome } : {}),
        ...(config.stataExe ? { stataExe: config.stataExe } : {}),
        ...(config.python ? { python: config.python } : {}),
      })
      driver = engine.driver
      session = new Session({ engine, mode, roots, defaultTimeout })
      logger?.debug?.(`stata-copilot panel: engine ${engine.driver} ready`)
    }
    lastUsed = Date.now()
    return session
  }

  async function shutdown(reason) {
    if (!session) return
    const engine = session.engine
    session = null
    driver = null
    try {
      await engine.shutdown?.()
      logger?.debug?.(`stata-copilot panel: engine stopped (${reason})`)
    } catch {
      // A stopped engine is the desired end state; a complaining one is not news.
    }
  }

  async function state() {
    const described = describeStata({
      stataHome: config.stataHome ?? null,
      stataExe: config.stataExe ?? null,
    })
    const detection = detectPystata({
      stataHome: config.stataHome ?? null,
      stataExe: config.stataExe ?? null,
      python: config.python ?? null,
    })
    let live = null
    if (session) {
      try {
        live = await Promise.race([
          session.engine.status({}),
          new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
        ])
      } catch (error) {
        live = { error: String(error?.message ?? error) }
      }
    }
    return {
      ok: true,
      version: VERSION,
      panel: { cwd: defaultCwd, mode, timeoutSeconds: defaultTimeout, roots },
      engines: ENGINE_DRIVERS,
      driver: driver ?? (config.driver ?? 'auto'),
      running: session !== null,
      stata: { ...described, found: Boolean(described.home && described.exe) },
      detection: {
        available: detection.available,
        python: detection.python,
        reason: detection.reason,
        stataHome: detection.stataHome,
      },
      service: live,
    }
  }

  /** Paths the panel may read back: a figure the run just wrote. */
  function allowedGraph(target) {
    const resolved = path.resolve(target)
    const allowedRoots = [defaultCwd, ...roots, path.resolve(process.cwd())]
    const inside = allowedRoots.some((root) => {
      const rel = path.relative(root, resolved)
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel)
    })
    return inside ? resolved : null
  }

  const handler = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = url.pathname.slice(PREFIX.length) || '/'
    const method = String(req.method ?? 'GET').toUpperCase()
    try {
      if (route === '/api/state' && method === 'GET') {
        send(res, 200, await state())
        return
      }
      if (route === '/api/history' && method === 'GET') {
        const cwd = path.resolve(url.searchParams.get('cwd') || defaultCwd)
        const limit = Number(url.searchParams.get('limit') ?? 50) || 50
        send(res, 200, { ok: true, cwd, ...(await readHistory(cwd, limit)) })
        return
      }
      if (route === '/api/run' && method === 'POST') {
        const body = await readJson(req)
        const code = String(body?.code ?? '')
        if (!code.trim()) {
          send(res, 400, { ok: false, error: 'code is required' })
          return
        }
        const cwd = body?.cwd ? path.resolve(String(body.cwd)) : defaultCwd
        const timeout = Math.min(Math.max(Number(body?.timeout) || defaultTimeout, 1), 600)
        const started = Date.now()
        try {
          const result = await getSession().run({ tool: 'panel', code, cwd, timeout })
          send(res, 200, { ok: true, ...result, cwd })
        } catch (error) {
          send(res, 200, {
            ok: false,
            success: false,
            code: error?.code ?? 'ERROR',
            error: String(error?.message ?? error),
            elapsedMs: Date.now() - started,
            cwd,
          })
        }
        lastUsed = Date.now()
        return
      }
      if (route === '/api/break' && method === 'POST') {
        if (!session) {
          send(res, 200, { ok: true, broke: false, reason: 'nothing is running' })
          return
        }
        const broke = await session.engine.break()
        send(res, 200, { ok: true, broke: broke !== false })
        return
      }
      if (route === '/api/graph' && method === 'GET') {
        const target = allowedGraph(url.searchParams.get('path') ?? '')
        if (!target) {
          send(res, 403, { ok: false, error: 'path is outside the project directory' })
          return
        }
        const type = GRAPH_TYPES[path.extname(target).toLowerCase()]
        if (!type) {
          send(res, 415, { ok: false, error: 'only png, jpg and svg can be previewed' })
          return
        }
        const info = await stat(target)
        if (info.size > 12_000_000) {
          send(res, 413, { ok: false, error: 'graph is larger than 12 MB' })
          return
        }
        const bytes = await readFile(target)
        res.writeHead(200, { 'content-type': type, 'content-length': bytes.length, 'cache-control': 'no-store' })
        res.end(bytes)
        return
      }
      if (route === '/api/figures' && method === 'GET') {
        const cwd = path.resolve(url.searchParams.get('cwd') || defaultCwd)
        const dir = path.join(cwd, 'output', 'figures')
        let names = []
        try {
          names = (await readdir(dir)).filter((f) => GRAPH_TYPES[path.extname(f).toLowerCase()]).slice(0, 60)
        } catch {
          names = []
        }
        send(res, 200, { ok: true, dir, files: names.map((f) => path.join(dir, f)) })
        return
      }
      send(res, 404, { ok: false, error: `unknown endpoint ${method} ${route}` })
    } catch (error) {
      send(res, 500, { ok: false, error: String(error?.message ?? error) })
    }
  }

  if (!webServer?.register) {
    logger?.warn?.('stata-copilot panel: webServer is unavailable, the panel will not be served')
    return
  }

  ctx.effect(
    () =>
      webServer.register({
        kind: 'prefix',
        path: PREFIX,
        handler,
      }),
    'stata-copilot.panel',
  )

  timer = setInterval(() => {
    if (session && Date.now() - lastUsed > IDLE_SHUTDOWN_MS) shutdown('idle').catch(() => {})
  }, 60_000)
  timer.unref?.()

  ctx.effect(
    () => () => {
      if (timer) clearInterval(timer)
      shutdown('dispose').catch(() => {})
    },
    'stata-copilot.panel.lifecycle',
  )

  logger?.info?.(`stata-copilot panel: route ${PREFIX}/api is up (mode ${mode})`)
}
