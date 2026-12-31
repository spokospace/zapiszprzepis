import { defineConfig, devices } from '@playwright/test'
import { config } from 'dotenv'

config({ path: '.env.local' })

// E2E_PORT lets an agent worktree run its own dev server next to another session's.
const port = process.env.E2E_PORT ?? '3001'
const baseURL = `http://localhost:${port}`
const REFLOW = /reflow\.spec\.ts/
const PHONE = /(menu-drawer|system-font)\.spec\.ts/
const LAYOUT = /(recipe-layout|recipe-list-bar)\.spec\.ts/
// Needs a production server (see the spec): `next dev` does not prefetch loading.tsx.
const SKELETON = /(recipe|search)-skeleton\.spec\.ts/
// Needs a production server too: the payload-file fetch is off in `next dev` (#740).
const SAVED_PAGES = /saved-page-links\.spec\.ts/
const IMAGE_ALLOWLIST = /image-optimizer-allowlist\.spec\.ts/
const HEALTH = /health-endpoint\.spec\.ts/

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: 'chromium',
      testIgnore: [REFLOW, PHONE, LAYOUT, SKELETON, SAVED_PAGES, IMAGE_ALLOWLIST, HEALTH],
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'e2e/.auth/user.json',
      },
      dependencies: ['setup'],
    },
    // Request-level allowlist checks: no browser UI, no sign-in (#307).
    {
      name: 'image-allowlist',
      testMatch: IMAGE_ALLOWLIST,
    },
    // Uptime probe (#374): guest requests through the real routing, no sign-in.
    {
      name: 'health',
      testMatch: HEALTH,
    },
    // Layout checks: no password sign-in, so no dependency on the setup project.
    {
      name: 'reflow-setup',
      testMatch: /reflow\.setup\.ts/,
    },
    {
      name: 'reflow',
      testMatch: REFLOW,
      use: { ...devices['Desktop Chrome'] },
      // Signs the dev QA accounts in once, for the signed-in screens.
      dependencies: ['reflow-setup'],
    },
    // Phone layout (#448): the MENU drawer, and every main screen at a large system
    // font. Each spec sets its own phone viewport; signed-in screens reuse the QA sessions.
    {
      name: 'phone',
      testMatch: PHONE,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['reflow-setup'],
    },
    // Vertical-rhythm guard (#538 regression): the assembled recipe page's gaps between
    // sibling blocks. Guest-only (the bug reproduces logged out), so no sign-in dependency;
    // each spec sets its own desktop/phone viewport.
    {
      name: 'layout',
      testMatch: LAYOUT,
      use: { ...devices['Desktop Chrome'] },
    },
    // Loading skeleton vs the page it loads into (#637). Run on its own against a
    // production build: `pnpm build && E2E_PORT=7733 pnpm exec next start -p 7733`, then
    // `E2E_PORT=7733 pnpm test:skeleton`. Guest-only, no sign-in.
    {
      name: 'skeleton',
      testMatch: SKELETON,
      use: { ...devices['Desktop Chrome'] },
    },
    // Links between pages saved as files (#740), against a production build like `skeleton`:
    // `E2E_PORT=7733 pnpm test:saved-pages`. Guest-only, no sign-in.
    {
      name: 'saved-pages',
      testMatch: SAVED_PAGES,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${port}`,
    url: baseURL,
    // A run that may write to the database (E2E_DB_WRITES=1, see e2e/db-writes.ts)
    // starts its own server with this run's environment. A server already listening
    // was likely started from .env.local, i.e. against production, so a busy port fails the run.
    reuseExistingServer: !process.env.CI && process.env.E2E_DB_WRITES !== '1',
  },
})
