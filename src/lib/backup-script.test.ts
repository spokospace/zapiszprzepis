import { spawnSync } from 'node:child_process'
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
