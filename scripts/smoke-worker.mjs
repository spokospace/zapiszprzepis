// Starts the built Worker locally (workerd, through `wrangler dev`) and requests a few
// routes, so an exception thrown when the Next server function starts fails the check
// before a merge instead of after the deploy (#820).
//
// Why: twice in December 2026 a dependency update passed the build and the size check and
// then answered Cloudflare error 1101 in production (#758, #757). The build only proves the
// Worker bundles; nothing started it. With Next 16.5.3 on @opennextjs/cloudflare 1.20.16 the
// server function threw "ReferenceError: e is not defined" on its first request, so every
// route that loads it failed while static files kept working.
//
// Usage (after `pnpm exec opennextjs-cloudflare build`, so Linux or WSL, like measure:worker):
//   pnpm smoke:worker
//   pnpm smoke:worker --port 8799
//
// Nothing here deploys or reaches production:
// - `wrangler dev` runs the Worker in local workerd with local R2, D1 and rate limits;
// - the Supabase variables from wrangler.jsonc are replaced with a placeholder project on
//   127.0.0.1 where nothing listens, so every database call fails at once;
// - `--local` turns remote bindings off (Workers AI is the only one) and Cloudflare
//   credentials are removed from the child's environment, so no account is called;
// - local state goes to .wrangler/smoke-state, emptied before each run, so a cache left by
//   an earlier run or by `pnpm preview` cannot answer for the Worker.
//
// Exit code 0 = every route answered as expected; 1 = a route failed (the Worker's log is
// printed); 2 = bad arguments.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'

const DEFAULT_PORT = 8799
const STATE_DIR = '.wrangler/smoke-state'
/** `wrangler dev` bundles custom-worker.ts and starts workerd: about 10 s in CI. */
const READY_TIMEOUT_MS = 120_000
const READY_POLL_MS = 500
/** The first request loads the whole server function; the others reuse the isolate. */
const REQUEST_TIMEOUT_MS = 30_000
const LOG_TAIL_LINES = 200

// The placeholder project of the CI build (.github/workflows/ci.yml). src/lib/env.ts reads
// these two at run time by a computed name, so the build does not inline them and the Worker
// would otherwise get the production values from `vars` in wrangler.jsonc.
const PLACEHOLDER_VARS = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ci-placeholder-anon-key',
}

/**
 * What each route must answer. A 5xx never passes, with one exception that is decided by the
 * body: /api/health answers 503 with its own JSON when the database is down, which it always
 * is here. A thrown exception gives workerd's error page instead, which is not that JSON.
 */
const CHECKS = [
  {
    path: '/api/health',
    why: 'route handler: loads the server function',
    expect(status, body) {
      let json
      try {
        json = JSON.parse(body)
      } catch {
        return 'the body is not the JSON of the health route'
      }
      if (status === 200 && json.status === 'ok' && json.db === 'ok') return null
      if (status === 503 && json.status === 'unavailable' && json.db === 'unreachable') return null
      return `expected the health JSON with 200 (ok) or 503 (database unreachable), got ${status}`
    },
  },
  {
    path: '/login',
    why: 'dynamic page: rendered by the server function',
    expect: (status, body) =>
      status !== 200 ? `expected 200, got ${status}` : body.includes('Zaloguj się') ? null : 'the login heading is missing',
  },
  {
    path: '/zupelnie/nieznany',
    why: 'unknown address: the app\'s own 404 page',
    expect: (status, body) =>
      status !== 404
        ? `expected 404, got ${status}`
        : body.includes('Nie znaleziono strony')
          ? null
          : 'the body is not the app\'s 404 page',
  },
  {
    // In production `/` is a file written at build time. The CI build has no database and
    // skips those files (RECIPE_FILES_EXPORT=skip), so here the Worker renders the page with
    // every database read failing; it must still answer 200 with the page shell.
    path: '/',
    why: 'home page',
    expect: (status, body) =>
      status !== 200 ? `expected 200, got ${status}` : body.includes('Zapisz Przepis') ? null : 'the site name is missing',
  },
]

function parsePort() {
  const index = process.argv.indexOf('--port')
  const raw = index === -1 ? (process.env.SMOKE_WORKER_PORT ?? DEFAULT_PORT) : process.argv[index + 1]
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    console.error('smoke-worker — --port must be a number between 1024 and 65535.')
    process.exit(2)
  }
  return port
}

function startWorker(port) {
  const args = [
    'exec', 'wrangler', 'dev',
    '--local',
    '--persist-to', STATE_DIR,
    '--ip', '127.0.0.1',
    '--port', String(port),
    '--show-interactive-dev-session=false',
    ...Object.entries(PLACEHOLDER_VARS).flatMap(([name, value]) => ['--var', `${name}:${value}`]),
  ]
  const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', FORCE_COLOR: '0' }
  delete env.CLOUDFLARE_API_TOKEN
  delete env.CLOUDFLARE_API_KEY
  delete env.CLOUDFLARE_EMAIL
  delete env.CLOUDFLARE_ACCOUNT_ID

  const windows = process.platform === 'win32'
  const child = spawn('pnpm', args, {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: windows,
    // Its own process group, so stopping it also stops workerd, which wrangler starts.
    detached: !windows,
  })
  const log = []
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => log.push(chunk))
  }
  const state = { child, log, exit: null, windows }
  child.on('exit', (code, signal) => {
    state.exit = { code, signal }
  })
  child.on('error', (error) => {
    log.push(`\nspawn failed: ${error.message}\n`)
    state.exit = { code: null, signal: null }
  })
  return state
}

async function stopWorker(worker) {
  if (worker.exit) return
  const { child, windows } = worker
  const signalGroup = (signal) => {
    try {
      process.kill(-child.pid, signal)
    } catch {
      // The group is already gone.
    }
  }
  if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
  else signalGroup('SIGTERM')
  for (let waited = 0; !worker.exit && waited < 5000; waited += 100) await sleep(100)
  if (!worker.exit && !windows) signalGroup('SIGKILL')
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function request(base, path) {
  const response = await fetch(base + path, {
    redirect: 'manual',
    headers: { accept: 'text/html,application/json;q=0.9,*/*;q=0.8' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  return { status: response.status, body: await response.text() }
}

/** Ready = the port answers HTTP at all. What it answers is the checks' business. */
async function waitUntilReady(base, worker) {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (worker.exit) return `wrangler dev exited before it was ready (code ${worker.exit.code})`
    try {
      // A static file: served from the assets, so the wait does not depend on the server function.
      await fetch(`${base}/logo-icon.svg`, { redirect: 'manual', signal: AbortSignal.timeout(5000) })
      return null
    } catch {
      await sleep(READY_POLL_MS)
    }
  }
  return `the Worker did not answer on ${base} within ${READY_TIMEOUT_MS / 1000} s`
}

function printLog(worker) {
  const lines = worker.log.join('').split('\n')
  const tail = lines.slice(-LOG_TAIL_LINES)
  console.error(`\n--- wrangler dev output (last ${tail.length} of ${lines.length} lines) ---`)
  console.error(tail.join('\n'))
  console.error('--- end of wrangler dev output ---')
}

/** The visible text of an error answer, so the exception shows up next to the failed route. */
function excerpt(body) {
  const text = body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > 400 ? `${text.slice(0, 400)}…` : text
}

async function main() {
  const port = parsePort()
  if (!existsSync('.open-next/worker.js')) {
    console.error('smoke-worker — .open-next/worker.js is missing; run `pnpm exec opennextjs-cloudflare build` first.')
    return 1
  }

  rmSync(STATE_DIR, { recursive: true, force: true })
  const base = `http://127.0.0.1:${port}`
  const started = Date.now()
  const worker = startWorker(port)
  // Ctrl+C and a cancelled CI job must not leave workerd running.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => stopWorker(worker).finally(() => process.exit(1)))
  }

  try {
    const notReady = await waitUntilReady(base, worker)
    if (notReady) {
      console.error(`smoke-worker — ${notReady}.`)
      printLog(worker)
      return 1
    }
    console.log(`smoke-worker — Worker ready on ${base} after ${((Date.now() - started) / 1000).toFixed(1)} s`)

    let failed = 0
    for (const check of CHECKS) {
      const begun = Date.now()
      let problem
      let answer
      try {
        answer = await request(base, check.path)
        problem = check.expect(answer.status, answer.body)
      } catch (error) {
        problem = `no answer (${error instanceof Error ? error.message : String(error)})`
      }
      const took = `${Date.now() - begun} ms`
      if (problem) {
        failed += 1
        console.error(`✗ ${check.path} (${check.why}): ${problem} [${took}]`)
        if (answer) console.error(`  status ${answer.status}, body: ${excerpt(answer.body) || '(empty)'}`)
      } else {
        console.log(`✓ ${check.path} → ${answer.status} (${check.why}) [${took}]`)
      }
    }

    if (failed > 0) {
      console.error(`\nsmoke-worker — ${failed} of ${CHECKS.length} routes failed.`)
      printLog(worker)
      return 1
    }
    console.log(`smoke-worker — all ${CHECKS.length} routes answered, ${((Date.now() - started) / 1000).toFixed(1)} s in total`)
    return 0
  } finally {
    await stopWorker(worker)
  }
}

process.exit(await main())
