import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { queueRecipeRefresh } from '@/lib/recipe-refresh'

function supabaseWithShare(id: number) {
  const single = vi.fn().mockResolvedValue({ data: { id } })
  const insert = vi.fn(() => ({ select: () => ({ single }) }))
  return { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient
}

describe('queueRecipeRefresh', () => {
  // #380: the function's idempotency key is the event's dispatch key, and the
  // refresh script sends with the bare Inngest client, so the key is set here.
  it("sends the new share's dispatch key with the forced extraction", async () => {
    const sendExtract = vi.fn().mockResolvedValue(undefined)

    const shareId = await queueRecipeRefresh(supabaseWithShare(41), sendExtract, {
      userId: 'u1',
      sourceUrl: 'https://example.com/przepis',
      recipeId: 9,
    })

    expect(shareId).toBe(41)
    expect(sendExtract).toHaveBeenCalledWith(
      expect.objectContaining({ shareId: 41, force: true, recipeId: 9, dispatchKey: '41' }),
    )
  })
})
