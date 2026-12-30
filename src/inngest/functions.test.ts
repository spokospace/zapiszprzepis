import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) })),
}))
vi.mock('@/lib/env', () => ({ SUPABASE_URL: 'https://db.example', getSuabaseServiceRoleKey: () => 'service-key' }))
vi.mock('@/lib/recipe-cache', () => ({ revalidateRecipeCaches: vi.fn() }))
vi.mock('./run-extract-recipe', async (importActual) => ({
  isRetriable: (await importActual<typeof import('./run-extract-recipe')>()).isRetriable,
  runExtractRecipe: vi.fn(),
  storeCoverAndGallery: vi.fn(),
  storeStepImages: vi.fn(),
}))

import { createClient } from '@supabase/supabase-js'
import { revalidateRecipeCaches } from '@/lib/recipe-cache'
import { NonRetriableError } from 'inngest'
import { EXTRACT_RECIPE_OPTIONS, extractRecipeJob, failStillPendingShare } from './functions'
import { isRetriable, runExtractRecipe, storeCoverAndGallery, storeStepImages } from './run-extract-recipe'

/** Runs every step inline and records the step ids in order, like a first Inngest pass. */
function fakeStep() {
  const ids: string[] = []
  return {
    ids,
    run: async <T>(id: string, fn: () => Promise<T> | T) => {
      ids.push(id)
      return fn()
    },
  }
}

const EVENT = { data: { shareId: 1, sharedUrl: 'https://example.com/r', userId: 'user-1' } }
const RESULT = { recipeId: 7, title: 'Sernik', category: 'ciasta', status: 'created' }
const IMAGES = { recipeId: 7, userId: 'user-1', cover: 'https://example.com/c.jpg', gallery: [], stepSources: [], replace: false }

beforeEach(() => vi.clearAllMocks())

describe('extractRecipeJob — cache invalidation (#445)', () => {
  it('purges the recipe caches right after the extraction, then again after the photos are archived', async () => {
    vi.mocked(runExtractRecipe).mockResolvedValue({ ...RESULT, images: [IMAGES] })
    const step = fakeStep()

    const result = await extractRecipeJob({ event: EVENT, step })

    expect(step.ids).toEqual([
      'extract',
      'revalidate-recipe-caches',
      'archive-cover-gallery-0',
      'archive-step-images-0',
      'revalidate-recipe-caches-after-images',
    ])
    expect(revalidateRecipeCaches).toHaveBeenCalledTimes(2)
    expect(storeCoverAndGallery).toHaveBeenCalledWith(expect.anything(), IMAGES)
    expect(storeStepImages).toHaveBeenCalledWith(expect.anything(), IMAGES)
    expect(result).toEqual(RESULT)
  })

  it('purges once when the recipe has no photos to archive', async () => {
    vi.mocked(runExtractRecipe).mockResolvedValue(RESULT)
    const step = fakeStep()

    await extractRecipeJob({ event: EVENT, step })

    expect(step.ids).toEqual(['extract', 'revalidate-recipe-caches'])
    expect(revalidateRecipeCaches).toHaveBeenCalledTimes(1)
  })

  it('purges the pages of exactly the recipes the run wrote', async () => {
    const lookup = vi.fn(async () => ({ data: [{ slug: 'sernik' }, { slug: 'makowiec' }], error: null }))
    vi.mocked(createClient).mockReturnValueOnce({ from: () => ({ select: () => ({ in: lookup }) }) } as never)
    vi.mocked(runExtractRecipe).mockResolvedValue({ ...RESULT, images: [IMAGES, { ...IMAGES, recipeId: 8 }] })

    await extractRecipeJob({ event: EVENT, step: fakeStep() })

    expect(lookup).toHaveBeenCalledWith('id', [7, 8])
    expect(revalidateRecipeCaches).toHaveBeenCalledWith('sernik', 'makowiec')
  })

  it('still purges the lists when the slug lookup fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(createClient).mockReturnValueOnce({
      from: () => ({ select: () => ({ in: async () => ({ data: null, error: { message: 'boom' } }) }) }),
    } as never)
    vi.mocked(runExtractRecipe).mockResolvedValue(RESULT)

    await extractRecipeJob({ event: EVENT, step: fakeStep() })

    expect(revalidateRecipeCaches).toHaveBeenCalledWith()
    expect(error).toHaveBeenCalledWith('[extract-recipe] slug lookup failed:', 'boom')
    error.mockRestore()
  })

  it('reads no slugs for a share that saved nothing', async () => {
    const from = vi.fn()
    vi.mocked(createClient).mockReturnValueOnce({ from } as never)
    vi.mocked(runExtractRecipe).mockResolvedValue({ ...RESULT, recipeId: 0, status: 'duplicate' })

    await extractRecipeJob({ event: EVENT, step: fakeStep() })

    expect(from).not.toHaveBeenCalled()
    expect(revalidateRecipeCaches).toHaveBeenCalledWith()
  })

  it('does not purge when the extraction fails (nothing was written)', async () => {
    vi.mocked(runExtractRecipe).mockRejectedValue(new Error('scrape failed'))
    const step = fakeStep()

    await expect(extractRecipeJob({ event: EVENT, step })).rejects.toThrow('scrape failed')

    expect(step.ids).toEqual(['extract'])
    expect(revalidateRecipeCaches).not.toHaveBeenCalled()
  })
})

/**
 * Drives the job the way Inngest's retry policy does for one failing step: run,
 * and on a retriable error run again with the next attempt number, up to
 * `retries + 1` attempts. Returns how many attempts ran and the final error.
 */
async function runWithRetries() {
  const maxAttempts = EXTRACT_RECIPE_OPTIONS.retries + 1
  let attempts = 0
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    attempts++
    try {
      await extractRecipeJob({ event: EVENT, step: fakeStep(), attempt, maxAttempts })
      return { attempts, error: null }
    } catch (error) {
      if (!isRetriable(error) || attempt + 1 === maxAttempts) return { attempts, error }
    }
  }
  throw new Error('unreachable')
}

describe('extractRecipeJob — attempts and the share state (#380)', () => {
  it('runs a content failure once', async () => {
    vi.mocked(runExtractRecipe).mockRejectedValue(new NonRetriableError('Extracted content has no usable recipe'))

    const { attempts, error } = await runWithRetries()

    expect(attempts).toBe(1)
    expect(error).toBeInstanceOf(NonRetriableError)
    // The first attempt is not the last one, yet the extraction (which marks the
    // share for a non-retriable error regardless) was told so.
    expect(vi.mocked(runExtractRecipe).mock.calls[0][1].finalAttempt).toBe(false)
  })

  it('retries a transient failure and tells only the last attempt to fail the share', async () => {
    vi.mocked(runExtractRecipe).mockRejectedValue(new Error('OpenAI failed: HTTP 503'))

    const { attempts } = await runWithRetries()

    expect(attempts).toBe(4)
    expect(vi.mocked(runExtractRecipe).mock.calls.map(([, deps]) => deps.finalAttempt)).toEqual([false, false, false, true])
  })

  it('stops retrying once an attempt succeeds', async () => {
    vi.mocked(runExtractRecipe).mockRejectedValueOnce(new Error('OpenAI failed: HTTP 503')).mockResolvedValue(RESULT)

    const { attempts, error } = await runWithRetries()

    expect(attempts).toBe(2)
    expect(error).toBeNull()
  })
})

describe('extract-recipe flow control (#380)', () => {
  it('runs one share dispatch once: idempotency on the dispatch key, retries 3', () => {
    expect(EXTRACT_RECIPE_OPTIONS.idempotency).toBe('event.data.dispatchKey')
    expect(EXTRACT_RECIPE_OPTIONS.retries).toBe(3)
  })

  it('limits each user to 2 extractions at once', () => {
    expect(EXTRACT_RECIPE_OPTIONS.concurrency).toEqual([{ key: 'event.data.userId', limit: 2 }])
  })
})

describe('failStillPendingShare — onFailure backstop (#380)', () => {
  function updateSpy() {
    const filters: Array<[string, string, unknown]> = []
    const chain: Record<string, unknown> = {}
    for (const op of ['eq', 'lte']) {
      chain[op] = (column: string, value: unknown) => {
        filters.push([op, column, value])
        return chain
      }
    }
    chain.then = (resolve: (v: unknown) => void) => resolve({ error: null })
    const update = vi.fn(() => chain)
    return { supabase: { from: () => ({ update }) } as never, update, filters }
  }

  it('fails only a share still pending from this event', async () => {
    const { supabase, update, filters } = updateSpy()

    await failStillPendingShare(supabase, { data: { shareId: 4 }, ts: Date.UTC(2026, 0, 1) }, 'killed')

    expect(update).toHaveBeenCalledWith({ status: 'failed', error_message: 'killed' })
    expect(filters).toEqual([
      ['eq', 'id', 4],
      ['eq', 'status', 'pending'],
      // Not one „Ponów” reset after the send (60 s margin for the sender's own write).
      ['lte', 'updated_at', '2026-01-01T00:01:00.000Z'],
    ])
  })

  it('does nothing without a share id', async () => {
    const { supabase, update } = updateSpy()

    await failStillPendingShare(supabase, { data: {} }, 'killed')

    expect(update).not.toHaveBeenCalled()
  })
})
