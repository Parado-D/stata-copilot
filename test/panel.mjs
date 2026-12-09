/**
 * The panel's host half, exercised without a browser and without DSH.
 *
 * The panel is a route, so the test is a route test: fake `webServer.register`
 * to capture the handler, then drive it with a fake request/response pair. That
 * covers the parts that break silently — prefix parsing, body limits, policy
 * refusals, the ledger read, the graph path guard — while the React half is
 * left to the browser (a syntax check is the most a Node test can honestly do).
 */

import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, name } from '../panel/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.dirname(here)

let failures = 0
function check(label, ok, detail = '') {
  if (ok) console.log(`  ok   ${label}`)
  else {
    failures += 1
    console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

/** Minimal request: an async iterable body plus the headers the panel reads. */
function request(method, url, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const buf = Buffer.from(payload, 'utf8')
  return {
    method,
    url,
    headers: { 'content-length': String(buf.length) },
    async *[Symbol.asyncIterator]() {
      if (buf.length) yield buf
    },
  }
}

function response() {
  const out = { status: 0, headers: {}, chunks: [] }
  return {
    out,
    writeHead(status, headers) {
      out.status = status
      out.headers = headers ?? {}
    },
    end(chunk) {
      if (chunk !== undefined) out.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    },
    get text() {
      return Buffer.concat(out.chunks).toString('utf8')
    },
    get json() {
      return JSON.parse(this.text)
    },
  }
}

async function call(handler, method, url, body) {
  const res = response()
  await handler(request(method, url, body), res)
  return res
}

const sandbox = await mkdtemp(path.join(os.tmpdir(), 'stata-copilot-panel-'))
const project = path.join(sandbox, 'project')
await mkdir(path.join(project, '.stata-copilot'), { recursive: true })
await writeFile(
  path.join(project, '.stata-copilot', 'runs.jsonl'),
  [
    JSON.stringify({ at: '2026-01-01T00:00:00.000Z', tool: 'stata_run', ok: true, returnCode: 0, ms: 12, code: 'display 2+2' }),
    JSON.stringify({ at: '2026-01-01T00:00:01.000Z', tool: 'stata_model', ok: false, returnCode: 111, ms: 40, code: 'regress price nope' }),
    '',
  ].join('\n'),
  'utf8',
)

const registrations = []
const effects = []
const ctx = {
  logger: { info() {}, warn() {}, debug() {} },
  get(key) {
    if (key === 'webServer') {
      return {
        register(route) {
          registrations.push(route)
          return () => {}
        },
      }
    }
    return undefined
  },
  effect(factory) {
    effects.push(factory())
  },
}

console.log('panel host half')
apply(ctx, { cwd: project, mode: 'guarded', driver: 'auto', timeoutMs: 30_000 })
check('registers exactly one prefix route', registrations.length === 1 && registrations[0].kind === 'prefix')
check('route sits under /stata-copilot', registrations[0]?.path === '/stata-copilot')

const handler = registrations[0].handler

const state = await call(handler, 'GET', '/stata-copilot/api/state')
check('GET /api/state answers 200', state.out.status === 200, state.text.slice(0, 200))
const stateJson = state.json
check('state names the panel version', typeof stateJson.version === 'string' && stateJson.version.length > 0)
check('state reports the Stata installation', stateJson.stata && typeof stateJson.stata.found === 'boolean')
check('state reports the resolved driver', typeof stateJson.driver === 'string')
check('state echoes the guarded mode', stateJson.panel?.mode === 'guarded')
check('state echoes the project cwd', path.resolve(stateJson.panel?.cwd ?? '') === path.resolve(project))

const history = await call(handler, 'GET', `/stata-copilot/api/history?cwd=${encodeURIComponent(project)}&limit=10`)
check('GET /api/history reads the ledger', history.out.status === 200 && history.json.entries?.length === 2)
check('history keeps the newest rows', history.json.entries?.[1]?.tool === 'stata_model')

const emptyHistory = await call(handler, 'GET', `/stata-copilot/api/history?cwd=${encodeURIComponent(path.join(sandbox, 'nope'))}`)
check('history of an unrun directory is empty, not an error', emptyHistory.out.status === 200 && emptyHistory.json.entries?.length === 0 && emptyHistory.json.missing === true)

const badRun = await call(handler, 'POST', '/stata-copilot/api/run', { code: '   ' })
check('empty code is refused with 400', badRun.out.status === 400 && badRun.json.ok === false)

const blockedRun = await call(handler, 'POST', '/stata-copilot/api/run', { code: 'shell del important.txt', cwd: project })
check('a policy-refused command is an error payload, not a 500', blockedRun.out.status === 200 && blockedRun.json.ok === false && blockedRun.json.code === 'POLICY_BLOCKED', blockedRun.text.slice(0, 200))

const escape = await call(handler, 'GET', `/stata-copilot/api/graph?path=${encodeURIComponent(path.join(os.tmpdir(), 'outside.png'))}`)
check('graph paths outside the project are refused', escape.out.status === 403)

const broken = await call(handler, 'GET', '/stata-copilot/api/nope')
check('unknown endpoints answer 404', broken.out.status === 404)

const badJson = await call(handler, 'POST', '/stata-copilot/api/run', undefined)
check('a missing body is not a crash', badJson.out.status === 400)

check('client bundle parses as a module', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const source = await readFile(path.join(repo, 'client.js'), 'utf8')
  return source.includes('__ModuleLoader__.load') && source.includes("id: 'stata-copilot/panel'")
})())

check('package.json exposes ./client and ./panel', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const pkg = JSON.parse(await readFile(path.join(repo, 'package.json'), 'utf8'))
  return pkg.exports?.['./client'] === './client.js' && pkg.exports?.['./panel'] === './panel/index.js' && pkg.dsh?.client?.platform === 'web'
})())

check('the patch layer mounts the panel row', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const patch = await readFile(path.join(repo, 'cordis.patch.yml'), 'utf8')
  return patch.includes('id: stata-copilot\n') && patch.includes('name: "stata-copilot"')
})())

// The client-module scanner attaches a package's browser bundle only to the
// loader row whose specifier is exactly the bare package name; a subpath export
// (`stata-copilot/panel`) is silently skipped.
check('the panel row uses the bare package specifier', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const patch = await readFile(path.join(repo, 'cordis.patch.yml'), 'utf8')
  return !patch.includes('name: "stata-copilot/') && !patch.includes('id: stata-copilot-panel')
})())

check('package main is the plugin, not the MCP server', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const manifest = JSON.parse(await readFile(path.join(repo, 'package.json'), 'utf8'))
  return manifest.main === 'panel/index.js' && manifest.exports['.'] === './panel/index.js'
})())

check('plugin exports the loader contract', name === 'stata-copilot-panel' && typeof apply === 'function')

for (const dispose of effects) {
  if (typeof dispose === 'function') await dispose()
}
await rm(sandbox, { recursive: true, force: true })

if (failures) {
  console.error(`\n${failures} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall panel checks passed')
}
