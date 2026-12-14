import { describe, it, expect, vi, beforeEach } from 'vitest'

// redirect() ends the action by throwing, as Next's does.
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`)
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ requireUser: vi.fn() }))
vi.mock('server-only', () => ({}))

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/supabase/server'
import { clearReadShares, openReadyShare, pollInProgress } from './actions'

type Result = { data?: unknown; error?: unknown }
type Call = [string, ...unknown[]]

/** Chainable stub: each query records its calls and resolves to `answer(table, calls)`. */
function makeSupabase(answer: (table: string, calls: Call[]) => Result) {
  const queries: Array<{ table: string; calls: Call[] }> = []
  const from = (table: string) => {
    const calls: Call[] = []
    queries.push({ table, calls })
    const q: any = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then') return (resolve: (r: Result) => void) => resolve(answer(table, calls))
          return (...args: unknown[]) => {
            calls.push([prop, ...args])
            return q
          }
        },
      },
    )
    return q
  }
  return { client: { from } as any, queries }
}

const isUpdate = (calls: Call[]) => calls.some((c) => c[0] === 'update')

function form(shareId: string) {
  const data = new FormData()
  data.set('shareId', shareId)
  return data
}

function signIn(client: unknown) {
  vi.mocked(requireUser).mockResolvedValue({ supabase: client, user: { id: 'user-1' } } as any)
}

describe('openReadyShare', () => {
  beforeEach(() => vi.clearAllMocks())

  it('marks every unread share of the recipe read (first open only) and opens it', async () => {
    const { client, queries } = makeSupabase((table, calls) => {
      if (table === 'public_recipes') return { data: { slug: 'sernik' } }
      return isUpdate(calls) ? { error: null } : { data: { recipe_id: 100 } }
    })
    signIn(client)

    await expect(openReadyShare(form('3'))).rejects.toThrow('REDIRECT /przepis/sernik')

    const update = queries.find((q) => isUpdate(q.calls))!
    expect(update.calls).toContainEqual(['eq', 'user_id', 'user-1'])
    expect(update.calls).toContainEqual(['eq', 'status', 'completed'])
    expect(update.calls).toContainEqual(['eq', 'recipe_id', 100])
    expect(update.calls).toContainEqual(['is', 'read_at', null])
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout')
  })

  it('goes back to /powiadomienia when the recipe is gone', async () => {
    const { client } = makeSupabase((table, calls) => {
      if (table === 'public_recipes') return { data: null }
      return isUpdate(calls) ? { error: null } : { data: { recipe_id: 101 } }
    })
    signIn(client)

    await expect(openReadyShare(form('3'))).rejects.toThrow('REDIRECT /powiadomienia')
  })

  it('goes back to /powiadomienia without writing when the share is not the user’s', async () => {
    const { client, queries } = makeSupabase(() => ({ data: null }))
    signIn(client)

    await expect(openReadyShare(form('3'))).rejects.toThrow('REDIRECT /powiadomienia')
    expect(queries.some((q) => isUpdate(q.calls))).toBe(false)
  })

  it('rejects a malformed id without touching the database', async () => {
    await expect(openReadyShare(form('abc'))).rejects.toThrow('REDIRECT /powiadomienia')
    expect(requireUser).not.toHaveBeenCalled()
  })
})

describe('clearReadShares', () => {
  beforeEach(() => vi.clearAllMocks())

  it('hides only the user’s read, not yet cleared, completed shares — never deletes', async () => {
    const { client, queries } = makeSupabase(() => ({ error: null }))
    signIn(client)

    await clearReadShares()

    expect(queries).toHaveLength(1)
    const calls = queries[0].calls
    expect(calls.map((c) => c[0])).not.toContain('delete')
    expect(calls).toContainEqual(['eq', 'user_id', 'user-1'])
    expect(calls).toContainEqual(['eq', 'status', 'completed'])
    expect(calls).toContainEqual(['not', 'read_at', 'is', null])
    expect(calls).toContainEqual(['is', 'cleared_at', null])
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout')
  })
})

describe('pollInProgress', () => {
  beforeEach(() => vi.clearAllMocks())

  it('requires a signed-in user and queries nothing without one', async () => {
    const { queries } = makeSupabase(() => ({ data: [] }))
    vi.mocked(requireUser).mockRejectedValue(new Error('REDIRECT /login'))
    await expect(pollInProgress()).rejects.toThrow('REDIRECT /login')
    expect(queries).toHaveLength(0)
  })

  it('reads only the user’s pending shares, in one query, and answers their signature', async () => {
    const now = new Date().toISOString()
    const { client, queries } = makeSupabase(() => ({
      data: [{ id: 8, shared_url: 'https://fresh.pl/d', created_at: now, updated_at: now }],
      error: null,
    }))
    signIn(client)

    expect(await pollInProgress()).toEqual({ signature: '8' })
    expect(queries).toHaveLength(1)
    expect(queries[0].table).toBe('recipe_shares')
    expect(queries[0].calls).toContainEqual(['eq', 'user_id', 'user-1'])
    expect(queries[0].calls).toContainEqual(['eq', 'status', 'pending'])
    expect(queries[0].calls.map((c) => c[0])).not.toContain('update')
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('answers null when the query fails, so the page does not refresh', async () => {
    const { client } = makeSupabase(() => ({ data: null, error: { message: 'boom' } }))
    signIn(client)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await pollInProgress()).toBeNull()
  })
})
