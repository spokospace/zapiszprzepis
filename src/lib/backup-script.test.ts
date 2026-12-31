import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('../../scripts/backup/pg-backup.sh', import.meta.url))

function run(env: Record<string, string>) {
  return spawnSync('bash', [SCRIPT], {
    // No inherited env: a developer's real credentials must never reach this test.
    env: { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  })
}

describe('scripts/backup/pg-backup.sh', () => {
  it('parses as bash', () => {
    expect(spawnSync('bash', ['-n', SCRIPT]).status).toBe(0)
  })

  it('fails and names every missing secret when nothing is set', () => {
    const r = run({})
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('FAILED')
    for (const name of ['BACKUP_DATABASE_URL', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) {
      expect(r.stderr).toContain(name)
    }
  })

  it('fails when only one secret is missing, without printing the others', () => {
    const r = run({
      BACKUP_DATABASE_URL: 'postgres://u:topsecret@localhost:1/db',
      R2_ACCOUNT_ID: 'acct',
      R2_ACCESS_KEY_ID: 'key',
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('R2_SECRET_ACCESS_KEY')
    expect(r.stderr).not.toContain('R2_ACCOUNT_ID')
    expect(r.stdout + r.stderr).not.toContain('topsecret')
  })
})

const HEARTBEAT = fileURLToPath(new URL('../../scripts/backup/heartbeat.sh', import.meta.url))
const FRESH = fileURLToPath(new URL('../../scripts/backup/check-fresh.sh', import.meta.url))

// A stub `curl` / `aws` first on PATH records its arguments and answers like the real tool would.
function withStubs(stubs: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-stubs-'))
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  return dir
}

function runWith(script: string, args: string[], env: Record<string, string>, stubDir: string) {
  return spawnSync('bash', [script, ...args], {
    env: { PATH: `${stubDir}:${process.env.PATH ?? ''}`, ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  })
}

describe('scripts/backup/heartbeat.sh', () => {
  const url = 'https://hc.example.test/ping/secret-uuid'

  it('parses as bash', () => {
    expect(spawnSync('bash', ['-n', HEARTBEAT]).status).toBe(0)
  })

  it('warns, and does not fail the job, when the URL is not set', () => {
    const stubs = withStubs({ curl: 'exit 1' })
    const r = runWith(HEARTBEAT, ['success'], {}, stubs)
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('::warning::')
    expect(r.stdout).toContain('BACKUP_HEARTBEAT_URL')
  })

  it('refuses a URL that is not https', () => {
    const stubs = withStubs({ curl: 'echo called >> "$0.log"' })
    const r = runWith(HEARTBEAT, ['success'], { BACKUP_HEARTBEAT_URL: 'http://hc.example.test/x' }, stubs)
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('not an https URL')
    expect(existsSync(join(stubs, 'curl.log'))).toBe(false)
  })

  it('pings the URL on success and <url>/fail otherwise, without printing the URL', () => {
    for (const [status, expected] of [
      ['success', url],
      ['failure', `${url}/fail`],
      ['cancelled', `${url}/fail`],
    ] as const) {
      const stubs = withStubs({ curl: 'echo "$@" >> "$0.log"' })
      const r = runWith(HEARTBEAT, [status], { BACKUP_HEARTBEAT_URL: url }, stubs)
      expect(r.status).toBe(0)
      const logged = readFileSync(join(stubs, 'curl.log'), 'utf8')
      expect(logged.trim().split(/\s+/).at(-1)).toBe(expected)
      expect(r.stdout + r.stderr).not.toContain('secret-uuid')
    }
  })

  it('still exits 0 when the monitor does not answer', () => {
    const stubs = withStubs({ curl: 'exit 22' })
    const r = runWith(HEARTBEAT, ['success'], { BACKUP_HEARTBEAT_URL: url }, stubs)
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('::warning::')
    expect(r.stdout + r.stderr).not.toContain('secret-uuid')
  })
})

describe('scripts/backup/check-fresh.sh', () => {
  const env = { R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'secret' }
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z')
  const manifest = (takenAt: string) => `printf '%s' '{"takenAt":"${takenAt}","rows":{"public.recipes":5}}'`

  it('parses as bash', () => {
    expect(spawnSync('bash', ['-n', FRESH]).status).toBe(0)
  })

  it('fails and names the missing R2 secrets', () => {
    const r = runWith(FRESH, [], {}, withStubs({ aws: 'exit 1' }))
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('R2_SECRET_ACCESS_KEY')
  })

  it('passes for a backup taken a few hours ago', () => {
    const r = runWith(FRESH, [], env, withStubs({ aws: manifest(hoursAgo(5)) }))
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('OK')
  })

  it('fails for a backup older than 26 hours, without printing row counts', () => {
    const r = runWith(FRESH, [], env, withStubs({ aws: manifest(hoursAgo(27)) }))
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('FAILED')
    expect(r.stdout + r.stderr).not.toContain('public.recipes')
  })

  it('honours BACKUP_MAX_AGE_HOURS', () => {
    const stubs = withStubs({ aws: manifest(hoursAgo(5)) })
    expect(runWith(FRESH, [], { ...env, BACKUP_MAX_AGE_HOURS: '4' }, stubs).status).toBe(1)
  })

  it('fails when the manifest cannot be read or has no takenAt', () => {
    expect(runWith(FRESH, [], env, withStubs({ aws: 'exit 1' })).status).toBe(1)
    expect(runWith(FRESH, [], env, withStubs({ aws: "printf '%s' '{}'" })).status).toBe(1)
    expect(runWith(FRESH, [], env, withStubs({ aws: "printf '%s' 'not json'" })).status).toBe(1)
    expect(runWith(FRESH, [], env, withStubs({ aws: manifest('garbage') })).status).toBe(1)
  })
})
